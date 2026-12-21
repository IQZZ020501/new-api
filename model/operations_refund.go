package model

import (
	"context"
	"errors"
	"maps"
	"slices"

	"github.com/QuantumNous/new-api/common"

	sqlitedriver "github.com/glebarez/go-sqlite"
	"github.com/go-sql-driver/mysql"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
)

// OperationsRefundBatch records an audited Root-executed batch rollback/refund
// across a specified time window and optional filters.
type OperationsRefundBatch struct {
	Id               int     `json:"id" gorm:"primaryKey;autoIncrement"`
	BatchId          string  `json:"batch_id" gorm:"type:varchar(64);unique;not null"`
	OperatorId       int     `json:"operator_id" gorm:"index;not null"`
	OperatorName     string  `json:"operator_name" gorm:"type:varchar(128)"`
	StartTimestamp   int64   `json:"start_timestamp" gorm:"bigint;not null"`
	EndTimestamp     int64   `json:"end_timestamp" gorm:"bigint;not null"`
	ChannelId        int     `json:"channel_id" gorm:"default:0"`
	ModelName        string  `json:"model_name" gorm:"type:varchar(128)"`
	Group            string  `json:"group" gorm:"type:varchar(64)"`
	Username         string  `json:"username" gorm:"type:varchar(128)"`
	RefundRatio      float64 `json:"refund_ratio" gorm:"not null"`
	ExcludeRoot      bool    `json:"exclude_root"`
	Category         string  `json:"category" gorm:"type:varchar(64)"`
	TotalRefundUSD   float64 `json:"total_refund_usd"`
	LogsPending      bool    `json:"logs_pending" gorm:"index"`
	Reason           string  `json:"reason" gorm:"type:varchar(255)"`
	AffectedUsers    int     `json:"affected_users" gorm:"default:0"`
	MatchedLogs      int     `json:"matched_logs" gorm:"default:0"`
	TotalRefundQuota int64   `json:"total_refund_quota" gorm:"bigint;default:0"`
	CreatedAt        int64   `json:"created_at" gorm:"bigint;index;not null"`
}

// OperationsRefundItem guarantees idempotency at the database level:
// use the primary key for SQL logs, or the request ID for ClickHouse
// which does not assign a persistent numeric log ID. Only one key is set.
type OperationsRefundItem struct {
	Id            int     `json:"id" gorm:"primaryKey;autoIncrement"`
	BatchId       string  `json:"batch_id" gorm:"type:varchar(64);index;not null"`
	LogId         *int    `json:"log_id" gorm:"unique"`
	LogRequestId  *string `json:"log_request_id" gorm:"type:varchar(64);unique"`
	LogCreatedAt  int64   `json:"log_created_at"`
	Username      string  `json:"username"`
	TokenId       int     `json:"token_id"`
	TokenName     string  `json:"token_name"`
	GroupRatio    float64 `json:"group_ratio"`
	UserId        int     `json:"user_id" gorm:"index;not null"`
	ChannelId     int     `json:"channel_id" gorm:"default:0"`
	Group         string  `json:"group" gorm:"type:varchar(64)"`
	ModelName     string  `json:"model_name" gorm:"type:varchar(128)"`
	OriginalQuota int     `json:"original_quota" gorm:"default:0"`
	RefundQuota   int     `json:"refund_quota" gorm:"default:0"`
	CreatedAt     int64   `json:"created_at" gorm:"bigint;not null"`
}

func ListOperationsRefundBatches(limit int) ([]OperationsRefundBatch, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	var batches []OperationsRefundBatch
	if err := DB.Order("created_at DESC, id DESC").Limit(limit).Find(&batches).Error; err != nil {
		return nil, err
	}
	return batches, nil
}

var (
	ErrRefundConflict = errors.New("refund eligibility changed, preview again")
	ErrRefundAccount  = errors.New("the wallet or API key cannot receive the refund")
)

type RefundCandidate struct {
	OperationLogRecord
	TokenId         int
	TokenName       string
	AlreadyRefunded bool `gorm:"-"`
}

