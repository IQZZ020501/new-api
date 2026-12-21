package controller

import (
	"sort"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	perfmetrics "github.com/QuantumNous/new-api/pkg/perf_metrics"
	"github.com/QuantumNous/new-api/service"

	"github.com/gin-gonic/gin"
	"github.com/samber/lo"
)

type channelModelStatus struct {
	MetaID            int                                  `json:"meta_id,omitempty"`
	CreatedTime       int64                                `json:"created_time,omitempty"`
	ModelName         string                               `json:"model_name"`
	Icon              string                               `json:"icon,omitempty"`
	Enabled           bool                                 `json:"enabled"`
	Channels          *model.ModelChannelCount             `json:"channels,omitempty"`
	Metrics           *perfmetrics.ModelSummary            `json:"metrics,omitempty"`
	TestMetrics       *model.ModelChannelTestHourlySummary `json:"test_metrics,omitempty"`
	MyCacheRate       *float64                             `json:"my_cache_rate,omitempty"`
	MyCacheNoRequests bool                                 `json:"my_cache_no_requests,omitempty"`
	LastTest          *model.ModelChannelTestSummary       `json:"last_test,omitempty"`
}

func GetChannelStatus(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	admin := c.GetInt("role") >= common.RoleAdminUser
	catalog := model.GetPricing()
	var groups []string
	if !admin {
		usable := service.GetUserUsableGroups(c.GetString("group"))
		catalog = filterPricingByUsableGroups(catalog, usable)
		groups = append(lo.Keys(usable), "all")
	}
	counts, err := model.GetModelChannelCounts(groups)
	if err != nil {
		common.SysError("failed to load channel availability: " + err.Error())
		common.ApiErrorMsg(c, "Failed to load channel status")
		return
	}

	now := time.Now()
	hourlyStart := perfmetrics.HourlySummaryStart(now)
	lastTests, err := model.GetModelChannelTestSummaries(groups, now.Add(-24*time.Hour).Unix(), now.Unix())
	if err != nil {
		common.SysError("failed to load channel test results: " + err.Error())
		common.ApiErrorMsg(c, "Failed to load channel status")
		return
	}
	testMetrics, err := model.GetModelChannelTestHourlySummaries(groups, hourlyStart, now.Unix())
	if err != nil {
		common.SysError("failed to load channel test history: " + err.Error())
		common.ApiErrorMsg(c, "Failed to load channel status")
		return
	}
	summary, err := perfmetrics.QueryHourlySummary(now, groups)
	if err != nil {
		common.SysError("failed to load channel metrics: " + err.Error())
		common.ApiErrorMsg(c, "Failed to load channel status")
		return
	}
	metrics := make(map[string]*perfmetrics.ModelSummary, len(summary.Models))
	for i := range summary.Models {
		m := &summary.Models[i]
		metrics[m.ModelName] = m
	}
	start, reset := cacheDayBounds(now)
	var myUsage map[string]model.UserCacheUsage
	if userID := c.GetInt("id"); userID > 0 {
		myUsage, err = model.GetUserModelCacheUsage(c.Request.Context(), userID, groups, start, now.Unix())
		if err != nil {
			// A separate log database may be unavailable while the channels are healthy.
			common.SysError("failed to load personal cache rates: " + err.Error())
		}
	}
	vendorIcons := make(map[int]string)
	for _, vendor := range model.GetVendors() {
		vendorIcons[vendor.ID] = vendor.Icon
	}
	icons := make(map[string]string, len(catalog))
	catalogByModel := make(map[string]model.Pricing, len(catalog))
	for _, item := range catalog {
		icon := item.Icon
		if icon == "" {
			icon = vendorIcons[item.VendorID]
		}
		icons[item.ModelName] = icon
		catalogByModel[item.ModelName] = item
	}

	rows := make([]channelModelStatus, 0, len(counts))
	for i := range counts {
		count := &counts[i]
		icon, visible := icons[count.Model]
		if !admin && !visible {
			continue
		}
		meta := catalogByModel[count.Model]
		row := channelModelStatus{
			MetaID:      meta.MetaID,
			CreatedTime: meta.CreatedTime,
			ModelName:   count.Model,
			Icon:        icon,
			Enabled:     count.Enabled > 0,
			Metrics:     metrics[count.Model],
			TestMetrics: testMetrics[count.Model],
			LastTest:    lastTests[count.Model],
		}
		if admin {
			row.Channels = count
		}
		if myUsage != nil {
			usage := myUsage[count.Model]
			row.MyCacheRate = usage.Percentage()
			row.MyCacheNoRequests = !usage.HasRequests
		}
		rows = append(rows, row)
	}
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].CreatedTime != rows[j].CreatedTime {
			return rows[i].CreatedTime > rows[j].CreatedTime
		}
		if rows[i].MetaID != rows[j].MetaID {
			return rows[i].MetaID > rows[j].MetaID
		}
		return rows[i].ModelName < rows[j].ModelName
	})
	common.ApiSuccess(c, gin.H{"updated_at": now.Unix(), "cache_reset_at": reset, "models": rows})
}
