package openai

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestParseAndValidateResponsesWSRequest(t *testing.T) {
	tests := []struct {
		name    string
		payload string
		wantErr string
	}{
		{
			name:    "valid standard turn",
			payload: `{"type":"response.create","model":"gpt-6.3-astra","input":"hello"}`,
		},
		{
			name:    "valid continuation with previous_response_id and no input",
			payload: `{"type":"response.create","model":"gpt-6.3-astra","previous_response_id":"resp_123"}`,
		},
		{
			name:    "valid warmup with generate false and no input",
			payload: `{"type":"response.create","model":"gpt-6.3-astra","generate":false}`,
		},
		{
			name:    "missing model",
			payload: `{"type":"response.create","input":"hello"}`,
			wantErr: "model is required",
		},
		{
			name:    "missing input without continuation or warmup",
			payload: `{"type":"response.create","model":"gpt-6.3-astra"}`,
			wantErr: "input is required",
		},
		{
			name:    "rejects huge max_output_tokens overflow",
			payload: `{"type":"response.create","model":"gpt-6.3-astra","input":"hi","max_output_tokens":18446744073686646784}`,
			wantErr: "max_output_tokens is invalid",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req, err := helper.ParseAndValidateResponsesWSRequest([]byte(tc.payload))
			if tc.wantErr != "" {
				require.Error(t, err)
				assert.Contains(t, err.Error(), tc.wantErr)
				return
			}
			require.NoError(t, err)
			require.NotNil(t, req)
		})
	}
}

func TestPrepareResponsesWSOutboundPayload(t *testing.T) {
	gin.SetMode(gin.TestMode)

	t.Run("preserves ws fields, applies mapping, suffix effort, and service tier filter", func(t *testing.T) {
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest(http.MethodGet, "/v1/responses", nil)
		common.SetContextKey(c, constant.ContextKeyOriginalModel, "my-alias")
		common.SetContextKey(c, constant.ContextKeyChannelModelMapping, `{"my-alias":"gpt-6.3-astra-high"}`)

		raw := []byte(`{"type":"response.create","model":"my-alias","store":false,"generate":false,"stream_id":"s1","service_tier":"priority","input":"hi"}`)
		req, err := helper.ParseAndValidateResponsesWSRequest(raw)
		require.NoError(t, err)

		info := relaycommon.GenRelayInfoResponses(c, req)
		info.ChannelMeta = &relaycommon.ChannelMeta{
			ChannelType:       constant.ChannelTypeOpenAI,
			ApiType:           constant.APITypeOpenAI,
			UpstreamModelName: "my-alias",
			ChannelOtherSettings: dto.ChannelOtherSettings{
				AllowServiceTier: false,
			},
		}

		out, apiErr := PrepareResponsesWSOutboundPayload(c, info, raw, req)
		require.Nil(t, apiErr)

		assert.Equal(t, "response.create", gjson.GetBytes(out, "type").Str)
		assert.Equal(t, "gpt-6.3-astra", gjson.GetBytes(out, "model").Str)
		assert.Equal(t, "high", gjson.GetBytes(out, "reasoning.effort").Str)
		assert.Equal(t, "high", info.ReasoningEffort)
		assert.False(t, gjson.GetBytes(out, "store").Bool())
		assert.False(t, gjson.GetBytes(out, "generate").Bool())
		assert.Equal(t, "s1", gjson.GetBytes(out, "stream_id").Str)
		// service_tier stripped because AllowServiceTier is false
		assert.False(t, gjson.GetBytes(out, "service_tier").Exists())
		assert.Empty(t, info.ForwardedServiceTier)
		assert.Equal(t, "priority", info.RequestedServiceTier)
	})

	t.Run("preserves service_tier when AllowServiceTier is enabled", func(t *testing.T) {
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest(http.MethodGet, "/v1/responses", nil)

		raw := []byte(`{"type":"response.create","model":"gpt-6.3-astra","service_tier":"priority","reasoning":{"effort":"max"},"input":"hi"}`)
		req, err := helper.ParseAndValidateResponsesWSRequest(raw)
		require.NoError(t, err)

		info := relaycommon.GenRelayInfoResponses(c, req)
		info.ChannelMeta = &relaycommon.ChannelMeta{
			ChannelType:       constant.ChannelTypeOpenAI,
			ApiType:           constant.APITypeOpenAI,
			UpstreamModelName: "gpt-6.3-astra",
			ChannelOtherSettings: dto.ChannelOtherSettings{
				AllowServiceTier: true,
			},
		}

		out, apiErr := PrepareResponsesWSOutboundPayload(c, info, raw, req)
		require.Nil(t, apiErr)

		assert.Equal(t, "priority", gjson.GetBytes(out, "service_tier").Str)
		assert.Equal(t, "priority", info.ForwardedServiceTier)
		assert.Equal(t, "max", info.ReasoningEffort)
	})
}

