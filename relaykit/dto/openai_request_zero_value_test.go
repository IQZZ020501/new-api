package dto

import (
	"encoding/json"
	"testing"

	kitutil "github.com/QuantumNous/new-api/relaykit/relayconvert/kitutil"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestGeneralOpenAIRequestPreserveExplicitZeroValues(t *testing.T) {
	raw := []byte(`{
		"model":"gpt-4.1",
		"stream":false,
		"max_tokens":0,
		"max_completion_tokens":0,
		"top_p":0,
		"top_k":0,
		"n":0,
		"frequency_penalty":0,
		"presence_penalty":0,
		"seed":0,
		"logprobs":false,
		"top_logprobs":0,
		"dimensions":0,
		"return_images":false,
		"return_related_questions":false
	}`)

	var req GeneralOpenAIRequest
	err := kitutil.Unmarshal(raw, &req)
	require.NoError(t, err)

	encoded, err := kitutil.Marshal(req)
	require.NoError(t, err)

	require.True(t, gjson.GetBytes(encoded, "stream").Exists())
	require.True(t, gjson.GetBytes(encoded, "max_tokens").Exists())
	require.True(t, gjson.GetBytes(encoded, "max_completion_tokens").Exists())
	require.True(t, gjson.GetBytes(encoded, "top_p").Exists())
	require.True(t, gjson.GetBytes(encoded, "top_k").Exists())
	require.True(t, gjson.GetBytes(encoded, "n").Exists())
	require.True(t, gjson.GetBytes(encoded, "frequency_penalty").Exists())
	require.True(t, gjson.GetBytes(encoded, "presence_penalty").Exists())
	require.True(t, gjson.GetBytes(encoded, "seed").Exists())
	require.True(t, gjson.GetBytes(encoded, "logprobs").Exists())
	require.True(t, gjson.GetBytes(encoded, "top_logprobs").Exists())
	require.True(t, gjson.GetBytes(encoded, "dimensions").Exists())
	require.True(t, gjson.GetBytes(encoded, "return_images").Exists())
	require.True(t, gjson.GetBytes(encoded, "return_related_questions").Exists())
}

func TestGeneralOpenAIRequestPreserveQwenThinkingBudget(t *testing.T) {
	raw := []byte(`{
		"model":"qwen-plus",
		"thinking_budget":0
	}`)

	var req GeneralOpenAIRequest
	err := kitutil.Unmarshal(raw, &req)
	require.NoError(t, err)

	encoded, err := kitutil.Marshal(req)
	require.NoError(t, err)

	value := gjson.GetBytes(encoded, "thinking_budget")
	assert.True(t, value.Exists())
	assert.Equal(t, int64(0), value.Int())
}

func TestGeneralOpenAIRequestPreserveQwQThinkingBudget(t *testing.T) {
	req := GeneralOpenAIRequest{
		Model:          "QwQ-32B",
		ThinkingBudget: json.RawMessage(`128`),
	}

	encoded, err := kitutil.Marshal(req)
	require.NoError(t, err)

	value := gjson.GetBytes(encoded, "thinking_budget")
	assert.True(t, value.Exists())
	assert.Equal(t, int64(128), value.Int())
}

func TestGeneralOpenAIRequestDropsThinkingBudgetForNonQwenModel(t *testing.T) {
	req := GeneralOpenAIRequest{
		Model:          "gpt-4.1",
		ThinkingBudget: json.RawMessage(`128`),
	}

	encoded, err := kitutil.Marshal(req)
	require.NoError(t, err)

	assert.False(t, gjson.GetBytes(encoded, "thinking_budget").Exists())
}

func TestIsQwenThinkingBudgetModel(t *testing.T) {
	tests := []struct {
		model string
		want  bool
	}{
		{model: "qwen-plus", want: true},
		{model: "Qwen/Qwen3-235B-A22B-Thinking-2507", want: true},
		{model: "qwq-32b", want: true},
		{model: "provider/qwen-plus", want: true},
		{model: "provider/qwq-32b", want: true},
		{model: "gpt-4.1", want: false},
		{model: "deepseek-r1", want: false},
	}

	for _, tt := range tests {
		t.Run(tt.model, func(t *testing.T) {
			assert.Equal(t, tt.want, IsQwenThinkingBudgetModel(tt.model))
		})
	}
}

func TestOpenAIResponsesRequestPreserveExplicitZeroValues(t *testing.T) {
	raw := []byte(`{
		"model":"gpt-4.1",
		"max_output_tokens":0,
		"max_tool_calls":0,
		"stream":false,
		"top_p":0
	}`)

	var req OpenAIResponsesRequest
	err := kitutil.Unmarshal(raw, &req)
	require.NoError(t, err)

	encoded, err := kitutil.Marshal(req)
	require.NoError(t, err)

	require.True(t, gjson.GetBytes(encoded, "max_output_tokens").Exists())
	require.True(t, gjson.GetBytes(encoded, "max_tool_calls").Exists())
	require.True(t, gjson.GetBytes(encoded, "stream").Exists())
	require.True(t, gjson.GetBytes(encoded, "top_p").Exists())
}

func TestOpenAIResponsesRequestPreserveQwenThinkingBudget(t *testing.T) {
	req := OpenAIResponsesRequest{
		Model:          "qwen-plus",
		ThinkingBudget: json.RawMessage(`0`),
	}

	encoded, err := kitutil.Marshal(req)
	require.NoError(t, err)

	value := gjson.GetBytes(encoded, "thinking_budget")
	assert.True(t, value.Exists())
	assert.Equal(t, int64(0), value.Int())
}

func TestOpenAIResponsesRequestPreserveQwQThinkingBudget(t *testing.T) {
	req := OpenAIResponsesRequest{
		Model:          "provider/QwQ-32B",
		ThinkingBudget: json.RawMessage(`128`),
	}

	encoded, err := kitutil.Marshal(req)
	require.NoError(t, err)

	value := gjson.GetBytes(encoded, "thinking_budget")
	assert.True(t, value.Exists())
	assert.Equal(t, int64(128), value.Int())
}

func TestOpenAIResponsesRequestDropsThinkingBudgetForNonQwenModel(t *testing.T) {
	req := OpenAIResponsesRequest{
		Model:          "gpt-4.1",
		ThinkingBudget: json.RawMessage(`128`),
	}

	encoded, err := kitutil.Marshal(req)
	require.NoError(t, err)

	assert.False(t, gjson.GetBytes(encoded, "thinking_budget").Exists())
}

func TestGeneralOpenAIRequestGetSystemRoleName(t *testing.T) {
	tests := []struct {
		name  string
		model string
		want  string
	}{
		{name: "o1 uses developer", model: "o1", want: "developer"},
		{name: "o3 family uses developer", model: "o3-mini-high", want: "developer"},
		{name: "o4 family uses developer", model: "o4-mini", want: "developer"},
		{name: "o1 mini stays system", model: "o1-mini", want: "system"},
		{name: "o1 preview stays system", model: "o1-preview", want: "system"},
		{name: "gpt 5 uses developer", model: "gpt-5", want: "developer"},
		{name: "gpt 6 astra uses developer", model: "gpt-6-astra", want: "developer"},
		{name: "gpt 6.3 astra snapshot uses developer", model: "gpt-6.3-astra-2026-10-01", want: "developer"},
		{name: "omni is not o series", model: "omni-moderation-latest", want: "system"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := GeneralOpenAIRequest{Model: tt.model}

			require.Equal(t, tt.want, req.GetSystemRoleName())
		})
	}
}

