package service

import (
	"fmt"
	"iter"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
)

type parsedOperationOther struct {
	model.LoggedTokenUsage
	GroupRatio           *float64 `json:"group_ratio"`
	UserGroupRatio       float64  `json:"user_group_ratio"`
	ModelRatio           *float64 `json:"model_ratio"`
	ModelPrice           *float64 `json:"model_price"`
	BillingMode          string   `json:"billing_mode"`
	PreConsumedQuota     *int64   `json:"pre_consumed_quota"`
	RequestBodySize      int64    `json:"request_body_size"`
	BillingSource        string   `json:"billing_source"`
	StatusCode           int      `json:"status_code"`
	ChannelName          string   `json:"channel_name"`
	RequestedServiceTier string   `json:"requested_service_tier"`
	ForwardedServiceTier string   `json:"forwarded_service_tier"`
	UpstreamServiceTier  string   `json:"upstream_service_tier"`
	BilledServiceTier    string   `json:"billed_service_tier"`
	StreamStatus         *struct {
		Status          string `json:"status"`
		EndReason       string `json:"end_reason"`
		DisconnectUsage string `json:"disconnect_usage"`
		ErrorCount      int    `json:"error_count"`
		EndError        string `json:"end_error"`
	} `json:"stream_status"`
}

func parseOperationOther(raw string) parsedOperationOther {
	var parsed parsedOperationOther
	if strings.TrimSpace(raw) == "" {
		return parsed
	}
	if err := common.UnmarshalJsonStr(raw, &parsed); err != nil {
		return parsedOperationOther{}
	}
	return parsed
}

func quotaPerUnitSafe() float64 {
	if common.QuotaPerUnit > 0 {
		return common.QuotaPerUnit
	}
	return 500000
}

func round2(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	r := math.Round(v*100) / 100
	if r == 0 {
		return 0
	}
	return r
}

func round4(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	r := math.Round(v*10000) / 10000
	if r == 0 {
		return 0
	}
	return r
}

func effectiveSiteGroupRatio(other parsedOperationOther) float64 {
	if other.UserGroupRatio > 0 && !math.IsNaN(other.UserGroupRatio) && !math.IsInf(other.UserGroupRatio, 0) {
		return other.UserGroupRatio
	}
	if other.GroupRatio != nil && *other.GroupRatio > 0 {
		return *other.GroupRatio
	}
	return 1.0
}

func computeChannelCostRMB(billedUSD, baseUSD float64, rule model.ChannelCostRule) float64 {
	basisUSD := baseUSD
	if rule.BillingBasis == model.BillingBasisBilledUSD {
		basisUSD = billedUSD
	}
	return basisUSD * rule.UpstreamMultiplier * rule.UpstreamRMBPerUSD
}

func buildInternalGroupSet(groups []string) map[string]struct{} {
	set := make(map[string]struct{}, len(groups))
	for _, g := range groups {
		trimmed := strings.TrimSpace(g)
		if trimmed != "" {
			set[trimmed] = struct{}{}
		}
	}
	return set
}

func channelNameFromMap(channelID int, chMap map[int]model.OperationChannelMeta, fallback string) string {
	if ch, ok := chMap[channelID]; ok && strings.TrimSpace(ch.Name) != "" {
		return ch.Name
	}
	if strings.TrimSpace(fallback) != "" {
		return fallback
	}
	if channelID > 0 {
		return fmt.Sprintf("#%d", channelID)
	}
	return "-"
}

// ============================================================================
// 1. Operations Overview (Root-only)
// ============================================================================

// OperationsProfit aggregates revenue independently of coverage. Unknown
// procurement costs invalidate the corresponding estimate, never the revenue.
type OperationsProfit struct {
	RevenueRMB     float64  `json:"revenue_rmb"`
	CostRMB        *float64 `json:"cost_rmb"`
	GrossProfitRMB *float64 `json:"gross_profit_rmb"`
	GrossMarginPct *float64 `json:"gross_margin_pct"`
	cost           float64
	incomplete     bool
}

func (p *OperationsProfit) add(revenue, cost float64, configured bool) {
	p.RevenueRMB += revenue
	p.cost += cost
	p.incomplete = p.incomplete || !configured
}

func (p *OperationsProfit) finalize() {
	if !p.incomplete {
		cost := round4(p.cost)
		profit := round4(p.RevenueRMB - p.cost)
		p.CostRMB = &cost
		p.GrossProfitRMB = &profit
		if p.RevenueRMB > 0 {
			margin := round2(100 * (p.RevenueRMB - p.cost) / p.RevenueRMB)
			p.GrossMarginPct = &margin
		}
	}
	p.RevenueRMB = round4(p.RevenueRMB)
}

type OperationsOverviewSummary struct {
	OperationsProfit
	CurrencySymbol           string   `json:"currency_symbol"`
	SiteRMBPerUSD            float64  `json:"site_rmb_per_usd"`
	BilledUSD                float64  `json:"billed_usd"`
	InternalBilledUSD        float64  `json:"internal_billed_usd"`
	InternalCostRMB          *float64 `json:"internal_cost_rmb"`
	TotalCostRMB             *float64 `json:"total_cost_rmb"`
	NetProfitRMB             *float64 `json:"net_profit_rmb"`
	CostCoveragePct          float64  `json:"cost_coverage_pct"`
	ConfiguredChannelCount   int      `json:"configured_channel_count"`
	UnconfiguredChannelCount int      `json:"unconfigured_channel_count"`
	TotalRequests            int      `json:"total_requests"`
	ErrorRequests            int      `json:"error_requests"`
	SuccessRatePct           float64  `json:"success_rate_pct"`
	ActiveUsers              int      `json:"active_users"`
	TotalPromptTokens        int64    `json:"total_prompt_tokens"`
	TotalCompletionTokens    int64    `json:"total_completion_tokens"`
	CacheReadTokens          int64    `json:"cache_read_tokens"`
	CacheHitRatePct          *float64 `json:"cache_hit_rate_pct"`
	AnomalyCount             int      `json:"anomaly_count"`
}

type OperationsTimePoint struct {
	OperationsProfit
	BucketLabel   string `json:"bucket_label"`
	Timestamp     int64  `json:"timestamp"`
	Requests      int    `json:"requests"`
	ErrorRequests int    `json:"error_requests"`
}