func TestOaiResponsesWSTurnHandlerMultiTurnAndBilling(t *testing.T) {
	gin.SetMode(gin.TestMode)

	var connCount atomic.Int32
	var receivedModels []string
	var mu sync.Mutex

	upgrader := websocket.Upgrader{CheckOrigin: func(r *http.Request) bool { return true }}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		connCount.Add(1)
		ws, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer ws.Close()

		turn := 0
		for {
			_, msg, err := ws.ReadMessage()
			if err != nil {
				return
			}
			turn++
			mu.Lock()
			receivedModels = append(receivedModels, gjson.GetBytes(msg, "model").Str)
			mu.Unlock()

			events := []string{
				`{"type":"response.created","response":{"id":"resp_` + string(rune('0'+turn)) + `"}}`,
				`{"type":"response.output_item.done","item":{"type":"web_search_call","status":"completed"}}`,
				`{"type":"response.output_text.delta","delta":"hello"}`,
				`{"type":"response.completed","response":{"id":"resp_` + string(rune('0'+turn)) + `","status":"completed","service_tier":"priority","usage":{"input_tokens":100,"output_tokens":40,"total_tokens":140,"input_tokens_details":{"cached_tokens":60},"output_tokens_details":{"reasoning_tokens":12}}}}`,
			}
			for _, ev := range events {
				if err := ws.WriteMessage(websocket.TextMessage, []byte(ev)); err != nil {
					return
				}
			}
		}
	}))
	defer srv.Close()

	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http")
	targetConn, _, err := websocket.DefaultDialer.Dial(wsURL, nil)
	require.NoError(t, err)
	defer targetConn.Close()

	clientDone := make(chan struct{})
	for i := 1; i <= 2; i++ {
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest(http.MethodGet, "/v1/responses", nil)
		info := relaycommon.GenRelayInfoResponses(c, &dto.OpenAIResponsesRequest{
			Model:       "gpt-6.3-astra",
			ServiceTier: "priority",
			Tools:       json.RawMessage(`[{"type":"web_search_preview"}]`),
		})
		info.RelayMode = relayconstant.RelayModeResponses
		info.ChannelMeta = &relaycommon.ChannelMeta{
			ChannelType:       constant.ChannelTypeOpenAI,
			ApiType:           constant.APITypeOpenAI,
			UpstreamModelName: "gpt-6.3-astra",
		}
		info.StreamStatus = relaycommon.NewStreamStatus()

		var forwarded [][]byte
		writeClient := func(_ int, data []byte) error {
			forwarded = append(forwarded, append([]byte(nil), data...))
			return nil
		}

		payload := []byte(`{"type":"response.create","model":"gpt-6.3-astra","input":"turn"}`)
		usage, wrote, turnErr, closed := OaiResponsesWSTurnHandler(c, info, targetConn, payload, writeClient, clientDone)
		require.Nil(t, turnErr)
		assert.True(t, wrote)
		assert.False(t, closed)
		assert.Len(t, forwarded, 4)
		assert.Equal(t, 4, info.ReceivedResponseCount)
		assert.True(t, info.StreamStatus.IsClientCompleted())
		assert.Equal(t, "priority", info.UpstreamServiceTier)
		assert.Equal(t, 100, usage.PromptTokens)
		assert.Equal(t, 40, usage.CompletionTokens)
		assert.Equal(t, 140, usage.TotalTokens)
		assert.Equal(t, 60, usage.PromptTokensDetails.CachedTokens)
		assert.Equal(t, 12, usage.CompletionTokenDetails.ReasoningTokens)
		require.NotNil(t, info.ResponsesUsageInfo)
		require.NotNil(t, info.ResponsesUsageInfo.BuiltInTools[dto.BuildInToolWebSearchPreview])
		assert.Equal(t, 1, info.ResponsesUsageInfo.BuiltInTools[dto.BuildInToolWebSearchPreview].CallCount)
	}

	assert.Equal(t, int32(1), connCount.Load(), "both turns must reuse a single upstream WS connection")
	assert.Equal(t, []string{"gpt-6.3-astra", "gpt-6.3-astra"}, receivedModels)
}

