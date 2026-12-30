package openai

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/logger"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/model_setting"
	"github.com/QuantumNous/new-api/setting/reasoning"

	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
)

// PrepareResponsesWSOutboundPayload resolves channel model mapping, reasoning
// effort, disabled-field stripping, param overrides, and service-tier tracking
// while preserving the client's original WebSocket JSON frame (including
// "type": "response.create", "generate", "stream_id", and explicit zero values).
func PrepareResponsesWSOutboundPayload(
	c *gin.Context,
	info *relaycommon.RelayInfo,
	rawPayload []byte,
	req *dto.OpenAIResponsesRequest,
) ([]byte, *types.NewAPIError) {
	reqCopy, err := common.DeepCopy(req)
	if err != nil {
		return nil, types.NewError(fmt.Errorf("failed to copy responses ws request: %w", err), types.ErrorCodeInvalidRequest, types.ErrOptionWithSkipRetry())
	}

	if err := helper.ModelMappedHelper(c, info, reqCopy); err != nil {
		return nil, types.NewError(err, types.ErrorCodeChannelModelMappedError, types.ErrOptionWithSkipRetry())
	}

	suffixEffort, strippedModel := reasoning.ParseOpenAIReasoningEffortFromModelSuffix(info.UpstreamModelName)
	if suffixEffort != "" {
		info.UpstreamModelName = strippedModel
		info.ReasoningEffort = suffixEffort
	} else if reqCopy.Reasoning != nil && reqCopy.Reasoning.Effort != "" {
		info.ReasoningEffort = reqCopy.Reasoning.Effort
	}

	relaycommon.AppendRequestConversionFromRequest(info, reqCopy)

	var outbound []byte
	if model_setting.GetGlobalSettings().PassThroughRequestEnabled || info.ChannelSetting.PassThroughBodyEnabled {
		outbound = rawPayload
		info.ForwardedServiceTier = info.RequestedServiceTier
	} else {
		outbound = append([]byte(nil), rawPayload...)
		if info.UpstreamModelName != "" && info.UpstreamModelName != req.Model {
			outbound, err = sjson.SetBytes(outbound, "model", info.UpstreamModelName)
			if err != nil {
				return nil, types.NewError(err, types.ErrorCodeConvertRequestFailed, types.ErrOptionWithSkipRetry())
			}
		}
		if suffixEffort != "" {
			outbound, err = sjson.SetBytes(outbound, "reasoning.effort", suffixEffort)
			if err != nil {
				return nil, types.NewError(err, types.ErrorCodeConvertRequestFailed, types.ErrOptionWithSkipRetry())
			}
		}

		outbound, err = relaycommon.RemoveDisabledFields(outbound, info.ChannelOtherSettings, info.ChannelSetting.PassThroughBodyEnabled)
		if err != nil {
			return nil, types.NewError(err, types.ErrorCodeConvertRequestFailed, types.ErrOptionWithSkipRetry())
		}

		if len(info.ParamOverride) > 0 {
			outbound, err = relaycommon.ApplyParamOverrideWithRelayInfo(outbound, info)
			if err != nil {
				return nil, types.NewErrorWithStatusCode(err, types.ErrorCodeChannelParamOverrideInvalid, http.StatusBadRequest, types.ErrOptionWithSkipRetry())
			}
		}

		info.RecordForwardedServiceTier(outbound)
	}

	info.UpstreamRequestBodySize = int64(len(outbound))
	if tierErr := service.ReserveServiceTier(info); tierErr != nil {
		return nil, tierErr
	}
	return outbound, nil
}