func TestGetOpenAIChatCapabilities(t *testing.T) {
	tests := []struct {
		name   string
		model  string
		effort string
		want   OpenAIChatCapabilities
	}{
		{
			name:  "gpt-4o keeps standard params",
			model: "gpt-4o",
			want: OpenAIChatCapabilities{
				SupportsTemperature: true,
				SupportsTopP:        true,
				SupportsLogProbs:    true,
			},
		},
		{
			name:  "gpt-50 is not matched as gpt-5",
			model: "gpt-50",
			want: OpenAIChatCapabilities{
				SupportsTemperature: true,
				SupportsTopP:        true,
				SupportsLogProbs:    true,
			},
		},
		{
			name:  "o1-mini uses max_completion_tokens without developer role or temperature",
			model: "o1-mini",
			want: OpenAIChatCapabilities{
				UseMaxCompletionTokens: true,
				UseDeveloperRole:       false,
				SupportsTemperature:    false,
				SupportsTopP:           true,
				SupportsLogProbs:       true,
			},
		},
		{
			name:  "gpt-5.4 without effort supports sampling",
			model: "gpt-5.4-2026-03-01",
			want: OpenAIChatCapabilities{
				UseMaxCompletionTokens: true,
				UseDeveloperRole:       true,
				SupportsTemperature:    true,
				SupportsTopP:           true,
				SupportsLogProbs:       true,
			},
		},
		{
			name:   "gpt-5.4 with effort disables sampling",
			model:  "gpt-5.4",
			effort: "high",
			want: OpenAIChatCapabilities{
				UseMaxCompletionTokens: true,
				UseDeveloperRole:       true,
			},
		},
		{
			name:  "gpt-6-astra always disables sampling",
			model: "gpt-6-astra",
			want: OpenAIChatCapabilities{
				UseMaxCompletionTokens: true,
				UseDeveloperRole:       true,
			},
		},
		{
			name:  "gpt-6-sol without effort supports sampling",
			model: "gpt-6-sol-2026-09-01",
			want: OpenAIChatCapabilities{
				UseMaxCompletionTokens: true,
				UseDeveloperRole:       true,
				SupportsTemperature:    true,
				SupportsTopP:           true,
				SupportsLogProbs:       true,
			},
		},
		{
			name:   "gpt-6-luna with effort disables sampling",
			model:  "gpt-6-luna",
			effort: "medium",
			want: OpenAIChatCapabilities{
				UseMaxCompletionTokens: true,
				UseDeveloperRole:       true,
			},
		},
		{
			name:  "gpt-6.1-terra default effort disables sampling",
			model: "gpt-6.1-terra",
			want: OpenAIChatCapabilities{
				UseMaxCompletionTokens: true,
				UseDeveloperRole:       true,
			},
		},
		{
			name:   "gpt-6.1-terra explicit none enables sampling",
			model:  "gpt-6.1-terra-2026-10-01",
			effort: "none",
			want: OpenAIChatCapabilities{
				UseMaxCompletionTokens: true,
				UseDeveloperRole:       true,
				SupportsTemperature:    true,
				SupportsTopP:           true,
				SupportsLogProbs:       true,
			},
		},
		{
			name:   "gpt-6.1-sol never supports sampling even with none",
			model:  "gpt-6.1-sol",
			effort: "none",
			want: OpenAIChatCapabilities{
				UseMaxCompletionTokens: true,
				UseDeveloperRole:       true,
			},
		},
		{
			name:   "gpt-6.2-astra never supports sampling",
			model:  "gpt-6.2-astra",
			effort: "none",
			want: OpenAIChatCapabilities{
				UseMaxCompletionTokens: true,
				UseDeveloperRole:       true,
			},
		},
		{
			name:   "gpt-6.2-sol never supports sampling",
			model:  "gpt-6.2-sol",
			effort: "none",
			want: OpenAIChatCapabilities{
				UseMaxCompletionTokens: true,
				UseDeveloperRole:       true,
			},
		},
		{
			name:   "gpt-6.3-astra never supports sampling",
			model:  "gpt-6.3-astra",
			effort: "none",
			want: OpenAIChatCapabilities{
				UseMaxCompletionTokens: true,
				UseDeveloperRole:       true,
			},
		},
		{
			name:  "non-date suffix is not treated as dated snapshot",
			model: "gpt-6-sol-custom",
			want: OpenAIChatCapabilities{
				SupportsTemperature: true,
				SupportsTopP:        true,
				SupportsLogProbs:    true,
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, GetOpenAIChatCapabilities(tt.model, tt.effort))
		})
	}
}

func TestInputTokenDetailsCacheCreationTokensTotal(t *testing.T) {
	tests := []struct {
		name    string
		details InputTokenDetails
		want    int
	}{
		{
			name:    "cache_creation_input_tokens alone",
			details: InputTokenDetails{CacheCreationInputTokens: 120},
			want:    120,
		},
		{
			name: "largest wins without double counting",
			details: InputTokenDetails{
				CachedCreationTokens:     80,
				CacheWriteTokens:         150,
				CacheCreationInputTokens: 120,
			},
			want: 150,
		},
		{
			name: "negative values clamp to zero",
			details: InputTokenDetails{
				CachedCreationTokens:     -5,
				CacheWriteTokens:         -10,
				CacheCreationInputTokens: -3,
			},
			want: 0,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, tt.details.CacheCreationTokensTotal())
		})
	}

	var decoded InputTokenDetails
	require.NoError(t, kitutil.Unmarshal([]byte(`{"cache_creation_input_tokens":64}`), &decoded))
	assert.Equal(t, 64, decoded.CacheCreationInputTokens)
	assert.Equal(t, 64, decoded.CacheCreationTokensTotal())
}
