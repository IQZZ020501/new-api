package controller

import (
	"fmt"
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

func setupTokenUsageTestDB(t *testing.T) {
	t.Helper()
	db := openTokenControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Token{}, &model.Log{}))
}

func TestTokenUsageWindowCalendarDays(t *testing.T) {
	zone := time.FixedZone("UTC+8", 8*60*60)
	now := time.Date(2026, time.December, 23, 15, 30, 0, 0, zone)

	for _, tc := range []struct {
		days         int
		expectedDate string
	}{
		{days: 7, expectedDate: "2026-12-17"},
		{days: 15, expectedDate: "2026-12-09"},
		{days: 30, expectedDate: "2026-11-24"},
	} {
		startDay, startTs, endTs := tokenUsageWindow(now, tc.days)
		assert.Equal(t, tc.expectedDate, startDay.Format("2006-01-02"))
		assert.Equal(t, startDay.Unix(), startTs)
		assert.Equal(t, now.Unix(), endTs)
	}
}

func TestGetTokensUsageSummaryAggregatesOwnConsumeLogsOnly(t *testing.T) {
	setupTokenUsageTestDB(t)

	now := time.Now()
	todayMidnight := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	in7d := todayMidnight.AddDate(0, 0, -2).Add(2 * time.Hour).Unix()
	in15dOnly := todayMidnight.AddDate(0, 0, -10).Add(2 * time.Hour).Unix()
	in30dOnly := todayMidnight.AddDate(0, 0, -20).Add(2 * time.Hour).Unix()
	outside30d := todayMidnight.AddDate(0, 0, -31).Unix()

	require.NoError(t, model.DB.Create(&[]model.Log{
		// User 1, Token 101: two consume logs within 7d
		{UserId: 1, TokenId: 101, TokenName: "prod", ModelName: "gpt-4o", Type: model.LogTypeConsume, CreatedAt: in7d, Quota: 1000, PromptTokens: 200, CompletionTokens: 50},
		{UserId: 1, TokenId: 101, TokenName: "prod", ModelName: "claude-3", Type: model.LogTypeConsume, CreatedAt: now.Unix() - 60, Quota: 500, PromptTokens: 100, CompletionTokens: 40},
		// User 1, Token 101: 15d-only and 30d-only logs
		{UserId: 1, TokenId: 101, TokenName: "prod", ModelName: "gpt-4o", Type: model.LogTypeConsume, CreatedAt: in15dOnly, Quota: 3000, PromptTokens: 500, CompletionTokens: 100},
		{UserId: 1, TokenId: 101, TokenName: "prod", ModelName: "gpt-4o", Type: model.LogTypeConsume, CreatedAt: in30dOnly, Quota: 7000, PromptTokens: 900, CompletionTokens: 300},
		// User 1, Token 101: outside 30d, error, refund, and channel test logs (all excluded)
		{UserId: 1, TokenId: 101, TokenName: "prod", ModelName: "gpt-4o", Type: model.LogTypeConsume, CreatedAt: outside30d, Quota: 99999, PromptTokens: 1000, CompletionTokens: 1000},
		{UserId: 1, TokenId: 101, TokenName: "prod", ModelName: "gpt-4o", Type: model.LogTypeError, CreatedAt: in7d, Quota: 888, PromptTokens: 100, CompletionTokens: 0},
		{UserId: 1, TokenId: 101, TokenName: "prod", ModelName: "gpt-4o", Type: model.LogTypeRefund, CreatedAt: in7d, Quota: 777, PromptTokens: 0, CompletionTokens: 0},
		{UserId: 1, TokenId: 101, TokenName: model.ChannelTestLogLabel, ModelName: "gpt-4o", Type: model.LogTypeConsume, CreatedAt: in7d, Quota: 666, PromptTokens: 10, CompletionTokens: 10},
		// User 1, Token 102: within 7d
		{UserId: 1, TokenId: 102, TokenName: "dev", ModelName: "gpt-4o-mini", Type: model.LogTypeConsume, CreatedAt: in7d, Quota: 200, PromptTokens: 80, CompletionTokens: 20},
		// User 2, Token 201: another user's log (must never leak)
		{UserId: 2, TokenId: 201, TokenName: "other", ModelName: "gpt-4o", Type: model.LogTypeConsume, CreatedAt: in7d, Quota: 50000, PromptTokens: 5000, CompletionTokens: 1000},
	}).Error)

	type summaryPayload struct {
		Days           int                           `json:"days"`
		StartTimestamp int64                         `json:"start_timestamp"`
		EndTimestamp   int64                         `json:"end_timestamp"`
		Total          model.TokenUsageTotals        `json:"total"`
		Items          []model.TokenUsageSummaryItem `json:"items"`
	}

	callSummary := func(query string) (*httptest.ResponseRecorder, summaryPayload) {
		t.Helper()
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Set("id", 1)
		c.Request = httptest.NewRequest(http.MethodGet, "/api/token/usage/summary"+query, nil)
		GetTokensUsageSummary(c)
		if rec.Code != http.StatusOK {
			return rec, summaryPayload{}
		}
		var resp struct {
			Success bool           `json:"success"`
			Data    summaryPayload `json:"data"`
		}
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &resp))
		require.True(t, resp.Success)
		return rec, resp.Data
	}

	// Default 7d returns both token 101 and 102 sorted by quota desc
	rec, data7 := callSummary("")
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Header().Get("Cache-Control"), "no-store")
	assert.Equal(t, 7, data7.Days)
	assert.Equal(t, int64(1700), data7.Total.Quota)
	assert.Equal(t, int64(3), data7.Total.RequestCount)
	assert.Equal(t, int64(490), data7.Total.TotalTokens)
	require.Len(t, data7.Items, 2)
	assert.Equal(t, 101, data7.Items[0].TokenID)
	assert.Equal(t, int64(1500), data7.Items[0].Quota)
	assert.Equal(t, int64(2), data7.Items[0].RequestCount)
	assert.Equal(t, int64(390), data7.Items[0].TotalTokens)
	assert.Equal(t, 102, data7.Items[1].TokenID)
	assert.Equal(t, int64(200), data7.Items[1].Quota)

	// 15d includes in15dOnly for token 101
	_, data15 := callSummary("?days=15&token_ids=101,201")
	assert.Equal(t, 15, data15.Days)
	require.Len(t, data15.Items, 1)
	assert.Equal(t, 101, data15.Items[0].TokenID)
	assert.Equal(t, int64(4500), data15.Items[0].Quota)
	assert.Equal(t, int64(3), data15.Items[0].RequestCount)

	// 30d includes in30dOnly and still excludes outside30d
	_, data30 := callSummary("?days=30&token_ids=101")
	assert.Equal(t, 30, data30.Days)
	require.Len(t, data30.Items, 1)
	assert.Equal(t, int64(11500), data30.Items[0].Quota)
	assert.Equal(t, int64(4), data30.Items[0].RequestCount)

	// Invalid days / token_ids return 400
	badDays, _ := callSummary("?days=10")
	assert.Equal(t, http.StatusBadRequest, badDays.Code)
	badIDs, _ := callSummary("?days=7&token_ids=abc")
	assert.Equal(t, http.StatusBadRequest, badIDs.Code)
}

