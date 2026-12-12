package controller

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCacheDayBoundsSwitchAtServerMidnight(t *testing.T) {
	zone := time.FixedZone("UTC+8", 8*60*60)
	midnight := time.Date(2026, time.December, 13, 0, 0, 0, 0, zone)
	start, reset := cacheDayBounds(midnight.Add(-time.Second))
	assert.Equal(t, time.Date(2026, time.December, 11, 16, 0, 0, 0, time.UTC).Unix(), start)
	assert.Equal(t, midnight.Unix(), reset)
	start, reset = cacheDayBounds(midnight)
	assert.Equal(t, midnight.Unix(), start)
	assert.Equal(t, time.Date(2026, time.December, 13, 16, 0, 0, 0, time.UTC).Unix(), reset)
}

func TestDailyCacheRateResetsAtLocalMidnightAndTracksOnlyOneAccount(t *testing.T) {
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Log{}))
	require.NoError(t, db.Create(&[]model.User{
		{Id: 1, Username: "alice", AffCode: "first"},
		{Id: 2, Username: "bob", AffCode: "second"},
	}).Error)
	now := time.Now()
	start := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	require.NoError(t, db.Create(&[]model.Log{
		{UserId: 1, ModelName: "alpha", CreatedAt: start.Unix() - 1, Type: model.LogTypeConsume, PromptTokens: 100, Other: `{"cache_tokens":100}`},
		{UserId: 1, ModelName: "alpha", CreatedAt: start.Unix(), Type: model.LogTypeConsume, TokenName: model.ChannelTestLogLabel, PromptTokens: 100, Other: `{"cache_tokens":100}`},
		{UserId: 2, ModelName: "alpha", CreatedAt: start.Unix(), Type: model.LogTypeConsume, PromptTokens: 100, Other: `{"cache_tokens":25}`},
	}).Error)

	type dailyRate struct {
		Rate       *float64 `json:"cache_rate"`
		NoRequests bool     `json:"no_requests"`
		ResetAt    int64    `json:"cache_reset_at"`
	}
	request := func(role int) dailyRate {
		t.Helper()
		rec := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(rec)
		ctx.Set("id", 1)
		ctx.Set("role", role)
		ctx.Request = httptest.NewRequest(http.MethodGet, "/api/data/cache-rate?username=bob&start_timestamp=1&end_timestamp=2", nil)
		GetDailyCacheRate(ctx)
		require.Equal(t, http.StatusOK, rec.Code)
		assert.Contains(t, rec.Header().Get("Cache-Control"), "no-store")
		var result struct {
			Success bool      `json:"success"`
			Data    dailyRate `json:"data"`
		}
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &result))
		require.True(t, result.Success)
		assert.Equal(t, start.AddDate(0, 0, 1).Unix(), result.Data.ResetAt)
		return result.Data
	}
	empty := request(common.RoleCommonUser)
	require.NotNil(t, empty.Rate)
	assert.Zero(t, *empty.Rate)
	assert.True(t, empty.NoRequests)
	admin := request(common.RoleAdminUser)
	require.NotNil(t, admin.Rate)
	assert.Equal(t, 25.0, *admin.Rate)

	require.NoError(t, db.Create(&model.Log{UserId: 1, ModelName: "alpha", CreatedAt: start.Unix(), Type: model.LogTypeConsume, PromptTokens: 100, Other: `{}`}).Error)
	unknown := request(common.RoleCommonUser)
	assert.Nil(t, unknown.Rate)
	assert.False(t, unknown.NoRequests)

	require.NoError(t, db.Create(&model.Log{UserId: 1, ModelName: "alpha", CreatedAt: start.Unix(), Type: model.LogTypeConsume, PromptTokens: 100, Other: `{"cache_tokens":0}`}).Error)
	miss := request(common.RoleCommonUser)
	require.NotNil(t, miss.Rate)
	assert.Zero(t, *miss.Rate)
	assert.False(t, miss.NoRequests)
	require.NoError(t, db.Create(&model.Log{UserId: 1, ModelName: "beta", CreatedAt: now.Unix(), Type: model.LogTypeConsume, PromptTokens: 300, Other: `{"cache_tokens":200}`}).Error)
	hit := request(common.RoleCommonUser)
	require.NotNil(t, hit.Rate)
	assert.Equal(t, 50.0, *hit.Rate)
	assert.False(t, hit.NoRequests)
}

