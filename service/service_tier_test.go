package service

import (
	"encoding/base64"
	"math"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestServiceTierActualSettlement(t *testing.T) {
	for _, tc := range []struct {
		name, model, requested, sent, reported, wantTier string
		quota                                            int
	}{
		{"Fast alias", "gpt-6.2-sol", "priority", "priority", "fast", "fast", 2400},
		{"older response alias", "gpt-5.6-terra", "fast", "fast", "priority", "fast", 2400},
		{"confirmed", "gpt-6.2-sol", "ultrafast", "ultrafast", "ultrafast", "ultrafast", 3600},
		{"downgrade", "gpt-6.2-sol", "ultrafast", "ultrafast", "priority", "fast", 2400},
		{"standard", "gpt-6.2-sol", "fast", "priority", "default", "default", 1200},
		{"not returned", "gpt-6.2-sol", "ultrafast", "ultrafast", "", "default", 1200},
		{"filtered", "gpt-6.2-sol", "ultrafast", "", "ultrafast", "default", 1200},
		{"channel-only override", "gpt-6.2-sol", "", "fast", "fast", "default", 1200},
		{"unexpected upgrade", "gpt-6.2-sol", "priority", "priority", "ultrafast", "default", 1200},
		{"unsupported", "gpt-6.3-astra", "ultrafast", "ultrafast", "ultrafast", "default", 1200},
		{"luna", "gpt-6-luna", "priority", "priority", "fast", "fast", 120},
		{"older luna", "gpt-5.6-luna", "priority", "priority", "fast", "fast", 240},
		{"short only", "gpt-5.5", "priority", "priority", "fast", "fast", 7500},
		{"unpriced", "unknown-model", "fast", "priority", "fast", "default", 1200},
		{"before promotion end", "gpt-6.2-astra", "ultrafast", "ultrafast", "ultrafast", "ultrafast", 14400},
		{"not promotional", "gpt-6.1-sol", "ultrafast", "ultrafast", "ultrafast", "ultrafast", 7200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			info := makeRelayInfo(flatExpr, 1.2, 1000, 0)
			info.StartTime = time.Date(2027, 3, 1, 7, 59, 59, 0, time.UTC)
			info.TieredBillingSnapshot.ModelName = tc.model
			info.RequestedServiceTier, info.ForwardedServiceTier, info.UpstreamServiceTier = tc.requested, tc.sent, tc.reported
			ok, quota, result := TryTieredSettle(info, billingexpr.TokenParams{P: 1000, Len: 1000})
			require.True(t, ok)
			require.NotNil(t, result)
			assert.Equal(t, tc.quota, quota)
			other := map[string]any{}
			InjectTieredBillingInfo(other, info, result)
			assert.Equal(t, tc.wantTier, other["billed_service_tier"])
			data, err := base64.StdEncoding.DecodeString(other["expr_b64"].(string))
			require.NoError(t, err)
			raw, _, err := billingexpr.RunExpr(string(data), billingexpr.TokenParams{P: 1000, Len: 1000})
			require.NoError(t, err)
			assert.InDelta(t, float64(tc.quota), raw*0.6, 0.00001)
			assert.Equal(t, flatExpr, info.TieredBillingSnapshot.ExprString)
		})
	}
}

func TestServiceTierEndToEndUsage(t *testing.T) {
	info := makeRelayInfo(flatExpr, 1, 1000, 0)
	info.StartTime = time.Date(2027, 3, 1, 8, 0, 0, 0, time.UTC)
	info.TieredBillingSnapshot.ModelName = "gpt-6.2-sol"
	info.RequestedServiceTier, info.ForwardedServiceTier, info.UpstreamServiceTier = "ultrafast", "ultrafast", "ultrafast"
	var usage dto.Usage
	require.NoError(t, common.UnmarshalJsonStr(`{"prompt_tokens":272000,"completion_tokens":500,"prompt_tokens_details":{"cached_tokens":4000,"cache_write_tokens":7000,"cache_write_tokens_details":{"ttl_30m_tokens":3000,"ttl_12h_tokens":4000}}}`, &usage))
	for _, tc := range []struct{ input, expected int }{
		{272000, (261000*12 + 500*60 + 4000*6/10 + 3000*15 + 4000*30) / 2},
		{272001, (261001*24 + 500*90 + 4000*12/10 + 3000*30 + 4000*60) / 2},
	} {
		usage.PromptTokens = tc.input
		params := BuildTieredTokenParams(&usage, false, tieredUsageVars(info, usage.PromptTokens))
		assert.Equal(t, float64(3000), params.CC)
		assert.Equal(t, float64(4000), params.CC12h)
		_, q, r := TryTieredSettle(info, params)
		require.NotNil(t, r)
		assert.Equal(t, tc.expected, q)
	}
	usage.PromptTokensDetails.CacheWriteTokensDetails.TTL12hTokens = math.MaxInt
	params := BuildTieredTokenParams(&usage, false, tieredUsageVars(info, usage.PromptTokens))
	assert.Zero(t, params.CC12h)
	assert.Equal(t, float64(7000), params.CC)
	assert.Equal(t, float64(7000), BuildTieredTokenParams(&usage, false, map[string]bool{"cc": true}).CC)
}

type speedReservation struct {
	relaycommon.BillingSettler
	target int
}

func (s *speedReservation) Reserve(q int) error {
	s.target = q
	return nil
}

