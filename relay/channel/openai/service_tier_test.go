package openai

import (
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestServiceTierUsesSuccessfulUpstreamResults(t *testing.T) {
	oldTimeout := constant.StreamingTimeout
	constant.StreamingTimeout = 30
	t.Cleanup(func() { constant.StreamingTimeout = oldTimeout })
	const result = `{"status":"completed","service_tier":"priority","usage":{"input_tokens":2,"output_tokens":3,"total_tokens":5}}`
	const started = "data: " + `{"type":"response.created","response":{"service_tier":"ultrafast"}}` + "\n\n"
	const completed = "data: " + `{"type":"response.completed","response":` + result + "}\n\n"
	const finish = "data: " + `{"choices":[{"delta":{},"finish_reason":"stop"}],"service_tier":"ultrafast"}` + "\n\n"
	const usage = "data: " + `{"choices":[],"usage":{"prompt_tokens":2,"completion_tokens":3,"total_tokens":5}}` + "\n\n"
	const done = "data: [DONE]\n\n"
	for _, tc := range []struct {
		name       string
		handler    func(*gin.Context, *relaycommon.RelayInfo, *http.Response) (*dto.Usage, *types.NewAPIError)
		body, want string
	}{
		{"responses", OaiResponsesHandler, result, "priority"},
		{"compact", OaiResponsesCompactionHandler, result, "priority"},
		{"missing", OaiResponsesHandler, `{"status":"completed","metadata":{"service_tier":"priority"}}`, ""},
		{"unknown", OaiResponsesHandler, `{"status":"completed","service_tier":"private text"}`, ""},
		{"incomplete", OaiResponsesHandler, `{"status":"incomplete","service_tier":"ultrafast"}`, ""},
		{"queued", OaiResponsesHandler, `{"status":"queued","service_tier":"ultrafast"}`, ""},
		{"stream", OaiResponsesStreamHandler, started + completed + done, "priority"},
		{"stream malformed", OaiResponsesStreamHandler, "data: {\n\n" + completed + done, ""},
		{"stream error after success", OaiResponsesStreamHandler, completed + "data: " + `{"type":"error","error":{"message":"failed"}}` + "\n\n" + done, ""},
		{"stream failed before success", OaiResponsesStreamHandler, "data: " + `{"type":"response.failed"}` + "\n\n" + completed + done, ""},
		{"stream error envelope", OaiResponsesStreamHandler, "data: " + `{"type":"response.completed","error":{"message":"failed"},"response":{"service_tier":"priority"}}` + "\n\n" + done, ""},
		{"stream failed", OaiResponsesStreamHandler, started + "data: " + `{"type":"response.failed","response":{"service_tier":"priority"}}` + "\n\n" + done, ""},
		{"stream missing final tier", OaiResponsesStreamHandler, started + "data: " + `{"type":"response.done","response":{"status":"completed"}}` + "\n\n" + done, ""},
		{"chat", OpenaiHandler, `{"service_tier":"default","usage":{"prompt_tokens":2,"completion_tokens":3,"total_tokens":5}}`, "default"},
		{"chat stream", OaiStreamHandler, finish + usage + done, "ultrafast"},
		{"chat interim usage", OaiStreamHandler, "data: " + `{"choices":[{"delta":{"content":"hello"}}],"usage":{"prompt_tokens":1},"service_tier":"ultrafast"}` + "\n\n" + usage + done, ""},
		{"chat final unknown tier", OaiStreamHandler, finish + "data: " + `{"choices":[],"usage":{"prompt_tokens":1},"service_tier":"unknown"}` + "\n\n" + done, ""},
		{"chat final missing tier", OaiStreamHandler, finish + "data: " + `{"choices":[{"finish_reason":"stop"}]}` + "\n\n" + usage + done, ""},
		{"chat usage after failure", OaiStreamHandler, "data: " + `{"error":{"message":"failed"}}` + "\n\n" + finish + usage + done, ""},
		{"chat stream fallback", OaiStreamHandler, finish + "data: " + `{"service_tier":"default","usage":{"prompt_tokens":2,"completion_tokens":3,"total_tokens":5}}` + "\n\n" + done, "default"},
		{"chat stream error", OaiStreamHandler, finish + "data: " + `{"error":{"message":"failed"},"service_tier":"priority"}` + "\n\n" + done, ""},
		{"chat via responses stream", OaiResponsesToChatStreamHandler, started + completed + done, "priority"},
		{"chat via responses buffered", OaiResponsesToChatBufferedStreamHandler, started + completed + done, "priority"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, _, resp, info := newResponsesChatTestContext(t, tc.body, false)
			info.RelayMode = relayconstant.RelayModeChatCompletions
			info.ForwardedServiceTier = "fast"
			_, err := tc.handler(c, info, resp)
			require.Nil(t, err)
			assert.Equal(t, tc.want, info.UpstreamServiceTier)
		})
	}
}
