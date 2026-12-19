package openai

import (
	"context"
	"io"
	"net/http"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestStreamDisconnectFinalUsage(t *testing.T) {
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })

	const delta = `data: {"type":"response.output_text.delta","delta":"first"}` + "\n\n"
	const completed = `data: {"type":"response.completed","response":{"status":"completed","service_tier":"priority","usage":{"input_tokens":60,"output_tokens":40,"total_tokens":100,"input_tokens_details":{"cached_tokens":35},"output_tokens_details":{"reasoning_tokens":17}}}}` + "\n\n"
	const chat = `data: {"choices":[{"index":0,"delta":{"content":"first"}}]}` + "\n\n" +
		`data: {"choices":[{"index":0,"delta":{"content":"second"}}]}` + "\n\n"
	const finalChat = `data: {"choices":[],"service_tier":"priority","usage":{"prompt_tokens":60,"completion_tokens":40,"total_tokens":100,"prompt_tokens_details":{"cached_tokens":35},"completion_tokens_details":{"reasoning_tokens":17}}}` + "\n\n"
	const finish = `data: {"choices":[{"finish_reason":"stop"}],"usage":{"prompt_tokens":1}}` + "\n\n"
	const empty = `data: {"type":"response.completed","response":{"usage":{}}}` + "\n\n"
	for _, tc := range []struct {
		name        string
		handler     func(*gin.Context, *relaycommon.RelayInfo, *http.Response) (*dto.Usage, *types.NewAPIError)
		first, tail string
		wantTier    string
	}{
		{"responses", OaiResponsesStreamHandler, "data: " + `{"type":"response.created","response":{"id":"first"}}` + "\n\n", completed, "priority"},
		{"chat via responses", OaiResponsesToChatStreamHandler, delta, completed, "priority"},
		{"chat", OaiStreamHandler, chat, finalChat, "priority"},
		{"responses via chat", OaiChatToResponsesStreamHandler, chat, finalChat, ""},
		{"later response usage", OaiResponsesStreamHandler, delta, empty + completed, "priority"},
		{"separate chat usage", OaiStreamHandler, chat, finish + finalChat, "priority"},
		{"converted chat separate usage", OaiChatToResponsesStreamHandler, chat, finish + finalChat, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, recorder, resp, info := newResponsesChatTestContext(t, "", true)
			info.RelayMode = relayconstant.RelayModeChatCompletions
			info.SetEstimatePromptTokens(999)
			ctx, cancel := context.WithCancel(c.Request.Context())
			defer cancel()
			c.Request = c.Request.WithContext(ctx)
			c.Writer = &cancelAfterWriter{ResponseWriter: c.Writer, needle: "first", cancel: cancel}
			reader, writer := io.Pipe()
			resp.Body = reader
			defer reader.Close()
			done := make(chan struct{})
			go func() {
				defer close(done)
				defer writer.Close()
				if _, err := io.WriteString(writer, tc.first); err != nil {
					return
				}
				// The provider's usage becomes available only after the client leaves.
				<-ctx.Done()
				_, _ = io.WriteString(writer, tc.tail+"data: [DONE]\n\n")
			}()
			guard := time.AfterFunc(3*time.Second, func() { _ = reader.Close() })
			defer guard.Stop()
			usage, apiErr := tc.handler(c, info, resp)
			require.ErrorIs(t, ctx.Err(), context.Canceled)
			<-done
			require.Nil(t, apiErr)
			require.NotNil(t, usage)
			assert.Equal(t, 60, usage.PromptTokens)
			assert.Equal(t, 40, usage.CompletionTokens)
			assert.Equal(t, 35, usage.PromptTokensDetails.CachedTokens)
			assert.Equal(t, 17, usage.ReasoningTokens())
			assert.Equal(t, tc.wantTier, info.UpstreamServiceTier)
			assert.Equal(t, relaycommon.StreamEndReasonClientGone, info.StreamStatus.EndReason)
			assert.Equal(t, "reported", info.StreamStatus.DisconnectUsage)
			assert.NotContains(t, recorder.Body.String(), "second")
			assert.NotContains(t, recorder.Body.String(), "usage\":{")
		})
	}
}