// OaiResponsesWSTurnHandler sends one response.create frame over an open
// upstream WebSocket connection and relays server events back to the client
// until a terminal Responses event arrives (or the connection fails).
//
// It keeps targetConn open on normal completion so subsequent turns can reuse
// the same persistent upstream WebSocket session.
func OaiResponsesWSTurnHandler(
	c *gin.Context,
	info *relaycommon.RelayInfo,
	targetConn *websocket.Conn,
	outboundPayload []byte,
	writeClient func(messageType int, data []byte) error,
	clientDone <-chan struct{},
) (usage *dto.Usage, wroteToClient bool, turnErr *types.NewAPIError, upstreamClosed bool) {
	if info == nil || targetConn == nil {
		return nil, false, types.NewError(fmt.Errorf("invalid responses websocket connection"), types.ErrorCodeBadResponse), true
	}

	info.IsStream = true
	if info.StreamStatus == nil {
		info.StreamStatus = relaycommon.NewStreamStatus()
	}

	idleTimeout := time.Duration(constant.StreamingTimeout) * time.Second
	if idleTimeout <= 0 {
		idleTimeout = 300 * time.Second
	}

	_ = targetConn.SetWriteDeadline(time.Now().Add(30 * time.Second))
	if err := targetConn.WriteMessage(websocket.TextMessage, outboundPayload); err != nil {
		_ = targetConn.SetWriteDeadline(time.Time{})
		return nil, false, types.NewOpenAIError(fmt.Errorf("write to upstream websocket failed: %w", err), types.ErrorCodeDoRequestFailed, http.StatusBadGateway), true
	}
	_ = targetConn.SetWriteDeadline(time.Time{})

	usage = &dto.Usage{}
	var finalUsage *dto.Usage
	var responseTextBuilder strings.Builder
	imageCounter := &relaycommon.ImageGenerationCallCounter{}
	imageCommitted := false

	clientGone := false
	var drainDeadline time.Time
	markClientGone := func(err error) {
		if !clientGone {
			clientGone = true
			drainDeadline = time.Now().Add(idleTimeout)
			info.StreamStatus.SetEndReason(relaycommon.StreamEndReasonClientGone, err)
		}
	}

	for {
		if !clientGone {
			select {
			case <-clientDone:
				markClientGone(c.Request.Context().Err())
			default:
			}
		}

		readDeadline := time.Now().Add(idleTimeout)
		if clientGone && !drainDeadline.IsZero() && drainDeadline.Before(readDeadline) {
			readDeadline = drainDeadline
		}
		_ = targetConn.SetReadDeadline(readDeadline)

		msgType, msg, err := targetConn.ReadMessage()
		if err != nil {
			upstreamClosed = true
			if clientGone {
				info.StreamStatus.SetEndReason(relaycommon.StreamEndReasonClientGone, err)
				return disconnectedResponsesUsage(info, finalUsage), wroteToClient, nil, true
			}
			if !wroteToClient {
				return nil, false, types.NewOpenAIError(fmt.Errorf("read from upstream websocket failed: %w", err), types.ErrorCodeDoRequestFailed, http.StatusBadGateway), true
			}
			if websocket.IsCloseError(err, websocket.CloseNormalClosure, websocket.CloseGoingAway) {
				info.StreamStatus.SetEndReason(relaycommon.StreamEndReasonEOF, nil)
			} else {
				info.StreamStatus.SetEndReason(relaycommon.StreamEndReasonScannerErr, err)
			}
			break
		}

		if msgType != websocket.TextMessage && msgType != websocket.BinaryMessage {
			continue
		}

		info.SetFirstResponseTime()
		info.ReceivedResponseCount++
		dataStr := string(msg)

		var streamResponse dto.ResponsesStreamResponse
		if unmarshalErr := common.Unmarshal(msg, &streamResponse); unmarshalErr != nil {
			logger.LogError(c, "failed to unmarshal responses ws event: "+unmarshalErr.Error())
			info.StreamStatus.RecordError(unmarshalErr.Error())
			if !clientGone {
				if writeErr := writeClient(msgType, msg); writeErr != nil {
					markClientGone(writeErr)
				} else {
					wroteToClient = true
				}
			}
			continue
		}

		// If the upstream immediately replies with a top-level WS error event before
		// anything has been sent to the client, surface it as a NewAPIError so the
		// controller can retry another channel when eligible.
		if (streamResponse.Type == "error" || streamResponse.Type == "response.error") && !wroteToClient {
			apiErr := parseResponsesWSErrorEvent(msg)
			return nil, false, apiErr, false
		}

		observeResponsesStreamTier(info, streamResponse.Type, dataStr)
		if reported := terminalResponsesUsage(&streamResponse, dataStr); reported != nil {
			finalUsage = reported
		}

		wroteTerminal := false
		if !clientGone {
			select {
			case <-clientDone:
				markClientGone(c.Request.Context().Err())
			default:
				if writeErr := writeClient(msgType, msg); writeErr != nil {
					markClientGone(writeErr)
				} else {
					wroteToClient = true
					wroteTerminal = streamResponse.Type == "response.completed" || streamResponse.Type == "response.done"
				}
			}
		}

		isTerminal := false
		switch streamResponse.Type {
		case "response.completed", "response.done":
			isTerminal = true
			if streamResponse.Response != nil {
				if streamResponse.Response.Usage != nil {
					if streamResponse.Response.Usage.InputTokens != 0 {
						usage.PromptTokens = streamResponse.Response.Usage.InputTokens
					}
					if streamResponse.Response.Usage.OutputTokens != 0 {
						usage.CompletionTokens = streamResponse.Response.Usage.OutputTokens
						usage.CompletionTokenDetails.ReasoningTokens = streamResponse.Response.Usage.ReasoningTokens()
					}
					if streamResponse.Response.Usage.TotalTokens != 0 {
						usage.TotalTokens = streamResponse.Response.Usage.TotalTokens
					}
					if streamResponse.Response.Usage.InputTokensDetails != nil {
						usage.PromptTokensDetails.CachedTokens = streamResponse.Response.Usage.InputTokensDetails.CachedTokens
						usage.PromptTokensDetails.CacheWriteTokens = streamResponse.Response.Usage.InputTokensDetails.CacheWriteTokens
						usage.PromptTokensDetails.CacheWriteTokensDetails = streamResponse.Response.Usage.InputTokensDetails.CacheWriteTokensDetails
					}
				}
				if !imageCommitted {
					if relaycommon.IsNonBillableResponsesStatus(streamResponse.Response.Status) {
						imageCounter.Reset()
						imageCounter.Commit(info)
						imageCommitted = true
					} else {
						for i := range streamResponse.Response.Output {
							idx := i
							imageCounter.Observe(&streamResponse.Response.Output[i], &idx)
						}
						imageCounter.Commit(info)
						imageCommitted = true
					}
				}
			} else if !imageCommitted {
				imageCounter.Commit(info)
				imageCommitted = true
			}
		case "response.failed", "response.incomplete", "response.cancelled", "response.canceled", "error", "response.error":
			isTerminal = true
			if !imageCommitted {
				imageCounter.Reset()
				imageCounter.Commit(info)
				imageCommitted = true
			}
		case "response.output_text.delta":
			if !clientGone {
				responseTextBuilder.WriteString(streamResponse.Delta)
			}
		case dto.ResponsesOutputTypeItemDone:
			if streamResponse.Item != nil {
				switch streamResponse.Item.Type {
				case dto.BuildInCallWebSearchCall:
					info.CountBillableToolCall(dto.BuildInCallWebSearchCall, "")
				case dto.BuildInCallFileSearchCall:
					info.CountBillableToolCall(dto.BuildInCallFileSearchCall, "")
				case dto.BuildInCallFunctionCall:
					info.CountBillableToolCall(dto.BuildInCallFunctionCall, streamResponse.Item.Name)
				case dto.ResponsesOutputTypeImageGenerationCall:
					if !imageCommitted {
						imageCounter.Observe(streamResponse.Item, streamResponse.OutputIndex)
					}
				}
			}
		}

		if wroteTerminal && finalUsage != nil && !info.StreamStatus.HasErrors() {
			info.StreamStatus.MarkClientCompleted()
		}
		if isTerminal {
			info.StreamStatus.SetEndReason(relaycommon.StreamEndReasonDone, nil)
			break
		}
		if clientGone && finalUsage != nil {
			break
		}
	}

	_ = targetConn.SetReadDeadline(time.Time{})

	if !info.StreamStatus.IsClientCompleted() && clientGone {
		return disconnectedResponsesUsage(info, finalUsage), wroteToClient, nil, upstreamClosed
	}
	if !info.StreamStatus.IsNormalEnd() || info.StreamStatus.HasErrors() {
		info.UpstreamServiceTier = ""
	}
	if usage.CompletionTokens == 0 {
		tempStr := responseTextBuilder.String()
		if len(tempStr) > 0 {
			usage.CompletionTokens = service.CountTextToken(tempStr, info.UpstreamModelName)
		}
	}
	if usage.PromptTokens == 0 && usage.CompletionTokens != 0 {
		usage.PromptTokens = info.GetEstimatePromptTokens()
	}
	usage.TotalTokens = usage.PromptTokens + usage.CompletionTokens

	return usage, wroteToClient, nil, upstreamClosed
}

func parseResponsesWSErrorEvent(raw []byte) *types.NewAPIError {
	statusCode := int(gjson.GetBytes(raw, "status").Int())
	if statusCode < 400 || statusCode > 599 {
		statusCode = http.StatusBadGateway
	}
	var payload struct {
		Error *types.OpenAIError `json:"error"`
	}
	if err := common.Unmarshal(raw, &payload); err == nil && payload.Error != nil && (payload.Error.Message != "" || payload.Error.Type != "") {
		if payload.Error.Type == "" {
			payload.Error.Type = "upstream_error"
		}
		return types.WithOpenAIError(*payload.Error, statusCode)
	}
	return types.NewOpenAIError(fmt.Errorf("upstream responses websocket error"), types.ErrorCodeBadResponse, statusCode)
}
