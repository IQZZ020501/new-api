package model

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"strings"

	"github.com/QuantumNous/new-api/common"

	"gorm.io/gorm"
)

const OperationsCostConfigOptionKey = "operations.cost_config"

const (
	BillingBasisBaseUSD   = "base_usd"
	BillingBasisBilledUSD = "billed_usd"
)

// ChannelCostRule defines how an upstream channel's real RMB cost is estimated
// from consume log billing data.
type ChannelCostRule struct {
	UpstreamRMBPerUSD  float64 `json:"upstream_rmb_per_usd"`
	UpstreamMultiplier float64 `json:"upstream_multiplier"`
	BillingBasis       string  `json:"billing_basis"`
	Note               string  `json:"note,omitempty"`
}

// OperationsCostConfig stores site-level revenue conversion, internal
// non-revenue groups, and per-channel upstream procurement cost rules.
// Only the latest revision is sent to Root for editing.
type OperationsCostConfig struct {
	Revision       int                     `json:"revision"`
	EffectiveFrom  int64                   `json:"-"`
	SiteRMBPerUSD  float64                 `json:"site_rmb_per_usd"`
	CurrencySymbol string                  `json:"currency_symbol"`
	InternalGroups []string                `json:"internal_groups"`
	ChannelCosts   map[int]ChannelCostRule `json:"channel_costs"`
}

func DefaultOperationsCostConfig() *OperationsCostConfig {
	return &OperationsCostConfig{
		SiteRMBPerUSD:  0.25,
		CurrencySymbol: "¥",
		InternalGroups: []string{},
		ChannelCosts:   map[int]ChannelCostRule{},
	}
}

func NormalizeOperationsCostConfig(cfg *OperationsCostConfig) (*OperationsCostConfig, error) {
	if cfg == nil {
		return DefaultOperationsCostConfig(), nil
	}
	out := &OperationsCostConfig{
		Revision:       cfg.Revision,
		SiteRMBPerUSD:  cfg.SiteRMBPerUSD,
		CurrencySymbol: strings.TrimSpace(cfg.CurrencySymbol),
		InternalGroups: make([]string, 0, len(cfg.InternalGroups)),
		ChannelCosts:   make(map[int]ChannelCostRule, len(cfg.ChannelCosts)),
	}
	if math.IsNaN(out.SiteRMBPerUSD) || math.IsInf(out.SiteRMBPerUSD, 0) || out.SiteRMBPerUSD < 0 {
		return nil, fmt.Errorf("site_rmb_per_usd must be a non-negative finite number")
	}
	if out.CurrencySymbol == "" {
		out.CurrencySymbol = "¥"
	}
	if len([]rune(out.CurrencySymbol)) > 8 {
		return nil, fmt.Errorf("currency_symbol is too long")
	}
	seenGroups := make(map[string]struct{}, len(cfg.InternalGroups))
	for _, g := range cfg.InternalGroups {
		trimmed := strings.TrimSpace(g)
		if trimmed == "" {
			continue
		}
		if _, exists := seenGroups[trimmed]; exists {
			continue
		}
		seenGroups[trimmed] = struct{}{}
		out.InternalGroups = append(out.InternalGroups, trimmed)
	}
	for chID, rule := range cfg.ChannelCosts {
		if chID <= 0 {
			return nil, fmt.Errorf("invalid channel ID: %d", chID)
		}
		if math.IsNaN(rule.UpstreamRMBPerUSD) || math.IsInf(rule.UpstreamRMBPerUSD, 0) || rule.UpstreamRMBPerUSD < 0 {
			return nil, fmt.Errorf("channel %d upstream_rmb_per_usd must be a non-negative finite number", chID)
		}
		if math.IsNaN(rule.UpstreamMultiplier) || math.IsInf(rule.UpstreamMultiplier, 0) || rule.UpstreamMultiplier < 0 {
			return nil, fmt.Errorf("channel %d upstream_multiplier must be a non-negative finite number", chID)
		}
		basis := strings.TrimSpace(strings.ToLower(rule.BillingBasis))
		if basis == "" {
			basis = BillingBasisBaseUSD
		}
		if basis != BillingBasisBaseUSD && basis != BillingBasisBilledUSD {
			return nil, fmt.Errorf("channel %d invalid billing_basis: %s", chID, rule.BillingBasis)
		}
		out.ChannelCosts[chID] = ChannelCostRule{
			UpstreamRMBPerUSD:  rule.UpstreamRMBPerUSD,
			UpstreamMultiplier: rule.UpstreamMultiplier,
			BillingBasis:       basis,
			Note:               strings.TrimSpace(rule.Note),
		}
	}
	return out, nil
}

