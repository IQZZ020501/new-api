package service

import (
	"context"
	"crypto/hmac"
	"errors"
	"fmt"
	"math"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
)

const (
	MaxBatchRefundRangeSeconds = 30 * 24 * 3600
	maxRefundLogs              = 20000
	refundPreviewLifetime      = 10 * time.Minute
)

var ErrInvalidRefundRequest = errors.New("invalid refund request")

type OperationsRefundRequest struct {
	StartTimestamp int64   `json:"start_timestamp"`
	EndTimestamp   int64   `json:"end_timestamp"`
	ChannelId      int     `json:"channel_id"`
	ModelName      string  `json:"model_name"`
	Group          string  `json:"group"`
	Username       string  `json:"username"`
	RefundRatio    float64 `json:"refund_ratio"`
	ExcludeRoot    *bool   `json:"exclude_root"`
	Category       string  `json:"category"`
	Reason         string  `json:"reason"`
	PreviewToken   string  `json:"preview_token"`
}

type OperationsRefundUserSummary struct {
	UserId        int     `json:"user_id"`
	Username      string  `json:"username"`
	LogCount      int     `json:"log_count"`
	OriginalQuota int64   `json:"original_quota"`
	RefundQuota   int64   `json:"refund_quota"`
	RefundUSD     float64 `json:"refund_usd"`
}

type OperationsRefundChannelSummary struct {
	ChannelId   int     `json:"channel_id"`
	ChannelName string  `json:"channel_name"`
	LogCount    int     `json:"log_count"`
	RefundQuota int64   `json:"refund_quota"`
	RefundUSD   float64 `json:"refund_usd"`
}

type OperationsRefundPreviewResponse struct {
	PreviewToken        string                           `json:"preview_token"`
	SkippedUnsafeLogs   int                              `json:"skipped_unsafe_logs"`
	StartTimestamp      int64                            `json:"start_timestamp"`
	EndTimestamp        int64                            `json:"end_timestamp"`
	RefundRatio         float64                          `json:"refund_ratio"`
	ExcludeRoot         bool                             `json:"exclude_root"`
	Truncated           bool                             `json:"truncated"`
	MatchedLogs         int                              `json:"matched_logs"`
	AlreadyRefundedLogs int                              `json:"already_refunded_logs"`
	SkippedRootLogs     int                              `json:"skipped_root_logs"`
	SkippedSubLogs      int                              `json:"skipped_subscription_logs"`
	AffectedUsers       int                              `json:"affected_users"`
	TotalOriginalQuota  int64                            `json:"total_original_quota"`
	TotalRefundQuota    int64                            `json:"total_refund_quota"`
	TotalRefundUSD      float64                          `json:"total_refund_usd"`
	Users               []OperationsRefundUserSummary    `json:"users"`
	Channels            []OperationsRefundChannelSummary `json:"channels"`
}

type OperationsRefundExecuteResponse struct {
	LogsPending      bool                          `json:"logs_pending"`
	BatchId          string                        `json:"batch_id"`
	MatchedLogs      int                           `json:"matched_logs"`
	AffectedUsers    int                           `json:"affected_users"`
	TotalRefundQuota int64                         `json:"total_refund_quota"`
	TotalRefundUSD   float64                       `json:"total_refund_usd"`
	Reason           string                        `json:"reason"`
	CreatedAt        int64                         `json:"created_at"`
	Users            []OperationsRefundUserSummary `json:"users"`
}

type computedRefundPlan struct {
	Preview OperationsRefundPreviewResponse
	Items   []model.OperationsRefundItem
}