type OperationsGroupRow struct {
	OperationsProfit
	Group      string  `json:"group"`
	IsInternal bool    `json:"is_internal"`
	Requests   int     `json:"requests"`
	BilledUSD  float64 `json:"billed_usd"`
}

type OperationsModelRow struct {
	OperationsProfit
	ModelName string  `json:"model_name"`
	Requests  int     `json:"requests"`
	BilledUSD float64 `json:"billed_usd"`
}

type OperationsOverviewResponse struct {
	StartTimestamp int64                     `json:"start_timestamp"`
	EndTimestamp   int64                     `json:"end_timestamp"`
	Granularity    string                    `json:"granularity"`
	Summary        OperationsOverviewSummary `json:"summary"`
	Series         []OperationsTimePoint     `json:"series"`
	Groups         []OperationsGroupRow      `json:"groups"`
	TopChannels    []ChannelProfitRow        `json:"top_channels"`
	TopModels      []OperationsModelRow      `json:"top_models"`
}

// ============================================================================
// 2. Channel Profit Analysis (Root-only)
// ============================================================================

type ChannelTopModel struct {
	OperationsProfit
	ModelName string `json:"model_name"`
	Requests  int    `json:"requests"`
}

type ChannelProfitRow struct {
	OperationsProfit
	ChannelId         int                    `json:"channel_id"`
	ChannelName       string                 `json:"channel_name"`
	ChannelType       int                    `json:"channel_type"`
	Status            int                    `json:"status"`
	Group             string                 `json:"group"`
	Tag               string                 `json:"tag"`
	Balance           float64                `json:"balance"`
	Requests          int                    `json:"requests"`
	ErrorRequests     int                    `json:"error_requests"`
	SuccessRatePct    float64                `json:"success_rate_pct"`
	BilledUSD         float64                `json:"billed_usd"`
	BaseUSD           float64                `json:"base_usd"`
	InternalBilledUSD float64                `json:"internal_billed_usd"`
	InternalCostRMB   *float64               `json:"internal_cost_rmb"`
	CostConfigured    bool                   `json:"cost_configured"`
	CostRule          *model.ChannelCostRule `json:"cost_rule,omitempty"`
	ProfitStatus      string                 `json:"profit_status"`
	TopModels         []ChannelTopModel      `json:"top_models"`
}

type ChannelProfitReportResponse struct {
	StartTimestamp int64                       `json:"start_timestamp"`
	EndTimestamp   int64                       `json:"end_timestamp"`
	Config         *model.OperationsCostConfig `json:"config"`
	Summary        OperationsOverviewSummary   `json:"summary"`
	Channels       []ChannelProfitRow          `json:"channels"`
}

func BuildOperationsAnalytics(
	logs iter.Seq[model.OperationLogRecord],
	channels []model.OperationChannelMeta,
	history []*model.OperationsCostConfig,
	startTs, endTs int64,
) (*OperationsOverviewResponse, *ChannelProfitReportResponse) {
	return BuildOperationsAnalyticsWithRootUsers(logs, channels, history, nil, startTs, endTs)
}

