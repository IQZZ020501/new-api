package controller

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestQueryOpenAICompatibleBalance(t *testing.T) {
	t.Run("configured New-API access token queries /api/user/self", func(t *testing.T) {
		var gotAuth, gotUser string
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/api/user/self" {
				http.NotFound(w, r)
				return
			}
			gotAuth = r.Header.Get("Authorization")
			gotUser = r.Header.Get("New-Api-User")
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"success":true,"data":{"quota":25000000}}`))
		}))
		defer srv.Close()

		ch := &model.Channel{Key: "sk-relay-key"}
		ch.SetOtherSettings(dto.ChannelOtherSettings{
			BalanceQueryUserID: "42",
			BalanceQueryToken:  "sys-access-token",
		})

		bal, err := queryOpenAICompatibleBalance(ch, srv.URL+"/v1")
		require.NoError(t, err)
		assert.Equal(t, "Bearer sys-access-token", gotAuth)
		assert.Equal(t, "42", gotUser)
		assert.InDelta(t, 25000000.0/common.QuotaPerUnit, bal, 1e-6)
	})

	t.Run("auto /api/usage/token reads user_quota.total_available", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/api/usage/token" {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"code":true,"data":{"unlimited_quota":true,"total_available":-500,"user_quota":{"total_available":18137103}}}`))
		}))
		defer srv.Close()

		ch := &model.Channel{Key: "sk-relay-key"}
		bal, err := queryOpenAICompatibleBalance(ch, srv.URL)
		require.NoError(t, err)
		assert.InDelta(t, 18137103.0/common.QuotaPerUnit, bal, 1e-6)
	})

	t.Run("auto /api/usage/token reads capped key total_available", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/api/usage/token" {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"code":true,"data":{"unlimited_quota":false,"total_available":5000000}}`))
		}))
		defer srv.Close()

		ch := &model.Channel{Key: "sk-relay-key"}
		bal, err := queryOpenAICompatibleBalance(ch, srv.URL)
		require.NoError(t, err)
		assert.InDelta(t, 10.0, bal, 1e-6)
	})

	t.Run("auto /v1/usage reads sub2api balance", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/v1/usage" {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"balance":34.3598,"daily_usage":[]}`))
		}))
		defer srv.Close()

		ch := &model.Channel{Key: "sk-tosky"}
		bal, err := queryOpenAICompatibleBalance(ch, srv.URL)
		require.NoError(t, err)
		assert.InDelta(t, 34.3598, bal, 1e-6)
	})

	t.Run("auto /v1/usage falls back to remaining when balance absent", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/v1/usage" {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"remaining":15.7686,"unit":"USD"}`))
		}))
		defer srv.Close()

		ch := &model.Channel{Key: "sk-shenwen"}
		bal, err := queryOpenAICompatibleBalance(ch, srv.URL)
		require.NoError(t, err)
		assert.InDelta(t, 15.7686, bal, 1e-6)
	})

	t.Run("unlimited key sentinel hard_limit_usd returns actionable error", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/api/usage/token":
				_, _ = w.Write([]byte(`{"code":true,"data":{"unlimited_quota":true,"total_available":-100}}`))
			case "/v1/dashboard/billing/subscription":
				_, _ = w.Write([]byte(`{"object":"billing_subscription","hard_limit_usd":100000000}`))
			default:
				http.NotFound(w, r)
			}
		}))
		defer srv.Close()

		ch := &model.Channel{Key: "sk-pite"}
		_, err := queryOpenAICompatibleBalance(ch, srv.URL)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "无限额")
	})

	t.Run("legacy OpenAI billing subscription and usage still works", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/v1/dashboard/billing/subscription":
				_, _ = w.Write([]byte(`{"object":"billing_subscription","has_payment_method":true,"hard_limit_usd":120}`))
			case "/v1/dashboard/billing/usage":
				_, _ = w.Write([]byte(`{"object":"list","total_usage":2550}`))
			default:
				http.NotFound(w, r)
			}
		}))
		defer srv.Close()

		ch := &model.Channel{Key: "sk-legacy"}
		bal, err := queryOpenAICompatibleBalance(ch, srv.URL)
		require.NoError(t, err)
		assert.InDelta(t, 94.5, bal, 1e-6)
	})
}

func TestBalanceQueryTokenSanitizeAndMerge(t *testing.T) {
	origin := &model.Channel{}
	origin.SetOtherSettings(dto.ChannelOtherSettings{
		BalanceQueryUserID: "100",
		BalanceQueryToken:  "secret-token-abc",
	})

	// clearChannelInfo redacts plaintext token and sets configured flag
	displayed := *origin
	clearChannelInfo(&displayed)
	displayedSettings := displayed.GetOtherSettings()
	assert.Empty(t, displayedSettings.BalanceQueryToken)
	assert.True(t, displayedSettings.BalanceQueryTokenConfigured)
	assert.Equal(t, "100", displayedSettings.BalanceQueryUserID)

	// Leaving token blank with configured=true preserves existing token
	keep := &model.Channel{}
	keep.SetOtherSettings(dto.ChannelOtherSettings{
		BalanceQueryUserID:          " 100 ",
		BalanceQueryToken:           "",
		BalanceQueryTokenConfigured: true,
	})
	sanitizeAndMergeBalanceQuerySettings(keep, origin)
	keepSettings := keep.GetOtherSettings()
	assert.Equal(t, "secret-token-abc", keepSettings.BalanceQueryToken)
	assert.False(t, keepSettings.BalanceQueryTokenConfigured)
	assert.Equal(t, "100", keepSettings.BalanceQueryUserID)

	// Explicitly clearing configured=false removes stored token
	cleared := &model.Channel{}
	cleared.SetOtherSettings(dto.ChannelOtherSettings{
		BalanceQueryUserID:          "100",
		BalanceQueryToken:           "",
		BalanceQueryTokenConfigured: false,
	})
	sanitizeAndMergeBalanceQuerySettings(cleared, origin)
	clearedSettings := cleared.GetOtherSettings()
	assert.Empty(t, clearedSettings.BalanceQueryToken)
	assert.False(t, clearedSettings.BalanceQueryTokenConfigured)
}