func (req *OperationsRefundRequest) normalize(execute bool) error {
	if req.StartTimestamp <= 0 || req.EndTimestamp <= req.StartTimestamp || req.EndTimestamp-req.StartTimestamp > MaxBatchRefundRangeSeconds {
		return fmt.Errorf("%w: select a time window of at most 30 days", ErrInvalidRefundRequest)
	}
	percentage := math.Round(req.RefundRatio * 100)
	if percentage < 1 || percentage > 100 || percentage/100 != req.RefundRatio {
		return fmt.Errorf("%w: select a whole percentage from 1 to 100", ErrInvalidRefundRequest)
	}
	req.Group = strings.TrimSpace(req.Group)
	req.Username = strings.TrimSpace(req.Username)
	req.ModelName = strings.TrimSpace(req.ModelName)
	req.Reason = strings.TrimSpace(req.Reason)
	if req.ChannelId < 0 || len([]rune(req.Group)) > 64 || len([]rune(req.Username)) > 128 || len([]rune(req.ModelName)) > 128 {
		return fmt.Errorf("%w: invalid filters", ErrInvalidRefundRequest)
	}
	switch req.Category {
	case "":
		req.Category = "all"
	case "all", AnomalyZeroQuota, AnomalyStreamMissing, AnomalyStreamReported, AnomalyUpstreamError, AnomalyQuotaClamped, AnomalyLocalEstimated:
	default:
		return fmt.Errorf("%w: invalid anomaly category", ErrInvalidRefundRequest)
	}
	if req.ExcludeRoot == nil {
		exclude := true
		req.ExcludeRoot = &exclude
	}
	if execute && (req.Reason == "" || len([]rune(req.Reason)) > 200 || req.PreviewToken == "") {
		return fmt.Errorf("%w: a preview and a reason of up to 200 characters are required", ErrInvalidRefundRequest)
	}
	return nil
}

// A confirmation covers the operator, scope, quota conversion and every
// original charge and credit. The reason is entered after preview.
func (plan *computedRefundPlan) confirmation(operatorID int, req OperationsRefundRequest, expires int64) (string, error) {
	req.Reason, req.PreviewToken = "", ""
	payload, err := common.Marshal([]any{"operations-refund-v1", operatorID, expires, req, quotaPerUnitSafe(), plan.Items})
	if err != nil {
		return "", err
	}
	return strconv.FormatInt(expires, 10) + "." + common.GenerateHMAC(string(payload)), nil
}