func BuildOperationsAnalyticsWithRootUsers(
	logs iter.Seq[model.OperationLogRecord],
	channels []model.OperationChannelMeta,
	history []*model.OperationsCostConfig,
	rootUserIDs map[int]struct{},
	startTs, endTs int64,
) (*OperationsOverviewResponse, *ChannelProfitReportResponse) {
	if len(history) == 0 {
		history = []*model.OperationsCostConfig{model.DefaultOperationsCostConfig()}
	}
	cfg := history[len(history)-1]
	quotaPerUnit := quotaPerUnitSafe()
	internalGroups := make([]map[string]struct{}, len(history))
	for i, version := range history {
		internalGroups[i] = buildInternalGroupSet(version.InternalGroups)
	}

	chMetaMap := make(map[int]model.OperationChannelMeta, len(channels))
	for _, ch := range channels {
		chMetaMap[ch.Id] = ch
	}

	hourly := endTs > startTs && (endTs-startTs) <= 48*3600
	granularity := "day"
	if hourly {
		granularity = "hour"
	}

	type channelAgg struct {
		row       ChannelProfitRow
		internal  OperationsProfit
		models    map[string]*ChannelTopModel
		hasActive bool
	}
	chAggMap := make(map[int]*channelAgg, len(channels))
	for _, ch := range channels {
		tag := ""
		if ch.Tag != nil {
			tag = *ch.Tag
		}
		rule, configured := cfg.ChannelCosts[ch.Id]
		var rulePtr *model.ChannelCostRule
		if configured {
			r := rule
			rulePtr = &r
		}
		chAggMap[ch.Id] = &channelAgg{
			row: ChannelProfitRow{
				ChannelId:      ch.Id,
				ChannelName:    ch.Name,
				ChannelType:    ch.Type,
				Status:         ch.Status,
				Group:          ch.Group,
				Tag:            tag,
				Balance:        round4(ch.Balance),
				CostConfigured: configured,
				CostRule:       rulePtr,
			},
			models: map[string]*ChannelTopModel{},
		}
	}

	ensureChannelAgg := func(chID int, fallbackName string) *channelAgg {
		if agg, ok := chAggMap[chID]; ok {
			return agg
		}
		rule, configured := cfg.ChannelCosts[chID]
		var rulePtr *model.ChannelCostRule
		if configured {
			r := rule
			rulePtr = &r
		}
		agg := &channelAgg{
			row: ChannelProfitRow{
				ChannelId:      chID,
				ChannelName:    channelNameFromMap(chID, chMetaMap, fallbackName),
				CostConfigured: configured,
				CostRule:       rulePtr,
			},
			models: map[string]*ChannelTopModel{},
		}
		chAggMap[chID] = agg
		return agg
	}

	seriesMap := map[int64]*OperationsTimePoint{}
	groupMap := map[string]*OperationsGroupRow{}
	modelMap := map[string]*OperationsModelRow{}
	activeUserSet := map[int]struct{}{}
	activeConfiguredChannels := map[int]struct{}{}
	activeUnconfiguredChannels := map[int]struct{}{}

	var summary OperationsOverviewSummary
	summary.CurrencySymbol = cfg.CurrencySymbol
	summary.SiteRMBPerUSD = cfg.SiteRMBPerUSD

	var externalVolume, coveredVolume float64
	var cache model.UserCacheUsage
	var internalCosts OperationsProfit

	for rec := range logs {
		other := parseOperationOther(rec.Other)
		t := time.Unix(rec.CreatedAt, 0).In(time.Local)
		var bucketTime time.Time
		var bucketLabel string
		if hourly {
			bucketTime = time.Date(t.Year(), t.Month(), t.Day(), t.Hour(), 0, 0, 0, time.Local)
			bucketLabel = bucketTime.Format("01-02 15:00")
		} else {
			bucketTime = time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.Local)
			bucketLabel = bucketTime.Format("2006-01-02")
		}
		bucketTs := bucketTime.Unix()
		pt, ok := seriesMap[bucketTs]
		if !ok {
			pt = &OperationsTimePoint{
				BucketLabel: bucketLabel,
				Timestamp:   bucketTs,
			}
			seriesMap[bucketTs] = pt
		}

		if len(classifyLogAnomalies(rec, other)) > 0 {
			summary.AnomalyCount++
		}

		if rec.Type == model.LogTypeError {
			summary.ErrorRequests++
			pt.ErrorRequests++
			if rec.ChannelId > 0 {
				agg := ensureChannelAgg(rec.ChannelId, other.ChannelName)
				agg.row.ErrorRequests++
				agg.hasActive = true
			}
			continue
		}

		if rec.Type != model.LogTypeConsume && rec.Type != model.LogTypeRefund {
			continue
		}
		// Refunds and settlement adjustments move money, but do not create a second request.
		requests := 0
		if rec.Type == model.LogTypeConsume && other.PreConsumedQuota == nil {
			requests = 1
			summary.TotalRequests++
			pt.Requests++
			if rec.UserId > 0 {
				activeUserSet[rec.UserId] = struct{}{}
			}
			input, read, _ := cache.AddUsage(other.LoggedTokenUsage, int64(rec.PromptTokens))
			summary.TotalPromptTokens += input
			summary.TotalCompletionTokens += int64(rec.CompletionTokens)
			summary.CacheReadTokens += read
		}

		priceTime := rec.CreatedAt
		if admin := other.AdminInfo; admin != nil {
			if rec.Type == model.LogTypeRefund && admin.RefundOriginalAt > 0 && admin.RefundOriginalAt <= rec.CreatedAt {
				priceTime = admin.RefundOriginalAt
			} else if admin.TaskSubmittedAt > 0 && admin.TaskSubmittedAt <= rec.CreatedAt {
				priceTime = admin.TaskSubmittedAt
			}
		}
		index := sort.Search(len(history), func(i int) bool { return history[i].EffectiveFrom > priceTime }) - 1
		index = max(0, index)
		version := history[index]
		billedUSD := float64(rec.Quota) / quotaPerUnit
		if rec.Type == model.LogTypeRefund {
			billedUSD = -billedUSD
		}
		baseUSD := billedUSD / effectiveSiteGroupRatio(other)
		_, groupInternal := internalGroups[index][strings.TrimSpace(rec.Group)]
		_, isRootUser := rootUserIDs[rec.UserId]
		internal := groupInternal || isRootUser
		rule, configured := version.ChannelCosts[rec.ChannelId]
		cost := computeChannelCostRMB(billedUSD, baseUSD, rule)
		if !configured {
			activeUnconfiguredChannels[rec.ChannelId] = struct{}{}
			delete(activeConfiguredChannels, rec.ChannelId)
		} else if _, missing := activeUnconfiguredChannels[rec.ChannelId]; !missing {
			activeConfiguredChannels[rec.ChannelId] = struct{}{}
		}

		revenue := 0.0
		if internal {
			summary.InternalBilledUSD += billedUSD
			internalCosts.add(0, cost, configured)
		} else {
			revenue = billedUSD * version.SiteRMBPerUSD
			externalVolume += math.Abs(billedUSD)
			if configured {
				coveredVolume += math.Abs(billedUSD)
			}
			summary.BilledUSD += billedUSD
			summary.add(revenue, cost, configured)
			pt.add(revenue, cost, configured)
		}

		modelKey := strings.TrimSpace(rec.ModelName)
		if rec.ChannelId > 0 {
			agg := ensureChannelAgg(rec.ChannelId, other.ChannelName)
			agg.hasActive = true
			agg.row.Requests += requests
			if internal {
				agg.row.InternalBilledUSD += billedUSD
				agg.internal.add(0, cost, configured)
			} else {
				agg.row.BilledUSD += billedUSD
				agg.row.BaseUSD += baseUSD
				agg.row.add(revenue, cost, configured)
			}
			if modelKey != "" {
				cm := agg.models[modelKey]
				if cm == nil {
					cm = &ChannelTopModel{ModelName: modelKey}
					agg.models[modelKey] = cm
				}
				cm.Requests += requests
				if !internal {
					cm.add(revenue, cost, configured)
				}
			}
		}
		groupKey := strings.TrimSpace(rec.Group)
		if groupKey == "" {
			groupKey = "default"
		}
		g := groupMap[groupKey]
		if g == nil {
			g = &OperationsGroupRow{Group: groupKey, IsInternal: internal}
			groupMap[groupKey] = g
		}
		g.IsInternal = g.IsInternal && internal
		g.Requests += requests
		g.BilledUSD += billedUSD
		g.add(revenue, cost, configured)

		if modelKey != "" {
			m := modelMap[modelKey]
			if m == nil {
				m = &OperationsModelRow{ModelName: modelKey}
				modelMap[modelKey] = m
			}
			m.Requests += requests
			if !internal {
				m.BilledUSD += billedUSD
				m.add(revenue, cost, configured)
			}
		}
	}
	if !summary.incomplete && !internalCosts.incomplete {
		total := round4(summary.cost + internalCosts.cost)
		net := round4(summary.RevenueRMB - summary.cost - internalCosts.cost)
		summary.TotalCostRMB = &total
		summary.NetProfitRMB = &net
	}
	summary.finalize()
	internalCosts.finalize()
	summary.InternalCostRMB = internalCosts.CostRMB
	if externalVolume > 0 {
		summary.CostCoveragePct = round2(100 * coveredVolume / externalVolume)
	}
	summary.ConfiguredChannelCount = len(activeConfiguredChannels)
	summary.UnconfiguredChannelCount = len(activeUnconfiguredChannels)
	summary.ActiveUsers = len(activeUserSet)
	totalAttempts := summary.TotalRequests + summary.ErrorRequests
	if totalAttempts > 0 {
		summary.SuccessRatePct = round2(float64(summary.TotalRequests) / float64(totalAttempts) * 100)
	}
	summary.CacheHitRatePct = cache.Percentage()
	summary.BilledUSD = round4(summary.BilledUSD)
	summary.InternalBilledUSD = round4(summary.InternalBilledUSD)

	series := make([]OperationsTimePoint, 0, len(seriesMap))
	for _, pt := range seriesMap {
		pt.finalize()
		series = append(series, *pt)
	}
	sort.Slice(series, func(i, j int) bool {
		return series[i].Timestamp < series[j].Timestamp
	})

	groups := make([]OperationsGroupRow, 0, len(groupMap))
	for _, g := range groupMap {
		g.finalize()
		g.BilledUSD = round4(g.BilledUSD)
		groups = append(groups, *g)
	}
	sort.Slice(groups, func(i, j int) bool {
		if groups[i].RevenueRMB != groups[j].RevenueRMB {
			return groups[i].RevenueRMB > groups[j].RevenueRMB
		}
		return groups[i].Requests > groups[j].Requests
	})

	allChannelRows := make([]ChannelProfitRow, 0, len(chAggMap))
	activeChannelRows := make([]ChannelProfitRow, 0, len(chAggMap))
	for _, agg := range chAggMap {
		r := agg.row
		attempts := r.Requests + r.ErrorRequests
		if attempts > 0 {
			r.SuccessRatePct = round2((float64(r.Requests) / float64(attempts)) * 100)
		}
		if r.Requests == 0 && r.BilledUSD == 0 && r.InternalBilledUSD == 0 && !r.CostConfigured {
			r.incomplete = true
		}
		r.finalize()
		agg.internal.finalize()
		r.InternalCostRMB = agg.internal.CostRMB
		if r.incomplete || agg.internal.incomplete {
			r.ProfitStatus = "unconfigured"
		} else if r.RevenueRMB == 0 && r.InternalBilledUSD > 0 {
			r.ProfitStatus = "internal_only"
		} else if *r.GrossProfitRMB < -0.0001 {
			r.ProfitStatus = "loss"
		} else if *r.GrossProfitRMB > 0.0001 {
			r.ProfitStatus = "profit"
		} else {
			r.ProfitStatus = "breakeven"
		}
		r.BilledUSD = round4(r.BilledUSD)
		r.BaseUSD = round4(r.BaseUSD)
		r.InternalBilledUSD = round4(r.InternalBilledUSD)
		topModels := make([]ChannelTopModel, 0, len(agg.models))
		for _, m := range agg.models {
			m.finalize()
			topModels = append(topModels, *m)
		}
		sort.Slice(topModels, func(i, j int) bool {
			if topModels[i].RevenueRMB != topModels[j].RevenueRMB {
				return topModels[i].RevenueRMB > topModels[j].RevenueRMB
			}
			return topModels[i].Requests > topModels[j].Requests
		})
		if len(topModels) > 3 {
			topModels = topModels[:3]
		}
		r.TopModels = topModels
		allChannelRows = append(allChannelRows, r)
		if agg.hasActive {
			activeChannelRows = append(activeChannelRows, r)
		}
	}

	sortChannelRows := func(rows []ChannelProfitRow) {
		sort.Slice(rows, func(i, j int) bool {
			if rows[i].RevenueRMB != rows[j].RevenueRMB {
				return rows[i].RevenueRMB > rows[j].RevenueRMB
			}
			if rows[i].Requests != rows[j].Requests {
				return rows[i].Requests > rows[j].Requests
			}
			return rows[i].ChannelId < rows[j].ChannelId
		})
	}
	sortChannelRows(allChannelRows)
	sortChannelRows(activeChannelRows)

	topChannels := activeChannelRows
	if len(topChannels) > 8 {
		topChannels = topChannels[:8]
	}

	models := make([]OperationsModelRow, 0, len(modelMap))
	for _, m := range modelMap {
		m.finalize()
		m.BilledUSD = round4(m.BilledUSD)
		models = append(models, *m)
	}
	sort.Slice(models, func(i, j int) bool {
		if models[i].RevenueRMB != models[j].RevenueRMB {
			return models[i].RevenueRMB > models[j].RevenueRMB
		}
		return models[i].Requests > models[j].Requests
	})
	if len(models) > 10 {
		models = models[:10]
	}

	overview := &OperationsOverviewResponse{
		StartTimestamp: startTs,
		EndTimestamp:   endTs,
		Granularity:    granularity,
		Summary:        summary,
		Series:         series,
		Groups:         groups,
		TopChannels:    topChannels,
		TopModels:      models,
	}
	profitReport := &ChannelProfitReportResponse{
		StartTimestamp: startTs,
		EndTimestamp:   endTs,
		Config:         cfg,
		Summary:        summary,
		Channels:       allChannelRows,
	}
	return overview, profitReport
}

