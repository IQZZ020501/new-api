package openai

import (
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/relayconvert"
	"github.com/tidwall/gjson"
)

// Give the provider one stream timeout to report final usage after a
// disconnect. Unlike the idle timer, this deadline cannot be renewed by SSE.
func usageDrainOption() helper.StreamScannerOption {
	return helper.WithUsageDrain(time.Duration(constant.StreamingTimeout) * time.Second)
}

func hasReportedTokens(input, output int) bool {
	return input >= 0 && output >= 0 && (input > 0 || output > 0)
}

// Ignore initial and intermediate usage snapshots. Incomplete responses can
// carry actual token counts, but do not confirm an accelerated service tier.
func terminalResponsesUsage(event *dto.ResponsesStreamResponse, data string) *dto.Usage {
	switch event.Type {
	case "response.completed", "response.done", "response.incomplete", "response.cancelled", "response.canceled":
	default:
		return nil
	}
	resp := event.Response
	if resp == nil || resp.Usage == nil || !hasReportedTokens(resp.Usage.InputTokens, resp.Usage.OutputTokens) {
		return nil
	}
	if resp.Error != nil || gjson.Get(data, "error").Type != gjson.Null {
		return nil
	}
	switch gjson.Get(data, "response.status").Str {
	case "", "completed", "incomplete", "cancelled", "canceled":
		return resp.Usage
	}
	return nil
}

func terminalChatUsage(chunk *dto.ChatCompletionsStreamResponse) *dto.Usage {
	if chunk == nil || chunk.Usage == nil || !hasReportedTokens(chunk.Usage.PromptTokens, chunk.Usage.CompletionTokens) {
		return nil
	}
	if len(chunk.Choices) == 0 || chunk.IsFinished() {
		return chunk.Usage
	}
	return nil
}

func disconnectedResponsesUsage(info *relaycommon.RelayInfo, reported *dto.Usage) *dto.Usage {
	if reported == nil {
		return disconnectedUsage(info, nil)
	}
	usage := relayconvert.UsageFromResponsesUsage(reported)
	usage.CompletionTokenDetails.ReasoningTokens = reported.ReasoningTokens()
	return disconnectedUsage(info, usage)
}

// Keep the original request's billing session. Never turn partial text or the
// prompt estimate into a charge when the provider did not report final usage.
func disconnectedUsage(info *relaycommon.RelayInfo, usage *dto.Usage) *dto.Usage {
	status := info.StreamStatus
	if usage == nil {
		status.DisconnectUsage = relaycommon.DisconnectUsageMissing
		info.UpstreamServiceTier = ""
		return &dto.Usage{}
	}
	status.DisconnectUsage = relaycommon.DisconnectUsageReported
	if status.HasErrors() || (!status.IsNormalEnd() && status.EndReason != relaycommon.StreamEndReasonClientGone) {
		info.UpstreamServiceTier = ""
	}
	return usage
}