func TestGetTokenUsageDetailDailyBucketsModelsAndOwnership(t *testing.T) {
	setupTokenUsageTestDB(t)

	require.NoError(t, model.DB.Create(&[]model.Token{
		{Id: 101, UserId: 1, Name: "Prod Key", Key: "key-101-secret"},
		{Id: 202, UserId: 2, Name: "Other User Key", Key: "key-202-secret"},
	}).Error)

	now := time.Now()
	todayMidnight := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	twoDaysAgo := todayMidnight.AddDate(0, 0, -2).Add(3 * time.Hour)
	todayKey := todayMidnight.Format("2006-01-02")
	twoDaysAgoKey := twoDaysAgo.Format("2006-01-02")

	require.NoError(t, model.DB.Create(&[]model.Log{
		{UserId: 1, TokenId: 101, TokenName: "Prod Key", ModelName: "gpt-4o", Type: model.LogTypeConsume, CreatedAt: twoDaysAgo.Unix(), Quota: 1200, PromptTokens: 300, CompletionTokens: 100},
		{UserId: 1, TokenId: 101, TokenName: "Prod Key", ModelName: "gpt-4o", Type: model.LogTypeConsume, CreatedAt: now.Unix() - 30, Quota: 800, PromptTokens: 200, CompletionTokens: 50},
		{UserId: 1, TokenId: 101, TokenName: "Prod Key", ModelName: "claude-sonnet", Type: model.LogTypeConsume, CreatedAt: now.Unix() - 10, Quota: 2500, PromptTokens: 500, CompletionTokens: 200},
		// Excluded: another token of same user, channel test, error
		{UserId: 1, TokenId: 102, TokenName: "Dev Key", ModelName: "gpt-4o", Type: model.LogTypeConsume, CreatedAt: now.Unix() - 20, Quota: 9999, PromptTokens: 999, CompletionTokens: 999},
		{UserId: 1, TokenId: 101, TokenName: model.ChannelTestLogLabel, ModelName: "gpt-4o", Type: model.LogTypeConsume, CreatedAt: now.Unix() - 5, Quota: 500, PromptTokens: 10, CompletionTokens: 10},
		{UserId: 1, TokenId: 101, TokenName: "Prod Key", ModelName: "gpt-4o", Type: model.LogTypeError, CreatedAt: now.Unix() - 5, Quota: 500, PromptTokens: 10, CompletionTokens: 10},
	}).Error)

	callDetail := func(userId int, tokenIdParam string, daysQuery string) *httptest.ResponseRecorder {
		t.Helper()
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Set("id", userId)
		c.Params = gin.Params{{Key: "id", Value: tokenIdParam}}
		c.Request = httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/token/%s/usage%s", tokenIdParam, daysQuery), nil)
		GetTokenUsageDetail(c)
		return rec
	}

	// Own token returns 7 zero-filled daily buckets + sorted model breakdown
	rec := callDetail(1, "101", "?days=7")
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Header().Get("Cache-Control"), "no-store")

	var resp struct {
		Success bool `json:"success"`
		Data    struct {
			TokenID        int                          `json:"token_id"`
			TokenName      string                       `json:"token_name"`
			Days           int                          `json:"days"`
			StartTimestamp int64                        `json:"start_timestamp"`
			EndTimestamp   int64                        `json:"end_timestamp"`
			Summary        model.TokenUsageTotals       `json:"summary"`
			Daily          []model.TokenUsageDailyPoint `json:"daily"`
			Models         []model.TokenUsageModelItem  `json:"models"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &resp))
	require.True(t, resp.Success)
	assert.Equal(t, 101, resp.Data.TokenID)
	assert.Equal(t, "Prod Key", resp.Data.TokenName)
	assert.Equal(t, 7, resp.Data.Days)
	assert.Equal(t, int64(4500), resp.Data.Summary.Quota)
	assert.Equal(t, int64(3), resp.Data.Summary.RequestCount)
	assert.Equal(t, int64(1000), resp.Data.Summary.PromptTokens)
	assert.Equal(t, int64(350), resp.Data.Summary.CompletionTokens)
	assert.Equal(t, int64(1350), resp.Data.Summary.TotalTokens)

	require.Len(t, resp.Data.Daily, 7)
	dailyByDate := make(map[string]model.TokenUsageDailyPoint, len(resp.Data.Daily))
	for _, point := range resp.Data.Daily {
		dailyByDate[point.Date] = point
	}
	assert.Equal(t, int64(1200), dailyByDate[twoDaysAgoKey].Quota)
	assert.Equal(t, int64(1), dailyByDate[twoDaysAgoKey].RequestCount)
	assert.Equal(t, int64(3300), dailyByDate[todayKey].Quota)
	assert.Equal(t, int64(2), dailyByDate[todayKey].RequestCount)

	require.Len(t, resp.Data.Models, 2)
	assert.Equal(t, "claude-sonnet", resp.Data.Models[0].ModelName)
	assert.Equal(t, int64(2500), resp.Data.Models[0].Quota)
	assert.Equal(t, "gpt-4o", resp.Data.Models[1].ModelName)
	assert.Equal(t, int64(2000), resp.Data.Models[1].Quota)
	assert.Equal(t, int64(2), resp.Data.Models[1].RequestCount)

	// 15d and 30d return exact number of daily points
	for _, days := range []int{15, 30} {
		recRange := callDetail(1, "101", fmt.Sprintf("?days=%d", days))
		require.Equal(t, http.StatusOK, recRange.Code)
		var rangeResp struct {
			Success bool `json:"success"`
			Data    struct {
				Daily []model.TokenUsageDailyPoint `json:"daily"`
			} `json:"data"`
		}
		require.NoError(t, common.Unmarshal(recRange.Body.Bytes(), &rangeResp))
		require.True(t, rangeResp.Success)
		assert.Len(t, rangeResp.Data.Daily, days)
	}

	// Another user's token must return 404 (IDOR protection)
	otherRec := callDetail(1, "202", "?days=7")
	assert.Equal(t, http.StatusNotFound, otherRec.Code)

	// Invalid token ID and invalid days return 400
	assert.Equal(t, http.StatusBadRequest, callDetail(1, "not-a-number", "?days=7").Code)
	assert.Equal(t, http.StatusBadRequest, callDetail(1, "101", "?days=90").Code)
}
