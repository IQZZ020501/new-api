package service

import (
	"context"
	"net/http/httptest"
	"testing"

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
