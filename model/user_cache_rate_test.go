package model

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestUserModelCacheRatesUseOnlyMeasuredConsumptionWithinWindow(t *testing.T) {
	truncateTables(t)
	logs := []Log{
		{CreatedAt: 100, PromptTokens: 80, Other: `{"cache_tokens":40}`},
		{CreatedAt: 200, PromptTokens: 40, Other: `{"cache_tokens":0}`},
		{CreatedAt: 99, PromptTokens: 80, Other: `{"cache_tokens":0}`},
		{CreatedAt: 201, PromptTokens: 80, Other: `{"cache_tokens":0}`},
		{CreatedAt: 150, PromptTokens: 80, TokenName: ChannelTestLogLabel, Other: `{"cache_tokens":0}`},
		{CreatedAt: 150, PromptTokens: 80, Type: LogTypeError, Other: `{"cache_tokens":0}`},
		{CreatedAt: 150, PromptTokens: 80, Other: `{"cache_tokens":0,"admin_info":{"usage_billing_path":"local"}}`},
		{CreatedAt: 150, PromptTokens: 80, Other: `{"cache_tokens":0,"admin_info":{"usage_billing_path":"billing-usage-openai-estimated"}}`},
		{CreatedAt: 150, PromptTokens: 80, Other: `{}`},
		{CreatedAt: 150, PromptTokens: 80, Other: `invalid`},
	}
	for i := range logs {
		logs[i].UserId = 1
		logs[i].Group = "default"
		logs[i].ModelName = "alpha"
		if logs[i].Type == LogTypeUnknown {
			logs[i].Type = LogTypeConsume
		}
	}
	require.NoError(t, LOG_DB.Create(&logs).Error)

	usage, err := GetUserModelCacheUsage(t.Context(), 1, []string{"default"}, 100, 200)
	require.NoError(t, err)
	require.Len(t, usage, 1)
	require.NotNil(t, usage["alpha"].Percentage())
	assert.Equal(t, 33.33, *usage["alpha"].Percentage())
	usage, err = GetUserModelCacheUsage(t.Context(), 1, []string{}, 100, 200)
	require.NoError(t, err)
	assert.Empty(t, usage)
}

func TestLoggedCacheTokensCountReadsAndWritesOnce(t *testing.T) {
	for _, tc := range []struct {
		name          string
		prompt        int64
		other         string
		input, cached int64
	}{
		{"inclusive prompt", 100, `{"cache_tokens":60,"cache_write_tokens":10}`, 100, 60},
		{"explicit total", 20, `{"cache_tokens":60,"input_tokens_total":100,"claude":true,"cache_write_tokens":20}`, 100, 60},
		{"separate input", 20, `{"cache_tokens":60,"usage_semantic":"anthropic","cache_write_tokens":20}`, 100, 60},
		{"split writes", 20, `{"cache_tokens":60,"claude":true,"cache_creation_tokens":20,"cache_creation_tokens_5m":12,"cache_creation_tokens_1h":8}`, 100, 60},
		{"only cache reads", 0, `{"cache_tokens":60,"claude":true}`, 60, 60},
		{"inconsistent cache usage", 10, `{"cache_tokens":50}`, 0, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			input, cached := loggedCacheTokens(tc.prompt, tc.other)
			assert.Equal(t, tc.input, input)
			assert.Equal(t, tc.cached, cached)
		})
	}
}
