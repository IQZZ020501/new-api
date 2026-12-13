package controller

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync/atomic"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	perfmetrics "github.com/QuantumNous/new-api/pkg/perf_metrics"
	"github.com/QuantumNous/new-api/setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type channelStatusTestRow struct {
	ModelName string `json:"model_name"`
	LastTest  *struct {
		TestedAt    int64   `json:"tested_at"`
		SuccessRate float64 `json:"success_rate"`
	} `json:"last_test"`
	Metrics *perfmetrics.ModelSummary `json:"metrics"`
}

func readChannelTestStatuses(t *testing.T) map[string]channelStatusTestRow {
	t.Helper()
	rec := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(rec)
	ctx.Request = httptest.NewRequest(http.MethodGet, "/api/channel-status", nil)
	ctx.Set("role", common.RoleAdminUser)
	GetChannelStatus(ctx)
	var response struct {
		Success bool `json:"success"`
		Data    struct {
			Models []channelStatusTestRow `json:"models"`
		} `json:"data"`
	}
	require.Equal(t, http.StatusOK, rec.Code)
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
	require.True(t, response.Success)
	rows := make(map[string]channelStatusTestRow)
	for _, row := range response.Data.Models {
		rows[row.ModelName] = row
	}
	return rows
}

func TestChannelTestsUpdateModelStatus(t *testing.T) {
	for _, manual := range []bool{false, true} {
		t.Run("manual="+strconv.FormatBool(manual), func(t *testing.T) {
			db := setupScheduledChannelTest(t, true)
			require.NoError(t, db.AutoMigrate(&model.PerfMetric{}))
			var failMini atomic.Bool
			failMini.Store(true)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var request struct {
					Model string `json:"model"`
				}
				if !assert.NoError(t, common.DecodeJson(r.Body, &request)) {
					w.WriteHeader(http.StatusBadRequest)
					return
				}
				w.Header().Set("Content-Type", "application/json")
				if request.Model == "upstream-mini" && failMini.Load() {
					w.WriteHeader(http.StatusInternalServerError)
					_, _ = w.Write([]byte(`{"error":{"message":"model unavailable","type":"server_error"}}`))
					return
				}
				_, _ = w.Write([]byte(`{"id":"test","object":"chat.completion","choices":[{"index":0,"message":{"role":"assistant","content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2}}`))
			}))
			defer server.Close()
			channel := &model.Channel{
				Name: "status-test", Type: constant.ChannelTypeOpenAI, Key: "test-key", Group: "default,vip",
				Status: common.ChannelStatusEnabled, BaseURL: &server.URL, Models: "gpt-4o-mini,gpt-4o",
				ModelMapping: common.GetPointer(`{"gpt-4o-mini":"upstream-mini"}`),
			}
			require.NoError(t, db.Create(channel).Error)
			require.NoError(t, channel.AddAbilities(nil))

			for _, failed := range []bool{true, false} {
				failMini.Store(failed)
				if manual {
					for _, modelName := range channel.GetModels() {
						rec := httptest.NewRecorder()
						ctx, _ := gin.CreateTestContext(rec)
						ctx.Params = gin.Params{{Key: "id", Value: strconv.Itoa(channel.Id)}}
						ctx.Request = httptest.NewRequest(http.MethodGet, "/api/channel/test/1?model="+modelName, nil)
						ctx.Set("id", 6001)
						TestChannel(ctx)
						require.Equal(t, http.StatusOK, rec.Code)
					}
				} else {
					_, err := runChannelTestTask(context.Background(), "", false, false, nil)
					require.NoError(t, err)
				}

				rows := readChannelTestStatuses(t)
				require.Len(t, rows, 2)
				require.NotNil(t, rows["gpt-4o-mini"].LastTest)
				require.NotNil(t, rows["gpt-4o"].LastTest)
				assert.Positive(t, rows["gpt-4o-mini"].LastTest.TestedAt)
				if failed {
					assert.Zero(t, rows["gpt-4o-mini"].LastTest.SuccessRate)
				} else {
					assert.Equal(t, float64(100), rows["gpt-4o-mini"].LastTest.SuccessRate)
				}
				assert.Equal(t, float64(100), rows["gpt-4o"].LastTest.SuccessRate)
				assert.Nil(t, rows["gpt-4o-mini"].Metrics)
				assert.Nil(t, rows["gpt-4o"].Metrics)
			}
		})
	}
}

