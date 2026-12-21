package service

import (
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestOperationsRefundsAndTopUpsDoNotInflateSalesOrRequests(t *testing.T) {
	cfg := model.DefaultOperationsCostConfig()
	cfg.ChannelCosts[7] = model.ChannelCostRule{UpstreamRMBPerUSD: 1, UpstreamMultiplier: 0.1}
	logs := []model.OperationLogRecord{
		{ChannelId: 7, Type: model.LogTypeConsume, Quota: 5000000, CreatedAt: 10},
		{ChannelId: 7, Type: model.LogTypeRefund, Quota: 5000000, CreatedAt: 11},
		{ChannelId: 7, Type: model.LogTypeConsume, Quota: 500000, CreatedAt: 12},
		{ChannelId: 7, Type: model.LogTypeConsume, Quota: 500000, CreatedAt: 13, Other: `{"task_id":"job","pre_consumed_quota":500000,"actual_quota":1000000}`},
	}
	o, report := BuildOperationsAnalytics(slices.Values(logs), nil, []*model.OperationsCostConfig{cfg}, 1, 20)
	require.Len(t, report.Channels, 1)
	assert.Equal(t, 2, o.Summary.TotalRequests)
	assert.Equal(t, 2, report.Channels[0].Requests)
	assert.InDelta(t, .50, o.Summary.RevenueRMB, .00001)
	assert.InDelta(t, .50, report.Channels[0].RevenueRMB, .00001)
	require.NotNil(t, o.Summary.CostRMB)
	assert.InDelta(t, .20, *o.Summary.CostRMB, .00001)
}

func TestOperationsClampedAdjustmentAppearsInBothReports(t *testing.T) {
	logs := []model.OperationLogRecord{{
		Type: model.LogTypeConsume, CreatedAt: 11, ChannelId: 7, Quota: 500000,
		Other: `{"pre_consumed_quota":500000,"admin_info":{"quota_saturation":{"reason":"overflow"}}}`,
	}}
	overview, _ := BuildOperationsAnalytics(slices.Values(logs), nil, nil, 1, 20)
	audit := BuildAnomalyReconciliation(slices.Values(logs), nil, 1, 20, "", 1, 20)
	assert.Zero(t, overview.Summary.TotalRequests)
	assert.Equal(t, 1, audit.Summary.QuotaClampedCount)
	assert.Equal(t, audit.Summary.TotalAnomalies, overview.Summary.AnomalyCount)
}

func TestOperationsMissingCostsAndClaudeCache(t *testing.T) {
	logs := []model.OperationLogRecord{
		{Type: model.LogTypeConsume, ChannelId: 1, Quota: 500000, PromptTokens: 100, Other: `{"usage_semantic":"anthropic","cache_tokens":900}`},
		{Type: model.LogTypeConsume, ChannelId: 1, Quota: 500000, PromptTokens: 100, Other: `{"cache_tokens":0,"admin_info":{"usage_billing_path":"local"}}`},
	}
	o, _ := BuildOperationsAnalytics(slices.Values(logs), nil, nil, 1, 20)
	assert.Nil(t, o.Summary.GrossProfitRMB)
	assert.Nil(t, o.Summary.GrossMarginPct)
	assert.Nil(t, o.Summary.NetProfitRMB)
	assert.Nil(t, o.Series[0].GrossProfitRMB)
	assert.Nil(t, o.Groups[0].GrossProfitRMB)
	require.NotNil(t, o.Summary.CacheHitRatePct)
	assert.Equal(t, 90., *o.Summary.CacheHitRatePct)
}

func TestOperationsAdjustmentsKeepOriginalPriceAfterRateAndGroupChange(t *testing.T) {
	before := model.DefaultOperationsCostConfig()
	before.ChannelCosts[7] = model.ChannelCostRule{UpstreamRMBPerUSD: 1, UpstreamMultiplier: 0.10}
	after := model.DefaultOperationsCostConfig()
	after.EffectiveFrom = 20
	after.SiteRMBPerUSD = 0.40
	after.InternalGroups = []string{"promo"}
	after.ChannelCosts[7] = model.ChannelCostRule{UpstreamRMBPerUSD: 1, UpstreamMultiplier: 0.30}
	task := makeTask(1, 7, 500000, 0, BillingSourceWallet, 0)
	task.SubmitTime = 10
	refund, err := common.Marshal(taskBillingOther(task))
	require.NoError(t, err)
	logs := []model.OperationLogRecord{
		{Type: model.LogTypeConsume, ChannelId: 7, Group: "promo", Quota: 1000000, CreatedAt: 10},
		{Type: model.LogTypeRefund, ChannelId: 7, Group: "promo", Quota: 500000, CreatedAt: 25, Other: string(refund)},
		{Type: model.LogTypeConsume, ChannelId: 7, Group: "promo", Quota: 500000, CreatedAt: 20},
		{Type: model.LogTypeConsume, ChannelId: 7, Group: "paid", Quota: 500000, CreatedAt: 26},
	}
	o, report := BuildOperationsAnalytics(slices.Values(logs), nil, []*model.OperationsCostConfig{before, after}, 1, 30)
	require.Len(t, report.Channels, 1)
	assert.Equal(t, 3, o.Summary.TotalRequests)
	assert.Equal(t, 0.65, o.Summary.RevenueRMB)
	require.NotNil(t, o.Summary.CostRMB)
	assert.Equal(t, 0.40, *o.Summary.CostRMB)
	require.NotNil(t, o.Summary.InternalCostRMB)
	assert.Equal(t, 0.30, *o.Summary.InternalCostRMB)
	require.NotNil(t, o.Summary.NetProfitRMB)
	assert.Equal(t, -0.05, *o.Summary.NetProfitRMB)
	require.NotNil(t, report.Channels[0].GrossProfitRMB)
	assert.Equal(t, 0.25, *report.Channels[0].GrossProfitRMB)
}

func TestOperationsMatchesSelfUseGroupExactly(t *testing.T) {
	cfg := model.DefaultOperationsCostConfig()
	cfg.InternalGroups = []string{"ai"}
	logs := []model.OperationLogRecord{
		{Type: model.LogTypeConsume, Group: "ai", Quota: 500000},
		{Type: model.LogTypeConsume, Group: "AI", Quota: 1000000},
	}
	report, _ := BuildOperationsAnalytics(slices.Values(logs), nil, []*model.OperationsCostConfig{cfg}, 1, 100)
	assert.Equal(t, 0.50, report.Summary.RevenueRMB)
	assert.Equal(t, 1., report.Summary.InternalBilledUSD)
}

func TestMidjourneyRefundReversesOriginalGroupAndRate(t *testing.T) {
	truncate(t)
	seedUser(t, 1, 1000)
	require.NoError(t, model.DB.AutoMigrate(&model.Midjourney{}))
	task := &model.Midjourney{UserId: 1, ChannelId: 5, MjId: "mj-refund", Action: "IMAGINE", Quota: 500000, BillingGroup: "internal", BillingGroupRatio: 0.5, BillingSubmittedAt: 10}
	require.NoError(t, task.Insert())
	t.Cleanup(func() { model.DB.Delete(task) })
	persisted := model.GetMjByuId(task.Id)
	require.NotNil(t, persisted)
	RecordMidjourneyRefund(persisted)
	log := getLastLog(t)
	require.NotNil(t, log)
	require.Equal(t, model.LogTypeRefund, log.Type)
	assert.Equal(t, "internal", log.Group)
	assert.Equal(t, 500000, log.Quota)
	parsed := parseOperationOther(log.Other)
	require.NotNil(t, parsed.GroupRatio)
	assert.Equal(t, 0.5, *parsed.GroupRatio)
	require.NotNil(t, parsed.AdminInfo)
	assert.Equal(t, int64(10), parsed.AdminInfo.TaskSubmittedAt)
}

func TestOperationsCountsRootUserCallsAsInternalCostOnly(t *testing.T) {
	cfg := model.DefaultOperationsCostConfig()
	cfg.SiteRMBPerUSD = 0.25
	cfg.ChannelCosts[30] = model.ChannelCostRule{UpstreamRMBPerUSD: 0.10, UpstreamMultiplier: 1.0, BillingBasis: model.BillingBasisBaseUSD}
	logs := []model.OperationLogRecord{
		// Root user (ID 1): $10 billed => 0 external revenue, ¥1.00 internal cost
		{UserId: 1, ChannelId: 30, Group: "oai-自用", Type: model.LogTypeConsume, Quota: 5000000, CreatedAt: 10},
		// Regular customer (ID 42) in same group: $4 billed => ¥1.00 external revenue, ¥0.40 external cost, +¥0.60 gross profit
		{UserId: 42, ChannelId: 30, Group: "oai-自用", Type: model.LogTypeConsume, Quota: 2000000, CreatedAt: 11},
	}
	rootIDs := map[int]struct{}{1: {}}
	o, report := BuildOperationsAnalyticsWithRootUsers(slices.Values(logs), nil, []*model.OperationsCostConfig{cfg}, rootIDs, 1, 20)
	require.Len(t, report.Channels, 1)
	assert.InDelta(t, 1.00, o.Summary.RevenueRMB, 0.0001)
	require.NotNil(t, o.Summary.CostRMB)
	assert.InDelta(t, 0.40, *o.Summary.CostRMB, 0.0001)
	require.NotNil(t, o.Summary.GrossProfitRMB)
	assert.InDelta(t, 0.60, *o.Summary.GrossProfitRMB, 0.0001)
	require.NotNil(t, o.Summary.InternalCostRMB)
	assert.InDelta(t, 1.00, *o.Summary.InternalCostRMB, 0.0001)
	assert.InDelta(t, 10.0, o.Summary.InternalBilledUSD, 0.0001)
	assert.Equal(t, "profit", report.Channels[0].ProfitStatus)
}
