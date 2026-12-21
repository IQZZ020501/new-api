package model

import (
	"context"
	"slices"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestOperationsCostsPreserveLegacyRatesAndRejectStaleEdits(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Option{}, &OperationsCostVersion{}))
	t.Cleanup(func() {
		DB.Where(Option{Key: OperationsCostConfigOptionKey}).Delete(&Option{})
		DB.Where("revision > 0").Delete(&OperationsCostVersion{})
	})
	legacy := Option{Key: OperationsCostConfigOptionKey, Value: `{"site_rmb_per_usd":0.25,"channel_costs":{"7":{"upstream_rmb_per_usd":0.5,"upstream_multiplier":0.2}}}`}
	require.NoError(t, DB.Create(&legacy).Error)
	cfg, err := GetOperationsCostConfig()
	require.NoError(t, err)
	assert.Equal(t, 0.5, cfg.ChannelCosts[7].UpstreamRMBPerUSD)
	cfg.SiteRMBPerUSD = 0.3
	saved, err := SaveOperationsCostConfig(cfg, false)
	require.NoError(t, err)
	require.Greater(t, saved.Revision, cfg.Revision)
	cfg.ChannelCosts = map[int]ChannelCostRule{}
	_, err = SaveOperationsCostConfig(cfg, false)
	require.ErrorIs(t, err, ErrOperationsConfigConflict)
	history, err := GetOperationsCostHistory()
	require.NoError(t, err)
	require.Len(t, history, 2)
	assert.Equal(t, 0.25, history[0].SiteRMBPerUSD)
	assert.Equal(t, 0.3, history[1].SiteRMBPerUSD)
	assert.Equal(t, 0.5, history[1].ChannelCosts[7].UpstreamRMBPerUSD)
	assert.Greater(t, history[1].EffectiveFrom, history[0].EffectiveFrom)
}

func TestStreamOperationLogsFiltersTestsAndKeepsRefunds(t *testing.T) {
	truncateTables(t)
	require.NoError(t, LOG_DB.Create(&[]Log{
		{Type: LogTypeConsume, CreatedAt: 100, Group: "paid", ChannelId: 5, TokenName: "regular", Quota: 100},
		{Type: LogTypeConsume, CreatedAt: 100, Group: "paid", ChannelId: 5, TokenName: ChannelTestLogLabel},
		{Type: LogTypeRefund, CreatedAt: 101, Group: "paid", ChannelId: 5, Quota: 80},
		{Type: LogTypeError, CreatedAt: 101, Group: "paid", ChannelId: 5},
		{Type: LogTypeConsume, CreatedAt: 101, Group: "other", ChannelId: 5},
	}).Error)
	q := OperationLogQuery{IncludeDetails: true, Group: "paid", ChannelId: 5, Types: []int{LogTypeConsume, LogTypeRefund}, StartTimestamp: 100, EndTimestamp: 101}
	rows, err := GetOperationLogs(context.Background(), q)
	require.NoError(t, err)
	defer rows.Close()
	logs := slices.Collect(rows.All)
	require.NoError(t, rows.Err())
	require.Len(t, logs, 2)
	assert.Equal(t, LogTypeRefund, logs[0].Type)
	assert.Equal(t, 100, logs[1].Quota)
}

func TestInitialCostSetupFillsOnlyPreviouslyUnknownRates(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Option{}, &OperationsCostVersion{}))
	t.Cleanup(func() { DB.Where("revision > 0").Delete(&OperationsCostVersion{}) })
	cfg := DefaultOperationsCostConfig()
	rule := ChannelCostRule{UpstreamRMBPerUSD: 1, UpstreamMultiplier: 0.25, BillingBasis: BillingBasisBaseUSD}
	cfg.ChannelCosts[1] = rule
	cfg, err := SaveOperationsCostConfig(cfg, true)
	require.NoError(t, err)
	cfg.SiteRMBPerUSD = 0.5
	cfg.InternalGroups = []string{"ai"}
	cfg, err = SaveOperationsCostConfig(cfg, false)
	require.NoError(t, err)
	cfg.ChannelCosts[2] = rule
	delete(cfg.ChannelCosts, 1)
	cfg, err = SaveOperationsCostConfig(cfg, true)
	require.NoError(t, err)
	rule.UpstreamMultiplier = 0.4
	cfg.ChannelCosts[1] = rule
	cfg.ChannelCosts[2] = rule
	cfg, err = SaveOperationsCostConfig(cfg, true)
	require.NoError(t, err)
	cfg.SiteRMBPerUSD = 0.8
	_, err = SaveOperationsCostConfig(cfg, false)
	require.NoError(t, err)
	history, err := GetOperationsCostHistory()
	require.NoError(t, err)
	require.Len(t, history, 5)
	assert.Equal(t, 0.5, history[0].SiteRMBPerUSD)
	assert.Equal(t, []string{"ai"}, history[0].InternalGroups)
	assert.Equal(t, 0.25, history[0].ChannelCosts[1].UpstreamMultiplier)
	assert.Equal(t, 0.25, history[0].ChannelCosts[2].UpstreamMultiplier)
	assert.NotContains(t, history[2].ChannelCosts, 1)
	assert.Equal(t, 0.4, history[4].ChannelCosts[2].UpstreamMultiplier)
	assert.Equal(t, 0.8, history[4].SiteRMBPerUSD)
}

func TestSaveOperationsCostConfigApplyToHistoryUpdatesPriorRevisions(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Option{}, &OperationsCostVersion{}))
	t.Cleanup(func() { DB.Where("revision > 0").Delete(&OperationsCostVersion{}) })

	cfg := DefaultOperationsCostConfig()
	cfg.SiteRMBPerUSD = 0.25
	cfg.InternalGroups = []string{"oai-自用"}
	cfg.ChannelCosts[30] = ChannelCostRule{UpstreamRMBPerUSD: 0.1267, UpstreamMultiplier: 0.90, BillingBasis: BillingBasisBaseUSD}
	saved, err := SaveOperationsCostConfig(cfg, false)
	require.NoError(t, err)

	// Clear internal_groups retroactively across prior revisions.
	saved.InternalGroups = []string{}
	saved, err = SaveOperationsCostConfigWithOptions(saved, false, true)
	require.NoError(t, err)

	history, err := GetOperationsCostHistory()
	require.NoError(t, err)
	require.Len(t, history, 2)
	assert.Empty(t, history[0].InternalGroups)
	assert.Empty(t, history[1].InternalGroups)

	// Update channel rule retroactively across prior revisions.
	saved.ChannelCosts[30] = ChannelCostRule{UpstreamRMBPerUSD: 0.20, UpstreamMultiplier: 0.90, BillingBasis: BillingBasisBaseUSD}
	_, err = SaveOperationsCostConfigWithOptions(saved, true, true)
	require.NoError(t, err)

	history, err = GetOperationsCostHistory()
	require.NoError(t, err)
	require.Len(t, history, 3)
	assert.Equal(t, 0.20, history[0].ChannelCosts[30].UpstreamRMBPerUSD)
	assert.Equal(t, 0.20, history[2].ChannelCosts[30].UpstreamRMBPerUSD)
}
