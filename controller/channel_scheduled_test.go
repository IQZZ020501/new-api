package controller

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func setupScheduledChannelTest(t *testing.T, allModels bool) *gorm.DB {
	t.Helper()
	t.Setenv("CHANNEL_TEST_FREQUENCY", "")
	t.Setenv("CHANNEL_TEST_ENABLED", "")
	monitor := operation_setting.GetMonitorSetting()
	originalMonitor := *monitor
	originalDB, originalLogDB := model.DB, model.LOG_DB
	originalMemoryCache, originalRedis := common.MemoryCacheEnabled, common.RedisEnabled
	originalMainType, originalLogType := common.MainDatabaseType(), common.LogDatabaseType()
	originalEnable, originalDisable := common.AutomaticEnableChannelEnabled, common.AutomaticDisableChannelEnabled
	originalInterval, originalLogConsume := common.RequestInterval, common.LogConsumeEnabled
	t.Cleanup(func() {
		*monitor = originalMonitor
		model.DB, model.LOG_DB = originalDB, originalLogDB
		common.MemoryCacheEnabled, common.RedisEnabled = originalMemoryCache, originalRedis
		common.SetDatabaseTypes(originalMainType, originalLogType)
		common.AutomaticEnableChannelEnabled, common.AutomaticDisableChannelEnabled = originalEnable, originalDisable
		common.RequestInterval, common.LogConsumeEnabled = originalInterval, originalLogConsume
	})

	db := setupModelListControllerTestDB(t)
	common.MemoryCacheEnabled = false
	common.AutomaticEnableChannelEnabled = true
	common.AutomaticDisableChannelEnabled = false
	common.RequestInterval = 0
	common.LogConsumeEnabled = true
	require.NoError(t, db.AutoMigrate(&model.Log{}))
	root := &model.User{
		Id: 6001, Username: "scheduled-test-root", Role: common.RoleRootUser,
		Status: common.UserStatusEnabled, Group: "default",
	}
	root.SetSetting(dto.UserSetting{AcceptUnsetRatioModel: true})
	require.NoError(t, db.Create(root).Error)
	require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
		"monitor_setting.channel_test_mode":    operation_setting.ChannelTestModeScheduledAll,
		"monitor_setting.auto_test_all_models": strconv.FormatBool(allModels),
	}))
	return db
}

func TestScheduledChannelTestsModelScope(t *testing.T) {
	for _, test := range []struct {
		name      string
		allModels bool
		manual    bool
		testModel *string
		models    string
		want      []string
	}{
		{name: "all models ignores default and removes blanks and duplicates", allModels: true,
			testModel: common.GetPointer("gpt-4"), models: " gpt-4o-mini, ,gpt-4o,gpt-4o-mini, ", want: []string{"gpt-4o-mini", "gpt-4o"}},
		{name: "default scope keeps configured test model", testModel: common.GetPointer("gpt-4"),
			models: "gpt-4o-mini,gpt-4o", want: []string{"gpt-4"}},
		{name: "default scope falls back to first channel model", models: "gpt-4o-mini,gpt-4o", want: []string{"gpt-4o-mini"}},
		{name: "manual batch keeps configured test model", allModels: true, manual: true,
			testModel: common.GetPointer("gpt-4"), models: "gpt-4o-mini,gpt-4o", want: []string{"gpt-4"}},
		{name: "empty model list does not probe an unrelated fallback", allModels: true, models: " , ", want: []string{}},
	} {
		t.Run(test.name, func(t *testing.T) {
			db := setupScheduledChannelTest(t, test.allModels)
			var mu sync.Mutex
			requested := []string{}
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var request struct {
					Model string `json:"model"`
				}
				if !assert.NoError(t, common.DecodeJson(r.Body, &request)) {
					w.WriteHeader(http.StatusBadRequest)
					return
				}
				mu.Lock()
				requested = append(requested, request.Model)
				mu.Unlock()
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"id":"test","object":"chat.completion","choices":[{"index":0,"message":{"role":"assistant","content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2}}`))
			}))
			defer server.Close()
			channel := &model.Channel{
				Name: "scheduled", Type: constant.ChannelTypeOpenAI, Key: "test-key", Group: "default",
				Status: common.ChannelStatusEnabled, BaseURL: &server.URL, Models: test.models, TestModel: test.testModel,
			}
			require.NoError(t, db.Create(channel).Error)
			if !test.manual {
				require.NoError(t, db.Create(&[]model.Channel{
					{Name: "opted out", Type: constant.ChannelTypeOpenAI, Key: "test-key", BaseURL: &server.URL,
						Status: common.ChannelStatusEnabled, Models: "skip-auto-test", DisableAutoTest: common.GetPointer(true)},
					{Name: "manually disabled", Type: constant.ChannelTypeOpenAI, Key: "test-key", BaseURL: &server.URL,
						Status: common.ChannelStatusManuallyDisabled, Models: "skip-disabled"},
				}).Error)
			}

			summary, err := runChannelTestTask(context.Background(), "", test.manual, false, nil)

			require.NoError(t, err)
			mu.Lock()
			assert.Equal(t, test.want, requested)
			mu.Unlock()
			assert.Zero(t, summary.Failed)
			assert.Equal(t, len(test.want), summary.ModelsTested)
			assert.Equal(t, len(test.want), summary.ModelsSucceeded)
			var logs []model.Log
			require.NoError(t, db.Where("token_name = ?", model.ChannelTestLogLabel).Order("id").Find(&logs).Error)
			loggedModels := make([]string, 0, len(logs))
			for _, log := range logs {
				loggedModels = append(loggedModels, log.ModelName)
			}
			assert.Equal(t, test.want, loggedModels)
		})
	}
}