func TestDashboardCacheRateUsesOneAccountAndWeightsModelsByInput(t *testing.T) {
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Log{}, &model.QuotaData{}))
	require.NoError(t, db.Create(&[]model.User{
		{Id: 1, Username: "alice", AffCode: "first"},
		{Id: 2, Username: "bob", AffCode: "second"},
	}).Error)
	require.NoError(t, db.Create(&[]model.QuotaData{
		{UserID: 1, Username: "alice", ModelName: "alpha", CreatedAt: 1100, Count: 1},
		{UserID: 2, Username: "bob", ModelName: "alpha", CreatedAt: 1100, Count: 2},
	}).Error)
	require.NoError(t, db.Create(&[]model.Log{
		{UserId: 1, Username: "alice", ModelName: "alpha", Type: model.LogTypeConsume, CreatedAt: 1100, PromptTokens: 900, Other: `{"cache_tokens":810}`},
		{UserId: 1, Username: "alice", ModelName: "beta", Type: model.LogTypeConsume, CreatedAt: 1200, PromptTokens: 100, Other: `{"cache_tokens":0}`},
		{UserId: 2, Username: "bob", ModelName: "alpha", Type: model.LogTypeConsume, CreatedAt: 1100, PromptTokens: 200, Other: `{"cache_tokens":30}`},
	}).Error)

	for _, tc := range []struct {
		name    string
		admin   bool
		query   string
		rate    float64
		missing bool
	}{
		{name: "personal even with another username", query: "start_timestamp=1000&end_timestamp=1300&include_cache_rate=true&username=bob", rate: 81},
		{name: "admin defaults to self", admin: true, query: "start_timestamp=1000&end_timestamp=1300&include_cache_rate=true", rate: 81},
		{name: "admin filters one user", admin: true, query: "start_timestamp=1000&end_timestamp=1300&include_cache_rate=true&username=bob", rate: 15},
		{name: "time filter with zero hits", query: "start_timestamp=1200&end_timestamp=1300&include_cache_rate=true", rate: 0},
		{name: "no records", query: "start_timestamp=1301&end_timestamp=1400&include_cache_rate=true", missing: true},
		{name: "unknown username never falls back to self", admin: true, query: "start_timestamp=1000&end_timestamp=1300&include_cache_rate=true&username=unknown", missing: true},
		{name: "overview does not request a cache rate", query: "start_timestamp=1000&end_timestamp=1300", missing: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			ctx, _ := gin.CreateTestContext(recorder)
			ctx.Set("id", 1)
			if tc.admin {
				ctx.Set("role", common.RoleAdminUser)
				ctx.Request = httptest.NewRequest(http.MethodGet, "/api/data/?"+tc.query, nil)
				GetAllQuotaDates(ctx)
			} else {
				ctx.Set("role", common.RoleCommonUser)
				ctx.Request = httptest.NewRequest(http.MethodGet, "/api/data/self?"+tc.query, nil)
				GetUserQuotaDates(ctx)
			}
			require.Equal(t, http.StatusOK, recorder.Code)
			var result struct {
				Success bool              `json:"success"`
				Data    []model.QuotaData `json:"data"`
				Rate    *float64          `json:"cache_rate"`
			}
			require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &result))
			require.True(t, result.Success)
			assert.NotContains(t, recorder.Body.String(), "cache_tokens")
			if tc.missing {
				assert.Nil(t, result.Rate)
				assert.NotContains(t, recorder.Body.String(), "cache_rate")
				return
			}
			assert.Contains(t, recorder.Header().Get("Cache-Control"), "no-store")
			require.NotNil(t, result.Rate)
			assert.Equal(t, tc.rate, *result.Rate)
		})
	}
}
