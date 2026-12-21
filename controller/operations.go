package controller

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"

	"github.com/gin-gonic/gin"
)

const maxOperationsRangeSeconds = 90 * 24 * 3600

func parseOperationsTimeRange(c *gin.Context, defaultDays int) (int64, int64) {
	now := time.Now().In(time.Local)
	endTs, _ := strconv.ParseInt(strings.TrimSpace(c.Query("end_timestamp")), 10, 64)
	startTs, _ := strconv.ParseInt(strings.TrimSpace(c.Query("start_timestamp")), 10, 64)

	if endTs <= 0 {
		endTs = now.Unix()
	}
	if startTs <= 0 {
		if defaultDays <= 0 {
			startOfDay := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.Local)
			startTs = startOfDay.Unix()
		} else {
			startTs = endTs - int64(defaultDays)*24*3600
		}
	}
	if startTs > endTs {
		startTs = endTs
	}
	if endTs-startTs > maxOperationsRangeSeconds {
		startTs = endTs - maxOperationsRangeSeconds
	}
	return startTs, endTs
}

// GetOperationsOverview returns site revenue, upstream cost, gross profit,
// daily/hourly trend, group & top channel breakdown. Root-only.
func GetOperationsOverview(c *gin.Context) {
	startTs, endTs := parseOperationsTimeRange(c, 0)
	channelID, _ := strconv.Atoi(strings.TrimSpace(c.Query("channel_id")))
	group := strings.TrimSpace(c.Query("group"))
	modelName := strings.TrimSpace(c.Query("model_name"))

	history, err := model.GetOperationsCostHistory()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	channels, err := model.GetOperationChannels()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	rootUserIDs, err := model.GetRootUserIDs()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	logs, err := model.GetOperationLogs(c.Request.Context(), model.OperationLogQuery{
		StartTimestamp: startTs,
		EndTimestamp:   endTs,
		Types:          []int{model.LogTypeConsume, model.LogTypeError, model.LogTypeRefund},
		ChannelId:      channelID,
		Group:          group,
		ModelName:      modelName,
	})
	if err != nil {
		common.ApiError(c, err)
		return
	}

	defer logs.Close()
	overview, _ := service.BuildOperationsAnalyticsWithRootUsers(logs.All, channels, history, rootUserIDs, startTs, endTs)
	if err := logs.Err(); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, overview)
}

// GetOperationsChannelProfit returns per-channel revenue, upstream cost,
// gross profit, margin, and embedded cost rules. Root-only.
func GetOperationsChannelProfit(c *gin.Context) {
	startTs, endTs := parseOperationsTimeRange(c, 7)
	group := strings.TrimSpace(c.Query("group"))
	modelName := strings.TrimSpace(c.Query("model_name"))

	history, err := model.GetOperationsCostHistory()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	channels, err := model.GetOperationChannels()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	rootUserIDs, err := model.GetRootUserIDs()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	logs, err := model.GetOperationLogs(c.Request.Context(), model.OperationLogQuery{
		StartTimestamp: startTs,
		EndTimestamp:   endTs,
		Types:          []int{model.LogTypeConsume, model.LogTypeError, model.LogTypeRefund},
		Group:          group,
		ModelName:      modelName,
	})
	if err != nil {
		common.ApiError(c, err)
		return
	}

	defer logs.Close()
	_, report := service.BuildOperationsAnalyticsWithRootUsers(logs.All, channels, history, rootUserIDs, startTs, endTs)
	if err := logs.Err(); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, report)
}

// GetOperationsCostConfig returns the Root-only procurement & revenue config.
func GetOperationsCostConfig(c *gin.Context) {
	cfg, err := model.GetOperationsCostConfig()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, cfg)
}

