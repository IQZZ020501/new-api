package service

import (
	"math"
	"sync"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func setupRefundTest(t *testing.T) {
	t.Helper()
	truncate(t)
	require.NoError(t, model.DB.AutoMigrate(&model.OperationsRefundBatch{}, &model.OperationsRefundItem{}))
	t.Cleanup(func() {
		require.NoError(t, model.DB.Where("id > 0").Delete(&model.OperationsRefundItem{}).Error)
		require.NoError(t, model.DB.Where("id > 0").Delete(&model.OperationsRefundBatch{}).Error)
	})
}

func TestOperationsBatchRefundPreviewExecuteAndIdempotency(t *testing.T) {
	setupRefundTest(t)
	// Seed Root user (id=1) and normal customer (id=2)
	rootUser := &model.User{Id: 1, Username: "rootadmin", AffCode: "root1", Role: common.RoleRootUser, Quota: 5000000, UsedQuota: 1000000}
	customer := &model.User{Id: 2, Username: "alice", AffCode: "alice2", Role: common.RoleCommonUser, Quota: 1000000, UsedQuota: 2000000}
	require.NoError(t, model.DB.Create(rootUser).Error)
	require.NoError(t, model.DB.Create(customer).Error)

	// Seed consume logs in window [1000, 2000]
	require.NoError(t, model.LOG_DB.Create(&[]model.Log{
		// Eligible customer log #1: $2.00
		{UserId: 2, Username: "alice", Type: model.LogTypeConsume, CreatedAt: 1200, ChannelId: 28, Group: "OpenAI", ModelName: "gpt-6.3-astra", Quota: 1000000, Other: `{"billing_source":"wallet","group_ratio":1.3,"admin_info":{"local_count_tokens":true}}`},
		// Eligible customer log #2: $1.00
		{UserId: 2, Username: "alice", Type: model.LogTypeConsume, CreatedAt: 1500, ChannelId: 28, Group: "OpenAI", ModelName: "gpt-6.3-astra", Quota: 500000, Other: `{"billing_source":"wallet","group_ratio":1.3,"admin_info":{"local_count_tokens":true}}`},
		// Root log: skipped when ExcludeRoot=true
		{UserId: 1, Username: "rootadmin", Other: `{"billing_source":"wallet","admin_info":{"local_count_tokens":true}}`, Type: model.LogTypeConsume, CreatedAt: 1300, ChannelId: 28, Group: "OpenAI", ModelName: "gpt-6.3-astra", Quota: 1000000},
		// Subscription log: skipped
		{UserId: 2, Username: "alice", Type: model.LogTypeConsume, CreatedAt: 1400, ChannelId: 28, Group: "OpenAI", ModelName: "gpt-6.3-astra", Quota: 500000, Other: `{"billing_source":"subscription"}`},
		// Outside time window: skipped
		{UserId: 2, Username: "alice", Type: model.LogTypeConsume, CreatedAt: 2500, ChannelId: 28, Group: "OpenAI", ModelName: "gpt-6.3-astra", Quota: 500000},
	}).Error)

	// 1. Preview 50% rebate
	preview, err := PreviewOperationsBatchRefund(t.Context(), 1, OperationsRefundRequest{
		StartTimestamp: 1000,
		EndTimestamp:   2000,
		ChannelId:      28,
		RefundRatio:    0.5,
	})
	require.NoError(t, err)
	assert.Equal(t, 2, preview.MatchedLogs)
	assert.Equal(t, 1, preview.SkippedRootLogs)
	assert.Equal(t, 1, preview.SkippedSubLogs)
	assert.Equal(t, 1, preview.AffectedUsers)
	assert.Equal(t, int64(750000), preview.TotalRefundQuota)
	assert.InDelta(t, 1.50, preview.TotalRefundUSD, 0.0001)

	// 2. Execute 50% rebate
	execRes, err := ExecuteOperationsBatchRefund(t.Context(), 1, "rootadmin", OperationsRefundRequest{
		StartTimestamp: 1000,
		EndTimestamp:   2000,
		ChannelId:      28,
		RefundRatio:    0.5,
		PreviewToken:   preview.PreviewToken,
		Reason:         "渠道 #28 异常计费退还 50%",
	})
	require.NoError(t, err)
	assert.NotEmpty(t, execRes.BatchId)
	assert.Equal(t, 2, execRes.MatchedLogs)
	assert.Equal(t, int64(750000), execRes.TotalRefundQuota)

	// Verify alice's quota increased by 750,000 and used_quota decreased by 750,000
	var updated model.User
	require.NoError(t, model.DB.First(&updated, 2).Error)
	assert.Equal(t, 1750000, updated.Quota)
	assert.Equal(t, 1250000, updated.UsedQuota)

	// Verify standard LogTypeRefund record written
	var refundLogs []model.Log
	require.NoError(t, model.LOG_DB.Where("type = ?", model.LogTypeRefund).Find(&refundLogs).Error)
	require.Len(t, refundLogs, 2)
	assert.ElementsMatch(t, []int{500000, 250000}, []int{refundLogs[0].Quota, refundLogs[1].Quota})
	assert.Equal(t, 28, refundLogs[0].ChannelId)
	assert.Equal(t, "OpenAI", refundLogs[0].Group)

	// 3. Re-running preview on same window shows 0 eligible and 2 already_refunded
	previewAgain, err := PreviewOperationsBatchRefund(t.Context(), 1, OperationsRefundRequest{
		StartTimestamp: 1000,
		EndTimestamp:   2000,
		ChannelId:      28,
		RefundRatio:    1.0,
	})
	require.NoError(t, err)
	assert.Equal(t, 0, previewAgain.MatchedLogs)
	assert.Equal(t, 2, previewAgain.AlreadyRefundedLogs)

	// 4. Re-executing fails cleanly with no double refund
	_, err = ExecuteOperationsBatchRefund(t.Context(), 1, "rootadmin", OperationsRefundRequest{
		StartTimestamp: 1000,
		EndTimestamp:   2000,
		ChannelId:      28,
		RefundRatio:    0.5,
		PreviewToken:   preview.PreviewToken,
		Reason:         "duplicate attempt",
	})
	require.ErrorIs(t, err, model.ErrRefundConflict)
}

func TestOperationsRefundRestrictsAnomaliesToVerifiedWalletCharges(t *testing.T) {
	setupRefundTest(t)
	seedUser(t, 2, 100)
	var logs []model.Log
	for _, other := range []string{
		`{"billing_source":"wallet","admin_info":{"local_count_tokens":true}}`,
		`{"billing_source":"wallet"}`,
		`{"billing_source":"wallet","admin_info":{"local_count_tokens":true},"is_task":true}`,
		`{"billing_source":"wallet","admin_info":{"local_count_tokens":true,"task_submitted_at":100}}`,
		`{"billing_source":"wallet","admin_info":{"local_count_tokens":true},"task_id":"failed"}`,
		`{"billing_source":"wallet","admin_info":{"local_count_tokens":true},"pre_consumed_quota":1}`,
		`{"billing_source":"subscription","admin_info":{"local_count_tokens":true}}`,
		`{"admin_info":{"local_count_tokens":true}}`,
		`{"billing_source":"wallet","admin_info":{"local_count_tokens":true},"subscription_id":5}`,
		`{"billing_source":"wallet","admin_info":{"local_count_tokens":true},"wallet_quota_deducted":0}`,
		`{bad`,
	} {
		logs = append(logs, model.Log{UserId: 2, CreatedAt: 100, Type: model.LogTypeConsume, Quota: 40, Other: other})
	}
	require.NoError(t, model.LOG_DB.Create(&logs).Error)
	req := OperationsRefundRequest{StartTimestamp: 90, EndTimestamp: 110, RefundRatio: 1, Reason: "correction"}
	preview, err := PreviewOperationsBatchRefund(t.Context(), 1, req)
	require.NoError(t, err)
	assert.Equal(t, 1, preview.MatchedLogs)
	assert.Equal(t, int64(40), preview.TotalRefundQuota)
	_, err = ExecuteOperationsBatchRefund(t.Context(), 1, "root", req)
	require.ErrorIs(t, err, ErrInvalidRefundRequest)
}

const walletAnomaly = `{"billing_source":"wallet","admin_info":{"local_count_tokens":true}}`

func seedRefundCharge(t *testing.T) OperationsRefundRequest {
	t.Helper()
	setupRefundTest(t)
	require.NoError(t, model.DB.Create(&model.User{Id: 2, Username: "buyer", Quota: 900, UsedQuota: 100}).Error)
	require.NoError(t, model.DB.Create(&model.Token{Id: 3, UserId: 2, UsedQuota: 100, Status: common.TokenStatusExhausted, Name: "one", Key: "test-refund"}).Error)
	require.NoError(t, model.LOG_DB.Create(&model.Log{
		UserId: 2, Username: "buyer", TokenId: 3, TokenName: "one", Type: model.LogTypeConsume,
		RequestId: "request-a", ChannelId: 7, CreatedAt: 100, Quota: 50, Other: walletAnomaly,
	}).Error)
	req := OperationsRefundRequest{StartTimestamp: 90, EndTimestamp: 110, RefundRatio: 0.29, Reason: "incorrect estimate", Category: AnomalyLocalEstimated}
	preview, err := PreviewOperationsBatchRefund(t.Context(), 1, req)
	require.NoError(t, err)
	require.Equal(t, int64(15), preview.TotalRefundQuota, "29%% of 50 should round up")
	require.NotEmpty(t, preview.PreviewToken)
	req.PreviewToken = preview.PreviewToken
	return req
}

func TestOperationsRefundRejectsChangedScopeOrCharge(t *testing.T) {
	req := seedRefundCharge(t)
	for _, change := range []struct {
		name  string
		apply func(*OperationsRefundRequest)
	}{
		{"ratio", func(r *OperationsRefundRequest) { r.RefundRatio = 1 }},
		{"same log but new scope", func(r *OperationsRefundRequest) { r.ChannelId = 7 }},
		{"category", func(r *OperationsRefundRequest) { r.Category = "all" }},
		{"expired", func(r *OperationsRefundRequest) { r.PreviewToken = "1.expired" }},
	} {
		t.Run(change.name, func(t *testing.T) {
			changed := req
			change.apply(&changed)
			_, err := ExecuteOperationsBatchRefund(t.Context(), 1, "root", changed)
			require.ErrorIs(t, err, model.ErrRefundConflict)
		})
	}
	// The total and count still match, but a different token would receive the funds.
	require.NoError(t, model.LOG_DB.Model(&model.Log{}).Where("request_id = ?", "request-a").Update("token_id", 0).Error)
	_, err := ExecuteOperationsBatchRefund(t.Context(), 1, "root", req)
	require.ErrorIs(t, err, model.ErrRefundConflict)
	assert.Equal(t, 900, getUserQuota(t, 2))
	assert.Equal(t, 0, getTokenRemainQuota(t, 3))
}

func TestOperationsRefundSkipsReversedChargesAndOtherCategories(t *testing.T) {
	req := seedRefundCharge(t)
	require.NoError(t, model.LOG_DB.Create(&[]model.Log{
		{UserId: 2, Type: model.LogTypeRefund, CreatedAt: 150, Quota: 50, RequestId: "request-a"},
		{UserId: 2, Type: model.LogTypeConsume, CreatedAt: 110, Quota: 70, RequestId: "request-b", Other: `{"billing_source":"wallet","stream_status":{"disconnect_usage":"reported"}}`},
	}).Error)
	preview, err := PreviewOperationsBatchRefund(t.Context(), 1, req)
	require.NoError(t, err)
	assert.Equal(t, 1, preview.AlreadyRefundedLogs)
	assert.Empty(t, preview.PreviewToken)
	assert.Zero(t, preview.MatchedLogs)
	_, err = ExecuteOperationsBatchRefund(t.Context(), 1, "root", req)
	require.ErrorIs(t, err, model.ErrRefundConflict)
}

func TestOperationsRefundConcurrentConfirmationsCreditWalletAndExhaustedKeyOnce(t *testing.T) {
	req := seedRefundCharge(t)
	var wg sync.WaitGroup
	results := make(chan error, 2)
	for range 2 {
		wg.Go(func() {
			_, err := ExecuteOperationsBatchRefund(t.Context(), 1, "root", req)
			results <- err
		})
	}
	wg.Wait()
	close(results)
	successes := 0
	for err := range results {
		if err == nil {
			successes++
		} else {
			assert.ErrorIs(t, err, model.ErrRefundConflict)
		}
	}
	require.Equal(t, 1, successes)
	var user model.User
	require.NoError(t, model.DB.First(&user, 2).Error)
	assert.Equal(t, 915, user.Quota)
	assert.Equal(t, 85, user.UsedQuota)
	var token model.Token
	require.NoError(t, model.DB.First(&token, 3).Error)
	assert.Equal(t, 15, token.RemainQuota)
	assert.Equal(t, 85, token.UsedQuota)
	assert.Equal(t, common.TokenStatusEnabled, token.Status)
	var logs []model.Log
	require.NoError(t, model.LOG_DB.Where("type = ?", model.LogTypeRefund).Find(&logs).Error)
	require.Len(t, logs, 1)
	assert.Equal(t, 3, logs[0].TokenId)
	assert.Equal(t, 15, logs[0].Quota)
}

func TestOperationsRefundRollsBackTheWholeBatch(t *testing.T) {
	for _, tc := range []struct {
		name string
		sql  string
	}{
		{"missing buyer", "UPDATE users SET deleted_at = CURRENT_TIMESTAMP WHERE id = 2"},
		{"wrong token owner", "UPDATE tokens SET user_id = 4 WHERE id = 3"},
		{"deleted token", "UPDATE tokens SET deleted_at = CURRENT_TIMESTAMP WHERE id = 3"},
		{"wallet overflow", "UPDATE users SET quota = 2147483640 WHERE id = 2"},
		{"token overflow", "UPDATE tokens SET remain_quota = 2147483640 WHERE id = 3"},
		{"unposted token usage", "UPDATE tokens SET used_quota = 0 WHERE id = 3"},
		{"newly promoted root", "UPDATE users SET role = 100 WHERE id = 2"},
		{"log write error", "CREATE TRIGGER fail_refund BEFORE INSERT ON logs BEGIN SELECT RAISE(ABORT, 'log unavailable'); END"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := seedRefundCharge(t)
			require.NoError(t, model.DB.Exec(tc.sql).Error)
			if tc.name == "log write error" {
				t.Cleanup(func() { require.NoError(t, model.DB.Exec("DROP TRIGGER fail_refund").Error) })
			}
			var userBefore, userAfter model.User
			var tokenBefore, tokenAfter model.Token
			require.NoError(t, model.DB.Unscoped().First(&userBefore, 2).Error)
			require.NoError(t, model.DB.Unscoped().First(&tokenBefore, 3).Error)
			_, err := ExecuteOperationsBatchRefund(t.Context(), 1, "root", req)
			switch tc.name {
			case "log write error":
				require.ErrorContains(t, err, "log unavailable")
			case "newly promoted root":
				require.ErrorIs(t, err, model.ErrRefundConflict)
			default:
				require.ErrorIs(t, err, model.ErrRefundAccount)
			}
			require.NoError(t, model.DB.Unscoped().First(&userAfter, 2).Error)
			require.NoError(t, model.DB.Unscoped().First(&tokenAfter, 3).Error)
			assert.Equal(t, userBefore.Quota, userAfter.Quota)
			assert.Equal(t, userBefore.UsedQuota, userAfter.UsedQuota)
			assert.Equal(t, tokenBefore.RemainQuota, tokenAfter.RemainQuota)
			assert.Equal(t, tokenBefore.UsedQuota, tokenAfter.UsedQuota)
			assert.Equal(t, tokenBefore.Status, tokenAfter.Status)
			for _, table := range []any{&model.OperationsRefundItem{}, &model.OperationsRefundBatch{}} {
				var count int64
				require.NoError(t, model.DB.Model(table).Count(&count).Error)
				assert.Zero(t, count)
			}
		})
	}
}

