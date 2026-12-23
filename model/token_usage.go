package model

import (
	"context"
	"sort"
	"time"
)

type TokenUsageTotals struct {
	Quota            int64 `json:"quota"`
	RequestCount     int64 `json:"request_count"`
	PromptTokens     int64 `json:"prompt_tokens"`
	CompletionTokens int64 `json:"completion_tokens"`
	TotalTokens      int64 `json:"total_tokens"`
}

type TokenUsageSummaryItem struct {
	TokenID          int   `json:"token_id" gorm:"column:token_id"`
	Quota            int64 `json:"quota" gorm:"column:quota"`
	RequestCount     int64 `json:"request_count" gorm:"column:request_count"`
	PromptTokens     int64 `json:"prompt_tokens" gorm:"column:prompt_tokens"`
	CompletionTokens int64 `json:"completion_tokens" gorm:"column:completion_tokens"`
	TotalTokens      int64 `json:"total_tokens" gorm:"-"`
}

type TokenUsageDailyPoint struct {
	Date             string `json:"date"`
	Quota            int64  `json:"quota"`
	RequestCount     int64  `json:"request_count"`
	PromptTokens     int64  `json:"prompt_tokens"`
	CompletionTokens int64  `json:"completion_tokens"`
	TotalTokens      int64  `json:"total_tokens"`
}

type TokenUsageModelItem struct {
	ModelName        string `json:"model_name"`
	Quota            int64  `json:"quota"`
	RequestCount     int64  `json:"request_count"`
	PromptTokens     int64  `json:"prompt_tokens"`
	CompletionTokens int64  `json:"completion_tokens"`
	TotalTokens      int64  `json:"total_tokens"`
}

type TokenUsageDetail struct {
	Summary TokenUsageTotals       `json:"summary"`
	Daily   []TokenUsageDailyPoint `json:"daily"`
	Models  []TokenUsageModelItem  `json:"models"`
}

// GetUserTokensUsageSummary aggregates consume logs per API token for a single user
// within [startTs, endTs]. When tokenIds is non-empty, results are restricted to those IDs.
func GetUserTokensUsageSummary(ctx context.Context, userId int, tokenIds []int, startTs, endTs int64) ([]TokenUsageSummaryItem, error) {
	if userId <= 0 || endTs < startTs {
		return []TokenUsageSummaryItem{}, nil
	}

	query := LOG_DB.WithContext(ctx).Model(&Log{}).
		Select("token_id, COUNT(*) AS request_count, COALESCE(SUM(quota), 0) AS quota, COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens, COALESCE(SUM(completion_tokens), 0) AS completion_tokens").
		Where("user_id = ? AND type = ? AND created_at >= ? AND created_at <= ? AND token_id > 0", userId, LogTypeConsume, startTs, endTs)
	query = excludeChannelTestLogs(query, "token_name", false)
	if len(tokenIds) > 0 {
		query = query.Where("token_id IN ?", tokenIds)
	}

	items := make([]TokenUsageSummaryItem, 0)
	if err := query.Group("token_id").Order("quota DESC, request_count DESC, token_id ASC").Scan(&items).Error; err != nil {
		return nil, err
	}
	for i := range items {
		items[i].PromptTokens = max(0, items[i].PromptTokens)
		items[i].CompletionTokens = max(0, items[i].CompletionTokens)
		items[i].TotalTokens = items[i].PromptTokens + items[i].CompletionTokens
	}
	return items, nil
}

// GetUserTokenUsageDetail returns the summary, zero-filled daily series, and per-model
// breakdown for one user-owned API token over [startDay, endTs].
func GetUserTokenUsageDetail(ctx context.Context, userId int, tokenId int, startDay time.Time, days int, endTs int64) (*TokenUsageDetail, error) {
	if days <= 0 {
		days = 7
	}
	loc := startDay.Location()
	daily := make([]TokenUsageDailyPoint, days)
	dayIndex := make(map[string]int, days)
	for i := 0; i < days; i++ {
		dateKey := startDay.AddDate(0, 0, i).Format("2006-01-02")
		daily[i] = TokenUsageDailyPoint{Date: dateKey}
		dayIndex[dateKey] = i
	}

	detail := &TokenUsageDetail{
		Daily:  daily,
		Models: make([]TokenUsageModelItem, 0),
	}
	if userId <= 0 || tokenId <= 0 || endTs < startDay.Unix() {
		return detail, nil
	}

	query := LOG_DB.WithContext(ctx).Model(&Log{}).
		Select("created_at, COALESCE(model_name, ''), COALESCE(quota, 0), COALESCE(prompt_tokens, 0), COALESCE(completion_tokens, 0)").
		Where("user_id = ? AND token_id = ? AND type = ? AND created_at >= ? AND created_at <= ?", userId, tokenId, LogTypeConsume, startDay.Unix(), endTs)
	rows, err := excludeChannelTestLogs(query, "token_name", false).Rows()
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	modelMap := make(map[string]*TokenUsageModelItem)
	for rows.Next() {
		var createdAt int64
		var modelName string
		var quota, prompt, completion int64
		if err := rows.Scan(&createdAt, &modelName, &quota, &prompt, &completion); err != nil {
			return nil, err
		}
		prompt = max(0, prompt)
		completion = max(0, completion)
		totalTokens := prompt + completion

		detail.Summary.Quota += quota
		detail.Summary.RequestCount++
		detail.Summary.PromptTokens += prompt
		detail.Summary.CompletionTokens += completion
		detail.Summary.TotalTokens += totalTokens

		dayKey := time.Unix(createdAt, 0).In(loc).Format("2006-01-02")
		if idx, ok := dayIndex[dayKey]; ok {
			detail.Daily[idx].Quota += quota
			detail.Daily[idx].RequestCount++
			detail.Daily[idx].PromptTokens += prompt
			detail.Daily[idx].CompletionTokens += completion
			detail.Daily[idx].TotalTokens += totalTokens
		}

		entry, ok := modelMap[modelName]
		if !ok {
			entry = &TokenUsageModelItem{ModelName: modelName}
			modelMap[modelName] = entry
		}
		entry.Quota += quota
		entry.RequestCount++
		entry.PromptTokens += prompt
		entry.CompletionTokens += completion
		entry.TotalTokens += totalTokens
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	models := make([]TokenUsageModelItem, 0, len(modelMap))
	for _, entry := range modelMap {
		models = append(models, *entry)
	}
	sort.Slice(models, func(i, j int) bool {
		if models[i].Quota != models[j].Quota {
			return models[i].Quota > models[j].Quota
		}
		if models[i].RequestCount != models[j].RequestCount {
			return models[i].RequestCount > models[j].RequestCount
		}
		return models[i].ModelName < models[j].ModelName
	})
	detail.Models = models

	return detail, nil
}
