package controller

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestLogUsageSummaryUsesAllFilteredConsumptionAndOnlyTheSignedInAccount(t *testing.T) {
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Log{}))
	require.NoError(t, db.Create(&[]model.Log{
		{UserId: 1, Username: "old", ModelName: "alpha", Type: model.LogTypeConsume, CreatedAt: 100, PromptTokens: 100, CompletionTokens: 30, Quota: 25, UseTime: 2, IsStream: true, RequestId: "one", ChannelId: 1, Other: `{"cache_tokens":80,"frt":500,"reasoning_tokens":12}`},
		{UserId: 1, Username: "alice", ModelName: "beta", Type: model.LogTypeConsume, CreatedAt: 200, PromptTokens: 20, CompletionTokens: 10, Quota: 5, TokenName: "key", Group: "gold", ChannelId: 2, UpstreamRequestId: "two", Other: `{"claude":true,"cache_tokens":60,"cache_creation_tokens_5m":5,"cache_creation_tokens_1h":15,"generation_ms":500,"reasoning_tokens":3}`},
		{UserId: 1, Username: "alice", ModelName: "alpha", Type: model.LogTypeConsume, CreatedAt: 201, PromptTokens: 500, Quota: 100},
		{UserId: 1, Username: "alice", ModelName: "alpha", Type: model.LogTypeError, CreatedAt: 150, Quota: 100},
		{UserId: 2, Username: "bob", ModelName: "beta", Type: model.LogTypeConsume, CreatedAt: 100, PromptTokens: 80, Quota: 99, Other: `{"cache_tokens":0}`},
		{UserId: 2, Username: "bob", ModelName: "beta", Type: model.LogTypeConsume, TokenName: model.ChannelTestLogLabel, CreatedAt: 100, Quota: 100},
	}).Error)

	request := func(admin bool, filters string) map[string]any {
		t.Helper()
		rec := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(rec)
		ctx.Set("id", 1)
		ctx.Set("username", "alice")
		ctx.Request = httptest.NewRequest(http.MethodGet, "/?start_timestamp=100&end_timestamp=200&include_usage=true&page_size=1&p=2"+filters, nil)
		if admin {
			GetLogsStat(ctx)
		} else {
			GetLogsSelfStat(ctx)
		}
		require.Equal(t, http.StatusOK, rec.Code)
		var result struct {
			Success bool           `json:"success"`
			Data    map[string]any `json:"data"`
		}
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &result))
		require.True(t, result.Success)
		assert.Contains(t, rec.Header().Get("Cache-Control"), "no-store")
		return result.Data
	}
	r := request(false, "&username=bob&channel=2")
	assert.Equal(t, 2.0, r["total_requests"])
	assert.Equal(t, 30.0, r["quota"])
	assert.Equal(t, 240.0, r["total_tokens"])
	assert.Equal(t, 40.0, r["input_tokens"])
	assert.Equal(t, 40.0, r["output_tokens"])
	assert.Equal(t, 140.0, r["cache_read_tokens"])
	assert.Equal(t, 20.0, r["cache_write_tokens"])
	assert.Equal(t, 15.0, r["reasoning_tokens"])
	assert.Equal(t, 70.0, r["cache_rate"])
	assert.Equal(t, 20.0, r["tps"])

	assert.Equal(t, 25.0, request(false, "&request_id=one")["quota"])
	assert.Equal(t, 5.0, request(true, "&model_name=bet%25&username=alice&channel=2&group=gold&token_name=key&upstream_request_id=two")["quota"])
	miss := request(true, "&username=bob")
	assert.Equal(t, 1.0, miss["total_requests"])
	assert.Equal(t, 0.0, miss["cache_rate"])
	assert.Nil(t, miss["reasoning_tokens"])
	assert.Nil(t, miss["tps"])
	assert.Equal(t, 2.0, request(true, "&username=bob&include_model_test=true")["total_requests"])
	assert.Equal(t, 0.0, request(false, "&type=5")["total_requests"])
	assert.Equal(t, 0.0, request(true, "&request_id=absent")["cache_rate"])
}
