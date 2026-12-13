package openai

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/gin-gonic/gin"
	"github.com/samber/lo"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAdaptorConvertOpenAIRequestGPT6Capabilities(t *testing.T) {
	gin.SetMode(gin.TestMode)

	tests := []struct {
		name               string
		upstreamModel      string
		reasoningEffort    string
		wantModel          string
		wantEffort         string
		wantSystemRole     string
		wantMaxCompTokens  bool
		wantKeepSampling   bool
	}{
		{
			name:              "gpt-6-astra converts max_tokens and strips sampling",
			upstreamModel:     "gpt-6-astra",
			wantModel:         "gpt-6-astra",
			wantSystemRole:    "developer",
			wantMaxCompTokens: true,
			wantKeepSampling:  false,
		},
		{
			name:              "gpt-6-sol without effort keeps sampling",
			upstreamModel:     "gpt-6-sol",
			wantModel:         "gpt-6-sol",
			wantSystemRole:    "developer",
			wantMaxCompTokens: true,
			wantKeepSampling:  true,
		},
		{
			name:              "gpt-6-sol-high strips suffix sets effort and strips sampling",
			upstreamModel:     "gpt-6-sol-high",
			wantModel:         "gpt-6-sol",
			wantEffort:        "high",
			wantSystemRole:    "developer",
			wantMaxCompTokens: true,
			wantKeepSampling:  false,
		},
		{
			name:              "gpt-6.1-terra default effort strips sampling",
			upstreamModel:     "gpt-6.1-terra",
			wantModel:         "gpt-6.1-terra",
			wantSystemRole:    "developer",
			wantMaxCompTokens: true,
			wantKeepSampling:  false,
		},
		{
			name:              "gpt-6.1-terra explicit none keeps sampling",
			upstreamModel:     "gpt-6.1-terra",
			reasoningEffort:   "none",
			wantModel:         "gpt-6.1-terra",
			wantEffort:        "none",
			wantSystemRole:    "developer",
			wantMaxCompTokens: true,
			wantKeepSampling:  true,
		},
		{
			name:              "gpt-6.3-astra strips sampling even with none",
			upstreamModel:     "gpt-6.3-astra",
			reasoningEffort:   "none",
			wantModel:         "gpt-6.3-astra",
			wantEffort:        "none",
			wantSystemRole:    "developer",
			wantMaxCompTokens: true,
			wantKeepSampling:  false,
		},
		{
			name:              "gpt-4o preserves legacy parameters",
			upstreamModel:     "gpt-4o",
			wantModel:         "gpt-4o",
			wantSystemRole:    "system",
			wantMaxCompTokens: false,
			wantKeepSampling:  true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
			info := &relaycommon.RelayInfo{
				ChannelMeta: &relaycommon.ChannelMeta{
					ChannelType:       constant.ChannelTypeOpenAI,
					UpstreamModelName: tt.upstreamModel,
				},
			}
			req := &dto.GeneralOpenAIRequest{
				Model:           tt.upstreamModel,
				ReasoningEffort: tt.reasoningEffort,
				MaxTokens:       lo.ToPtr(uint(256)),
				Temperature:     lo.ToPtr(0.7),
				TopP:            lo.ToPtr(0.9),
				LogProbs:        lo.ToPtr(true),
				TopLogProbs:     lo.ToPtr(2),
				Messages: []dto.Message{
					{Role: "system", Content: "be helpful"},
					{Role: "user", Content: "hi"},
				},
			}

			adaptor := &Adaptor{}
			converted, err := adaptor.ConvertOpenAIRequest(ctx, info, req)
			require.NoError(t, err)
			out, ok := converted.(*dto.GeneralOpenAIRequest)
			require.True(t, ok)

			assert.Equal(t, tt.wantModel, out.Model)
			assert.Equal(t, tt.wantModel, info.UpstreamModelName)
			assert.Equal(t, tt.wantEffort, out.ReasoningEffort)
			assert.Equal(t, tt.wantSystemRole, out.Messages[0].Role)

			if tt.wantMaxCompTokens {
				require.NotNil(t, out.MaxCompletionTokens)
				assert.Equal(t, uint(256), *out.MaxCompletionTokens)
				assert.Nil(t, out.MaxTokens)
			} else {
				require.NotNil(t, out.MaxTokens)
				assert.Equal(t, uint(256), *out.MaxTokens)
				assert.Nil(t, out.MaxCompletionTokens)
			}

			if tt.wantKeepSampling {
				assert.NotNil(t, out.Temperature)
				assert.NotNil(t, out.TopP)
				assert.NotNil(t, out.LogProbs)
				assert.NotNil(t, out.TopLogProbs)
			} else {
				assert.Nil(t, out.Temperature)
				assert.Nil(t, out.TopP)
				assert.Nil(t, out.LogProbs)
				assert.Nil(t, out.TopLogProbs)
			}
		})
	}
}

func TestHasOpenAIStreamOutput(t *testing.T) {
	tests := []struct {
		name string
		data string
		want bool
	}{
		{name: "invalid json", data: "{", want: false},
		{name: "usage only chunk", data: `{"choices":[],"usage":{"prompt_tokens":10}}`, want: false},
		{name: "role only delta", data: `{"choices":[{"delta":{"role":"assistant"}}]}`, want: false},
		{name: "empty content string", data: `{"choices":[{"delta":{"content":""}}]}`, want: false},
		{name: "null content and empty tool calls", data: `{"choices":[{"delta":{"content":null,"tool_calls":[]}}]}`, want: false},
		{name: "empty reasoning object", data: `{"choices":[{"delta":{"reasoning":{},"annotations":[]}}]}`, want: false},
		{name: "non-empty content", data: `{"choices":[{"delta":{"content":"Hi"}}]}`, want: true},
		{name: "whitespace content counts as output", data: `{"choices":[{"delta":{"content":" "}}]}`, want: true},
		{name: "reasoning_content delta", data: `{"choices":[{"delta":{"reasoning_content":"step 1"}}]}`, want: true},
		{name: "reasoning_details array", data: `{"choices":[{"delta":{"reasoning_details":[{"type":"reasoning.text","text":"a"}]}}]}`, want: true},
		{name: "tool_calls delta", data: `{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1"}]}}]}`, want: true},
		{name: "refusal delta", data: `{"choices":[{"delta":{"refusal":"cannot comply"}}]}`, want: true},
		{name: "legacy completions text", data: `{"choices":[{"text":"hello"}]}`, want: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, hasOpenAIStreamOutput(tt.data))
		})
	}
}