func TestStreamDisconnectDelayedUsage(t *testing.T) {
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 10
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })

	synctest.Test(t, func(t *testing.T) {
		c, recorder, resp, info := newResponsesChatTestContext(t, "", true)
		ctx, cancel := context.WithCancel(c.Request.Context())
		c.Request = c.Request.WithContext(ctx)
		reader, writer := io.Pipe()
		resp.Body = reader
		defer writer.Close()
		cancel()

		// Deliver usage after the old five-second deadline. Keep the pipe
		// open to verify that the terminal frame alone releases the request.
		time.AfterFunc(6*time.Second, func() {
			_, _ = io.WriteString(writer, `data: {"type":"response.completed","response":{"status":"completed","service_tier":"priority","usage":{"input_tokens":60,"output_tokens":40}}}`+"\n\n")
		})
		start := time.Now()
		usage, err := OaiResponsesStreamHandler(c, info, resp)
		require.Nil(t, err)
		require.NotNil(t, usage)
		assert.Equal(t, 6*time.Second, time.Since(start))
		assert.Equal(t, 60, usage.PromptTokens)
		assert.Equal(t, 40, usage.CompletionTokens)
		assert.Equal(t, "priority", info.UpstreamServiceTier)
		assert.Equal(t, relaycommon.DisconnectUsageReported, info.StreamStatus.DisconnectUsage)
		assert.Empty(t, recorder.Body.String())
	})
}

func TestStreamDisconnectHeartbeatsCannotExtendDeadline(t *testing.T) {
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 10
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })

	synctest.Test(t, func(t *testing.T) {
		c, _, resp, info := newResponsesChatTestContext(t, "", true)
		ctx, cancel := context.WithCancel(c.Request.Context())
		c.Request = c.Request.WithContext(ctx)
		reader, writer := io.Pipe()
		resp.Body = reader
		defer writer.Close()
		cancel()

		time.AfterFunc(9*time.Second, func() {
			_, _ = io.WriteString(writer, ": keepalive\n\n")
		})
		start := time.Now()
		usage, err := OaiResponsesStreamHandler(c, info, resp)
		require.Nil(t, err)
		require.NotNil(t, usage)
		assert.Equal(t, 10*time.Second, time.Since(start))
		assert.Zero(t, usage.TotalTokens)
		assert.Equal(t, relaycommon.DisconnectUsageMissing, info.StreamStatus.DisconnectUsage)
		assert.Equal(t, relaycommon.StreamEndReasonClientGone, info.StreamStatus.EndReason)
	})
}

func TestStreamDisconnectRequiresProviderUsage(t *testing.T) {
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })
	for _, tc := range []struct {
		name      string
		body      string
		handler   func(*gin.Context, *relaycommon.RelayInfo, *http.Response) (*dto.Usage, *types.NewAPIError)
		wantInput int
	}{
		{"partial text", `{"type":"response.output_text.delta","delta":"partial"}`, OaiResponsesStreamHandler, 0},
		{"intermediate", `{"type":"response.created","response":{"usage":{"input_tokens":123}}}`, OaiResponsesToChatStreamHandler, 0},
		{"chat error", `{"error":{"message":"failed"},"usage":{"prompt_tokens":123}}`, OaiChatToResponsesStreamHandler, 0},
		{"chat partial", `{"choices":[{"delta":{"content":"text"}}],"usage":{"prompt_tokens":123}}`, OaiStreamHandler, 0},
		{"incomplete", `{"type":"response.incomplete","response":{"service_tier":"priority","status":"incomplete","usage":{"input_tokens":123,"output_tokens":0}}}`, OaiResponsesStreamHandler, 123},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, recorder, resp, info := newResponsesChatTestContext(t, "data: "+tc.body+"\n\n", true)
			info.RelayMode = relayconstant.RelayModeChatCompletions
			info.SetEstimatePromptTokens(999)
			ctx, cancel := context.WithCancel(c.Request.Context())
			c.Request = c.Request.WithContext(ctx)
			cancel()
			usage, err := tc.handler(c, info, resp)
			require.Nil(t, err)
			require.NotNil(t, usage)
			assert.Empty(t, recorder.Body.String())
			assert.Equal(t, tc.wantInput, usage.PromptTokens)
			assert.Zero(t, usage.CompletionTokens)
			assert.Empty(t, info.UpstreamServiceTier)
			if tc.wantInput == 0 {
				assert.Equal(t, "missing", info.StreamStatus.DisconnectUsage)
			} else {
				assert.Equal(t, "reported", info.StreamStatus.DisconnectUsage)
			}
		})
	}
}
