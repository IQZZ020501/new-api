package controller

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

const maxTokenUsageSummaryIDs = 200

func parseTokenUsageDays(c *gin.Context) (int, bool) {
	raw := strings.TrimSpace(c.Query("days"))
	if raw == "" {
		return 7, true
	}
	days, err := strconv.Atoi(raw)
	if err != nil || (days != 7 && days != 15 && days != 30) {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"message": "days must be 7, 15, or 30",
		})
		return 0, false
	}
	return days, true
}

func tokenUsageWindow(now time.Time, days int) (startDay time.Time, startTs int64, endTs int64) {
	todayMidnight := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	startDay = todayMidnight.AddDate(0, 0, -(days - 1))
	return startDay, startDay.Unix(), now.Unix()
}

func parseOptionalTokenIDs(c *gin.Context) ([]int, bool) {
	raw := strings.TrimSpace(c.Query("token_ids"))
	if raw == "" {
		return nil, true
	}
	parts := strings.Split(raw, ",")
	seen := make(map[int]struct{}, len(parts))
	ids := make([]int, 0, len(parts))
	for _, part := range parts {
		trimmed := strings.TrimSpace(part)
		if trimmed == "" {
			continue
		}
		id, err := strconv.Atoi(trimmed)
		if err != nil || id <= 0 {
			c.JSON(http.StatusBadRequest, gin.H{
				"success": false,
				"message": "invalid token_ids",
			})
			return nil, false
		}
		if _, exists := seen[id]; exists {
			continue
		}
		seen[id] = struct{}{}
		ids = append(ids, id)
		if len(ids) > maxTokenUsageSummaryIDs {
			c.JSON(http.StatusBadRequest, gin.H{
				"success": false,
				"message": "too many token_ids",
			})
			return nil, false
		}
	}
	return ids, true
}

// GetTokensUsageSummary returns per-API-key consume usage totals for the signed-in user
// over the last 7, 15, or 30 calendar days.
func GetTokensUsageSummary(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	days, ok := parseTokenUsageDays(c)
	if !ok {
		return
	}
	tokenIDs, ok := parseOptionalTokenIDs(c)
	if !ok {
		return
	}

	userId := c.GetInt("id")
	_, startTs, endTs := tokenUsageWindow(time.Now(), days)
	items, err := model.GetUserTokensUsageSummary(c.Request.Context(), userId, tokenIDs, startTs, endTs)
	if err != nil {
		common.SysError("failed to query token usage summary: " + err.Error())
		common.ApiErrorMsg(c, "Failed to load API key usage summary")
		return
	}

	var total model.TokenUsageTotals
	for _, item := range items {
		total.Quota += item.Quota
		total.RequestCount += item.RequestCount
		total.PromptTokens += item.PromptTokens
		total.CompletionTokens += item.CompletionTokens
		total.TotalTokens += item.TotalTokens
	}

	common.ApiSuccess(c, gin.H{
		"days":            days,
		"start_timestamp": startTs,
		"end_timestamp":   endTs,
		"total":           total,
		"items":           items,
	})
}

// GetTokenUsageDetail returns summary metrics, daily trend points, and per-model breakdown
// for a single API key owned by the signed-in user over the last 7, 15, or 30 calendar days.
func GetTokenUsageDetail(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	tokenId, err := strconv.Atoi(c.Param("id"))
	if err != nil || tokenId <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"message": "invalid token id",
		})
		return
	}
	days, ok := parseTokenUsageDays(c)
	if !ok {
		return
	}

	userId := c.GetInt("id")
	token, err := model.GetTokenByIds(tokenId, userId)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			c.JSON(http.StatusNotFound, gin.H{
				"success": false,
				"message": "API key not found",
			})
			return
		}
		common.ApiError(c, err)
		return
	}

	startDay, startTs, endTs := tokenUsageWindow(time.Now(), days)
	detail, err := model.GetUserTokenUsageDetail(c.Request.Context(), userId, token.Id, startDay, days, endTs)
	if err != nil {
		common.SysError("failed to query token usage detail: " + err.Error())
		common.ApiErrorMsg(c, "Failed to load API key usage detail")
		return
	}

	common.ApiSuccess(c, gin.H{
		"token_id":        token.Id,
		"token_name":      token.Name,
		"days":            days,
		"start_timestamp": startTs,
		"end_timestamp":   endTs,
		"summary":         detail.Summary,
		"daily":           detail.Daily,
		"models":          detail.Models,
	})
}