func buildRefundPlan(ctx context.Context, req OperationsRefundRequest) (*computedRefundPlan, error) {
	candidates, truncated, err := model.GetRefundCandidateLogs(ctx, req.StartTimestamp, req.EndTimestamp, req.ChannelId, req.ModelName, req.Group, req.Username, maxRefundLogs)
	if err != nil {
		return nil, err
	}
	var rootIDs map[int]struct{}
	if *req.ExcludeRoot {
		rootIDs, err = model.GetRootUserIDs()
		if err != nil {
			return nil, err
		}
	}
	channels, err := model.GetOperationChannels()
	if err != nil {
		return nil, err
	}
	quotaPerUnit := quotaPerUnitSafe()
	chMap := make(map[int]model.OperationChannelMeta, len(channels))
	for _, ch := range channels {
		chMap[ch.Id] = ch
	}
	userMap := map[int]*OperationsRefundUserSummary{}
	channelMap := map[int]*OperationsRefundChannelSummary{}
	var items []model.OperationsRefundItem
	preview := OperationsRefundPreviewResponse{
		StartTimestamp: req.StartTimestamp, EndTimestamp: req.EndTimestamp,
		RefundRatio: req.RefundRatio, ExcludeRoot: *req.ExcludeRoot, Truncated: truncated,
	}

	clickHouse := common.UsingLogDatabase(common.DatabaseTypeClickHouse)
	requestCounts := make(map[string]int)
	if clickHouse {
		for _, rec := range candidates {
			requestCounts[rec.RequestId]++
		}
	}
	for _, rec := range candidates {
		// Task submission and later adjustments have their own settlement
		// lifecycle. Their automatic refund may not carry the original ID.
		var other struct {
			parsedOperationOther
			IsTask              bool   `json:"is_task"`
			TaskID              string `json:"task_id"`
			SubscriptionID      int    `json:"subscription_id"`
			WalletQuotaDeducted *int   `json:"wallet_quota_deducted"`
		}
		if common.UnmarshalJsonStr(rec.Other, &other) != nil {
			preview.SkippedUnsafeLogs++
			continue
		}
		if strings.EqualFold(other.BillingSource, BillingSourceSubscription) || other.SubscriptionID != 0 {
			preview.SkippedSubLogs++
			continue
		}
		if other.BillingSource != BillingSourceWallet || (other.WalletQuotaDeducted != nil && *other.WalletQuotaDeducted != rec.Quota) ||
			other.IsTask || other.TaskID != "" || other.PreConsumedQuota != nil ||
			(other.AdminInfo != nil && other.AdminInfo.TaskSubmittedAt != 0) ||
			rec.UserId <= 0 || rec.TokenId < 0 || rec.Quota > common.MaxQuota ||
			(clickHouse && (strings.TrimSpace(rec.RequestId) == "" || requestCounts[rec.RequestId] != 1)) || (!clickHouse && rec.Id <= 0) {
			preview.SkippedUnsafeLogs++
			continue
		}
		categories := classifyLogAnomalies(rec.OperationLogRecord, other.parsedOperationOther)
		if len(categories) == 0 || (req.Category != "all" && !slices.Contains(categories, req.Category)) {
			continue
		}
		if rec.AlreadyRefunded {
			preview.AlreadyRefundedLogs++
			continue
		}
		if _, isRoot := rootIDs[rec.UserId]; isRoot {
			preview.SkippedRootLogs++
			continue
		}
		refundQuota := rec.Quota
		if req.RefundRatio < 1 {
			// Multiply by the integral percentage first to preserve half-unit ties.
			refundQuota, err = common.QuotaRoundStrict(float64(rec.Quota) * math.Round(req.RefundRatio*100) / 100)
			if err != nil {
				return nil, err
			}
		}
		if refundQuota <= 0 {
			continue
		}
		item := model.OperationsRefundItem{
			LogCreatedAt: rec.CreatedAt, UserId: rec.UserId, Username: rec.Username,
			TokenId: rec.TokenId, TokenName: rec.TokenName, ChannelId: rec.ChannelId,
			Group: rec.Group, ModelName: rec.ModelName,
			OriginalQuota: rec.Quota, RefundQuota: refundQuota,
			GroupRatio: effectiveSiteGroupRatio(other.parsedOperationOther),
		}
		if clickHouse {
			item.LogRequestId = &rec.RequestId
		} else {
			item.LogId = &rec.Id
		}
		items = append(items, item)
		preview.MatchedLogs++
		preview.TotalOriginalQuota += int64(rec.Quota)
		preview.TotalRefundQuota += int64(refundQuota)

		u := userMap[rec.UserId]
		if u == nil {
			uname := strings.TrimSpace(rec.Username)
			if uname == "" {
				uname = fmt.Sprintf("user#%d", rec.UserId)
			}
			u = &OperationsRefundUserSummary{UserId: rec.UserId, Username: uname}
			userMap[rec.UserId] = u
		}
		u.LogCount++
		u.OriginalQuota += int64(rec.Quota)
		u.RefundQuota += int64(refundQuota)
		if rec.ChannelId > 0 {
			cs := channelMap[rec.ChannelId]
			if cs == nil {
				cs = &OperationsRefundChannelSummary{
					ChannelId:   rec.ChannelId,
					ChannelName: channelNameFromMap(rec.ChannelId, chMap, other.ChannelName),
				}
				channelMap[rec.ChannelId] = cs
			}
			cs.LogCount++
			cs.RefundQuota += int64(refundQuota)
		}
	}

	preview.AffectedUsers = len(userMap)
	preview.TotalRefundUSD = float64(preview.TotalRefundQuota) / quotaPerUnit

	users := make([]OperationsRefundUserSummary, 0, len(userMap))
	for _, u := range userMap {
		u.RefundUSD = float64(u.RefundQuota) / quotaPerUnit
		users = append(users, *u)
	}
	sort.Slice(users, func(i, j int) bool {
		if users[i].RefundQuota != users[j].RefundQuota {
			return users[i].RefundQuota > users[j].RefundQuota
		}
		return users[i].UserId < users[j].UserId
	})
	preview.Users = users

	chSummaries := make([]OperationsRefundChannelSummary, 0, len(channelMap))
	for _, cs := range channelMap {
		cs.RefundUSD = float64(cs.RefundQuota) / quotaPerUnit
		chSummaries = append(chSummaries, *cs)
	}
	sort.Slice(chSummaries, func(i, j int) bool {
		if chSummaries[i].RefundQuota != chSummaries[j].RefundQuota {
			return chSummaries[i].RefundQuota > chSummaries[j].RefundQuota
		}
		return chSummaries[i].ChannelId < chSummaries[j].ChannelId
	})
	preview.Channels = chSummaries

	return &computedRefundPlan{Preview: preview, Items: items}, nil
}