func TestOaiResponsesWSTurnHandlerDisconnectDrain(t *testing.T) {
	gin.SetMode(gin.TestMode)
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 10
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })

	upgrader := websocket.Upgrader{CheckOrigin: func(r *http.Request) bool { return true }}

	t.Run("drains final usage after client disconnect", func(t *testing.T) {
		firstSent := make(chan struct{})
		releaseCompleted := make(chan struct{})

		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ws, err := upgrader.Upgrade(w, r, nil)
			if err != nil {
				return
			}
			defer ws.Close()
			if _, _, err := ws.ReadMessage(); err != nil {
				return
			}
			_ = ws.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.output_text.delta","delta":"part"}`))
			close(firstSent)
			<-releaseCompleted
			_ = ws.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.completed","response":{"status":"completed","service_tier":"priority","usage":{"input_tokens":80,"output_tokens":20,"total_tokens":100,"input_tokens_details":{"cached_tokens":50},"output_tokens_details":{"reasoning_tokens":7}}}}`))
		}))
		defer srv.Close()

		targetConn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(srv.URL, "http"), nil)
		require.NoError(t, err)
		defer targetConn.Close()

		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest(http.MethodGet, "/v1/responses", nil)
		info := relaycommon.GenRelayInfoResponses(c, &dto.OpenAIResponsesRequest{Model: "gpt-6.3-astra", ServiceTier: "priority"})
		info.ChannelMeta = &relaycommon.ChannelMeta{UpstreamModelName: "gpt-6.3-astra"}
		info.SetEstimatePromptTokens(999)
		info.StreamStatus = relaycommon.NewStreamStatus()

		clientDone := make(chan struct{})
		writeClient := func(_ int, _ []byte) error {
			// Simulate client dropping right after receiving first delta.
			select {
			case <-clientDone:
			default:
				close(clientDone)
				close(releaseCompleted)
			}
			return nil
		}

		usage, wrote, turnErr, _ := OaiResponsesWSTurnHandler(c, info, targetConn, []byte(`{"type":"response.create","model":"gpt-6.3-astra","input":"hi"}`), writeClient, clientDone)
		<-firstSent
		require.Nil(t, turnErr)
		assert.True(t, wrote)
		assert.Equal(t, relaycommon.DisconnectUsageReported, info.StreamStatus.DisconnectUsage)
		assert.Equal(t, 80, usage.PromptTokens)
		assert.Equal(t, 20, usage.CompletionTokens)
		assert.Equal(t, 50, usage.PromptTokensDetails.CachedTokens)
		assert.Equal(t, 7, usage.CompletionTokenDetails.ReasoningTokens)
	})

	t.Run("does not fabricate usage when upstream closes without terminal usage after disconnect", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ws, err := upgrader.Upgrade(w, r, nil)
			if err != nil {
				return
			}
			defer ws.Close()
			if _, _, err := ws.ReadMessage(); err != nil {
				return
			}
			_ = ws.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.output_text.delta","delta":"partial"}`))
			_ = ws.WriteMessage(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""))
		}))
		defer srv.Close()

		targetConn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(srv.URL, "http"), nil)
		require.NoError(t, err)
		defer targetConn.Close()

		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest(http.MethodGet, "/v1/responses", nil)
		info := relaycommon.GenRelayInfoResponses(c, &dto.OpenAIResponsesRequest{Model: "gpt-6.3-astra"})
		info.ChannelMeta = &relaycommon.ChannelMeta{UpstreamModelName: "gpt-6.3-astra"}
		info.SetEstimatePromptTokens(500)
		info.StreamStatus = relaycommon.NewStreamStatus()

		clientDone := make(chan struct{})
		close(clientDone)

		usage, _, turnErr, closed := OaiResponsesWSTurnHandler(c, info, targetConn, []byte(`{"type":"response.create","model":"gpt-6.3-astra","input":"hi"}`), func(int, []byte) error { return nil }, clientDone)
		require.Nil(t, turnErr)
		assert.True(t, closed)
		assert.Equal(t, relaycommon.DisconnectUsageMissing, info.StreamStatus.DisconnectUsage)
		assert.Equal(t, 0, usage.PromptTokens)
		assert.Equal(t, 0, usage.CompletionTokens)
	})
}

func TestOaiResponsesWSTurnHandlerPreResponseErrorIsRetryable(t *testing.T) {
	gin.SetMode(gin.TestMode)

	upgrader := websocket.Upgrader{CheckOrigin: func(r *http.Request) bool { return true }}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ws, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer ws.Close()
		if _, _, err := ws.ReadMessage(); err != nil {
			return
		}
		_ = ws.WriteMessage(websocket.TextMessage, []byte(`{"type":"error","status":503,"error":{"type":"server_error","code":"service_unavailable","message":"upstream overloaded"}}`))
	}))
	defer srv.Close()

	targetConn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(srv.URL, "http"), nil)
	require.NoError(t, err)
	defer targetConn.Close()

	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, "/v1/responses", nil)
	info := relaycommon.GenRelayInfoResponses(c, &dto.OpenAIResponsesRequest{Model: "gpt-6.3-astra"})
	info.ChannelMeta = &relaycommon.ChannelMeta{UpstreamModelName: "gpt-6.3-astra"}
	info.StreamStatus = relaycommon.NewStreamStatus()

	wroteCount := 0
	_, wrote, turnErr, closed := OaiResponsesWSTurnHandler(
		c,
		info,
		targetConn,
		[]byte(`{"type":"response.create","model":"gpt-6.3-astra","input":"hi"}`),
		func(int, []byte) error {
			wroteCount++
			return nil
		},
		make(chan struct{}),
	)
	require.NotNil(t, turnErr)
	assert.False(t, wrote)
	assert.Zero(t, wroteCount)
	assert.False(t, closed)
	assert.Equal(t, http.StatusServiceUnavailable, turnErr.StatusCode)
	assert.Contains(t, turnErr.Error(), "upstream overloaded")
	assert.Equal(t, "server_error", turnErr.ToOpenAIError().Type)
	assert.Equal(t, "service_unavailable", turnErr.ToOpenAIError().Code)

	// Verify common.Marshal works cleanly for error payload
	_, mErr := common.Marshal(turnErr.ToOpenAIError())
	require.NoError(t, mErr)
}