func TestChannelStatusTestResultsRespectGroupsAndChannelState(t *testing.T) {
	db := setupScheduledChannelTest(t, true)
	require.NoError(t, db.AutoMigrate(&model.PerfMetric{}))
	originalGroups := setting.UserUsableGroups2JSONString()
	t.Cleanup(func() {
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(originalGroups))
		model.InvalidatePricingCache()
	})
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"default":"Default"}`))
	withSelfUseModeEnabled(t)
	model.InvalidatePricingCache()
	require.NoError(t, db.Create(&[]model.Channel{
		{Id: 1, Status: common.ChannelStatusEnabled},
		{Id: 2, Status: common.ChannelStatusAutoDisabled},
		{Id: 3, Status: common.ChannelStatusManuallyDisabled},
		{Id: 4, Status: common.ChannelStatusEnabled},
	}).Error)
	now := time.Now().Unix()
	require.NoError(t, db.Create(&[]model.Ability{
		{Model: "scope", Group: "default", ChannelId: 1, Enabled: true, TestTime: now, TestSucceeded: common.GetPointer(true)},
		{Model: "scope", Group: "vip", ChannelId: 1, Enabled: true, TestTime: now, TestSucceeded: common.GetPointer(true)},
		{Model: "scope", Group: "default", ChannelId: 2, TestTime: now, TestSucceeded: common.GetPointer(false)},
		{Model: "scope", Group: "default", ChannelId: 3, TestTime: now, TestSucceeded: common.GetPointer(false)},
		{Model: "scope", Group: "internal", ChannelId: 4, Enabled: true, TestTime: now, TestSucceeded: common.GetPointer(false)},
		{Model: "expired", Group: "default", ChannelId: 1, Enabled: true, TestTime: now - 25*3600, TestSucceeded: common.GetPointer(false)},
		{Model: "future", Group: "default", ChannelId: 1, Enabled: true, TestTime: now + 3600, TestSucceeded: common.GetPointer(true)},
		{Model: "untested", Group: "default", ChannelId: 1, Enabled: true},
		{Model: "manual", Group: "default", ChannelId: 3, TestTime: now, TestSucceeded: common.GetPointer(false)},
		{Model: "auto", Group: "default", ChannelId: 2, TestTime: now, TestSucceeded: common.GetPointer(false)},
	}).Error)

	admin := readChannelTestStatuses(t)
	require.NotNil(t, admin["scope"].LastTest)
	assert.InDelta(t, 100.0/3, admin["scope"].LastTest.SuccessRate, 0.001)
	assert.Nil(t, admin["expired"].LastTest)
	assert.Nil(t, admin["future"].LastTest)
	assert.Nil(t, admin["untested"].LastTest)
	assert.Nil(t, admin["manual"].LastTest)
	require.NotNil(t, admin["auto"].LastTest)
	assert.Zero(t, admin["auto"].LastTest.SuccessRate)

	rec := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(rec)
	ctx.Request = httptest.NewRequest(http.MethodGet, "/api/channel-status", nil)
	ctx.Set("role", common.RoleGuestUser)
	GetChannelStatus(ctx)
	var response struct {
		Success bool `json:"success"`
		Data    struct {
			Models []channelStatusTestRow `json:"models"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
	require.True(t, response.Success)
	var scope *channelStatusTestRow
	for i := range response.Data.Models {
		if response.Data.Models[i].ModelName == "scope" {
			scope = &response.Data.Models[i]
		}
	}
	require.NotNil(t, scope)
	require.NotNil(t, scope.LastTest)
	assert.Equal(t, float64(50), scope.LastTest.SuccessRate)
	assert.NotContains(t, rec.Body.String(), "channel_id")
	assert.NotContains(t, rec.Body.String(), "test_succeeded")
}

