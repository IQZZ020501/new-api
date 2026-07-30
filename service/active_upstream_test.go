package service

import (
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func clearActiveUpstreamRequests() {
	activeUpstreamRequests.Range(func(key, _ interface{}) bool {
		activeUpstreamRequests.Delete(key)
		return true
	})
}

func TestActiveUpstreamRequestLifecycle(t *testing.T) {
	clearActiveUpstreamRequests()
	t.Cleanup(clearActiveUpstreamRequests)

	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("POST", "/v1/chat/completions", nil)
	c.Set(common.RequestIdKey, "req-live-1")
	c.Set(string(constant.ContextKeyUserId), 42)
	c.Set(string(constant.ContextKeyUserName), "alice")
	c.Set(string(constant.ContextKeyTokenId), 7)
	c.Set("token_name", "primary")
	c.Set(string(constant.ContextKeyChannelId), 9)
	c.Set(string(constant.ContextKeyChannelName), "provider-a")
	c.Set(string(constant.ContextKeyUsingGroup), "default")

	info := &relaycommon.RelayInfo{
		UserId:          42,
		TokenId:         7,
		OriginModelName: "gpt-live",
		IsStream:        true,
		ChannelMeta: &relaycommon.ChannelMeta{
			UpstreamModelName: "gpt-live-upstream",
			IsModelMapped:     true,
		},
	}
	userID := 42
	versionBefore := ActiveUpstreamCompletionVersion(&userID)

	StartActiveUpstreamRequest(c, info)
	require.False(t, ShouldCopyUpstreamHeader(c, common.RequestIdKey, []string{"upstream-1"}))

	logs := ListActiveUpstreamRequests(ActiveUpstreamRequestFilter{
		UserID:              &userID,
		ModelName:           "%live%",
		IncludeChannelTests: true,
		IncludeChannelNames: true,
	})
	require.Len(t, logs, 1)
	assert.Equal(t, model.LogUpstreamStatusUsing, logs[0].UpstreamStatus)
	assert.Equal(t, "req-live-1", logs[0].RequestId)
	assert.Equal(t, "upstream-1", logs[0].UpstreamRequestId)
	assert.Equal(t, "provider-a", logs[0].ChannelName)

	other, err := common.StrToMap(logs[0].Other)
	require.NoError(t, err)
	assert.Equal(t, true, other["is_model_mapped"])
	assert.Equal(t, "gpt-live-upstream", other["upstream_model_name"])

	FinishActiveUpstreamRequest("req-live-1")
	assert.Empty(t, ListActiveUpstreamRequests(ActiveUpstreamRequestFilter{UserID: &userID}))
	assert.Equal(t, versionBefore+1, ActiveUpstreamCompletionVersion(&userID))
}

func TestActiveUpstreamRequestFiltersAndHidesChannelName(t *testing.T) {
	clearActiveUpstreamRequests()
	t.Cleanup(clearActiveUpstreamRequests)

	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("POST", "/v1/responses", nil)
	c.Set(common.RequestIdKey, "req-model-test")
	c.Set(string(constant.ContextKeyUserId), 8)
	c.Set("token_name", model.ChannelTestLogLabel)
	c.Set(string(constant.ContextKeyChannelId), 3)
	c.Set(string(constant.ContextKeyChannelName), "hidden-provider")

	StartActiveUpstreamRequest(c, &relaycommon.RelayInfo{
		UserId:          8,
		OriginModelName: "test-model",
	})

	assert.Empty(t, ListActiveUpstreamRequests(ActiveUpstreamRequestFilter{}))
	logs := ListActiveUpstreamRequests(ActiveUpstreamRequestFilter{
		IncludeChannelTests: true,
		ChannelID:           3,
	})
	require.Len(t, logs, 1)
	assert.Empty(t, logs[0].ChannelName)
}
