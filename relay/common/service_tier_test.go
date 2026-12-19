package common

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestServiceTierTracksFilteringOverridesAndRetry(t *testing.T) {
	for _, tc := range []struct {
		path   string
		format types.RelayFormat
		req    dto.Request
	}{
		{"/v1/responses", types.RelayFormatOpenAIResponses, &dto.OpenAIResponsesRequest{ServiceTier: "priority"}},
		{"/v1/chat/completions", types.RelayFormatOpenAI, &dto.GeneralOpenAIRequest{ServiceTier: []byte(`"priority"`)}},
		{"/v1/responses/compact", types.RelayFormatOpenAIResponsesCompaction, &dto.OpenAIResponsesCompactionRequest{ServiceTier: "priority"}},
	} {
		t.Run(tc.path, func(t *testing.T) {
			c, _ := gin.CreateTestContext(httptest.NewRecorder())
			c.Request = httptest.NewRequest(http.MethodPost, tc.path, nil)
			common.SetContextKey(c, constant.ContextKeyOriginalModel, "gpt-test")
			tc.req.SetModelName("gpt-test")
			info, err := GenRelayInfo(c, tc.format, tc.req, nil)
			require.NoError(t, err)
			assert.Equal(t, "priority", info.RequestedServiceTier)
			info.InitChannelMeta(c)
			body := []byte(`{"model":"gpt-test","service_tier":"priority","reasoning":{"effort":"ultra"}}`)
			allowed, err := RemoveDisabledFields(body, dto.ChannelOtherSettings{AllowServiceTier: true}, false)
			require.NoError(t, err)
			info.RecordForwardedServiceTier(allowed)
			assert.Equal(t, "priority", info.ForwardedServiceTier)
			assert.False(t, info.ForwardedModelChanged)
			overridden, err := ApplyParamOverride(allowed, map[string]any{"service_tier": "ultrafast", "model": "gpt-other"}, nil)
			require.NoError(t, err)
			info.RecordForwardedServiceTier(overridden)
			assert.Equal(t, "ultrafast", info.ForwardedServiceTier)
			assert.True(t, info.ForwardedModelChanged)
			info.UpstreamServiceTier = "default"
			info.InitChannelMeta(c)
			assert.Empty(t, info.ForwardedServiceTier)
			assert.False(t, info.ForwardedModelChanged)
			assert.Empty(t, info.UpstreamServiceTier)
			assert.Equal(t, "priority", info.RequestedServiceTier)
			filtered, err := RemoveDisabledFields(body, dto.ChannelOtherSettings{}, false)
			require.NoError(t, err)
			info.RecordForwardedServiceTier(filtered)
			assert.Empty(t, info.ForwardedServiceTier)
			assert.JSONEq(t, `{"model":"gpt-test","reasoning":{"effort":"ultra"}}`, string(filtered))
		})
	}
}

func TestServiceTierRawPassthroughTracksOriginalModelOnRetry(t *testing.T) {
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", nil)
	common.SetContextKey(c, constant.ContextKeyOriginalModel, "priced-model")
	info := GenRelayInfoResponses(c, &dto.OpenAIResponsesRequest{Model: "client-model", ServiceTier: "priority"})
	info.InitChannelMeta(c)
	info.RecordForwardedServiceTier([]byte(`{"model":"priced-model","service_tier":"priority"}`))
	assert.False(t, info.ForwardedModelChanged)
	common.SetContextKey(c, constant.ContextKeyChannelSetting, dto.ChannelSettings{PassThroughBodyEnabled: true})
	info.InitChannelMeta(c)
	assert.True(t, info.ForwardedModelChanged)
}