func applyUsagePostProcessing(info *relaycommon.RelayInfo, usage *dto.Usage, responseBody []byte) {
	if info == nil || usage == nil {
		return
	}

	switch info.ChannelType {
	case constant.ChannelTypeDeepSeek:
		if usage.PromptTokensDetails.CachedTokens == 0 && usage.PromptCacheHitTokens != 0 {
			usage.PromptTokensDetails.CachedTokens = usage.PromptCacheHitTokens
		}
	case constant.ChannelTypeZhipu_v4:
		// 智普的cached_tokens在标准位置: usage.prompt_tokens_details.cached_tokens
		if usage.PromptTokensDetails.CachedTokens == 0 {
			if usage.InputTokensDetails != nil && usage.InputTokensDetails.CachedTokens > 0 {
				usage.PromptTokensDetails.CachedTokens = usage.InputTokensDetails.CachedTokens
			} else if cachedTokens, ok := extractCachedTokensFromBody(responseBody); ok {
				usage.PromptTokensDetails.CachedTokens = cachedTokens
			} else if usage.PromptCacheHitTokens > 0 {
				usage.PromptTokensDetails.CachedTokens = usage.PromptCacheHitTokens
			}
		}
	case constant.ChannelTypeMoonshot:
		// Moonshot的cached_tokens在非标准位置: choices[].usage.cached_tokens
		if usage.PromptTokensDetails.CachedTokens == 0 {
			if usage.InputTokensDetails != nil && usage.InputTokensDetails.CachedTokens > 0 {
				usage.PromptTokensDetails.CachedTokens = usage.InputTokensDetails.CachedTokens
			} else if cachedTokens, ok := extractMoonshotCachedTokensFromBody(responseBody); ok {
				usage.PromptTokensDetails.CachedTokens = cachedTokens
			} else if cachedTokens, ok := extractCachedTokensFromBody(responseBody); ok {
				usage.PromptTokensDetails.CachedTokens = cachedTokens
			} else if usage.PromptCacheHitTokens > 0 {
				usage.PromptTokensDetails.CachedTokens = usage.PromptCacheHitTokens
			}
		}
	case constant.ChannelTypeOpenAI:
		if usage.PromptTokensDetails.CachedTokens == 0 {
			if cachedTokens, ok := extractLlamaCachedTokensFromBody(responseBody); ok {
				usage.PromptTokensDetails.CachedTokens = cachedTokens
			}
		}
	}
}

func extractCachedTokensFromBody(body []byte) (int, bool) {
	if len(body) == 0 {
		return 0, false
	}

	var payload struct {
		Usage struct {
			PromptTokensDetails struct {
				CachedTokens *int `json:"cached_tokens"`
			} `json:"prompt_tokens_details"`
			CachedTokens         *int `json:"cached_tokens"`
			PromptCacheHitTokens *int `json:"prompt_cache_hit_tokens"`
		} `json:"usage"`
	}

	if err := common.Unmarshal(body, &payload); err != nil {
		return 0, false
	}

	if payload.Usage.PromptTokensDetails.CachedTokens != nil {
		return *payload.Usage.PromptTokensDetails.CachedTokens, true
	}
	if payload.Usage.CachedTokens != nil {
		return *payload.Usage.CachedTokens, true
	}
	if payload.Usage.PromptCacheHitTokens != nil {
		return *payload.Usage.PromptCacheHitTokens, true
	}
	return 0, false
}

// extractMoonshotCachedTokensFromBody 从Moonshot的非标准位置提取cached_tokens
// Moonshot的流式响应格式: {"choices":[{"usage":{"cached_tokens":111}}]}
func extractMoonshotCachedTokensFromBody(body []byte) (int, bool) {
	if len(body) == 0 {
		return 0, false
	}

	var payload struct {
		Choices []struct {
			Usage struct {
				CachedTokens *int `json:"cached_tokens"`
			} `json:"usage"`
		} `json:"choices"`
	}

	if err := common.Unmarshal(body, &payload); err != nil {
		return 0, false
	}

	// 遍历choices查找cached_tokens
	for _, choice := range payload.Choices {
		if choice.Usage.CachedTokens != nil && *choice.Usage.CachedTokens > 0 {
			return *choice.Usage.CachedTokens, true
		}
	}

	return 0, false
}

// extractLlamaCachedTokensFromBody 从llama.cpp的非标准位置提取cache_n
func extractLlamaCachedTokensFromBody(body []byte) (int, bool) {
	if len(body) == 0 {
		return 0, false
	}

	var payload struct {
		Timings struct {
			CachedTokens *int `json:"cache_n"`
		} `json:"timings"`
	}

	if err := common.Unmarshal(body, &payload); err != nil {
		return 0, false
	}

	if payload.Timings.CachedTokens == nil {
		return 0, false
	}
	return *payload.Timings.CachedTokens, true
}
