package controller

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"

	"github.com/gin-gonic/gin"
)

func GetAllLogs(c *gin.Context) {
	pageInfo := common.GetPageQuery(c)
	logType, _ := strconv.Atoi(c.Query("type"))
	category := strings.ToLower(strings.TrimSpace(c.Query("category")))
	startTimestamp, _ := strconv.ParseInt(c.Query("start_timestamp"), 10, 64)
	endTimestamp, _ := strconv.ParseInt(c.Query("end_timestamp"), 10, 64)
	username := c.Query("username")
	tokenName := c.Query("token_name")
	modelName := c.Query("model_name")
	channel, _ := strconv.Atoi(c.Query("channel"))
	group := c.Query("group")
	requestId := c.Query("request_id")
	upstreamRequestId := c.Query("upstream_request_id")
	includeModelTest, _ := strconv.ParseBool(c.Query("include_model_test"))
	if category == model.LogCategoryAudit {
		includeModelTest = true
	}
	filter := model.LogFilter{
		LogType:           logType,
		LogTypes:          model.ResolveLogCategoryTypes(category),
		StartTimestamp:    startTimestamp,
		EndTimestamp:      endTimestamp,
		ModelName:         modelName,
		Username:          username,
		TokenName:         tokenName,
		Group:             group,
		Channel:           channel,
		RequestID:         requestId,
		UpstreamRequestID: upstreamRequestId,
		IncludeModelTest:  includeModelTest,
	}
	logs, total, err := model.GetAllLogsWithFilter(filter, pageInfo.GetStartIdx(), pageInfo.GetPageSize())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(logs)
	common.ApiSuccess(c, pageInfo)
	return
}

func GetUserLogs(c *gin.Context) {
	pageInfo := common.GetPageQuery(c)
	userId := c.GetInt("id")
	logType, _ := strconv.Atoi(c.Query("type"))
	category := strings.ToLower(strings.TrimSpace(c.Query("category")))
	startTimestamp, _ := strconv.ParseInt(c.Query("start_timestamp"), 10, 64)
	endTimestamp, _ := strconv.ParseInt(c.Query("end_timestamp"), 10, 64)
	tokenName := c.Query("token_name")
	modelName := c.Query("model_name")
	group := c.Query("group")
	requestId := c.Query("request_id")
	upstreamRequestId := c.Query("upstream_request_id")
	filter := model.LogFilter{
		UserID:            &userId,
		LogType:           logType,
		LogTypes:          model.ResolveLogCategoryTypes(category),
		StartTimestamp:    startTimestamp,
		EndTimestamp:      endTimestamp,
		ModelName:         modelName,
		TokenName:         tokenName,
		Group:             group,
		RequestID:         requestId,
		UpstreamRequestID: upstreamRequestId,
		IncludeModelTest:  true,
	}
	logs, total, err := model.GetUserLogsWithFilter(filter, pageInfo.GetStartIdx(), pageInfo.GetPageSize())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(logs)
	common.ApiSuccess(c, pageInfo)
	return
}

// Deprecated: SearchAllLogs 已废弃，前端未使用该接口。
func SearchAllLogs(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"success": false,
		"message": "该接口已废弃",
	})
}

// Deprecated: SearchUserLogs 已废弃，前端未使用该接口。
func SearchUserLogs(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"success": false,
		"message": "该接口已废弃",
	})
}

func GetLogByKey(c *gin.Context) {
	tokenId := c.GetInt("token_id")
	if tokenId == 0 {
		c.JSON(200, gin.H{
			"success": false,
			"message": "无效的令牌",
		})
		return
	}
	logs, err := model.GetLogByTokenId(tokenId)
	if err != nil {
		c.JSON(200, gin.H{
			"success": false,
			"message": err.Error(),
		})
		return
	}
	c.JSON(200, gin.H{
		"success": true,
		"message": "",
		"data":    logs,
	})
}

func GetLogsStat(c *gin.Context) {
	channel, _ := strconv.Atoi(c.Query("channel"))
	includeModelTest, _ := strconv.ParseBool(c.Query("include_model_test"))
	writeLogStats(c, model.LogFilter{Username: c.Query("username"), Channel: channel, IncludeModelTest: includeModelTest})
}

func GetLogsSelfStat(c *gin.Context) {
	userID := c.GetInt("id")
	writeLogStats(c, model.LogFilter{UserID: &userID, IncludeModelTest: true})
}

func writeLogStats(c *gin.Context, filter model.LogFilter) {
	c.Header("Cache-Control", "private, no-store")
	filter.LogType, _ = strconv.Atoi(c.Query("type"))
	filter.StartTimestamp, _ = strconv.ParseInt(c.Query("start_timestamp"), 10, 64)
	filter.EndTimestamp, _ = strconv.ParseInt(c.Query("end_timestamp"), 10, 64)
	filter.TokenName = c.Query("token_name")
	filter.ModelName = c.Query("model_name")
	filter.Group = c.Query("group")
	filter.RequestID = c.Query("request_id")
	filter.UpstreamRequestID = c.Query("upstream_request_id")
	detailed, _ := strconv.ParseBool(c.Query("include_usage"))
	if detailed && (filter.StartTimestamp <= 0 || filter.EndTimestamp < filter.StartTimestamp) {
		common.ApiErrorMsg(c, "invalid time range")
		return
	}
	stat, err := filter.Stats(c.Request.Context(), detailed)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, stat)
}
