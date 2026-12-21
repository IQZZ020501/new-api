package service

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	relaycommon "github.com/QuantumNous/new-api/relay/common"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestServiceTierLogSeparatesRequestForwardAndResponse(t *testing.T) {
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	info := &relaycommon.RelayInfo{
		ChannelMeta:          &relaycommon.ChannelMeta{},
		RequestedServiceTier: " priority ",
		ForwardedServiceTier: "ULTRAFAST",
		UpstreamServiceTier:  "default",
	}
	other := GenerateTextOtherInfo(c, info, 1, 1, 1, 0, 0, 0, 1)
	assert.Equal(t, "priority", other["requested_service_tier"])
	assert.Equal(t, "ultrafast", other["forwarded_service_tier"])
	assert.Equal(t, "default", other["upstream_service_tier"])

	info.RequestedServiceTier = "private text"
	info.ForwardedServiceTier = ""
	info.UpstreamServiceTier = ""
	other = GenerateTextOtherInfo(c, info, 1, 1, 1, 0, 0, 0, 1)
	assert.NotContains(t, other, "requested_service_tier")
	assert.NotContains(t, other, "forwarded_service_tier")
	assert.NotContains(t, other, "upstream_service_tier")
}

func TestAppendStreamStatusIncludesDiagnosticContext(t *testing.T) {
	relayInfo := &relaycommon.RelayInfo{
		IsStream:              true,
		ReceivedResponseCount: 3,
		StreamStatus:          relaycommon.NewStreamStatus(),
	}
	relayInfo.StreamStatus.SetEndReason(relaycommon.StreamEndReasonClientGone, context.Canceled)
	other := map[string]interface{}{}

	appendStreamStatus(relayInfo, other)

	streamStatus, ok := other["stream_status"].(map[string]interface{})
	require.True(t, ok)
	assert.Equal(t, "error", streamStatus["status"])
	assert.Equal(t, "client_gone", streamStatus["end_reason"])
	assert.Equal(t, "context canceled", streamStatus["end_error"])
	assert.Equal(t, 3, streamStatus["received_response_count"])
}

func TestGenerateTextOtherInfoRecordsRequestBodySize(t *testing.T) {
	t.Run("prefers cached BodyStorage size", func(t *testing.T) {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		payload := bytes.Repeat([]byte("a"), 2048)
		storage, err := common.CreateBodyStorage(payload)
		require.NoError(t, err)
		defer storage.Close()
		c.Set(common.KeyBodyStorage, storage)

		info := &relaycommon.RelayInfo{
			ChannelMeta:             &relaycommon.ChannelMeta{},
			UpstreamRequestBodySize: 1024,
		}
		other := GenerateTextOtherInfo(c, info, 1, 1, 1, 0, 0, 0, 1)
		assert.Equal(t, int64(2048), other["request_body_size"])
	})

	t.Run("uses legacy KeyRequestBody bytes", func(t *testing.T) {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Set(common.KeyRequestBody, []byte(`{"model":"gpt-5"}`))

		info := &relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{}}
		other := GenerateTextOtherInfo(c, info, 1, 1, 1, 0, 0, 0, 1)
		assert.Equal(t, int64(17), other["request_body_size"])
	})

	t.Run("falls back to request ContentLength", func(t *testing.T) {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		req := httptest.NewRequest(http.MethodPost, "/v1/responses", bytes.NewReader(make([]byte, 4096)))
		c.Request = req

		other := map[string]interface{}{}
		AppendRequestBodySize(c, nil, other)
		assert.Equal(t, int64(4096), other["request_body_size"])
	})

	t.Run("falls back to UpstreamRequestBodySize when context has no body", func(t *testing.T) {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		info := &relaycommon.RelayInfo{
			ChannelMeta:             &relaycommon.ChannelMeta{},
			UpstreamRequestBodySize: 32768,
		}
		other := GenerateTextOtherInfo(c, info, 1, 1, 1, 0, 0, 0, 1)
		assert.Equal(t, int64(32768), other["request_body_size"])
	})

	t.Run("omits field when size is unavailable", func(t *testing.T) {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		info := &relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{}}
		other := GenerateTextOtherInfo(c, info, 1, 1, 1, 0, 0, 0, 1)
		assert.NotContains(t, other, "request_body_size")
	})
}
