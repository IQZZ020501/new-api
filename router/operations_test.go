package router

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func operationsRouter(t *testing.T) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)
	oldDB, oldLog, oldRedis := model.DB, model.LOG_DB, common.RedisEnabled
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() {
		model.DB, model.LOG_DB, common.RedisEnabled = oldDB, oldLog, oldRedis
		sqlDB.Close()
	})
	model.DB, model.LOG_DB, common.RedisEnabled = db, db, false
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Log{}, &model.Option{}, &model.Channel{}, &model.OperationsCostVersion{}, &model.OperationsRefundBatch{}, &model.OperationsRefundItem{}))
	engine := gin.New()
	SetApiRouter(engine)
	return engine
}

func TestOperationsAccessByRole(t *testing.T) {
	engine := operationsRouter(t)
	for _, actor := range []struct {
		name string
		role int
	}{
		{"guest", 0}, {"member", common.RoleCommonUser}, {"admin", common.RoleAdminUser}, {"root", common.RoleRootUser},
	} {
		token := "operations-test-" + actor.name
		if actor.role != 0 {
			require.NoError(t, model.DB.Create(&model.User{Username: actor.name, Role: actor.role, Status: common.UserStatusEnabled, Group: "default", AuthVersion: 1, AffCode: actor.name, AccessToken: &token}).Error)
		}
		for _, tc := range []struct {
			method, path string
			minimum      int
			body         string
			status       int
		}{
			{"GET", "overview", common.RoleRootUser, "", http.StatusOK},
			{"GET", "channel-profit", common.RoleRootUser, "", http.StatusOK},
			{"GET", "cost-config", common.RoleRootUser, "", http.StatusOK},
			{"PUT", "cost-config", common.RoleRootUser, `{"revision":0,"site_rmb_per_usd":0.25,"currency_symbol":"¥","internal_groups":[],"channel_costs":{}}`, http.StatusOK},
			{"GET", "refund/history", common.RoleRootUser, "", http.StatusOK},
			{"POST", "refund/preview", common.RoleRootUser, `{"start_timestamp":100,"end_timestamp":200,"category":"all","refund_ratio":1}`, http.StatusOK},
			{"POST", "refund/execute", common.RoleRootUser, `{"start_timestamp":100,"end_timestamp":200,"category":"all","refund_ratio":1,"reason":"test"}`, http.StatusBadRequest},
			{"GET", "speed-analysis", common.RoleAdminUser, "", http.StatusOK},
			{"GET", "anomalies", common.RoleAdminUser, "", http.StatusOK},
		} {
			t.Run(actor.name+"/"+tc.method+"/"+tc.path, func(t *testing.T) {
				req := httptest.NewRequest(tc.method, "/api/operations/"+tc.path, strings.NewReader(tc.body))
				req.Header.Set("Content-Type", "application/json")
				if actor.role != 0 {
					req.Header.Set("Authorization", "Bearer "+token)
				}
				rec := httptest.NewRecorder()
				engine.ServeHTTP(rec, req)
				if actor.role == 0 {
					assert.Equal(t, http.StatusUnauthorized, rec.Code)
					return
				}
				if actor.role < tc.minimum {
					assert.Equal(t, http.StatusForbidden, rec.Code)
					return
				}
				require.Equal(t, tc.status, rec.Code, rec.Body.String())
				var body struct {
					Success bool `json:"success"`
				}
				require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &body))
				assert.Equal(t, tc.status == http.StatusOK, body.Success, rec.Body.String())
			})
		}
	}
}

