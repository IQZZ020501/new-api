package model

import (
	"context"
	"math"
	"strings"

	"github.com/QuantumNous/new-api/common"
)

type UserCacheUsage struct {
	HasRequests   bool
	input, cached float64
}

// Percentage distinguishes an idle account from calls with no usable cache data.
func (total UserCacheUsage) Percentage() *float64 {
	if !total.HasRequests {
		return new(float64)
	}
	if total.input == 0 {
		return nil
	}
	rate := math.Round(10000*total.cached/total.input) / 100
	return &rate
}

// GetDashboardCacheUsage uses the signed-in account unless an administrator
// has selected one user. Weight models by input volume, not by request count.
func GetDashboardCacheUsage(ctx context.Context, userID int, selectedUsername string, startTs, endTs int64) (*UserCacheUsage, error) {
	if selectedUsername != "" {
		var selected User
		if err := DB.WithContext(ctx).Select("id").Where("username = ?", selectedUsername).Find(&selected).Error; err != nil {
			return nil, err
		}
		userID = selected.Id
	}
	if userID <= 0 {
		return nil, nil
	}
	totals, err := GetUserModelCacheUsage(ctx, userID, nil, startTs, endTs)
	if err != nil {
		return nil, err
	}
	total := UserCacheUsage{HasRequests: len(totals) > 0}
	for _, tokens := range totals {
		total.input += tokens.input
		total.cached += tokens.cached
	}
	return &total, nil
}

// GetUserModelCacheUsage reads only one account's consumption logs. A model
// with calls but no measurable input still has an entry in the result.
func GetUserModelCacheUsage(ctx context.Context, userID int, groups []string, startTs, endTs int64) (map[string]UserCacheUsage, error) {
	if userID <= 0 || (groups != nil && len(groups) == 0) {
		return nil, nil
	}
	query := LOG_DB.WithContext(ctx).Model(&Log{}).
		Select("model_name, COALESCE(prompt_tokens, 0), COALESCE(other, '')").
		Where("user_id = ? AND type = ? AND created_at BETWEEN ? AND ?", userID, LogTypeConsume, startTs, endTs).
		Where("model_name <> ''")
	if groups != nil {
		query = query.Where(logGroupCol+" IN ?", groups)
	}
	rows, err := excludeChannelTestLogs(query, "token_name", false).Rows()
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	totals := make(map[string]UserCacheUsage)
	for rows.Next() {
		var name, other string
		var prompt int64
		if err := rows.Scan(&name, &prompt, &other); err != nil {
			return nil, err
		}
		input, cached := loggedCacheTokens(prompt, other)
		total := totals[name]
		total.HasRequests = true
		total.input += float64(input)
		total.cached += float64(cached)
		totals[name] = total
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return totals, nil
}

// LoggedTokenUsage is the subset of log.other needed by the usage reports.
type LoggedTokenUsage struct {
	CacheTokens         *int64 `json:"cache_tokens"`
	InputTokensTotal    int64  `json:"input_tokens_total"`
	Claude              bool   `json:"claude"`
	UsageSemantic       string `json:"usage_semantic"`
	CacheWriteTokens    int64  `json:"cache_write_tokens"`
	CacheCreationTokens int64  `json:"cache_creation_tokens"`
	CacheCreation5m     int64  `json:"cache_creation_tokens_5m"`
	CacheCreation1h     int64  `json:"cache_creation_tokens_1h"`
	AdminInfo           *struct {
		TaskSubmittedAt  int64  `json:"task_submitted_at"`
		RefundOriginalAt int64  `json:"refund_original_at"`
		LocalCountTokens bool   `json:"local_count_tokens"`
		UsageBillingPath string `json:"usage_billing_path"`
		QuotaSaturation  *struct {
			Op       string  `json:"op"`
			Kind     string  `json:"kind"`
			Original float64 `json:"original"`
			Clamped  int64   `json:"clamped"`
		} `json:"quota_saturation"`
	} `json:"admin_info"`
	ReasoningTokens *int64  `json:"reasoning_tokens"`
	GenerationMs    int64   `json:"generation_ms"`
	FirstResponseMs float64 `json:"frt"`
}

func (u LoggedTokenUsage) inputTokens(prompt int64) (total, read, written int64) {
	if u.CacheTokens != nil {
		read = *u.CacheTokens
	}
	written = u.CacheWriteTokens
	if written == 0 {
		written = max(u.CacheCreationTokens, u.CacheCreation5m+u.CacheCreation1h)
	}
	total = prompt
	if u.InputTokensTotal > 0 {
		total = u.InputTokensTotal
	} else if u.Claude || u.UsageSemantic == "anthropic" {
		// Claude reports the uncached prompt separately from reads and writes.
		total += read + written
	}
	return total, read, written
}

func (u LoggedTokenUsage) measuredCache(total, read int64) bool {
	var path string
	if u.AdminInfo != nil {
		path = u.AdminInfo.UsageBillingPath
	}
	return u.CacheTokens != nil && path != "local" && !strings.HasSuffix(path, "-estimated") &&
		total > 0 && read >= 0 && read <= total
}

// AddUsage returns full input, cache reads and writes. Only measured cache
// data contributes to the hit rate, including explicit zero reads.
func (total *UserCacheUsage) AddUsage(usage LoggedTokenUsage, prompt int64) (input, read, written int64) {
	total.HasRequests = true
	input, read, written = usage.inputTokens(prompt)
	if usage.measuredCache(input, read) {
		total.input += float64(input)
		total.cached += float64(read)
	}
	if input < 0 || read < 0 || read > input || written < 0 || written > input-read {
		return max(0, prompt), 0, 0
	}
	return input, read, written
}

func (u LoggedTokenUsage) GenerationDurationMs(seconds int, stream bool) float64 {
	if u.GenerationMs > 0 {
		return float64(u.GenerationMs)
	}
	// Legacy logs have only whole seconds and the time to first token.
	duration := float64(seconds) * 1000
	if stream && u.FirstResponseMs > 0 && u.FirstResponseMs < duration {
		duration -= u.FirstResponseMs
	}
	return duration
}

func loggedCacheTokens(prompt int64, other string) (input, cached int64) {
	var usage LoggedTokenUsage
	if common.UnmarshalJsonStr(other, &usage) != nil {
		return 0, 0
	}
	input, cached, _ = usage.inputTokens(prompt)
	if !usage.measuredCache(input, cached) {
		return 0, 0
	}
	return input, cached
}