// ============================================================================
// 3. Anomaly Reconciliation (Admin + Root)
// ============================================================================

const (
	AnomalyZeroQuota      = "zero_quota_consume"
	AnomalyStreamMissing  = "stream_missing_usage"
	AnomalyStreamReported = "stream_disconnect_reported"
	AnomalyUpstreamError  = "upstream_error"
	AnomalyQuotaClamped   = "quota_clamped"
	AnomalyLocalEstimated = "local_estimated"
)

type AnomalySummary struct {
	TotalAnomalies       int   `json:"total_anomalies"`
	ZeroQuotaCount       int   `json:"zero_quota_count"`
	ZeroQuotaTokens      int64 `json:"zero_quota_tokens"`
	StreamMissingCount   int   `json:"stream_missing_count"`
	StreamReportedCount  int   `json:"stream_reported_count"`
	UpstreamErrorCount   int   `json:"upstream_error_count"`
	QuotaClampedCount    int   `json:"quota_clamped_count"`
	LocalEstimatedCount  int   `json:"local_estimated_count"`
	AffectedChannelCount int   `json:"affected_channel_count"`
	AffectedModelCount   int   `json:"affected_model_count"`
}

type AnomalyChannelBreakdown struct {
	ChannelId           int    `json:"channel_id"`
	ChannelName         string `json:"channel_name"`
	Total               int    `json:"total"`
	ZeroQuotaCount      int    `json:"zero_quota_count"`
	StreamMissingCount  int    `json:"stream_missing_count"`
	UpstreamErrorCount  int    `json:"upstream_error_count"`
	LocalEstimatedCount int    `json:"local_estimated_count"`
}

