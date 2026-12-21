package model

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"

	"gorm.io/gorm"
)

// Keep the original rate and time for every reversal. Averaging group ratios
// or using the earliest price for a whole window changes the reported cost.
func writeOperationsRefundLogs(db *gorm.DB, batch *OperationsRefundBatch, items []OperationsRefundItem) error {
	for chunk := range slices.Chunk(items, 40) {
		logs := make([]Log, 0, len(chunk))
		for _, item := range chunk {
			other, err := common.Marshal(map[string]any{
				"refund_batch_id": batch.BatchId,
				"group_ratio":     item.GroupRatio,
				"admin_info": map[string]any{
					"refund_original_at": item.LogCreatedAt,
					"refund_item_id":     item.Id,
				},
			})
			if err != nil {
				return err
			}
			logs = append(logs, Log{
				RequestId: fmt.Sprintf("%s_%d", batch.BatchId, item.Id),
				Type:      LogTypeRefund, CreatedAt: batch.CreatedAt,
				UserId: item.UserId, Username: item.Username, TokenId: item.TokenId, TokenName: item.TokenName,
				ChannelId: item.ChannelId, Group: item.Group, ModelName: item.ModelName, Quota: item.RefundQuota,
				Content: fmt.Sprintf("批量异常回退退款（批次 %s）", batch.BatchId), Other: string(other),
			})
		}
		if DB != LOG_DB {
			// A crash can leave part or all of this batch in the separate log
			// database. Only insert missing entries, never re-credit balances.
			requestIDs := make([]string, len(logs))
			for i := range logs {
				requestIDs[i] = logs[i].RequestId
			}
			var existing []string
			if err := db.Model(&Log{}).Where("type = ? AND request_id IN ?", LogTypeRefund, requestIDs).Pluck("request_id", &existing).Error; err != nil {
				return err
			}
			logs = slices.DeleteFunc(logs, func(log Log) bool { return slices.Contains(existing, log.RequestId) })
		}
		if len(logs) > 0 {
			if err := db.Create(&logs).Error; err != nil {
				return err
			}
		}
	}
	return nil
}

// Acquire the batch with a conditional update. Only one node can publish it,
// and any error or process exit rolls back the flag to pending.
func SyncOperationsRefundLogs(ctx context.Context, batchID string) error {
	return DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		result := tx.Model(&OperationsRefundBatch{}).Where("batch_id = ? AND logs_pending = ?", batchID, true).Update("logs_pending", false)
		if result.Error != nil || result.RowsAffected == 0 {
			return result.Error
		}
		var batch OperationsRefundBatch
		if err := tx.Where("batch_id = ?", batchID).Take(&batch).Error; err != nil {
			return err
		}
		var items []OperationsRefundItem
		if err := tx.Where("batch_id = ?", batchID).Order("id").Find(&items).Error; err != nil {
			return err
		}
		if len(items) != batch.MatchedLogs {
			return fmt.Errorf("missing refund items for batch %s", batchID)
		}
		return writeOperationsRefundLogs(LOG_DB.WithContext(ctx), &batch, items)
	})
}

func RetryPendingOperationsRefundLogs() {
	for {
		var ids []string
		err := DB.Model(&OperationsRefundBatch{}).Where("logs_pending = ?", true).Order("id").Limit(50).Pluck("batch_id", &ids).Error
		if err != nil {
			common.SysError("failed to load pending refunds: " + sanitizeDBError(err).Error())
		}
		for _, id := range ids {
			ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
			err := SyncOperationsRefundLogs(ctx, id)
			cancel()
			if err != nil {
				common.SysError("refund log delivery failed for " + id + ": " + sanitizeDBError(err).Error())
			}
		}
		time.Sleep(time.Minute)
	}
}