func TestOperationsRefundSeparateLogDBRecoversWithoutCreditingAgain(t *testing.T) {
	oldDB := model.LOG_DB
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	model.LOG_DB = db
	t.Cleanup(func() {
		model.LOG_DB = oldDB
		require.NoError(t, sqlDB.Close())
	})
	require.NoError(t, db.AutoMigrate(&model.Log{}))
	req := seedRefundCharge(t)
	require.NoError(t, db.Exec("CREATE TRIGGER fail_refund BEFORE INSERT ON logs BEGIN SELECT RAISE(ABORT, 'log unavailable'); END").Error)
	result, err := ExecuteOperationsBatchRefund(t.Context(), 1, "root", req)
	require.NoError(t, err)
	require.True(t, result.LogsPending)
	history, err := model.ListOperationsRefundBatches(50)
	require.NoError(t, err)
	require.Len(t, history, 1)
	assert.True(t, history[0].LogsPending)
	require.NoError(t, db.Exec("DROP TRIGGER fail_refund").Error)
	require.NoError(t, model.SyncOperationsRefundLogs(t.Context(), result.BatchId))
	// Simulate a crash after the remote insert but before the main commit.
	require.NoError(t, model.DB.Model(&model.OperationsRefundBatch{}).Where("batch_id = ?", result.BatchId).Update("logs_pending", true).Error)
	require.NoError(t, model.SyncOperationsRefundLogs(t.Context(), result.BatchId))
	history, err = model.ListOperationsRefundBatches(50)
	require.NoError(t, err)
	require.Len(t, history, 1)
	assert.False(t, history[0].LogsPending)
	var logs []model.Log
	require.NoError(t, db.Where("type = ?", model.LogTypeRefund).Find(&logs).Error)
	require.Len(t, logs, 1)
	assert.Equal(t, 15, logs[0].Quota)
	assert.Equal(t, 915, getUserQuota(t, 2))
	assert.Equal(t, 15, getTokenRemainQuota(t, 3))
}

