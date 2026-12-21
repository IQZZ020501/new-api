package service

import (
	"slices"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBuildOperationsAnalyticsRevenueCostAndMargin(t *testing.T) {
	now := time.Now().Unix()
	cfg := &model.OperationsCostConfig{
		SiteRMBPerUSD:  0.25,
		CurrencySymbol: "¥",
		InternalGroups: []string{"oai-自用"},
		ChannelCosts: map[int]model.ChannelCostRule{
			37: {
				UpstreamRMBPerUSD:  0.40,
				UpstreamMultiplier: 0.10,
				BillingBasis:       model.BillingBasisBaseUSD,
				Note:               "kuaipao promo",
			},
			28: {
				UpstreamRMBPerUSD:  1.00,
				UpstreamMultiplier: 0.80,
				BillingBasis:       model.BillingBasisBaseUSD,
				Note:               "loss channel",
			},
		},
	}
	channels := []model.OperationChannelMeta{
		{Id: 37, Name: "kuaipao", Status: 1, Group: "GPT-6.3-Astra-特惠,oai-自用"},
		{Id: 28, Name: "shenwen", Status: 1, Group: "OpenAI"},
		{Id: 35, Name: "mofang", Status: 1, Group: "OpenAI"},
	}

	logs := []model.OperationLogRecord{
		// 1) kuaipao external promo: base $8.00 * 0.30 = $2.40 billed => revenue 0.60 RMB, cost 8*0.1*0.4 = 0.32 RMB, profit 0.28 RMB (46.67%)
		{
			Id:               1,
			UserId:           10,
			CreatedAt:        now - 1800,
			Type:             model.LogTypeConsume,
			ModelName:        "gpt-6.3-astra",
			Quota:            1200000, // $2.40
			PromptTokens:     1000000,
			CompletionTokens: 10000,
			ChannelId:        37,
			Group:            "GPT-6.3-Astra-特惠",
			Other:            `{"group_ratio":0.3,"cache_tokens":250000}`,
		},
		// 2) kuaipao internal self-use: base $2.00 * 1.0 = $2.00 billed => revenue 0, internal cost 2*0.1*0.4 = 0.08 RMB
		{
			Id:               2,
			UserId:           1,
			CreatedAt:        now - 1200,
			Type:             model.LogTypeConsume,
			ModelName:        "gpt-6.3-astra",
			Quota:            1000000, // $2.00
			PromptTokens:     200000,
			CompletionTokens: 5000,
			ChannelId:        37,
			Group:            "oai-自用",
			Other:            `{"group_ratio":1.0}`,
		},
		// 3) shenwen external loss: base $1.00 * 1.3 = $1.30 billed => revenue 0.325 RMB, cost 1.0*0.8*1.0 = 0.80 RMB => loss -0.475 RMB
		{
			Id:               3,
			UserId:           11,
			CreatedAt:        now - 600,
			Type:             model.LogTypeConsume,
			ModelName:        "gpt-5.4",
			Quota:            650000, // $1.30
			PromptTokens:     50000,
			CompletionTokens: 2000,
			ChannelId:        28,
			Group:            "OpenAI",
			Other:            `{"group_ratio":1.3}`,
		},
		// 4) mofang unconfigured channel: $1.00 billed => revenue 0.25 RMB, cost unconfigured
		{
			Id:               4,
			UserId:           12,
			CreatedAt:        now - 300,
			Type:             model.LogTypeConsume,
			ModelName:        "codex-auto-review",
			Quota:            500000, // $1.00
			PromptTokens:     30000,
			CompletionTokens: 1000,
			ChannelId:        35,
			Group:            "OpenAI",
			Other:            `{"group_ratio":1.3}`,
		},
		// 5) shenwen 502 error
		{
			Id:        5,
			UserId:    11,
			CreatedAt: now - 100,
			Type:      model.LogTypeError,
			ModelName: "codex-auto-review",
			ChannelId: 28,
			Group:     "OpenAI",
			Other:     `{"status_code":502,"error_type":"upstream_error"}`,
		},
	}

	overview, report := BuildOperationsAnalytics(slices.Values(logs), channels, []*model.OperationsCostConfig{cfg}, now-3600, now)
	require.NotNil(t, overview)
	require.NotNil(t, report)

	// External revenue = 0.60 + 0.325 + 0.25 = 1.175 RMB
	assert.InDelta(t, 1.175, overview.Summary.RevenueRMB, 0.0001)
	// One channel has unknown cost. Do not publish a partial total as profit.
	assert.Nil(t, overview.Summary.CostRMB)
	assert.Nil(t, overview.Summary.GrossProfitRMB)
	assert.Nil(t, overview.Summary.NetProfitRMB)
	// Internal cost = 0.08 RMB
	require.NotNil(t, overview.Summary.InternalCostRMB)
	assert.InDelta(t, 0.08, *overview.Summary.InternalCostRMB, 0.0001)
	// Cost coverage = (2.40 + 1.30) / (2.40 + 1.30 + 1.00) = 3.70 / 4.70 = 78.72%
	assert.InDelta(t, 78.72, overview.Summary.CostCoveragePct, 0.02)
	assert.Equal(t, 2, overview.Summary.ConfiguredChannelCount)
	assert.Equal(t, 1, overview.Summary.UnconfiguredChannelCount)
	assert.Equal(t, 4, overview.Summary.TotalRequests)
	assert.Equal(t, 1, overview.Summary.ErrorRequests)
	assert.Equal(t, 4, overview.Summary.ActiveUsers)
	assert.Equal(t, "hour", overview.Granularity)

	chByID := map[int]ChannelProfitRow{}
	for _, row := range report.Channels {
		chByID[row.ChannelId] = row
	}
	assert.Equal(t, "profit", chByID[37].ProfitStatus)
	require.NotNil(t, chByID[37].GrossMarginPct)
	assert.InDelta(t, 46.67, *chByID[37].GrossMarginPct, 0.02)
	assert.Equal(t, "loss", chByID[28].ProfitStatus)
	require.NotNil(t, chByID[28].GrossProfitRMB)
	assert.InDelta(t, -0.475, *chByID[28].GrossProfitRMB, 0.0001)
	assert.Equal(t, "unconfigured", chByID[35].ProfitStatus)
}

func TestBuildAnomalyReconciliationClassifiesLeaksAndErrors(t *testing.T) {
	now := time.Now().Unix()
	channels := []model.OperationChannelMeta{
		{Id: 31, Name: "Pite"},
		{Id: 28, Name: "神稳"},
	}
	logs := []model.OperationLogRecord{
		// Normal request -> ignored
		{
			Id:           1,
			CreatedAt:    now - 500,
			Type:         model.LogTypeConsume,
			ChannelId:    31,
			ModelName:    "gpt-6.3-astra",
			Quota:        100000,
			PromptTokens: 1000,
		},
		// Subscription zero wallet quota -> NOT a zero-quota anomaly
		{
			Id:           2,
			CreatedAt:    now - 450,
			Type:         model.LogTypeConsume,
			ChannelId:    31,
			ModelName:    "gpt-6.3-astra",
			Quota:        0,
			PromptTokens: 1000,
			Other:        `{"billing_source":"subscription"}`,
		},
		// Zero-quota stream disconnect with missing usage
		{
			Id:           3,
			CreatedAt:    now - 400,
			Type:         model.LogTypeConsume,
			ChannelId:    31,
			ModelName:    "gpt-6.3-astra",
			Quota:        0,
			PromptTokens: 12000,
			IsStream:     true,
			RequestId:    "req-leak-1",
			Other:        `{"stream_status":{"status":"error","end_reason":"client_gone","disconnect_usage":"missing"}}`,
		},
		// Upstream 502 error
		{
			Id:        4,
			CreatedAt: now - 300,
			Type:      model.LogTypeError,
			ChannelId: 28,
			ModelName: "codex-auto-review",
			Content:   "Upstream service temporarily unavailable",
			Other:     `{"status_code":502,"request_body_size":245760}`,
		},
		// Local estimated billing
		{
			Id:           5,
			CreatedAt:    now - 200,
			Type:         model.LogTypeConsume,
			ChannelId:    31,
			ModelName:    "gpt-5.4",
			Quota:        50000,
			PromptTokens: 2000,
			Other:        `{"admin_info":{"local_count_tokens":true,"usage_billing_path":"billing-usage-openai-estimated"}}`,
		},
	}

	res := BuildAnomalyReconciliation(slices.Values(logs), channels, now-3600, now, "all", 1, 20)
	require.NotNil(t, res)
	assert.Equal(t, 3, res.Summary.TotalAnomalies)
	assert.Equal(t, 1, res.Summary.ZeroQuotaCount)
	assert.Equal(t, int64(12000), res.Summary.ZeroQuotaTokens)
	assert.Equal(t, 1, res.Summary.StreamMissingCount)
	assert.Equal(t, 1, res.Summary.UpstreamErrorCount)
	assert.Equal(t, 1, res.Summary.LocalEstimatedCount)
	assert.Len(t, res.Items, 3)

	filtered := BuildAnomalyReconciliation(slices.Values(logs), channels, now-3600, now, AnomalyUpstreamError, 1, 20)
	require.Len(t, filtered.Items, 1)
	assert.Equal(t, 502, filtered.Items[0].StatusCode)
	assert.Equal(t, int64(245760), filtered.Items[0].RequestBodySize)
}

func TestBuildSpeedAnalysisEffectiveRatesAndVerdicts(t *testing.T) {
	now := time.Now().Unix()
	channels := []model.OperationChannelMeta{
		{Id: 30, Name: "krill"},
		{Id: 31, Name: "Pite"},
	}
	logs := []model.OperationLogRecord{
		// krill priority confirmed
		{
			Id:               1,
			CreatedAt:        now - 300,
			Type:             model.LogTypeConsume,
			ChannelId:        30,
			ModelName:        "gpt-6.3-astra",
			CompletionTokens: 300,
			UseTime:          3,
			Other:            `{"requested_service_tier":"priority","forwarded_service_tier":"priority","upstream_service_tier":"fast","billed_service_tier":"fast","frt":420,"generation_ms":1500}`,
		},
		// krill ultrafast downgraded to default
		{
			Id:               2,
			CreatedAt:        now - 200,
			Type:             model.LogTypeConsume,
			ChannelId:        30,
			ModelName:        "gpt-6.1-sol",
			CompletionTokens: 120,
			UseTime:          4,
			Other:            `{"requested_service_tier":"ultrafast","forwarded_service_tier":"ultrafast","upstream_service_tier":"default","frt":1100}`,
		},
		// Pite priority not forwarded
		{
			Id:               3,
			CreatedAt:        now - 100,
			Type:             model.LogTypeConsume,
			ChannelId:        31,
			ModelName:        "gpt-6.3-astra",
			CompletionTokens: 100,
			UseTime:          5,
			Other:            `{"requested_service_tier":"priority","frt":1500}`,
		},
	}

	res := BuildSpeedAnalysis(slices.Values(logs), channels, now-3600, now, "all")
	require.NotNil(t, res)
	assert.Equal(t, 3, res.Summary.TotalSpeedRequests)
	assert.Equal(t, 2, res.Summary.FastRequested)
	assert.Equal(t, 1, res.Summary.FastConfirmed)
	assert.InDelta(t, 50.0, res.Summary.FastEffectiveRatePct, 0.01)
	assert.Equal(t, 1, res.Summary.UltrafastRequested)
	assert.Equal(t, 0, res.Summary.UltrafastConfirmed)
	assert.Equal(t, 1, res.Summary.NotForwardedCount)
	assert.Equal(t, 1, res.Summary.BilledAcceleratedCount)
	assert.InDelta(t, 420.0, res.Summary.AvgTTFTConfirmedMs, 0.01)
	assert.InDelta(t, 200.0, res.Summary.AvgTPSConfirmed, 0.01)

	verdicts := map[string]string{}
	for _, row := range res.ByChannel {
		verdicts[row.ChannelName+":"+row.Tier] = row.Verdict
	}
	assert.Equal(t, "verified", verdicts["krill:priority"])
	assert.Equal(t, "ineffective", verdicts["krill:ultrafast"])
	assert.Equal(t, "not_forwarded", verdicts["Pite:priority"])
}

func TestAnomalyAuditExcludesFreeUsageAndUnrelatedStreamErrors(t *testing.T) {
	logs := []model.OperationLogRecord{
		{Id: 1, Type: model.LogTypeConsume, PromptTokens: 10, Other: `{"group_ratio":0,"billing_mode":"tiered_expr"}`},
		{Id: 2, Type: model.LogTypeConsume, PromptTokens: 10, Other: `{"model_price":-1,"model_ratio":0}`},
		{Id: 3, Type: model.LogTypeConsume, PromptTokens: 10, Other: `{"model_price":0}`},
		{Id: 4, Type: model.LogTypeConsume, IsStream: true, Quota: 5, Other: `{"stream_status":{"status":"error","end_reason":"timeout"}}`},
		{Id: 5, Type: model.LogTypeConsume, PromptTokens: 10, Other: `{"model_price":0.02,"model_ratio":0}`},
		{Id: 6, Type: model.LogTypeConsume, PromptTokens: 10, Other: `{"billing_mode":"tiered_expr","model_price":0,"model_ratio":0}`},
		{Id: 7, Type: model.LogTypeConsume, IsStream: true, Other: `{"stream_status":{"status":"error","end_reason":"client_gone","disconnect_usage":"missing"}}`},
	}
	res := BuildAnomalyReconciliation(slices.Values(logs), nil, 0, 1, AnomalyZeroQuota, 2, 1)
	assert.Equal(t, 3, res.Summary.TotalAnomalies)
	assert.Equal(t, 1, res.Summary.StreamMissingCount)
	assert.Equal(t, 2, res.Total)
	require.Len(t, res.Items, 1)
	assert.Equal(t, 6, res.Items[0].LogId)
}

func TestSpeedAnalysisCountsOnlyClientRequestsAtConfirmedTier(t *testing.T) {
	logs := []model.OperationLogRecord{
		{Type: model.LogTypeConsume, Other: `{"forwarded_service_tier":"priority","upstream_service_tier":"priority"}`},
		{Type: model.LogTypeConsume, Other: `{"requested_service_tier":"ultrafast","forwarded_service_tier":"ultrafast","upstream_service_tier":"priority","billed_service_tier":"fast"}`},
		{Type: model.LogTypeConsume, Other: `{"requested_service_tier":"priority","upstream_service_tier":"priority"}`},
		{Type: model.LogTypeConsume, Other: `{"requested_service_tier":"fast","forwarded_service_tier":"priority"}`},
		{Type: model.LogTypeConsume, CompletionTokens: 50, Other: `{"requested_service_tier":"fast","forwarded_service_tier":"fast","upstream_service_tier":"fast","billed_service_tier":"fast","generation_ms":500}`},
	}
	res := BuildSpeedAnalysis(slices.Values(logs), nil, 0, 1, "all")
	assert.Equal(t, 4, res.Summary.TotalSpeedRequests)
	assert.Equal(t, 1, res.Summary.FastConfirmed)
	assert.Equal(t, 0, res.Summary.UltrafastConfirmed)
	assert.Equal(t, 1, res.Summary.DowngradedCount)
	assert.Equal(t, 1, res.Summary.UnconfirmedCount)
	assert.Equal(t, 1, res.Summary.NotForwardedCount)
	assert.Equal(t, 2, res.Summary.BilledAcceleratedCount)
	assert.Equal(t, 100.0, res.Summary.AvgTPSConfirmed)
	require.Len(t, res.RecentSamples, 4)
	assert.Equal(t, "downgraded", res.RecentSamples[0].Outcome)
	assert.Equal(t, "not_forwarded", res.RecentSamples[1].Outcome)
	assert.Equal(t, "unconfirmed", res.RecentSamples[2].Outcome)
	assert.Equal(t, "confirmed", res.RecentSamples[3].Outcome)

	filtered := BuildSpeedAnalysis(slices.Values(logs), nil, 0, 1, "fast")
	require.Len(t, filtered.ByChannel, 1)
	assert.Equal(t, 3, filtered.ByChannel[0].Requested)
	assert.Equal(t, 1, filtered.ByChannel[0].Unconfirmed)
	assert.Equal(t, 0, filtered.ByChannel[0].Downgraded)
	assert.Equal(t, 1, filtered.ByChannel[0].NotForwarded)
}

func TestSpeedAnalysisUsesTotalGenerationDurationForTPS(t *testing.T) {
	logs := []model.OperationLogRecord{
		{Type: model.LogTypeConsume, CompletionTokens: 40, Other: `{"requested_service_tier":"fast","forwarded_service_tier":"fast","upstream_service_tier":"fast","generation_ms":500}`},
		{Type: model.LogTypeConsume, IsStream: true, CompletionTokens: 60, UseTime: 2, Other: `{"requested_service_tier":"fast","forwarded_service_tier":"fast","upstream_service_tier":"fast","frt":500}`},
	}
	res := BuildSpeedAnalysis(slices.Values(logs), nil, 0, 1, "all")
	require.Len(t, res.RecentSamples, 2)
	assert.Equal(t, 80.0, res.RecentSamples[0].TPS)
	assert.Equal(t, 40.0, res.RecentSamples[1].TPS)
	assert.Equal(t, 50.0, res.Summary.AvgTPSConfirmed)
	require.Len(t, res.ByModel, 1)
	assert.Equal(t, 50.0, res.ByModel[0].AvgTPSConfirmed)
}