// GetRefundCandidateLogs applies the same scope as the anomaly report.
// Check prior claims in chunks because the two databases may be separate.
func GetRefundCandidateLogs(ctx context.Context, startTimestamp, endTimestamp int64, channelID int, modelName, group, username string, limit int) ([]RefundCandidate, bool, error) {
	tx := LOG_DB.WithContext(ctx).Model(&Log{}).Select([]string{
		"id", "user_id", "created_at", "type", "username", "token_id", "token_name",
		"request_id", "model_name", "quota", "channel_id", "group", "other",
	})
	tx = excludeChannelTestLogs(tx, "token_name", false)
	tx = tx.Where("type = ? AND quota > 0", LogTypeConsume)
	tx = tx.Where("created_at >= ? AND created_at <= ?", startTimestamp, endTimestamp)
	if channelID > 0 {
		tx = tx.Where("channel_id = ?", channelID)
	}
	if modelName != "" {
		tx = tx.Where("model_name = ?", modelName)
	}
	if group != "" {
		tx = tx.Where(map[string]any{"group": group})
	}
	if username != "" {
		tx = tx.Where("username = ?", username)
	}
	order := "created_at asc, id asc"
	clickHouse := common.UsingLogDatabase(common.DatabaseTypeClickHouse)
	if clickHouse {
		order = "created_at asc, request_id asc"
	}
	var rows []RefundCandidate
	if err := tx.Order(order).Limit(limit + 1).Find(&rows).Error; err != nil {
		return nil, false, err
	}
	truncated := len(rows) > limit
	if truncated {
		rows = rows[:limit]
	}
	claimed := make(map[int]bool)
	reversed := make(map[string]bool)
	for chunk := range slices.Chunk(rows, 500) {
		var ids []int
		var requests []string
		for _, row := range chunk {
			if row.Id > 0 {
				ids = append(ids, row.Id)
			}
			if row.RequestId != "" {
				requests = append(requests, row.RequestId)
			}
		}
		items := DB.WithContext(ctx).Model(&OperationsRefundItem{})
		if clickHouse {
			var matches []string
			if err := items.Where("log_request_id IN ?", requests).Pluck("log_request_id", &matches).Error; err != nil {
				return nil, false, err
			}
			for _, id := range matches {
				reversed[id] = true
			}
		} else {
			var matches []int
			if err := items.Where("log_id IN ?", ids).Pluck("log_id", &matches).Error; err != nil {
				return nil, false, err
			}
			for _, id := range matches {
				claimed[id] = true
			}
		}
		// Some reversals share a request ID with the charge. Task refunds
		// can have their own ID and are excluded separately by the service.
		if len(requests) > 0 {
			var matches []string
			if err := LOG_DB.WithContext(ctx).Model(&Log{}).Where("type = ? AND request_id IN ?", LogTypeRefund, requests).Pluck("request_id", &matches).Error; err != nil {
				return nil, false, err
			}
			for _, id := range matches {
				reversed[id] = true
			}
		}
	}
	for i, row := range rows {
		rows[i].AlreadyRefunded = claimed[row.Id] || reversed[row.RequestId]
	}
	return rows, truncated, nil
}