// UpdateOperationsCostConfig saves the Root-only procurement & revenue config.
func UpdateOperationsCostConfig(c *gin.Context) {
	var req struct {
		ChannelOnly    bool     `json:"channel_only"`
		ApplyToHistory bool     `json:"apply_to_history"`
		Revision       *int     `json:"revision" binding:"required"`
		SiteRMBPerUSD  *float64 `json:"site_rmb_per_usd" binding:"required"`
		CurrencySymbol string   `json:"currency_symbol" binding:"required"`
		InternalGroups []string `json:"internal_groups" binding:"required"`
		ChannelCosts   map[int]struct {
			UpstreamRMBPerUSD  *float64 `json:"upstream_rmb_per_usd" binding:"required"`
			UpstreamMultiplier *float64 `json:"upstream_multiplier" binding:"required"`
			BillingBasis       string   `json:"billing_basis" binding:"required"`
			Note               string   `json:"note"`
		} `json:"channel_costs" binding:"required,dive"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "Incomplete or invalid cost configuration"})
		return
	}
	cfg := model.OperationsCostConfig{
		Revision: *req.Revision, SiteRMBPerUSD: *req.SiteRMBPerUSD, CurrencySymbol: req.CurrencySymbol,
		InternalGroups: req.InternalGroups, ChannelCosts: make(map[int]model.ChannelCostRule, len(req.ChannelCosts)),
	}
	for id, rule := range req.ChannelCosts {
		cfg.ChannelCosts[id] = model.ChannelCostRule{UpstreamRMBPerUSD: *rule.UpstreamRMBPerUSD, UpstreamMultiplier: *rule.UpstreamMultiplier, BillingBasis: rule.BillingBasis, Note: rule.Note}
	}
	saved, err := model.SaveOperationsCostConfigWithOptions(&cfg, req.ChannelOnly, req.ApplyToHistory)
	if errors.Is(err, model.ErrOperationsConfigConflict) {
		c.JSON(http.StatusConflict, gin.H{"success": false, "message": err.Error()})
		return
	}
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, saved)
}

// GetOperationsAnomalies returns zero-quota, broken-stream, upstream-error,
// clamped-quota, and local-estimated logs for reconciliation. Admin + Root.
func GetOperationsAnomalies(c *gin.Context) {
	startTs, endTs := parseOperationsTimeRange(c, 7)
	channelID, _ := strconv.Atoi(strings.TrimSpace(c.Query("channel_id")))
	modelName := strings.TrimSpace(c.Query("model_name"))
	group := strings.TrimSpace(c.Query("group"))
	category := strings.TrimSpace(c.Query("category"))
	page, _ := strconv.Atoi(strings.TrimSpace(c.Query("p")))
	if page <= 0 {
		page, _ = strconv.Atoi(strings.TrimSpace(c.Query("page")))
	}
	pageSize, _ := strconv.Atoi(strings.TrimSpace(c.Query("page_size")))

	channels, err := model.GetOperationChannels()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	logs, err := model.GetOperationLogs(c.Request.Context(), model.OperationLogQuery{
		StartTimestamp: startTs,
		EndTimestamp:   endTs,
		IncludeDetails: true,
		Types:          []int{model.LogTypeConsume, model.LogTypeError},
		ChannelId:      channelID,
		ModelName:      modelName,
		Group:          group,
	})
	if err != nil {
		common.ApiError(c, err)
		return
	}

	defer logs.Close()
	report := service.BuildAnomalyReconciliation(logs.All, channels, startTs, endTs, category, page, pageSize)
	if err := logs.Err(); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, report)
}

// GetOperationsSpeedAnalysis returns Fast/Ultrafast service-tier confirmation
// rates and TTFT/TPS comparisons across channels and models. Admin + Root.
func GetOperationsSpeedAnalysis(c *gin.Context) {
	startTs, endTs := parseOperationsTimeRange(c, 7)
	channelID, _ := strconv.Atoi(strings.TrimSpace(c.Query("channel_id")))
	modelName := strings.TrimSpace(c.Query("model_name"))
	group := strings.TrimSpace(c.Query("group"))
	tier := strings.TrimSpace(c.Query("tier"))

	channels, err := model.GetOperationChannels()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	logs, err := model.GetOperationLogs(c.Request.Context(), model.OperationLogQuery{
		StartTimestamp: startTs,
		EndTimestamp:   endTs,
		IncludeDetails: true,
		Types:          []int{model.LogTypeConsume},
		ChannelId:      channelID,
		ModelName:      modelName,
		Group:          group,
	})
	if err != nil {
		common.ApiError(c, err)
		return
	}

	defer logs.Close()
	report := service.BuildSpeedAnalysis(logs.All, channels, startTs, endTs, tier)
	if err := logs.Err(); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, report)
}
