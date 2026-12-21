package controller

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestChannelStatusRespectsCatalogAndChannelScope(t *testing.T) {
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.PerfMetric{}, &model.Log{}))
	originalGroups := setting.UserUsableGroups2JSONString()
	t.Cleanup(func() {
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(originalGroups))
		model.InvalidatePricingCache()
	})
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"default":"Default"}`))
	model.InvalidatePricingCache()
	require.NoError(t, db.Create(&[]model.Channel{
		{Id: 1, Status: common.ChannelStatusEnabled},
		{Id: 2, Status: common.ChannelStatusManuallyDisabled},
	}).Error)
	require.NoError(t, db.Create(&[]model.Ability{
		{Model: "alpha", Group: "default", ChannelId: 1, Enabled: true},
		{Model: "alpha", Group: "internal", ChannelId: 1, Enabled: true},
		{Model: "alpha", Group: "default", ChannelId: 2, Enabled: false},
		{Model: "beta", Group: "default", ChannelId: 1, Enabled: true},
		{Model: "offline", Group: "default", ChannelId: 2, Enabled: false},
		{Model: "private", Group: "internal", ChannelId: 1, Enabled: true},
	}).Error)
	now := time.Now()
	hour := now.Truncate(time.Hour).Unix()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).Unix()
	require.NoError(t, db.Create(&[]model.PerfMetric{
		{ModelName: "alpha", Group: "default", BucketTs: hour - 3600, RequestCount: 1},
		{ModelName: "alpha", Group: "default", BucketTs: hour - 3300, RequestCount: 3, SuccessCount: 3},
		{ModelName: "alpha", Group: "default", BucketTs: hour, RequestCount: 1},
		{ModelName: "alpha", Group: "internal", BucketTs: hour, RequestCount: 1, SuccessCount: 1},
	}).Error)

	require.NoError(t, db.Create(&[]model.Log{
		{UserId: 1, ModelName: "alpha", Group: "default", Type: model.LogTypeConsume, CreatedAt: today - 1, PromptTokens: 1000, Other: `{"cache_tokens":1000}`},
		{UserId: 1, ModelName: "beta", Group: "default", Type: model.LogTypeConsume, CreatedAt: today - 1, PromptTokens: 1000, Other: `{"cache_tokens":1000}`},
		{UserId: 1, ModelName: "alpha", Group: "default", Type: model.LogTypeConsume, CreatedAt: today, TokenId: 1, PromptTokens: 900, Other: `{"cache_tokens":810}`},
		{UserId: 1, ModelName: "alpha", Group: "default", Type: model.LogTypeConsume, CreatedAt: hour, TokenId: 2, PromptTokens: 100, Other: `{"cache_tokens":0}`},
		{UserId: 1, ModelName: "alpha", Group: "internal", Type: model.LogTypeConsume, CreatedAt: hour, PromptTokens: 900, Other: `{"cache_tokens":0}`},
		{UserId: 2, ModelName: "alpha", Group: "default", Type: model.LogTypeConsume, CreatedAt: hour, PromptTokens: 200, Other: `{"cache_tokens":25}`},
		{UserId: 2, ModelName: "beta", Group: "default", Type: model.LogTypeConsume, CreatedAt: hour, PromptTokens: 150, Other: `{"cache_tokens":0}`},
		{UserId: 3, ModelName: "alpha", Group: "internal", Type: model.LogTypeConsume, CreatedAt: hour, PromptTokens: 100, Other: `{"cache_tokens":42}`},
		{UserId: 3, ModelName: "beta", Group: "default", Type: model.LogTypeConsume, CreatedAt: today, PromptTokens: 100},
	}).Error)

	request := func(role, userID int) []channelModelStatus {
		t.Helper()
		rec := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(rec)
		ctx.Request = httptest.NewRequest(http.MethodGet, "/api/channel-status?user_id=2", nil)
		ctx.Set("role", role)
		ctx.Set("id", userID)
		GetChannelStatus(ctx)
		require.Equal(t, http.StatusOK, rec.Code)
		assert.Contains(t, rec.Header().Get("Cache-Control"), "no-store")
		var response struct {
			Success bool `json:"success"`
			Data    struct {
				Models []channelModelStatus `json:"models"`
			} `json:"data"`
		}
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
		require.True(t, response.Success)
		assert.NotContains(t, rec.Body.String(), "request_count")
		assert.NotContains(t, rec.Body.String(), "channel_id")
		assert.NotContains(t, rec.Body.String(), `"cache_rate"`)
		assert.NotContains(t, rec.Body.String(), "cache_tokens")
		assert.NotContains(t, rec.Body.String(), "prompt_tokens")
		if userID == 0 {
			assert.NotContains(t, rec.Body.String(), "my_cache_rate")
			assert.NotContains(t, rec.Body.String(), "my_cache_no_requests")
		}
		return response.Data.Models
	}

	public := request(common.RoleGuestUser, 0)
	require.Len(t, public, 2)
	assert.Equal(t, "alpha", public[0].ModelName)
	assert.Nil(t, public[0].Channels)
	require.NotNil(t, public[0].Metrics)
	assert.Equal(t, 60.0, public[0].Metrics.SuccessRate)
	rates := public[0].Metrics.HourlySuccessRates
	require.Len(t, rates, 24)
	assert.Nil(t, rates[21])
	require.NotNil(t, rates[22])
	require.NotNil(t, rates[23])
	// The two buckets in the same hour have different request counts.
	assert.Equal(t, 75.0, *rates[22])
	assert.Equal(t, 0.0, *rates[23])
	assert.True(t, public[1].Enabled)
	assert.Nil(t, public[1].Metrics)

	// Different users share channel health but never their cache usage.
	first := request(common.RoleCommonUser, 1)
	second := request(common.RoleCommonUser, 2)
	require.Len(t, first, 2)
	require.Len(t, second, 2)
	assert.Equal(t, first[0].Metrics, second[0].Metrics)
	require.NotNil(t, first[0].MyCacheRate)
	require.NotNil(t, second[0].MyCacheRate)
	assert.Equal(t, 81.0, *first[0].MyCacheRate)
	assert.Equal(t, 12.5, *second[0].MyCacheRate)
	require.NotNil(t, first[1].MyCacheRate)
	assert.Zero(t, *first[1].MyCacheRate)
	assert.True(t, first[1].MyCacheNoRequests)
	require.NotNil(t, second[1].MyCacheRate)
	assert.Zero(t, *second[1].MyCacheRate)
	assert.False(t, second[1].MyCacheNoRequests)

	admin := request(common.RoleAdminUser, 3)
	require.Len(t, admin, 4)
	require.NotNil(t, admin[0].Channels)
	assert.Equal(t, int64(1), admin[0].Channels.Enabled)
	assert.Equal(t, int64(2), admin[0].Channels.Total)
	require.NotNil(t, admin[0].Metrics)
	assert.Equal(t, 66.67, admin[0].Metrics.SuccessRate)
	require.NotNil(t, admin[0].MyCacheRate)
	assert.Equal(t, 42.0, *admin[0].MyCacheRate)
	assert.Nil(t, admin[1].MyCacheRate)
	assert.False(t, admin[1].MyCacheNoRequests)
	assert.Equal(t, "offline", admin[2].ModelName)
	assert.False(t, admin[2].Enabled)
	assert.Equal(t, "private", admin[3].ModelName)
}

func TestChannelStatusSortsNewestModelsFirst(t *testing.T) {
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.PerfMetric{}, &model.Log{}))
	originalGroups := setting.UserUsableGroups2JSONString()
	t.Cleanup(func() {
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(originalGroups))
		model.InvalidatePricingCache()
	})
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"default":"Default"}`))
	require.NoError(t, db.Create(&model.Channel{Id: 1, Status: common.ChannelStatusEnabled}).Error)
	require.NoError(t, db.Create(&[]model.Ability{
		{Model: "gpt-5.6-sol", Group: "default", ChannelId: 1, Enabled: true},
		{Model: "gpt-6.3-astra", Group: "default", ChannelId: 1, Enabled: true},
		{Model: "codex-auto-review", Group: "default", ChannelId: 1, Enabled: true},
	}).Error)
	require.NoError(t, db.Create(&[]model.Model{
		{Id: 1, ModelName: "codex-auto-review", Status: 1, CreatedTime: 1700000100},
		{Id: 2, ModelName: "gpt-5.6-sol", Status: 1, CreatedTime: 1700000200},
		{Id: 3, ModelName: "gpt-6.3-astra", Status: 1, CreatedTime: 1700000300},
	}).Error)
	model.InvalidatePricingCache()

	rec := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(rec)
	ctx.Request = httptest.NewRequest(http.MethodGet, "/api/channel-status", nil)
	ctx.Set("role", common.RoleGuestUser)
	GetChannelStatus(ctx)
	require.Equal(t, http.StatusOK, rec.Code)

	var response struct {
		Success bool `json:"success"`
		Data    struct {
			Models []channelModelStatus `json:"models"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
	require.True(t, response.Success)
	require.Len(t, response.Data.Models, 3)
	assert.Equal(t, []string{"gpt-6.3-astra", "gpt-5.6-sol", "codex-auto-review"}, []string{
		response.Data.Models[0].ModelName,
		response.Data.Models[1].ModelName,
		response.Data.Models[2].ModelName,
	})
	assert.Equal(t, int64(1700000300), response.Data.Models[0].CreatedTime)
	assert.Equal(t, 3, response.Data.Models[0].MetaID)
}