// The wallet, original token, claims and ledger entries must commit together.
// For a separate log database the items are also the durable delivery queue.
func ExecuteOperationsRefundTransaction(ctx context.Context, batch *OperationsRefundBatch, items []OperationsRefundItem) error {
	if batch == nil || batch.OperatorId <= 0 || len(items) == 0 || len(items) != batch.MatchedLogs {
		return ErrRefundConflict
	}
	wallets := make(map[int]int64)
	tokens := make(map[int]int64)
	owners := make(map[int]int)
	var total int64
	for i := range items {
		item := &items[i]
		item.BatchId, item.CreatedAt = batch.BatchId, batch.CreatedAt
		if (item.LogId == nil) == (item.LogRequestId == nil) || item.UserId <= 0 || item.TokenId < 0 ||
			item.RefundQuota <= 0 || item.RefundQuota > item.OriginalQuota || item.OriginalQuota > common.MaxQuota {
			return ErrRefundConflict
		}
		total += int64(item.RefundQuota)
		wallets[item.UserId] += int64(item.RefundQuota)
		if item.TokenId > 0 {
			if owner := owners[item.TokenId]; owner != 0 && owner != item.UserId {
				return ErrRefundConflict
			}
			owners[item.TokenId] = item.UserId
			tokens[item.TokenId] += int64(item.RefundQuota)
		}
	}
	if total != batch.TotalRefundQuota || len(wallets) != batch.AffectedUsers {
		return ErrRefundConflict
	}
	batch.LogsPending = DB != LOG_DB
	var tokenKeys []Token
	err := DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(batch).Error; err != nil {
			return err
		}
		if err := tx.CreateInBatches(items, 64).Error; err != nil {
			// The unique claim is the final guard against concurrent approvals.
			var sqliteErr *sqlitedriver.Error
			var mysqlErr *mysql.MySQLError
			var pgErr *pgconn.PgError
			if errors.Is(err, gorm.ErrDuplicatedKey) ||
				(errors.As(err, &sqliteErr) && sqliteErr.Code() == 2067) ||
				(errors.As(err, &mysqlErr) && mysqlErr.Number == 1062) ||
				(errors.As(err, &pgErr) && pgErr.Code == "23505") {
				return ErrRefundConflict
			}
			return err
		}
		// Acquire locks in a consistent order and reject insufficient posted
		// usage rather than silently clamping the used counters to zero.
		for _, id := range slices.Sorted(maps.Keys(wallets)) {
			delta := wallets[id]
			if delta > common.MaxQuota {
				return ErrRefundAccount
			}
			query := tx.Model(&User{}).Where("id = ? AND quota <= ? AND used_quota >= ?", id, common.MaxQuota-delta, delta)
			if batch.ExcludeRoot {
				query = query.Where("role <> ?", common.RoleRootUser)
			}
			result := query.Updates(map[string]any{
				"quota":      gorm.Expr("quota + ?", delta),
				"used_quota": gorm.Expr("used_quota - ?", delta),
			})
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				return ErrRefundAccount
			}
		}
		for _, id := range slices.Sorted(maps.Keys(tokens)) {
			delta := tokens[id]
			var token Token
			err := lockForUpdate(tx).Where("id = ? AND user_id = ?", id, owners[id]).Take(&token).Error
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrRefundAccount
			}
			if err != nil {
				return err
			}
			if delta > common.MaxQuota || int64(token.RemainQuota) > common.MaxQuota-delta || int64(token.UsedQuota) < delta {
				return ErrRefundAccount
			}
			// Both limited and unlimited tokens track these two counters.
			updates := map[string]any{
				"remain_quota": gorm.Expr("remain_quota + ?", delta),
				"used_quota":   gorm.Expr("used_quota - ?", delta),
			}
			if token.Status == common.TokenStatusExhausted && int64(token.RemainQuota)+delta > 0 &&
				(token.ExpiredTime == -1 || token.ExpiredTime > batch.CreatedAt) {
				updates["status"] = common.TokenStatusEnabled
			}
			result := tx.Model(&token).Updates(updates)
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				return ErrRefundAccount
			}
			if common.RedisEnabled {
				tokenKeys = append(tokenKeys, Token{Id: id, Key: token.Key, Status: token.Status})
			}
		}
		if !batch.LogsPending {
			return writeOperationsRefundLogs(tx, batch, items)
		}
		return nil
	})
	if err != nil {
		return err
	}
	// Preserve other requests' buffered debits in Redis until they are
	// flushed to SQL. Without batching, reload the committed counters.
	if common.RedisEnabled {
		for id, delta := range wallets {
			if common.BatchUpdateEnabled && cacheIncrUserQuota(id, delta) == nil {
				continue
			}
			if err := invalidateUserCache(id); err != nil {
				common.SysError("failed to refresh wallet cache after refund " + batch.BatchId)
			}
		}
		for _, token := range tokenKeys {
			if common.BatchUpdateEnabled && token.Status == common.TokenStatusEnabled && cacheIncrTokenQuota(token.Key, tokens[token.Id]) == nil {
				continue
			}
			if err := cacheDeleteToken(token.Key); err != nil {
				common.SysError("failed to refresh token cache after refund " + batch.BatchId)
			}
		}
	}
	if batch.LogsPending {
		if err := SyncOperationsRefundLogs(ctx, batch.BatchId); err != nil {
			common.SysError("refund committed, log delivery pending for " + batch.BatchId + ": " + sanitizeDBError(err).Error())
		} else {
			batch.LogsPending = false
		}
	}
	return nil
}