func TestOperationsBatchRefundHTTPPreviewExecuteHistoryAndPreviewBinding(t *testing.T) {
	engine := operationsRouter(t)
	oldUnit := common.QuotaPerUnit
	common.QuotaPerUnit = 100000
	t.Cleanup(func() { common.QuotaPerUnit = oldUnit })

	rootToken, secondRootToken := "operations-refund-root", "operations-refund-second-root"
	require.NoError(t, model.DB.Create(&[]model.User{
		{Username: "root1", AffCode: "root1", Role: common.RoleRootUser, Status: common.UserStatusEnabled, AuthVersion: 1, AccessToken: &rootToken},
		{Username: "root2", AffCode: "root2", Role: common.RoleRootUser, Status: common.UserStatusEnabled, AuthVersion: 1, AccessToken: &secondRootToken},
	}).Error)
	customerUser := model.User{Username: "customer", AffCode: "customer", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, Quota: 10000, UsedQuota: 3000}
	require.NoError(t, model.DB.Create(&customerUser).Error)

	// "all" covers all anomaly categories, excluding normal wallet charges.
	require.NoError(t, model.LOG_DB.Create(&[]model.Log{
		{UserId: customerUser.Id, Username: customerUser.Username, CreatedAt: 1200, Type: model.LogTypeConsume, Quota: 1000, ChannelId: 28, RequestId: "refund-anomaly",
			Other: `{"billing_source":"wallet","admin_info":{"local_count_tokens":true}}`},
		{UserId: customerUser.Id, Username: customerUser.Username, CreatedAt: 1300, Type: model.LogTypeConsume, Quota: 2000, ChannelId: 28, RequestId: "refund-normal",
			Other: `{"billing_source":"wallet"}`},
	}).Error)

	request := func(token, method, path, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "/api/operations/"+path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		return rec
	}

	payload := gin.H{"start_timestamp": 1000, "end_timestamp": 2000, "refund_ratio": 0.5, "exclude_root": false, "category": "all"}
	previewBody, err := common.Marshal(payload)
	require.NoError(t, err)
	previewRec := request(rootToken, http.MethodPost, "refund/preview", string(previewBody))
	require.Equal(t, http.StatusOK, previewRec.Code, previewRec.Body.String())
	var preview struct {
		Success bool `json:"success"`
		Data    struct {
			PreviewToken string `json:"preview_token"`
			MatchedLogs  int    `json:"matched_logs"`
			RefundQuota  int64  `json:"total_refund_quota"`
			ExcludeRoot  bool   `json:"exclude_root"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(previewRec.Body.Bytes(), &preview))
	require.True(t, preview.Success, previewRec.Body.String())
	require.NotEmpty(t, preview.Data.PreviewToken)
	assert.Equal(t, 1, preview.Data.MatchedLogs)
	assert.Equal(t, int64(500), preview.Data.RefundQuota)
	assert.False(t, preview.Data.ExcludeRoot)

	// The preview is bound to the Root identity that created it.
	payload["reason"] = "local estimate correction"
	payload["preview_token"] = preview.Data.PreviewToken
	executeBody, err := common.Marshal(payload)
	require.NoError(t, err)
	boundPayload := string(executeBody)
	secondRootRec := request(secondRootToken, http.MethodPost, "refund/execute", boundPayload)
	assert.Equal(t, http.StatusConflict, secondRootRec.Code, secondRootRec.Body.String())

	// An account with insufficient posted usage cannot be credited. After
	// the pending usage is posted, the same charge can still be refunded.
	require.NoError(t, model.DB.Model(&customerUser).Update("used_quota", 0).Error)
	unposted := request(rootToken, http.MethodPost, "refund/execute", boundPayload)
	require.Equal(t, http.StatusUnprocessableEntity, unposted.Code, unposted.Body.String())
	require.NoError(t, model.DB.Model(&customerUser).Update("used_quota", 3000).Error)

	executeRec := request(rootToken, http.MethodPost, "refund/execute", boundPayload)
	require.Equal(t, http.StatusOK, executeRec.Code, executeRec.Body.String())
	var executed struct {
		Success bool `json:"success"`
		Data    struct {
			RefundQuota int64 `json:"total_refund_quota"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(executeRec.Body.Bytes(), &executed))
	require.True(t, executed.Success, executeRec.Body.String())
	assert.Equal(t, int64(500), executed.Data.RefundQuota)

	staleRec := request(rootToken, http.MethodPost, "refund/execute", boundPayload)
	assert.Equal(t, http.StatusConflict, staleRec.Code, staleRec.Body.String())

	var refundLogs []model.Log
	require.NoError(t, model.LOG_DB.Where("type = ?", model.LogTypeRefund).Find(&refundLogs).Error)
	require.Len(t, refundLogs, 1)
	assert.Equal(t, 500, refundLogs[0].Quota)

	var customer model.User
	require.NoError(t, model.DB.First(&customer, customerUser.Id).Error)
	assert.Equal(t, 10500, customer.Quota)
	assert.Equal(t, 2500, customer.UsedQuota)

	// Historic amounts use the snapshot, while older quota-only records must
	// remain visible even if the site unit has changed.
	common.QuotaPerUnit = 200000
	require.NoError(t, model.DB.Create(&model.OperationsRefundBatch{
		BatchId: "old", OperatorId: 1, TotalRefundQuota: 500, CreatedAt: 1, RefundRatio: 1,
	}).Error)
	historyRec := request(rootToken, http.MethodGet, "refund/history", "")
	require.Equal(t, http.StatusOK, historyRec.Code, historyRec.Body.String())
	var history struct {
		Success bool `json:"success"`
		Data    []struct {
			ExcludeRoot    *bool   `json:"exclude_root"`
			TotalRefundUSD float64 `json:"total_refund_usd"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(historyRec.Body.Bytes(), &history))
	require.True(t, history.Success, historyRec.Body.String())
	require.Len(t, history.Data, 2)
	assert.Equal(t, 0.0025, history.Data[1].TotalRefundUSD)
	require.NotNil(t, history.Data[0].ExcludeRoot)
	assert.False(t, *history.Data[0].ExcludeRoot)
	assert.Equal(t, 0.005, history.Data[0].TotalRefundUSD)
}

func TestOperationsReportUsesNetChargesAndRejectsIncompleteOrStaleCostConfig(t *testing.T) {
	engine := operationsRouter(t)
	token := "operations-test-root"
	require.NoError(t, model.DB.Create(&model.User{Username: "ops", Role: common.RoleRootUser, Status: common.UserStatusEnabled, AccessToken: &token, AuthVersion: 1}).Error)
	require.NoError(t, model.LOG_DB.Create(&[]model.Log{
		{Type: model.LogTypeConsume, CreatedAt: 100, ChannelId: 7, Group: "promo", Quota: 1000000, Other: `{"group_ratio":0.5}`},
		{Type: model.LogTypeRefund, CreatedAt: 120, ChannelId: 7, Group: "promo", Quota: 500000, Other: `{"group_ratio":0.5}`},
		{Type: model.LogTypeConsume, CreatedAt: 110, ChannelId: 7, Group: "other", Quota: 3000000},
	}).Error)
	request := func(method, path, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "/api/operations/"+path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		return rec
	}
	missing := request("PUT", "cost-config", `{"revision":0,"internal_groups":[],"channel_costs":{}}`)
	require.Equal(t, http.StatusBadRequest, missing.Code)
	const update = `{"revision":0,"site_rmb_per_usd":0.25,"currency_symbol":"¥","internal_groups":[],"channel_costs":{"7":{"upstream_rmb_per_usd":1,"upstream_multiplier":0.1,"billing_basis":"base_usd"}}}`
	missingMultiplier := strings.Replace(update, `"upstream_multiplier":0.1,`, "", 1)
	require.Equal(t, http.StatusBadRequest, request("PUT", "cost-config", missingMultiplier).Code)
	require.Equal(t, http.StatusOK, request("PUT", "cost-config", update).Code)
	require.Equal(t, http.StatusConflict, request("PUT", "cost-config", update).Code)
	for _, path := range []string{"overview", "channel-profit"} {
		rec := request("GET", path+"?start_timestamp=90&end_timestamp=140&group=promo", "")
		var res struct {
			Success bool `json:"success"`
			Data    struct {
				Summary struct {
					Requests int      `json:"total_requests"`
					Revenue  float64  `json:"revenue_rmb"`
					Profit   *float64 `json:"gross_profit_rmb"`
				} `json:"summary"`
			} `json:"data"`
		}
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &res))
		require.True(t, res.Success, rec.Body.String())
		assert.Equal(t, 1, res.Data.Summary.Requests)
		assert.Equal(t, .25, res.Data.Summary.Revenue)
		require.NotNil(t, res.Data.Summary.Profit)
		assert.Equal(t, .05, *res.Data.Summary.Profit)
	}
}
