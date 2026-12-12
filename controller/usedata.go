package controller

import (
	"net/http"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"

	"github.com/gin-gonic/gin"
)

// Use the server's calendar day, including on days with a timezone transition.
func cacheDayBounds(now time.Time) (start, reset int64) {
	midnight := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	return midnight.Unix(), midnight.AddDate(0, 0, 1).Unix()
}

// GetDailyCacheRate refreshes the personal card without reloading historical charts.
func GetDailyCacheRate(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	var username string
	if c.GetInt("role") >= common.RoleAdminUser {
		username = c.Query("username")
	}
	now := time.Now()
	start, reset := cacheDayBounds(now)
	usage, err := model.GetDashboardCacheUsage(c.Request.Context(), c.GetInt("id"), username, start, now.Unix())
	if err != nil {
		common.SysError("failed to load daily cache rate: " + err.Error())
		common.ApiErrorMsg(c, "Failed to load daily cache rate")
		return
	}
	data := gin.H{"cache_reset_at": reset}
	if usage != nil {
		data["no_requests"] = !usage.HasRequests
		if rate := usage.Percentage(); rate != nil {
			data["cache_rate"] = *rate
		}
	}
	common.ApiSuccess(c, data)
}

func parseFlowQuotaTimeRange(c *gin.Context) (int64, int64, bool) {
	startTimestamp, err := strconv.ParseInt(c.Query("start_timestamp"), 10, 64)
	if err != nil || startTimestamp <= 0 {
		common.ApiErrorMsg(c, "invalid start_timestamp")
		return 0, 0, false
	}
	endTimestamp, err := strconv.ParseInt(c.Query("end_timestamp"), 10, 64)
	if err != nil || endTimestamp <= 0 {
		common.ApiErrorMsg(c, "invalid end_timestamp")
		return 0, 0, false
	}
	if endTimestamp < startTimestamp {
		common.ApiErrorMsg(c, "invalid time range")
		return 0, 0, false
	}
	return startTimestamp, endTimestamp, true
}

func GetAllQuotaDates(c *gin.Context) {
	startTimestamp, _ := strconv.ParseInt(c.Query("start_timestamp"), 10, 64)
	endTimestamp, _ := strconv.ParseInt(c.Query("end_timestamp"), 10, 64)
	username := c.Query("username")
	dates, err := model.GetAllQuotaDates(startTimestamp, endTimestamp, username)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	writeQuotaDates(c, dates, startTimestamp, endTimestamp, username)
}

func writeQuotaDates(c *gin.Context, dates []*model.QuotaData, startTs, endTs int64, selectedUsername string) {
	response := gin.H{
		"success": true,
		"message": "",
		"data":    dates,
	}
	includeCacheRate, _ := strconv.ParseBool(c.Query("include_cache_rate"))
	if includeCacheRate && startTs > 0 && endTs >= startTs {
		c.Header("Cache-Control", "private, no-store")
		usage, err := model.GetDashboardCacheUsage(c.Request.Context(), c.GetInt("id"), selectedUsername, startTs, endTs)
		if err != nil {
			common.SysError("failed to load dashboard cache rate: " + err.Error())
		} else if usage != nil && usage.HasRequests {
			if rate := usage.Percentage(); rate != nil {
				response["cache_rate"] = *rate
			}
		}
	}
	c.JSON(http.StatusOK, response)
}

func GetQuotaDatesByUser(c *gin.Context) {
	startTimestamp, _ := strconv.ParseInt(c.Query("start_timestamp"), 10, 64)
	endTimestamp, _ := strconv.ParseInt(c.Query("end_timestamp"), 10, 64)
	dates, err := model.GetQuotaDataGroupByUser(startTimestamp, endTimestamp)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    dates,
	})
}

func GetUserQuotaDates(c *gin.Context) {
	userId := c.GetInt("id")
	startTimestamp, _ := strconv.ParseInt(c.Query("start_timestamp"), 10, 64)
	endTimestamp, _ := strconv.ParseInt(c.Query("end_timestamp"), 10, 64)
	// 判断时间跨度是否超过 1 个月
	if endTimestamp-startTimestamp > 2592000 {
		c.JSON(http.StatusOK, gin.H{
			"success": false,
			"message": "时间跨度不能超过 1 个月",
		})
		return
	}
	dates, err := model.GetQuotaDataByUserId(userId, startTimestamp, endTimestamp)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	writeQuotaDates(c, dates, startTimestamp, endTimestamp, "")
}

func GetAllFlowQuotaDates(c *gin.Context) {
	startTimestamp, endTimestamp, ok := parseFlowQuotaTimeRange(c)
	if !ok {
		return
	}
	username := c.Query("username")
	dates, err := model.GetFlowQuotaData(startTimestamp, endTimestamp, username, 0, c.GetInt("role"))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    dates,
	})
	return
}

func GetUserFlowQuotaDates(c *gin.Context) {
	userId := c.GetInt("id")
	startTimestamp, endTimestamp, ok := parseFlowQuotaTimeRange(c)
	if !ok {
		return
	}
	if endTimestamp-startTimestamp > 2592000 {
		c.JSON(http.StatusOK, gin.H{
			"success": false,
			"message": "时间跨度不能超过 1 个月",
		})
		return
	}
	dates, err := model.GetFlowQuotaData(startTimestamp, endTimestamp, "", userId, common.RoleCommonUser)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    dates,
	})
	return
}
