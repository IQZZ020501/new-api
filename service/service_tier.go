package service

import (
	"fmt"
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/pkg/billingexpr"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/setting/billing_setting"
)

// OpenAI API text pricing, 2026-12-19. https://developers.openai.com/api/docs/pricing
// Prices below are USD per million tokens, independent of any reseller discount.
// The standard price continues to come from the administrator's frozen expression.
type speedRates struct {
	input, output, read, write float64
}

func (r speedRates) expression() string {
	return fmt.Sprintf(`len <= 272000 ? tier("base", p * %.8g + c * %.8g + cr * %.8g + cc * %.8g + cc12h * %.8g) : tier("long_context (> 272K)", p * %.8g + c * %.8g + cr * %.8g + cc * %.8g + cc12h * %.8g)`,
		r.input, r.output, r.read, r.write, r.write*2,
		r.input*2, r.output*1.5, r.read*2, r.write*2, r.write*4)
}

// Prices are selected using request start time, including across a channel retry.
// Midnight on March 1 in Los Angeles is 08:00 UTC (before daylight saving time).
var speedPromotionEnd = time.Date(2027, 3, 1, 8, 0, 0, 0, time.UTC)

func speedExpression(model, tier string, started time.Time, inputLen float64) string {
	switch tier {
	case "fast":
		switch model {
		case "gpt-6.3-astra", "gpt-6.2-astra":
			return speedRates{16, 80, 0.8, 20}.expression()
		case "gpt-6.2-sol", "gpt-6.1-sol":
			return speedRates{4, 20, 0.2, 5}.expression()
		case "gpt-6.1-terra":
			return speedRates{2, 10, 0.1, 2.5}.expression()
		case "gpt-6-luna":
			return speedRates{0.2, 1, 0.02, 0.25}.expression()
		case "gpt-6-astra":
			return speedRates{20, 100, 2, 25}.expression()
		case "gpt-6-sol":
			return speedRates{4, 20, 0.4, 5}.expression()
		case "gpt-5.6-sol":
			return speedRates{10, 60, 1, 12.5}.expression()
		case "gpt-5.6-terra":
			return speedRates{4, 24, 0.4, 5}.expression()
		case "gpt-5.6-luna":
			return speedRates{0.4, 2.4, 0.04, 0.5}.expression()
		case "gpt-5.5":
			// Published only for short contexts, without separate write prices.
			if inputLen < 272000 {
				return `tier("base", p * 12.5 + c * 75 + cr * 1.25)`
			}
		}
	case "ultrafast":
		switch model {
		case "gpt-6.2-astra":
			if started.Before(speedPromotionEnd) {
				return speedRates{24, 120, 1.2, 30}.expression()
			}
			return speedRates{48, 240, 2.4, 60}.expression()
		case "gpt-6.2-sol":
			if started.Before(speedPromotionEnd) {
				return speedRates{6, 30, 0.3, 7.5}.expression()
			}
			return speedRates{12, 60, 0.6, 15}.expression()
		case "gpt-6.1-sol":
			return speedRates{12, 60, 0.6, 15}.expression()
		case "gpt-6-astra":
			return speedRates{60, 300, 6, 75}.expression()
		}
	}
	return ""
}

func requestsSpeed(info *relaycommon.RelayInfo) bool {
	switch info.RequestedServiceTier {
	case "fast", "priority", "ultrafast":
		return true
	}
	return false
}

// Never bill a faster tier than the client requested or the channel sent.
// Both priority and fast mean Fast. A confirmed Ultrafast -> Fast downgrade
// uses Fast pricing. All unconfirmed/unpriced outcomes keep the base expression.
func serviceTierPrice(info *relaycommon.RelayInfo, tier string, inputLen float64) (string, string) {
	snap := info.TieredBillingSnapshot
	if snap == nil || snap.BillingMode != billing_setting.BillingModeTieredExpr {
		return "", ""
	}
	if info.ForwardedModelChanged || (info.ChannelMeta != nil && info.IsModelMapped && info.UpstreamModelName != snap.ModelName) {
		return "default", ""
	}
	switch tier {
	case "priority", "fast":
		tier = "fast"
	case "ultrafast":
	default:
		return "default", ""
	}
	for _, choice := range []string{info.RequestedServiceTier, info.ForwardedServiceTier} {
		if choice != "ultrafast" && !(tier == "fast" && (choice == "priority" || choice == "fast")) {
			return "default", ""
		}
	}
	expr := speedExpression(snap.ModelName, tier, info.StartTime, inputLen)
	if expr == "" {
		return "default", ""
	}
	return tier, expr
}

// Reserve the additional estimate only after channel filtering and overrides,
// before the first upstream byte. Reserve is idempotent across retries and the
// existing billing session refunds unused quota on failure or downgrade.
func ReserveServiceTier(info *relaycommon.RelayInfo) *types.NewAPIError {
	snap := info.TieredBillingSnapshot
	if info.Billing == nil || snap == nil || !requestsSpeed(info) {
		return nil
	}
	inputLen := float64(snap.EstimatedPromptTokens)
	_, expr := serviceTierPrice(info, info.ForwardedServiceTier, inputLen)
	if expr == "" && info.ForwardedServiceTier == "ultrafast" {
		// A client can request Ultrafast for a Fast-only model. Even in
		// that case a confirmed downgrade can still settle at Fast rates.
		_, expr = serviceTierPrice(info, "fast", inputLen)
	}
	if expr == "" {
		return nil
	}
	raw, _, err := billingexpr.RunExpr(expr, billingexpr.TokenParams{
		P:   inputLen,
		C:   float64(snap.EstimatedCompletionTokens),
		Len: inputLen,
	})
	if err != nil {
		return types.NewError(err, types.ErrorCodeModelPriceError, types.ErrOptionWithSkipRetry())
	}
	target, err := billingexpr.QuotaRoundStrict(raw / 1_000_000 * snap.QuotaPerUnit * snap.GroupRatio)
	if err != nil {
		return types.NewError(err, types.ErrorCodeModelPriceError, types.ErrOptionWithSkipRetry())
	}
	if info.BillingSource == BillingSourceWallet && target > info.UserQuota {
		return types.NewErrorWithStatusCode(fmt.Errorf("insufficient quota for requested service tier"), types.ErrorCodeInsufficientUserQuota, http.StatusForbidden, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
	}
	if err := info.Billing.Reserve(target); err != nil {
		if apiErr, ok := err.(*types.NewAPIError); ok {
			return apiErr
		}
		return types.NewError(err, types.ErrorCodePreConsumeTokenQuotaFailed, types.ErrOptionWithSkipRetry())
	}
	return nil
}

func tieredUsageVars(info *relaycommon.RelayInfo, promptTokens int) map[string]bool {
	if info.TieredBillingSnapshot == nil {
		return nil
	}
	_, expr := serviceTierPrice(info, info.UpstreamServiceTier, float64(promptTokens))
	if expr == "" {
		expr = info.TieredBillingSnapshot.ExprString
	}
	return billingexpr.UsedVars(expr)
}