// OperationsCostVersion is append-only. The primary key also serializes
// concurrent edits based on the same revision, including the first save.
type OperationsCostVersion struct {
	Revision      int   `gorm:"primaryKey;autoIncrement:false"`
	EffectiveFrom int64 `gorm:"bigint;not null"`
	SitePending   bool
	Value         string `gorm:"not null"`
}

var ErrOperationsConfigConflict = errors.New("Cost configuration changed. Reopen the editor after reloading.")

// Before the first versioned edit, read the original option without changing it.
func getOperationsVersions(db *gorm.DB, latestOnly bool) ([]OperationsCostVersion, error) {
	var versions []OperationsCostVersion
	query := db.Order("revision ASC")
	if latestOnly {
		query = db.Order("revision DESC").Limit(1)
	}
	if err := query.Find(&versions).Error; err != nil || len(versions) > 0 {
		return versions, err
	}
	var legacy Option
	if err := db.Where(Option{Key: OperationsCostConfigOptionKey}).Find(&legacy).Error; err != nil {
		return nil, err
	}
	if strings.TrimSpace(legacy.Value) != "" {
		versions = append(versions, OperationsCostVersion{Value: legacy.Value})
	}
	return versions, nil
}

func (v OperationsCostVersion) config() (*OperationsCostConfig, error) {
	var parsed OperationsCostConfig
	if err := common.UnmarshalJsonStr(v.Value, &parsed); err != nil {
		return nil, fmt.Errorf("invalid operations cost config: %w", err)
	}
	cfg, err := NormalizeOperationsCostConfig(&parsed)
	if err != nil {
		return nil, err
	}
	cfg.Revision, cfg.EffectiveFrom = v.Revision, v.EffectiveFrom
	return cfg, nil
}

func GetOperationsCostConfig() (*OperationsCostConfig, error) {
	versions, err := getOperationsVersions(DB, true)
	if err != nil {
		return nil, err
	}
	if len(versions) == 0 {
		return DefaultOperationsCostConfig(), nil
	}
	return versions[0].config()
}

func GetOperationsCostHistory() ([]*OperationsCostConfig, error) {
	versions, err := getOperationsVersions(DB, false)
	if err != nil {
		return nil, err
	}
	history := make([]*OperationsCostConfig, 0, len(versions))
	// Initial setup is saved independently by site and by channel. Fill only
	// the unknown period before each first rule. A later removal stays unknown.
	seenChannels := make(map[int]bool)
	for i, v := range versions {
		cfg, err := v.config()
		if err != nil {
			return nil, err
		}
		if !v.SitePending && i > 0 && versions[i-1].SitePending {
			for _, prior := range history {
				prior.SiteRMBPerUSD = cfg.SiteRMBPerUSD
				prior.CurrencySymbol = cfg.CurrencySymbol
				prior.InternalGroups = cfg.InternalGroups
			}
		}
		for id, rule := range cfg.ChannelCosts {
			if seenChannels[id] {
				continue
			}
			for _, prior := range history {
				prior.ChannelCosts[id] = rule
			}
			seenChannels[id] = true
		}
		history = append(history, cfg)
	}
	if len(history) == 0 {
		history = append(history, DefaultOperationsCostConfig())
	}
	return history, nil
}

func GetRootUserIDs() (map[int]struct{}, error) {
	if DB == nil {
		return nil, nil
	}
	var ids []int
	if err := DB.Model(&User{}).Where("role = ?", common.RoleRootUser).Pluck("id", &ids).Error; err != nil {
		return nil, err
	}
	if len(ids) == 0 {
		return nil, nil
	}
	set := make(map[int]struct{}, len(ids))
	for _, id := range ids {
		if id > 0 {
			set[id] = struct{}{}
		}
	}
	return set, nil
}