type AnomalyModelBreakdown struct {
	ModelName          string `json:"model_name"`
	Total              int    `json:"total"`
	ZeroQuotaCount     int    `json:"zero_quota_count"`
	StreamMissingCount int    `json:"stream_missing_count"`
	UpstreamErrorCount int    `json:"upstream_error_count"`
}

type AnomalyItem struct {
	LogId             int      `json:"log_id"`
	CreatedAt         int64    `json:"created_at"`
	Category          string   `json:"category"`
	Categories        []string `json:"categories"`
	Severity          string   `json:"severity"`
	ChannelId         int      `json:"channel_id"`
	ChannelName       string   `json:"channel_name"`
	ModelName         string   `json:"model_name"`
	Username          string   `json:"username"`
	Group             string   `json:"group"`
	PromptTokens      int      `json:"prompt_tokens"`
	CompletionTokens  int      `json:"completion_tokens"`
	Quota             int      `json:"quota"`
	BilledUSD         float64  `json:"billed_usd"`
	UseTime           int      `json:"use_time"`
	IsStream          bool     `json:"is_stream"`
	RequestBodySize   int64    `json:"request_body_size"`
	StatusCode        int      `json:"status_code"`
	EndReason         string   `json:"end_reason"`
	DisconnectUsage   string   `json:"disconnect_usage"`
	RequestId         string   `json:"request_id"`
	UpstreamRequestId string   `json:"upstream_request_id"`
	Detail            string   `json:"detail"`
}

type AnomalyReconciliationResponse struct {
	StartTimestamp int64 `json:"start_timestamp"`
	EndTimestamp   int64 `json:"end_timestamp"`

	Summary   AnomalySummary            `json:"summary"`
	ByChannel []AnomalyChannelBreakdown `json:"by_channel"`
	ByModel   []AnomalyModelBreakdown   `json:"by_model"`
	Items     []AnomalyItem             `json:"items"`
	Total     int                       `json:"total"`
	Page      int                       `json:"page"`
	PageSize  int                       `json:"page_size"`
}

func classifyLogAnomalies(rec model.OperationLogRecord, other parsedOperationOther) []string {
	var cats []string
	if rec.Type == model.LogTypeError {
		cats = append(cats, AnomalyUpstreamError)
		return cats
	}
	if rec.Type != model.LogTypeConsume {
		return nil
	}

	if other.StreamStatus != nil {
		switch other.StreamStatus.DisconnectUsage {
		case "missing":
			cats = append(cats, AnomalyStreamMissing)
		case "reported":
			cats = append(cats, AnomalyStreamReported)
		}
	}

	isSubscription := strings.EqualFold(other.BillingSource, "subscription")
	if rec.Quota == 0 && !isSubscription && (rec.PromptTokens > 0 || rec.CompletionTokens > 0) {
		// Historical logs can omit prices. Only skip a charge when the recorded
		// pricing mode explicitly establishes free usage.
		free := other.GroupRatio != nil && *other.GroupRatio == 0
		if other.BillingMode != "tiered_expr" {
			if other.ModelPrice != nil && *other.ModelPrice >= 0 {
				free = free || *other.ModelPrice == 0
			} else {
				free = free || (other.ModelRatio != nil && *other.ModelRatio == 0)
			}
		}
		if !free {
			cats = append(cats, AnomalyZeroQuota)
		}
	}

	if other.AdminInfo != nil {
		if other.AdminInfo.QuotaSaturation != nil {
			cats = append(cats, AnomalyQuotaClamped)
		}
		if other.AdminInfo.LocalCountTokens || other.AdminInfo.UsageBillingPath == "local" || strings.HasSuffix(other.AdminInfo.UsageBillingPath, "-estimated") {
			cats = append(cats, AnomalyLocalEstimated)
		}
	}

	return cats
}

func primaryAnomalySeverity(cats []string) (string, string) {
	if len(cats) == 0 {
		return "", "info"
	}
	priority := []struct {
		cat      string
		severity string
	}{
		{AnomalyZeroQuota, "high"},
		{AnomalyStreamMissing, "high"},
		{AnomalyQuotaClamped, "high"},
		{AnomalyUpstreamError, "medium"},
		{AnomalyLocalEstimated, "medium"},
		{AnomalyStreamReported, "low"},
	}
	catSet := make(map[string]struct{}, len(cats))
	for _, c := range cats {
		catSet[c] = struct{}{}
	}
	for _, p := range priority {
		if _, ok := catSet[p.cat]; ok {
			return p.cat, p.severity
		}
	}
	return cats[0], "low"
}

