package controller

import (
	"errors"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"

	"github.com/gin-gonic/gin"
)

// PreviewOperationsBatchRefund runs a dry-run preview of a time-window rollback
// refund without mutating any user balance or logs. Root-only.
func PreviewOperationsBatchRefund(c *gin.Context) {
	var req service.OperationsRefundRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "Invalid refund preview parameters"})
		return
	}
	res, err := service.PreviewOperationsBatchRefund(c.Request.Context(), c.GetInt("id"), req)
	if err != nil {
		refundError(c, err)
		return
	}
	common.ApiSuccess(c, res)
}

// ExecuteOperationsBatchRefund confirms a Root preview and credits the same charges.
func ExecuteOperationsBatchRefund(c *gin.Context) {
	var req service.OperationsRefundRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "Invalid refund parameters"})
		return
	}
	operatorID := c.GetInt("id")
	operatorName := c.GetString("username")
	res, err := service.ExecuteOperationsBatchRefund(c.Request.Context(), operatorID, operatorName, req)
	if err != nil {
		refundError(c, err)
		return
	}
	common.ApiSuccess(c, res)
}

// ListOperationsRefundHistory returns recent Root-executed batch refund records. Root-only.
func ListOperationsRefundHistory(c *gin.Context) {
	batches, err := model.ListOperationsRefundBatches(50)
	if err != nil {
		refundError(c, err)
		return
	}
	// Batches created before USD amounts were snapshotted only store quota.
	for i := range batches {
		if batches[i].TotalRefundUSD == 0 && batches[i].TotalRefundQuota > 0 && common.QuotaPerUnit > 0 {
			batches[i].TotalRefundUSD = float64(batches[i].TotalRefundQuota) / common.QuotaPerUnit
		}
	}
	common.ApiSuccess(c, batches)
}

func refundError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, model.ErrRefundConflict):
		c.JSON(http.StatusConflict, gin.H{"success": false, "message": model.ErrRefundConflict.Error()})
	case errors.Is(err, model.ErrRefundAccount):
		c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "message": model.ErrRefundAccount.Error()})
	case errors.Is(err, service.ErrInvalidRefundRequest):
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": err.Error()})
	default:
		common.SysError("batch refund failed: " + err.Error())
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": "Batch refund failed"})
	}
}