func SaveOperationsCostConfig(cfg *OperationsCostConfig, channelOnly bool) (*OperationsCostConfig, error) {
	return SaveOperationsCostConfigWithOptions(cfg, channelOnly, false)
}

func SaveOperationsCostConfigWithOptions(cfg *OperationsCostConfig, channelOnly bool, applyToHistory bool) (*OperationsCostConfig, error) {
	if cfg == nil || cfg.ChannelCosts == nil || cfg.InternalGroups == nil {
		return nil, errors.New("incomplete operations cost config")
	}
	next, err := NormalizeOperationsCostConfig(cfg)
	if err != nil {
		return nil, err
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		previous, err := getOperationsVersions(tx, true)
		if err != nil {
			return err
		}
		var current OperationsCostVersion
		if len(previous) > 0 {
			current = previous[0]
		}
		if current.Revision != cfg.Revision {
			return ErrOperationsConfigConflict
		}
		sitePending := channelOnly && (len(previous) == 0 || current.SitePending)
		if channelOnly {
			site := DefaultOperationsCostConfig()
			if len(previous) > 0 {
				site, err = current.config()
				if err != nil {
					return err
				}
			}
			next.SiteRMBPerUSD = site.SiteRMBPerUSD
			next.CurrencySymbol = site.CurrencySymbol
			next.InternalGroups = site.InternalGroups
		}
		pending := make([]OperationsCostVersion, 0, 2)
		if applyToHistory {
			allPrior, err := getOperationsVersions(tx, false)
			if err != nil {
				return err
			}
			for _, v := range allPrior {
				if v.Revision <= 0 {
					continue
				}
				parsed, err := v.config()
				if err != nil {
					return err
				}
				if channelOnly {
					parsed.ChannelCosts = next.ChannelCosts
				} else {
					parsed.SiteRMBPerUSD = next.SiteRMBPerUSD
					parsed.CurrencySymbol = next.CurrencySymbol
					parsed.InternalGroups = next.InternalGroups
				}
				updatedRaw, err := common.Marshal(parsed)
				if err != nil {
					return err
				}
				updates := map[string]any{"value": string(updatedRaw)}
				if !channelOnly {
					updates["site_pending"] = false
				}
				if err := tx.Model(&OperationsCostVersion{}).Where("revision = ?", v.Revision).Updates(updates).Error; err != nil {
					return err
				}
			}
		}
		if len(previous) > 0 {
			if current.Revision == 0 {
				// Preserve the pre-versioning rules as the original baseline.
				parsed, err := current.config()
				if err != nil {
					return err
				}
				if applyToHistory {
					if channelOnly {
						parsed.ChannelCosts = next.ChannelCosts
					} else {
						parsed.SiteRMBPerUSD = next.SiteRMBPerUSD
						parsed.CurrencySymbol = next.CurrencySymbol
						parsed.InternalGroups = next.InternalGroups
					}
					if updatedRaw, err := common.Marshal(parsed); err == nil {
						current.Value = string(updatedRaw)
					}
				}
				current.Revision = 1
				pending = append(pending, current)
			}
			// Logs only have second precision. Never reprice earlier calls in the save second.
			next.EffectiveFrom = max(current.EffectiveFrom, common.GetTimestamp()+1)
		}
		next.Revision = current.Revision + 1
		raw, err := common.Marshal(next)
		if err != nil {
			return err
		}
		pending = append(pending, OperationsCostVersion{
			Revision: next.Revision, EffectiveFrom: next.EffectiveFrom, SitePending: sitePending, Value: string(raw),
		})
		return tx.Create(&pending).Error
	})
	if err != nil {
		// A concurrent insert may win between our read and write. Check the
		// committed revision outside the failed transaction on every dialect.
		if !errors.Is(err, ErrOperationsConfigConflict) && next.Revision > cfg.Revision {
			if latest, readErr := GetOperationsCostConfig(); readErr == nil && latest.Revision > cfg.Revision {
				return nil, ErrOperationsConfigConflict
			}
		}
		return nil, err
	}
	return next, nil
}