func BuildAnomalyReconciliation(
	logs iter.Seq[model.OperationLogRecord],
	channels []model.OperationChannelMeta,
	startTs, endTs int64,
	categoryFilter string,
	page, pageSize int,
) *AnomalyReconciliationResponse {
	if page <= 0 {
		page = 1
	}
	if pageSize <= 0 {
		pageSize = 20
	}
	if pageSize > 100 {
		pageSize = 100
	}
	categoryFilter = strings.TrimSpace(categoryFilter)

	chMap := make(map[int]model.OperationChannelMeta, len(channels))
	for _, ch := range channels {
		chMap[ch.Id] = ch
	}

	quotaPerUnit := quotaPerUnitSafe()
	var summary AnomalySummary
	channelMap := map[int]*AnomalyChannelBreakdown{}
	modelMap := map[string]*AnomalyModelBreakdown{}
	items := make([]AnomalyItem, 0, pageSize)
	total := 0

	for rec := range logs {
		other := parseOperationOther(rec.Other)
		cats := classifyLogAnomalies(rec, other)
		if len(cats) == 0 {
			continue
		}

		summary.TotalAnomalies++
		hasZero := false
		hasStreamMissing := false
		hasStreamReported := false
		hasError := false
		hasClamped := false
		hasLocal := false
		for _, c := range cats {
			switch c {
			case AnomalyZeroQuota:
				hasZero = true
				summary.ZeroQuotaCount++
				summary.ZeroQuotaTokens += int64(rec.PromptTokens + rec.CompletionTokens)
			case AnomalyStreamMissing:
				hasStreamMissing = true
				summary.StreamMissingCount++
			case AnomalyStreamReported:
				hasStreamReported = true
				summary.StreamReportedCount++
			case AnomalyUpstreamError:
				hasError = true
				summary.UpstreamErrorCount++
			case AnomalyQuotaClamped:
				hasClamped = true
				summary.QuotaClampedCount++
			case AnomalyLocalEstimated:
				hasLocal = true
				summary.LocalEstimatedCount++
			}
		}

		chName := channelNameFromMap(rec.ChannelId, chMap, other.ChannelName)
		if rec.ChannelId > 0 {
			cb, ok := channelMap[rec.ChannelId]
			if !ok {
				cb = &AnomalyChannelBreakdown{
					ChannelId:   rec.ChannelId,
					ChannelName: chName,
				}
				channelMap[rec.ChannelId] = cb
			}
			cb.Total++
			if hasZero {
				cb.ZeroQuotaCount++
			}
			if hasStreamMissing {
				cb.StreamMissingCount++
			}
			if hasError {
				cb.UpstreamErrorCount++
			}
			if hasLocal {
				cb.LocalEstimatedCount++
			}
		}

		modelName := strings.TrimSpace(rec.ModelName)
		if modelName != "" {
			mb, ok := modelMap[modelName]
			if !ok {
				mb = &AnomalyModelBreakdown{ModelName: modelName}
				modelMap[modelName] = mb
			}
			mb.Total++
			if hasZero {
				mb.ZeroQuotaCount++
			}
			if hasStreamMissing {
				mb.StreamMissingCount++
			}
			if hasError {
				mb.UpstreamErrorCount++
			}
		}

		if categoryFilter != "" && categoryFilter != "all" {
			keep := false
			for _, c := range cats {
				if c == categoryFilter {
					keep = true
					break
				}
			}
			if !keep {
				continue
			}
		}

		total++
		// Count every match, but only retain details for the requested page.
		if (total-1)/pageSize != page-1 {
			continue
		}

		primaryCat, severity := primaryAnomalySeverity(cats)
		endReason := ""
		disconnectUsage := ""
		detail := strings.TrimSpace(rec.Content)
		if other.StreamStatus != nil {
			endReason = other.StreamStatus.EndReason
			disconnectUsage = other.StreamStatus.DisconnectUsage
			if detail == "" && other.StreamStatus.EndError != "" {
				detail = other.StreamStatus.EndError
			}
		}
		if detail == "" && hasClamped && other.AdminInfo != nil && other.AdminInfo.QuotaSaturation != nil {
			qs := other.AdminInfo.QuotaSaturation
			detail = fmt.Sprintf("quota %s clamped (%g -> %d)", qs.Kind, qs.Original, qs.Clamped)
		}
		if detail == "" && hasStreamReported {
			detail = "client disconnected, upstream usage settled"
		}
		if len([]rune(detail)) > 240 {
			detail = string([]rune(detail)[:240]) + "..."
		}

		items = append(items, AnomalyItem{
			LogId:             rec.Id,
			CreatedAt:         rec.CreatedAt,
			Category:          primaryCat,
			Categories:        cats,
			Severity:          severity,
			ChannelId:         rec.ChannelId,
			ChannelName:       chName,
			ModelName:         rec.ModelName,
			Username:          rec.Username,
			Group:             rec.Group,
			PromptTokens:      rec.PromptTokens,
			CompletionTokens:  rec.CompletionTokens,
			Quota:             rec.Quota,
			BilledUSD:         round4(float64(rec.Quota) / quotaPerUnit),
			UseTime:           rec.UseTime,
			IsStream:          rec.IsStream,
			RequestBodySize:   other.RequestBodySize,
			StatusCode:        other.StatusCode,
			EndReason:         endReason,
			DisconnectUsage:   disconnectUsage,
			RequestId:         rec.RequestId,
			UpstreamRequestId: rec.UpstreamRequestId,
			Detail:            detail,
		})
	}

	summary.AffectedChannelCount = len(channelMap)
	summary.AffectedModelCount = len(modelMap)

	byChannel := make([]AnomalyChannelBreakdown, 0, len(channelMap))
	for _, cb := range channelMap {
		byChannel = append(byChannel, *cb)
	}
	sort.Slice(byChannel, func(i, j int) bool {
		if byChannel[i].Total != byChannel[j].Total {
			return byChannel[i].Total > byChannel[j].Total
		}
		return byChannel[i].ChannelId < byChannel[j].ChannelId
	})
	if len(byChannel) > 12 {
		byChannel = byChannel[:12]
	}

	byModel := make([]AnomalyModelBreakdown, 0, len(modelMap))
	for _, mb := range modelMap {
		byModel = append(byModel, *mb)
	}
	sort.Slice(byModel, func(i, j int) bool {
		if byModel[i].Total != byModel[j].Total {
			return byModel[i].Total > byModel[j].Total
		}
		return byModel[i].ModelName < byModel[j].ModelName
	})
	if len(byModel) > 12 {
		byModel = byModel[:12]
	}

	return &AnomalyReconciliationResponse{
		StartTimestamp: startTs,
		EndTimestamp:   endTs,
		Summary:        summary,
		ByChannel:      byChannel,
		ByModel:        byModel,
		Items:          items,
		Total:          total,
		Page:           page,
		PageSize:       pageSize,
	}
}

// ============================================================================
// 4. Speed / Service Tier Analysis (Admin + Root)
// ============================================================================