func TestOperationsRefundRejectsInvalidInput(t *testing.T) {
	for _, ratio := range []float64{0, -1, 0.005, 0.012, 1.01, math.NaN(), math.Inf(1)} {
		_, err := PreviewOperationsBatchRefund(t.Context(), 1, OperationsRefundRequest{StartTimestamp: 1, EndTimestamp: 2, RefundRatio: ratio})
		assert.ErrorIs(t, err, ErrInvalidRefundRequest)
	}
	for _, req := range []OperationsRefundRequest{
		{StartTimestamp: 2, EndTimestamp: 2, RefundRatio: 1},
		{StartTimestamp: 1, EndTimestamp: 2 + MaxBatchRefundRangeSeconds, RefundRatio: 1},
		{StartTimestamp: 1, EndTimestamp: 2, RefundRatio: 1, Category: "unknown"},
		{StartTimestamp: 1, EndTimestamp: 2, RefundRatio: 1, ChannelId: -1},
	} {
		_, err := PreviewOperationsBatchRefund(t.Context(), 1, req)
		assert.ErrorIs(t, err, ErrInvalidRefundRequest)
	}
}

func TestOperationsRefundUsesStableRequestsForClickHouseLogs(t *testing.T) {
	setupRefundTest(t)
	oldType := common.LogDatabaseType()
	common.SetLogDatabaseType(common.DatabaseTypeClickHouse)
	t.Cleanup(func() { common.SetLogDatabaseType(oldType) })
	require.NoError(t, model.DB.Create(&model.User{Id: 2, Username: "buyer", Quota: 100, UsedQuota: 100}).Error)
	for _, id := range []string{"first", "second", "", "ambiguous", "ambiguous"} {
		require.NoError(t, model.LOG_DB.Create(&model.Log{
			RequestId: id, UserId: 2, Type: model.LogTypeConsume, CreatedAt: 100, Quota: 10, Other: walletAnomaly,
		}).Error)
	}
	req := OperationsRefundRequest{StartTimestamp: 90, EndTimestamp: 110, RefundRatio: 1, Reason: "correction"}
	preview, err := PreviewOperationsBatchRefund(t.Context(), 1, req)
	require.NoError(t, err)
	require.Equal(t, 2, preview.MatchedLogs)
	assert.Equal(t, 3, preview.SkippedUnsafeLogs)
	req.PreviewToken = preview.PreviewToken

	// Simulate different numeric row IDs on the second read.
	require.NoError(t, model.LOG_DB.Exec("UPDATE logs SET id = id + 100 WHERE type = ?", model.LogTypeConsume).Error)
	_, err = ExecuteOperationsBatchRefund(t.Context(), 1, "root", req)
	require.NoError(t, err)
	assert.Equal(t, 120, getUserQuota(t, 2))
	preview, err = PreviewOperationsBatchRefund(t.Context(), 1, req)
	require.NoError(t, err)
	assert.Zero(t, preview.MatchedLogs)
	assert.Equal(t, 2, preview.AlreadyRefundedLogs)
}

