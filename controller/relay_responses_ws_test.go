package controller

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/i18n"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestCloneContextForWSTurnIsolatesPerTurnState(t *testing.T) {
	gin.SetMode(gin.TestMode)
	rec := httptest.NewRecorder()
	baseCtx, _ := gin.CreateTestContext(rec)
	baseCtx.Request = httptest.NewRequest(http.MethodGet, "/v1/responses", nil)
	baseCtx.Set(common.RequestIdKey, "req-base")
	baseCtx.Set("use_channel", []string{"30"})
	common.SetContextKey(baseCtx, constant.ContextKeyUsingGroup, "discount-group")
	common.SetContextKey(baseCtx, constant.ContextKeyAutoGroup, "stale-auto-group")
	common.SetContextKey(baseCtx, constant.ContextKeyAutoGroupIndex, 2)

	prevRatios := ratio_setting.GetGroupRatioCopy()
	ratio_setting.UpdateGroupRatioByJSONString(`{"discount-group":0.3}`)
	t.Cleanup(func() {
		raw, err := common.Marshal(prevRatios)
		if err == nil {
			_ = ratio_setting.UpdateGroupRatioByJSONString(string(raw))
		}
	})

	frame1 := []byte(`{"type":"response.create","model":"gpt-6.3-astra","prompt_cache_key":"k1","input":"turn 1"}`)
	frame2 := []byte(`{"type":"response.create","model":"gpt-6.3-astra","prompt_cache_key":"k2","input":"turn 2 longer"}`)

	t1 := cloneContextForWSTurn(baseCtx, frame1, 1)
	t2 := cloneContextForWSTurn(baseCtx, frame2, 2)

	assert.Equal(t, "req-base-t1", t1.GetString(common.RequestIdKey))
	assert.Equal(t, "req-base-t2", t2.GetString(common.RequestIdKey))
	assert.Empty(t, t1.GetStringSlice("use_channel"))
	assert.Equal(t, int64(len(frame1)), common.GetCachedRequestBodySize(t1))
	assert.Equal(t, int64(len(frame2)), common.GetCachedRequestBodySize(t2))
	assert.Equal(t, "discount-group", common.GetContextKeyString(t1, constant.ContextKeyUsingGroup))
	_, autoExists := t1.Get(string(constant.ContextKeyAutoGroup))
	assert.False(t, autoExists, "auto_group must be absent on non-auto turns so HandleGroupRatio does not overwrite UsingGroup")
	_, autoIdxExists := t1.Get(string(constant.ContextKeyAutoGroupIndex))
	assert.False(t, autoIdxExists)

	relayInfo := &relaycommon.RelayInfo{UsingGroup: "discount-group", UserGroup: "default"}
	groupRatioInfo := helper.HandleGroupRatio(t1, relayInfo)
	assert.Equal(t, "discount-group", relayInfo.UsingGroup)
	assert.InDelta(t, 0.3, groupRatioInfo.GroupRatio, 1e-9)

	s1, err := common.GetBodyStorage(t1)
	require.NoError(t, err)
	b1, err := s1.Bytes()
	require.NoError(t, err)
	assert.Equal(t, "k1", gjson.GetBytes(b1, "prompt_cache_key").Str)
}

func TestValidateWSTokenModelLimit(t *testing.T) {
	gin.SetMode(gin.TestMode)
	require.NoError(t, i18n.Init())

	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, "/v1/responses", nil)
	common.SetContextKey(c, constant.ContextKeyTokenModelLimitEnabled, true)
	common.SetContextKey(c, constant.ContextKeyTokenModelLimit, map[string]bool{
		"gpt-6.3-astra": true,
	})

	assert.Nil(t, validateWSTokenModelLimit(c, "gpt-6.3-astra"))
	err := validateWSTokenModelLimit(c, "gpt-6.1-sol")
	require.NotNil(t, err)
	assert.Equal(t, http.StatusForbidden, err.StatusCode)
}

func TestRelayResponsesWebSocketRejectsInvalidFramesGracefully(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.GET("/v1/responses", func(c *gin.Context) {
		c.Set(common.RequestIdKey, "ws-test-req")
		RelayResponsesWebSocket(c)
	})

	srv := httptest.NewServer(router)
	defer srv.Close()

	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + "/v1/responses"
	conn, resp, err := websocket.DefaultDialer.Dial(wsURL, nil)
	require.NoError(t, err)
	require.Equal(t, http.StatusSwitchingProtocols, resp.StatusCode)
	defer conn.Close()

	// 1. Invalid JSON -> structured WS error event, connection remains alive.
	require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{not-json`)))
	_, msg1, err := conn.ReadMessage()
	require.NoError(t, err)
	assert.Equal(t, "error", gjson.GetBytes(msg1, "type").Str)
	assert.Equal(t, int64(http.StatusBadRequest), gjson.GetBytes(msg1, "status").Int())

	// 2. Non-response.create event before upstream session -> structured WS error event.
	require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"ping"}`)))
	_, msg2, err := conn.ReadMessage()
	require.NoError(t, err)
	assert.Equal(t, "error", gjson.GetBytes(msg2, "type").Str)
	assert.Equal(t, int64(http.StatusBadRequest), gjson.GetBytes(msg2, "status").Int())

	// 3. Invalid response.create (missing model) -> structured WS error event with request id.
	require.NoError(t, conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"response.create","input":"hi"}`)))
	_, msg3, err := conn.ReadMessage()
	require.NoError(t, err)
	assert.Equal(t, "error", gjson.GetBytes(msg3, "type").Str)
	assert.Equal(t, int64(http.StatusBadRequest), gjson.GetBytes(msg3, "status").Int())
	assert.Contains(t, gjson.GetBytes(msg3, "error.message").Str, "model is required")
}