func TestServiceTierReserveBeforeSend(t *testing.T) {
	info := makeRelayInfo(flatExpr, 1.2, 1000, 0)
	info.StartTime = time.Date(2026, 12, 19, 0, 0, 0, 0, time.UTC)
	info.TieredBillingSnapshot.ModelName = "gpt-6.2-sol"
	info.RequestedServiceTier = "ultrafast"
	info.BillingSource = BillingSourceWallet
	info.UserQuota = 3599
	reserved := &speedReservation{}
	info.Billing = reserved
	require.Nil(t, ReserveServiceTier(info))
	assert.Zero(t, reserved.target)
	info.ForwardedServiceTier = "ultrafast"
	require.NotNil(t, ReserveServiceTier(info))
	assert.Zero(t, reserved.target)
	info.UserQuota = 3600
	require.Nil(t, ReserveServiceTier(info))
	assert.Equal(t, 3600, reserved.target)
	info.TieredBillingSnapshot.EstimatedPromptTokens = math.MaxInt
	require.NotNil(t, ReserveServiceTier(info))
	assert.Equal(t, 3600, reserved.target)
	ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
	ctx.Request = httptest.NewRequest("POST", "/v1/responses", nil)
	info.UpstreamServiceTier = ""
	info.ChannelMeta = &relaycommon.ChannelMeta{}
	other := GenerateTextOtherInfo(ctx, info, 0, 1.2, 0, 0, 0, 0, 0)
	_, _, r := TryTieredSettle(info, billingexpr.TokenParams{P: 1000, Len: 1000})
	InjectTieredBillingInfo(other, info, r)
	assert.NotContains(t, other, "upstream_service_tier")
	assert.Equal(t, "default", other["billed_service_tier"])
}

func TestUnconfirmedTierDoesNotKeepExtraReservationOnExpressionError(t *testing.T) {
	info := makeRelayInfo(flatExpr, 1, 1000, 0)
	info.TieredBillingSnapshot.ModelName = "gpt-6.2-sol"
	info.RequestedServiceTier, info.ForwardedServiceTier = "ultrafast", "ultrafast"
	info.FinalPreConsumedQuota = 3000
	info.TieredBillingSnapshot.ExprString = "invalid +-+ expr"
	info.TieredBillingSnapshot.ExprHash = billingexpr.ExprHashString(info.TieredBillingSnapshot.ExprString)
	ok, quota, result := TryTieredSettle(info, billingexpr.TokenParams{P: 1000, Len: 1000})
	require.True(t, ok)
	assert.Nil(t, result)
	assert.Equal(t, 1000, quota)
}

func TestServiceTierModelOverrideAndFallbackReserve(t *testing.T) {
	info := makeRelayInfo(flatExpr, 1, 1000, 0)
	info.OriginModelName = "gpt-6.3-astra"
	info.TieredBillingSnapshot.ModelName = info.OriginModelName
	info.RequestedServiceTier = "ultrafast"
	info.RecordForwardedServiceTier([]byte(`{"model":"gpt-6.3-astra","service_tier":"ultrafast"}`))
	reserved := &speedReservation{}
	info.Billing = reserved
	require.Nil(t, ReserveServiceTier(info))
	assert.Equal(t, 8000, reserved.target)
	info.UpstreamServiceTier = "priority"
	_, quota, r := TryTieredSettle(info, billingexpr.TokenParams{P: 1000, Len: 1000})
	require.NotNil(t, r)
	assert.Equal(t, reserved.target, quota)
	assert.Equal(t, "fast", r.BilledServiceTier)

	info.RecordForwardedServiceTier([]byte(`{"model":"gpt-6.2-sol","service_tier":"priority"}`))
	reserved.target = 0
	require.Nil(t, ReserveServiceTier(info))
	assert.Zero(t, reserved.target)
	_, quota, r = TryTieredSettle(info, billingexpr.TokenParams{P: 1000, Len: 1000})
	require.NotNil(t, r)
	assert.Equal(t, 1000, quota)
	assert.Equal(t, "default", r.BilledServiceTier)
}

func TestServiceTierPriceRequiresPublishedContextAndRealForwarding(t *testing.T) {
	info := makeRelayInfo(flatExpr, 1, 1000, 0)
	info.TieredBillingSnapshot.ModelName = "gpt-5.5"
	info.RequestedServiceTier, info.ForwardedServiceTier, info.UpstreamServiceTier = "priority", "priority", "priority"
	_, q, result := TryTieredSettle(info, billingexpr.TokenParams{P: 272000, Len: 272000})
	require.NotNil(t, result)
	assert.Equal(t, "default", result.BilledServiceTier)
	assert.Equal(t, 272000, q)

	info.TieredBillingSnapshot.ModelName = "gpt-6.2-sol"
	info.ChannelMeta = &relaycommon.ChannelMeta{IsModelMapped: true, UpstreamModelName: "another-model"}
	_, q, result = TryTieredSettle(info, billingexpr.TokenParams{P: 1000, Len: 1000})
	require.NotNil(t, result)
	assert.Equal(t, "default", result.BilledServiceTier)
	assert.Equal(t, 1000, q)
}

func TestSpeedRequestKeepsTokenReservationChecksForTrustedWallet(t *testing.T) {
	ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
	info := makeRelayInfo(flatExpr, 1, 1000, 0)
	info.TokenUnlimited = true
	info.UserQuota = common.GetTrustQuota() + 1
	session := &BillingSession{relayInfo: info, funding: &WalletFunding{}}
	require.True(t, session.shouldTrust(ctx))
	info.RequestedServiceTier = "priority"
	assert.False(t, session.shouldTrust(ctx))
}