type SpeedAnalysisSummary struct {
	TotalSpeedRequests     int     `json:"total_speed_requests"`
	FastRequested          int     `json:"fast_requested"`
	FastConfirmed          int     `json:"fast_confirmed"`
	FastEffectiveRatePct   float64 `json:"fast_effective_rate_pct"`
	UltrafastRequested     int     `json:"ultrafast_requested"`
	UltrafastConfirmed     int     `json:"ultrafast_confirmed"`
	UltrafastEffectivePct  float64 `json:"ultrafast_effective_rate_pct"`
	DowngradedCount        int     `json:"downgraded_count"`
	NotForwardedCount      int     `json:"not_forwarded_count"`
	UnconfirmedCount       int     `json:"unconfirmed_count"`
	BilledAcceleratedCount int     `json:"billed_accelerated_count"`
	AvgTTFTConfirmedMs     float64 `json:"avg_ttft_confirmed_ms"`
	AvgTTFTDowngradedMs    float64 `json:"avg_ttft_downgraded_ms"`
	AvgTPSConfirmed        float64 `json:"avg_tps_confirmed"`
	AvgTPSDowngraded       float64 `json:"avg_tps_downgraded"`
}

type SpeedChannelTierRow struct {
	ChannelId           int     `json:"channel_id"`
	ChannelName         string  `json:"channel_name"`
	ModelName           string  `json:"model_name,omitempty"`
	Tier                string  `json:"tier"`
	Requested           int     `json:"requested"`
	Forwarded           int     `json:"forwarded"`
	Confirmed           int     `json:"confirmed"`
	Downgraded          int     `json:"downgraded"`
	NotForwarded        int     `json:"not_forwarded"`
	Unconfirmed         int     `json:"unconfirmed"`
	BilledAccelerated   int     `json:"billed_accelerated"`
	EffectiveRatePct    float64 `json:"effective_rate_pct"`
	AvgTTFTConfirmedMs  float64 `json:"avg_ttft_confirmed_ms"`
	AvgTTFTDowngradedMs float64 `json:"avg_ttft_downgraded_ms"`
	AvgTPSConfirmed     float64 `json:"avg_tps_confirmed"`
	AvgTPSDowngraded    float64 `json:"avg_tps_downgraded"`
	Verdict             string  `json:"verdict"`
}

type SpeedSampleItem struct {
	LogId            int     `json:"log_id"`
	CreatedAt        int64   `json:"created_at"`
	ChannelId        int     `json:"channel_id"`
	ChannelName      string  `json:"channel_name"`
	ModelName        string  `json:"model_name"`
	Username         string  `json:"username"`
	Group            string  `json:"group"`
	RequestedTier    string  `json:"requested_tier"`
	ForwardedTier    string  `json:"forwarded_tier"`
	UpstreamTier     string  `json:"upstream_tier"`
	BilledTier       string  `json:"billed_tier"`
	Outcome          string  `json:"outcome"`
	FRTMs            float64 `json:"frt_ms"`
	UseTime          int     `json:"use_time"`
	CompletionTokens int     `json:"completion_tokens"`
	TPS              float64 `json:"tps"`
	RequestId        string  `json:"request_id"`
}

type SpeedAnalysisResponse struct {
	StartTimestamp int64 `json:"start_timestamp"`
	EndTimestamp   int64 `json:"end_timestamp"`

	Summary       SpeedAnalysisSummary  `json:"summary"`
	ByChannel     []SpeedChannelTierRow `json:"by_channel"`
	ByModel       []SpeedChannelTierRow `json:"by_model"`
	RecentSamples []SpeedSampleItem     `json:"recent_samples"`
}

func normalizeTierName(tier string) string {
	tier = strings.ToLower(strings.TrimSpace(tier))
	if tier == "fast" {
		return "priority"
	}
	return tier
}

func isAcceleratedTier(tier string) bool {
	return tier == "priority" || tier == "ultrafast"
}

func speedOutcome(requested, forwarded, upstream string) string {
	switch {
	case !isAcceleratedTier(forwarded):
		return "not_forwarded"
	case requested == forwarded && requested == upstream:
		return "confirmed"
	case upstream == "default" || upstream == "flex" || (requested == "ultrafast" && upstream == "priority"):
		return "downgraded"
	default:
		return "unconfirmed"
	}
}

type speedTiming struct {
	firstResponseMs    float64
	firstResponseCount int
	timedTokens        float64
	generationMs       float64
}

func (s *speedTiming) add(firstResponseMs, generationMs float64, output int) {
	if firstResponseMs > 0 {
		s.firstResponseMs += firstResponseMs
		s.firstResponseCount++
	}
	if generationMs > 0 && output > 0 {
		s.timedTokens += float64(output)
		s.generationMs += generationMs
	}
}

func (s speedTiming) averages() (ttft, tps float64) {
	if s.firstResponseCount > 0 {
		ttft = round2(s.firstResponseMs / float64(s.firstResponseCount))
	}
	if s.generationMs > 0 {
		tps = round2(s.timedTokens * 1000 / s.generationMs)
	}
	return ttft, tps
}

type speedBucketAcc struct {
	row        SpeedChannelTierRow
	confirmed  speedTiming
	downgraded speedTiming
}

func (a *speedBucketAcc) add(outcome string, billed bool, firstResponseMs, generationMs float64, output int) {
	a.row.Requested++
	if outcome != "not_forwarded" {
		a.row.Forwarded++
	}
	switch outcome {
	case "confirmed":
		a.row.Confirmed++
		a.confirmed.add(firstResponseMs, generationMs, output)
	case "downgraded":
		a.row.Downgraded++
		a.downgraded.add(firstResponseMs, generationMs, output)
	case "not_forwarded":
		a.row.NotForwarded++
	case "unconfirmed":
		a.row.Unconfirmed++
	}
	if billed {
		a.row.BilledAccelerated++
	}
}

func (a *speedBucketAcc) finalize() SpeedChannelTierRow {
	r := a.row
	if r.Requested > 0 {
		r.EffectiveRatePct = round2((float64(r.Confirmed) / float64(r.Requested)) * 100)
	}
	r.AvgTTFTConfirmedMs, r.AvgTPSConfirmed = a.confirmed.averages()
	r.AvgTTFTDowngradedMs, r.AvgTPSDowngraded = a.downgraded.averages()
	switch {
	case r.Forwarded == 0:
		r.Verdict = "not_forwarded"
	case r.Unconfirmed == r.Forwarded:
		r.Verdict = "unconfirmed"
	case r.EffectiveRatePct >= 80:
		r.Verdict = "verified"
	case r.Confirmed > 0:
		r.Verdict = "partial"
	default:
		r.Verdict = "ineffective"
	}
	return r
}