func TestOperationsRefundReversesChargesAcrossHistoricalRates(t *testing.T) {
	setupRefundTest(t)
	require.NoError(t, model.DB.Create(&model.User{Id: 2, Username: "buyer", UsedQuota: 1000000}).Error)
	require.NoError(t, model.LOG_DB.Create(&[]model.Log{
		{UserId: 2, Type: model.LogTypeConsume, CreatedAt: 10, ChannelId: 7, Group: "promo", ModelName: "model", Quota: 500000,
			Other: `{"billing_source":"wallet","group_ratio":0.5,"admin_info":{"usage_billing_path":"local"}}`},
		{UserId: 2, Type: model.LogTypeConsume, CreatedAt: 20, ChannelId: 7, Group: "promo", ModelName: "model", Quota: 500000,
			Other: `{"billing_source":"wallet","group_ratio":1,"admin_info":{"usage_billing_path":"local"}}`},
	}).Error)
	req := OperationsRefundRequest{StartTimestamp: 10, EndTimestamp: 20, RefundRatio: 1, Reason: "correction"}
	preview, err := PreviewOperationsBatchRefund(t.Context(), 1, req)
	require.NoError(t, err)
	require.Equal(t, 2, preview.MatchedLogs)
	req.PreviewToken = preview.PreviewToken
	result, err := ExecuteOperationsBatchRefund(t.Context(), 1, "root", req)
	require.NoError(t, err)
	before := model.DefaultOperationsCostConfig()
	before.ChannelCosts[7] = model.ChannelCostRule{UpstreamRMBPerUSD: 1, UpstreamMultiplier: 0.10}
	after := model.DefaultOperationsCostConfig()
	after.EffectiveFrom = 20
	after.SiteRMBPerUSD = 0.40
	after.ChannelCosts[7] = model.ChannelCostRule{UpstreamRMBPerUSD: 1, UpstreamMultiplier: 0.30}
	rows, err := model.GetOperationLogs(t.Context(), model.OperationLogQuery{ChannelId: 7})
	require.NoError(t, err)
	defer rows.Close()
	overview, _ := BuildOperationsAnalytics(rows.All, nil, []*model.OperationsCostConfig{before, after}, 10, result.CreatedAt)
	require.NoError(t, rows.Err())
	assert.Equal(t, 2, overview.Summary.TotalRequests)
	assert.Zero(t, overview.Summary.RevenueRMB)
	require.NotNil(t, overview.Summary.CostRMB)
	assert.Zero(t, *overview.Summary.CostRMB)
}

func TestOperationsRefundRejectsOversizedWindowWithoutPartialCredit(t *testing.T) {
	setupRefundTest(t)
	// One more than the preview limit, including ordinary wallet charges.
	require.NoError(t, model.LOG_DB.Exec(`
		WITH RECURSIVE charges(n) AS (
			SELECT 1 UNION ALL SELECT n + 1 FROM charges WHERE n < 20001
		)
		INSERT INTO logs (user_id, created_at, type, quota, other)
		SELECT 2, 100, ?, 1, CASE WHEN n = 1 THEN ? ELSE '{"billing_source":"wallet"}' END FROM charges`,
		model.LogTypeConsume, walletAnomaly).Error)
	req := OperationsRefundRequest{StartTimestamp: 90, EndTimestamp: 110, RefundRatio: 1}
	preview, err := PreviewOperationsBatchRefund(t.Context(), 1, req)
	require.NoError(t, err)
	assert.True(t, preview.Truncated)
	assert.Empty(t, preview.PreviewToken)
}
