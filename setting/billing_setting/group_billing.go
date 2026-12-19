package billing_setting

import (
	"fmt"
	"maps"
	"strings"
	"sync/atomic"

	"github.com/QuantumNous/new-api/common"
)

const GroupBillingExprOptionKey = "billing_setting.group_billing_expr"

// Publish the entire validated table at once. Readers never see a mix of prices
// from different configuration revisions during periodic option refreshes.
type groupPrices map[string]map[string]string

var activeGroupPrices atomic.Pointer[groupPrices]

func GetBillingExprForGroup(model, group string) (string, bool) {
	if prices := activeGroupPrices.Load(); prices != nil {
		if expr, ok := (*prices)[group][model]; ok {
			return expr, true
		}
	}
	return GetBillingExpr(model)
}

func GetGroupBillingExprCopy() map[string]map[string]string {
	copy := make(map[string]map[string]string)
	if prices := activeGroupPrices.Load(); prices != nil {
		for group, models := range *prices {
			copy[group] = maps.Clone(models)
		}
	}
	return copy
}

func parseGroupBillingExpr(raw string) (groupPrices, error) {
	var prices groupPrices
	if err := common.UnmarshalJsonStr(raw, &prices); err != nil {
		return nil, fmt.Errorf("invalid group billing configuration: %w", err)
	}
	if prices == nil {
		return nil, fmt.Errorf("expected an object of billing groups")
	}
	for group, models := range prices {
		if group == "" || group != strings.TrimSpace(group) || models == nil {
			return nil, fmt.Errorf("invalid billing group %q", group)
		}
		for model, expr := range models {
			if model == "" || model != strings.TrimSpace(model) || strings.TrimSpace(expr) == "" {
				return nil, fmt.Errorf("invalid billing entry for group %q, model %q", group, model)
			}
			if err := SmokeTestExpr(expr); err != nil {
				return nil, fmt.Errorf("invalid price for group %q, model %q: %w", group, model, err)
			}
		}
	}
	return prices, nil
}

func ValidateGroupBillingExpr(raw string) error {
	_, err := parseGroupBillingExpr(raw)
	return err
}

func SetGroupBillingExprFromJSONString(raw string) error {
	prices, err := parseGroupBillingExpr(raw)
	if err != nil {
		return err
	}
	activeGroupPrices.Store(&prices)
	return nil
}