func BuildSpeedAnalysis(
	logs iter.Seq[model.OperationLogRecord],
	channels []model.OperationChannelMeta,
	startTs, endTs int64,
	tierFilter string,
) *SpeedAnalysisResponse {
	tierFilter = normalizeTierName(tierFilter)
	chMap := make(map[int]model.OperationChannelMeta, len(channels))
	for _, ch := range channels {
		chMap[ch.Id] = ch
	}

	var summary SpeedAnalysisSummary
	var totals speedBucketAcc

	channelBuckets := map[string]*speedBucketAcc{}
	modelBuckets := map[string]*speedBucketAcc{}
	recentSamples := make([]SpeedSampleItem, 0, 50)

	for rec := range logs {
		if rec.Type != model.LogTypeConsume {
			continue
		}
		other := parseOperationOther(rec.Other)
		reqTier := normalizeTierName(other.RequestedServiceTier)
		fwdTier := normalizeTierName(other.ForwardedServiceTier)
		upTier := normalizeTierName(other.UpstreamServiceTier)
		billTier := normalizeTierName(other.BilledServiceTier)

		if !isAcceleratedTier(reqTier) || (tierFilter != "" && tierFilter != "all" && reqTier != tierFilter) {
			continue
		}
		outcome := speedOutcome(reqTier, fwdTier, upTier)
		billed := isAcceleratedTier(billTier)
		duration := other.GenerationDurationMs(rec.UseTime, rec.IsStream)
		totals.add(outcome, billed, other.FirstResponseMs, duration, rec.CompletionTokens)
		if reqTier == "priority" {
			summary.FastRequested++
			if outcome == "confirmed" {
				summary.FastConfirmed++
			}
		} else {
			summary.UltrafastRequested++
			if outcome == "confirmed" {
				summary.UltrafastConfirmed++
			}
		}

		chName := channelNameFromMap(rec.ChannelId, chMap, other.ChannelName)
		chKey := fmt.Sprintf("%d:%s", rec.ChannelId, reqTier)
		chAcc, ok := channelBuckets[chKey]
		if !ok {
			chAcc = &speedBucketAcc{
				row: SpeedChannelTierRow{
					ChannelId:   rec.ChannelId,
					ChannelName: chName,
					Tier:        reqTier,
				},
			}
			channelBuckets[chKey] = chAcc
		}
		chAcc.add(outcome, billed, other.FirstResponseMs, duration, rec.CompletionTokens)

		modelKey := fmt.Sprintf("%d:%s:%s", rec.ChannelId, rec.ModelName, reqTier)
		mAcc, ok := modelBuckets[modelKey]
		if !ok {
			mAcc = &speedBucketAcc{
				row: SpeedChannelTierRow{
					ChannelId:   rec.ChannelId,
					ChannelName: chName,
					ModelName:   rec.ModelName,
					Tier:        reqTier,
				},
			}
			modelBuckets[modelKey] = mAcc
		}
		mAcc.add(outcome, billed, other.FirstResponseMs, duration, rec.CompletionTokens)

		if len(recentSamples) < 50 {
			tps := 0.0
			if duration > 0 && rec.CompletionTokens > 0 {
				tps = float64(rec.CompletionTokens) * 1000 / duration
			}
			recentSamples = append(recentSamples, SpeedSampleItem{
				LogId:            rec.Id,
				CreatedAt:        rec.CreatedAt,
				ChannelId:        rec.ChannelId,
				ChannelName:      chName,
				ModelName:        rec.ModelName,
				Username:         rec.Username,
				Group:            rec.Group,
				RequestedTier:    reqTier,
				ForwardedTier:    fwdTier,
				UpstreamTier:     upTier,
				BilledTier:       billTier,
				Outcome:          outcome,
				FRTMs:            round2(other.FirstResponseMs),
				UseTime:          rec.UseTime,
				CompletionTokens: rec.CompletionTokens,
				TPS:              round2(tps),
				RequestId:        rec.RequestId,
			})
		}
	}

	if summary.FastRequested > 0 {
		summary.FastEffectiveRatePct = round2((float64(summary.FastConfirmed) / float64(summary.FastRequested)) * 100)
	}
	if summary.UltrafastRequested > 0 {
		summary.UltrafastEffectivePct = round2((float64(summary.UltrafastConfirmed) / float64(summary.UltrafastRequested)) * 100)
	}
	total := totals.finalize()
	summary.TotalSpeedRequests = total.Requested
	summary.DowngradedCount = total.Downgraded
	summary.NotForwardedCount = total.NotForwarded
	summary.UnconfirmedCount = total.Unconfirmed
	summary.BilledAcceleratedCount = total.BilledAccelerated
	summary.AvgTTFTConfirmedMs, summary.AvgTPSConfirmed = total.AvgTTFTConfirmedMs, total.AvgTPSConfirmed
	summary.AvgTTFTDowngradedMs, summary.AvgTPSDowngraded = total.AvgTTFTDowngradedMs, total.AvgTPSDowngraded

	byChannel := make([]SpeedChannelTierRow, 0, len(channelBuckets))
	for _, acc := range channelBuckets {
		byChannel = append(byChannel, acc.finalize())
	}
	sort.Slice(byChannel, func(i, j int) bool {
		if byChannel[i].Requested != byChannel[j].Requested {
			return byChannel[i].Requested > byChannel[j].Requested
		}
		return byChannel[i].ChannelId < byChannel[j].ChannelId
	})

	byModel := make([]SpeedChannelTierRow, 0, len(modelBuckets))
	for _, acc := range modelBuckets {
		byModel = append(byModel, acc.finalize())
	}
	sort.Slice(byModel, func(i, j int) bool {
		if byModel[i].Requested != byModel[j].Requested {
			return byModel[i].Requested > byModel[j].Requested
		}
		return byModel[i].ChannelId < byModel[j].ChannelId
	})

	return &SpeedAnalysisResponse{
		StartTimestamp: startTs,
		EndTimestamp:   endTs,
		Summary:        summary,
		ByChannel:      byChannel,
		ByModel:        byModel,
		RecentSamples:  recentSamples,
	}
}