func PreviewOperationsBatchRefund(ctx context.Context, operatorID int, req OperationsRefundRequest) (*OperationsRefundPreviewResponse, error) {
	if err := req.normalize(false); err != nil {
		return nil, err
	}
	plan, err := buildRefundPlan(ctx, req)
	if err != nil {
		return nil, err
	}
	if !plan.Preview.Truncated && len(plan.Items) > 0 {
		plan.Preview.PreviewToken, err = plan.confirmation(operatorID, req, time.Now().Add(refundPreviewLifetime).Unix())
		if err != nil {
			return nil, err
		}
	}
	return &plan.Preview, nil
}

func ExecuteOperationsBatchRefund(ctx context.Context, operatorID int, operatorName string, req OperationsRefundRequest) (*OperationsRefundExecuteResponse, error) {
	if err := req.normalize(true); err != nil {
		return nil, err
	}
	deadline, _, ok := strings.Cut(req.PreviewToken, ".")
	expires, err := strconv.ParseInt(deadline, 10, 64)
	if !ok || err != nil || expires <= time.Now().Unix() {
		return nil, model.ErrRefundConflict
	}
	plan, err := buildRefundPlan(ctx, req)
	if err != nil {
		return nil, err
	}
	expected, err := plan.confirmation(operatorID, req, expires)
	if err != nil {
		return nil, err
	}
	now := time.Now().Unix()
	if plan.Preview.Truncated || len(plan.Items) == 0 || now >= expires || !hmac.Equal([]byte(expected), []byte(req.PreviewToken)) {
		return nil, model.ErrRefundConflict
	}
	batch := &model.OperationsRefundBatch{
		BatchId: "rfb_" + common.NewRequestId(), OperatorId: operatorID, OperatorName: operatorName,
		StartTimestamp: req.StartTimestamp, EndTimestamp: req.EndTimestamp, ChannelId: req.ChannelId,
		ModelName: req.ModelName, Group: req.Group, Username: req.Username, Category: req.Category,
		RefundRatio: req.RefundRatio, ExcludeRoot: *req.ExcludeRoot, Reason: req.Reason,
		AffectedUsers: plan.Preview.AffectedUsers, MatchedLogs: plan.Preview.MatchedLogs,
		TotalRefundQuota: plan.Preview.TotalRefundQuota, TotalRefundUSD: plan.Preview.TotalRefundUSD,
		CreatedAt: now,
	}
	if err := model.ExecuteOperationsRefundTransaction(ctx, batch, plan.Items); err != nil {
		return nil, err
	}
	return &OperationsRefundExecuteResponse{
		BatchId: batch.BatchId, MatchedLogs: batch.MatchedLogs, AffectedUsers: batch.AffectedUsers,
		TotalRefundQuota: batch.TotalRefundQuota, TotalRefundUSD: batch.TotalRefundUSD,
		Reason: batch.Reason, CreatedAt: batch.CreatedAt, Users: plan.Preview.Users, LogsPending: batch.LogsPending,
	}, nil
}