type OperationLogRecord struct {
	Id                int    `json:"id"`
	UserId            int    `json:"user_id"`
	CreatedAt         int64  `json:"created_at"`
	Type              int    `json:"type"`
	Content           string `json:"content"`
	Username          string `json:"username"`
	ModelName         string `json:"model_name"`
	Quota             int    `json:"quota"`
	PromptTokens      int    `json:"prompt_tokens"`
	CompletionTokens  int    `json:"completion_tokens"`
	UseTime           int    `json:"use_time"`
	IsStream          bool   `json:"is_stream"`
	ChannelId         int    `json:"channel_id"`
	Group             string `json:"group"`
	RequestId         string `json:"request_id"`
	UpstreamRequestId string `json:"upstream_request_id"`
	Other             string `json:"other"`
}

type OperationChannelMeta struct {
	Id      int     `json:"id"`
	Name    string  `json:"name"`
	Type    int     `json:"type"`
	Status  int     `json:"status"`
	Group   string  `json:"group"`
	Tag     *string `json:"tag"`
	Balance float64 `json:"balance"`
}

type OperationLogQuery struct {
	StartTimestamp int64
	EndTimestamp   int64
	Types          []int
	ChannelId      int
	ModelName      string
	Group          string
	IncludeDetails bool
}

// OperationLogRows streams a single consistent result set. Report builders
// retain aggregates and only the requested page of individual records.
type OperationLogRows struct {
	*sql.Rows
	db      *gorm.DB
	scanErr error
}

func (r *OperationLogRows) All(yield func(OperationLogRecord) bool) {
	for r.Next() {
		var log OperationLogRecord
		if err := r.db.ScanRows(r.Rows, &log); err != nil {
			r.scanErr = err
			return
		}
		if !yield(log) {
			return
		}
	}
}

func (r *OperationLogRows) Err() error {
	if r.scanErr != nil {
		return r.scanErr
	}
	return r.Rows.Err()
}

func GetOperationLogs(ctx context.Context, query OperationLogQuery) (*OperationLogRows, error) {
	fields := []string{"id", "user_id", "created_at", "type", "model_name", "quota", "prompt_tokens", "completion_tokens", "use_time", "is_stream", "channel_id", "group", "other"}
	if query.IncludeDetails {
		fields = append(fields, "content", "username", "request_id", "upstream_request_id")
	}
	tx := LOG_DB.WithContext(ctx).Model(&Log{}).Select(fields)
	tx = excludeChannelTestLogs(tx, "token_name", false)
	if len(query.Types) > 0 {
		tx = tx.Where("type IN ?", query.Types)
	}
	if query.StartTimestamp > 0 {
		tx = tx.Where("created_at >= ?", query.StartTimestamp)
	}
	if query.EndTimestamp > 0 {
		tx = tx.Where("created_at <= ?", query.EndTimestamp)
	}
	if query.ChannelId > 0 {
		tx = tx.Where("channel_id = ?", query.ChannelId)
	}
	if strings.TrimSpace(query.ModelName) != "" {
		tx = tx.Where("model_name = ?", strings.TrimSpace(query.ModelName))
	}
	if strings.TrimSpace(query.Group) != "" {
		tx = tx.Where(map[string]any{"group": strings.TrimSpace(query.Group)})
	}

	// Only the paged audit and recent speed samples need newest-first ordering.
	if query.IncludeDetails {
		order := "created_at desc, id desc"
		if common.UsingLogDatabase(common.DatabaseTypeClickHouse) {
			order = clickHouseLogOrder("")
		}
		tx = tx.Order(order)
	}
	rows, err := tx.Rows()
	if err != nil {
		return nil, err
	}
	return &OperationLogRows{Rows: rows, db: tx}, nil
}

func GetOperationChannels() ([]OperationChannelMeta, error) {
	var channels []OperationChannelMeta
	err := DB.Model(&Channel{}).
		Select([]string{"id", "name", "type", "status", "group", "tag", "balance"}).
		Order("id asc").
		Find(&channels).Error
	return channels, err
}
