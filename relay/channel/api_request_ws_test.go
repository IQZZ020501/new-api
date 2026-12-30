package channel

import (
	"net/http"
	"net/http/httptest"
	"testing"

	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type stubWSAdaptor struct {
	Adaptor
	url    string
	apiKey string
}

func (s *stubWSAdaptor) GetRequestURL(_ *relaycommon.RelayInfo) (string, error) {
	return s.url, nil
}

func (s *stubWSAdaptor) SetupRequestHeader(c *gin.Context, header *http.Header, info *relaycommon.RelayInfo) error {
	SetupApiRequestHeader(info, c, header)
	header.Set("Authorization", "Bearer "+s.apiKey)
	return nil
}

func TestToWebSocketURL(t *testing.T) {
	assert.Equal(t, "wss://api.example.com/codex/v1/responses", toWebSocketURL("https://api.example.com/codex/v1/responses"))
	assert.Equal(t, "ws://127.0.0.1:8080/v1/responses", toWebSocketURL("http://127.0.0.1:8080/v1/responses"))
	assert.Equal(t, "wss://already.ws/v1/responses", toWebSocketURL("wss://already.ws/v1/responses"))
}

func TestDialWssWithResponseHeadersAndNon101(t *testing.T) {
	gin.SetMode(gin.TestMode)

	t.Run("strips empty SSE headers and forwards OpenAI-Beta and overrides", func(t *testing.T) {
		var gotAuth, gotBeta, gotAccept, gotOriginator string
		upgrader := websocket.Upgrader{CheckOrigin: func(r *http.Request) bool { return true }}
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			gotAuth = r.Header.Get("Authorization")
			gotBeta = r.Header.Get("OpenAI-Beta")
			gotAccept = r.Header.Get("Accept")
			gotOriginator = r.Header.Get("Originator")
			ws, err := upgrader.Upgrade(w, r, nil)
			if err != nil {
				return
			}
			defer ws.Close()
			_, _, _ = ws.ReadMessage()
		}))
		defer srv.Close()

		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest(http.MethodGet, "/v1/responses", nil)
		c.Request.Header.Set("OpenAI-Beta", "responses-ws=v1")
		c.Request.Header.Set("Originator", "Codex CLI")

		info := &relaycommon.RelayInfo{
			IsStream:  true,
			RelayMode: constant.RelayModeResponses,
			ChannelMeta: &relaycommon.ChannelMeta{
				HeadersOverride: map[string]any{
					"Originator": "{client_header:Originator}",
				},
			},
		}

		conn, httpResp, err := DialWssWithResponse(&stubWSAdaptor{url: srv.URL, apiKey: "upstream-secret"}, c, info)
		require.NoError(t, err)
		require.NotNil(t, conn)
		require.NotNil(t, httpResp)
		defer conn.Close()

		assert.Equal(t, "Bearer upstream-secret", gotAuth)
		assert.Equal(t, "responses-ws=v1", gotBeta)
		assert.Empty(t, gotAccept)
		assert.Equal(t, "Codex CLI", gotOriginator)
	})

	t.Run("returns http response on non-101 upstream rejection", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = w.Write([]byte(`{"error":{"message":"temporarily unavailable","type":"server_error"}}`))
		}))
		defer srv.Close()

		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest(http.MethodGet, "/v1/responses", nil)
		info := &relaycommon.RelayInfo{
			IsStream:    true,
			RelayMode:   constant.RelayModeResponses,
			RelayFormat: types.RelayFormatOpenAIResponses,
			ChannelMeta: &relaycommon.ChannelMeta{
				ChannelSetting: dto.ChannelSettings{},
			},
		}

		conn, httpResp, err := DialWssWithResponse(&stubWSAdaptor{url: srv.URL, apiKey: "upstream-secret"}, c, info)
		require.Error(t, err)
		assert.Nil(t, conn)
		require.NotNil(t, httpResp)
		assert.Equal(t, http.StatusServiceUnavailable, httpResp.StatusCode)
	})
}
