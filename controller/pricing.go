package controller

import (
	"maps"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/gin-gonic/gin"
)

func filterPricingByUsableGroups(pricing []model.Pricing, usableGroup map[string]string) []model.Pricing {
	if len(pricing) == 0 {
		return pricing
	}
	if len(usableGroup) == 0 {
		return []model.Pricing{}
	}

	filtered := make([]model.Pricing, 0, len(pricing))
	for _, item := range pricing {
		// The cached slice belongs to all callers. Project onto a fresh group list.
		if common.StringsContains(item.EnableGroup, "all") {
			item.EnableGroup = slices.Sorted(maps.Keys(usableGroup))
		} else {
			groups := make([]string, 0, len(item.EnableGroup))
			for _, group := range item.EnableGroup {
				if _, ok := usableGroup[group]; ok {
					groups = append(groups, group)
				}
			}
			item.EnableGroup = groups
		}
		if len(item.EnableGroup) > 0 {
			filtered = append(filtered, item)
		}
	}
	return filtered
}

type pricingItem struct {
	*model.Pricing
	GroupBillingExpr map[string]string `json:"group_billing_expr,omitempty"`
}

func GetPricing(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	pricing := model.GetPricing()
	userId, exists := c.Get("id")
	usableGroup := map[string]string{}
	groupRatio := map[string]float64{}
	for s, f := range ratio_setting.GetGroupRatioCopy() {
		groupRatio[s] = f
	}
	var group string
	if exists {
		user, err := model.GetUserCache(userId.(int))
		if err == nil {
			group = user.Group
			for g := range groupRatio {
				ratio, ok := ratio_setting.GetGroupGroupRatio(group, g)
				if ok {
					groupRatio[g] = ratio
				}
			}
		}
	}

	usableGroup = service.GetUserUsableGroups(group)
	pricing = filterPricingByUsableGroups(pricing, usableGroup)
	groupExprs := billing_setting.GetGroupBillingExprCopy()
	items := make([]pricingItem, len(pricing))
	for i := range pricing {
		item := &items[i]
		item.Pricing = &pricing[i]
		if item.BillingMode != billing_setting.BillingModeTieredExpr {
			continue
		}
		for _, name := range item.EnableGroup {
			expr := groupExprs[name][item.ModelName]
			if strings.TrimSpace(expr) == "" {
				continue
			}
			if item.GroupBillingExpr == nil {
				item.GroupBillingExpr = make(map[string]string)
			}
			item.GroupBillingExpr[name] = expr
		}
	}
	// check groupRatio contains usableGroup
	for group := range ratio_setting.GetGroupRatioCopy() {
		if _, ok := usableGroup[group]; !ok {
			delete(groupRatio, group)
		}
	}

	c.JSON(200, gin.H{
		"success":            true,
		"data":               items,
		"vendors":            model.GetVendors(),
		"group_ratio":        groupRatio,
		"usable_group":       usableGroup,
		"supported_endpoint": model.GetSupportedEndpointMap(),
		"auto_groups":        service.GetUserAutoGroup(group),
		"pricing_version":    "a42d372ccf0b5dd13ecf71203521f9d2",
	})
}

func ResetModelRatio(c *gin.Context) {
	defaultStr := ratio_setting.DefaultModelRatio2JSONString()
	err := model.UpdateOption("ModelRatio", defaultStr)
	if err != nil {
		c.JSON(200, gin.H{
			"success": false,
			"message": err.Error(),
		})
		return
	}
	err = ratio_setting.UpdateModelRatioByJSONString(defaultStr)
	if err != nil {
		c.JSON(200, gin.H{
			"success": false,
			"message": err.Error(),
		})
		return
	}
	c.JSON(200, gin.H{
		"success": true,
		"message": "重置模型倍率成功",
	})
}