func TestScheduledChannelTestsRecoveryRequiresEveryModelToPass(t *testing.T) {
	for _, firstFails := range []bool{true, false} {
		t.Run(strconv.FormatBool(firstFails), func(t *testing.T) {
			db := setupScheduledChannelTest(t, true)
			var mu sync.Mutex
			requested := []string{}
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var request struct {
					Model string `json:"model"`
				}
				if !assert.NoError(t, common.DecodeJson(r.Body, &request)) {
					w.WriteHeader(http.StatusBadRequest)
					return
				}
				mu.Lock()
				requested = append(requested, request.Model)
				mu.Unlock()
				w.Header().Set("Content-Type", "application/json")
				if firstFails && request.Model == "gpt-4o-mini" {
					w.WriteHeader(http.StatusInternalServerError)
					_, _ = w.Write([]byte(`{"error":{"message":"model unavailable","type":"server_error"}}`))
					return
				}
				_, _ = w.Write([]byte(`{"id":"test","object":"chat.completion","choices":[{"index":0,"message":{"role":"assistant","content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2}}`))
			}))
			defer server.Close()
			channel := &model.Channel{
				Name: "recovering", Type: constant.ChannelTypeOpenAI, Key: "test-key", Group: "default",
				Status: common.ChannelStatusAutoDisabled, BaseURL: &server.URL, Models: "gpt-4o-mini,gpt-4o",
			}
			require.NoError(t, db.Create(channel).Error)
			progress := [][2]int{}

			summary, err := runChannelTestTask(context.Background(), operation_setting.ChannelTestModePassiveRecovery, false, false,
				func(processed, total int) { progress = append(progress, [2]int{processed, total}) })

			require.NoError(t, err)
			mu.Lock()
			assert.Equal(t, []string{"gpt-4o-mini", "gpt-4o"}, requested)
			mu.Unlock()
			var stored model.Channel
			require.NoError(t, db.First(&stored, channel.Id).Error)
			if firstFails {
				assert.Equal(t, common.ChannelStatusAutoDisabled, stored.Status)
				assert.Zero(t, summary.Enabled)
				assert.Equal(t, 1, summary.Failed)
			} else {
				assert.Equal(t, common.ChannelStatusEnabled, stored.Status)
				assert.Equal(t, 1, summary.Enabled)
				assert.Equal(t, 1, summary.Succeeded)
			}
			assert.Contains(t, progress, [2]int{1, 2})
			assert.Equal(t, [2]int{2, 2}, progress[len(progress)-1])
			assert.Equal(t, 2, summary.ModelsTested)
			if firstFails {
				assert.Equal(t, 1, summary.ModelsFailed)
				assert.Equal(t, 1, summary.ModelsSucceeded)
			} else {
				assert.Zero(t, summary.ModelsFailed)
				assert.Equal(t, 2, summary.ModelsSucceeded)
			}
		})
	}
}

func TestScheduledChannelTestsCancellationStopsRemainingModels(t *testing.T) {
	db := setupScheduledChannelTest(t, true)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"test","object":"chat.completion","choices":[{"index":0,"message":{"role":"assistant","content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2}}`))
	}))
	defer server.Close()
	channel := &model.Channel{
		Name: "cancelled", Type: constant.ChannelTypeOpenAI, Key: "test-key", Group: "default",
		Status: common.ChannelStatusAutoDisabled, BaseURL: &server.URL, Models: "gpt-4o-mini,gpt-4o",
	}
	require.NoError(t, db.Create(channel).Error)
	require.NoError(t, channel.AddAbilities(nil))
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	progress := [][2]int{}

	summary, err := runChannelTestTask(ctx, "", false, false, func(processed, total int) {
		progress = append(progress, [2]int{processed, total})
		if processed == 1 {
			cancel()
		}
	})

	require.NoError(t, err)
	assert.Equal(t, [][2]int{{0, 2}, {1, 2}}, progress)
	assert.Equal(t, 1, summary.ModelsTested)
	assert.Zero(t, summary.Tested)
	assert.Zero(t, summary.Enabled)
	var stored model.Channel
	require.NoError(t, db.First(&stored, channel.Id).Error)
	assert.Equal(t, common.ChannelStatusAutoDisabled, stored.Status)
	var logs []model.Log
	require.NoError(t, db.Find(&logs).Error)
	require.Len(t, logs, 1)
	assert.Equal(t, "gpt-4o-mini", logs[0].ModelName)
	tests, err := model.GetModelChannelTestSummaries(nil, time.Now().Add(-time.Hour).Unix(), time.Now().Unix())
	require.NoError(t, err)
	require.Contains(t, tests, "gpt-4o-mini")
	assert.Equal(t, float64(100), tests["gpt-4o-mini"].SuccessRate)
	assert.NotContains(t, tests, "gpt-4o")
}

func TestScheduledChannelTestsLocalFailureDoesNotRecoverChannel(t *testing.T) {
	db := setupScheduledChannelTest(t, true)
	channel := &model.Channel{
		Name: "unsupported", Type: constant.ChannelTypeMidjourney, Key: "test-key",
		Status: common.ChannelStatusAutoDisabled, Models: "model-a,model-b",
	}
	require.NoError(t, db.Create(channel).Error)

	summary, err := runChannelTestTask(context.Background(), "", false, false, nil)

	require.NoError(t, err)
	assert.Equal(t, 1, summary.Failed)
	assert.Equal(t, 2, summary.ModelsFailed)
	assert.Zero(t, summary.Succeeded)
	assert.Zero(t, summary.Enabled)
	var stored model.Channel
	require.NoError(t, db.First(&stored, channel.Id).Error)
	assert.Equal(t, common.ChannelStatusAutoDisabled, stored.Status)
}