func TestChannelModelTestResultsKeepTheLatestCompletedTest(t *testing.T) {
	db := setupScheduledChannelTest(t, true)
	channel := &model.Channel{
		Name: "recency", Status: common.ChannelStatusEnabled, Models: "model-a,model-b", Group: "default,vip",
	}
	require.NoError(t, db.Create(channel).Error)
	require.NoError(t, channel.AddAbilities(nil))
	for _, test := range []struct {
		testedAt  int64
		succeeded bool
		wantAt    int64
		wantRate  float64
	}{
		{testedAt: 200, succeeded: true, wantAt: 200, wantRate: 100},
		{testedAt: 100, succeeded: false, wantAt: 200, wantRate: 100},
		{testedAt: 300, succeeded: false, wantAt: 300, wantRate: 0},
	} {
		require.NoError(t, model.RecordChannelModelTest(channel.Id, "model-a", test.succeeded, test.testedAt))
		summaries, err := model.GetModelChannelTestSummaries(nil, 0, 1000)
		require.NoError(t, err)
		require.Contains(t, summaries, "model-a")
		assert.Equal(t, test.wantAt, summaries["model-a"].TestedAt)
		assert.Equal(t, test.wantRate, summaries["model-a"].SuccessRate)
		assert.NotContains(t, summaries, "model-b")
	}

	require.NoError(t, channel.UpdateAbilities(nil))
	summaries, err := model.GetModelChannelTestSummaries(nil, 0, 1000)
	require.NoError(t, err)
	assert.Empty(t, summaries)
}

func TestCancelledChannelTestsPreservePreviousModelStatus(t *testing.T) {
	for _, manual := range []bool{false, true} {
		t.Run("manual="+strconv.FormatBool(manual), func(t *testing.T) {
			db := setupScheduledChannelTest(t, true)
			var requests atomic.Int64
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				requests.Add(1)
				w.WriteHeader(http.StatusInternalServerError)
			}))
			defer server.Close()
			channel := &model.Channel{
				Name: "cancelled-test", Type: constant.ChannelTypeOpenAI, Key: "test-key", Group: "default",
				Status: common.ChannelStatusEnabled, BaseURL: &server.URL, Models: "gpt-4o-mini",
			}
			require.NoError(t, db.Create(channel).Error)
			require.NoError(t, channel.AddAbilities(nil))
			testedAt := time.Now().Unix() - 1
			require.NoError(t, model.RecordChannelModelTest(channel.Id, "gpt-4o-mini", true, testedAt))
			ctx, cancel := context.WithCancel(context.Background())
			cancel()

			if manual {
				rec := httptest.NewRecorder()
				requestContext, _ := gin.CreateTestContext(rec)
				requestContext.Params = gin.Params{{Key: "id", Value: strconv.Itoa(channel.Id)}}
				requestContext.Request = httptest.NewRequest(http.MethodGet, "/api/channel/test/1", nil).WithContext(ctx)
				requestContext.Set("id", 6001)
				TestChannel(requestContext)
			} else {
				summary, err := runChannelTestTask(ctx, "", false, false, nil)
				require.NoError(t, err)
				assert.Zero(t, summary.ModelsTested)
			}

			summaries, err := model.GetModelChannelTestSummaries(nil, 0, time.Now().Unix())
			require.NoError(t, err)
			require.Contains(t, summaries, "gpt-4o-mini")
			assert.Equal(t, testedAt, summaries["gpt-4o-mini"].TestedAt)
			assert.Equal(t, float64(100), summaries["gpt-4o-mini"].SuccessRate)
			assert.Zero(t, requests.Load())
		})
	}
}
