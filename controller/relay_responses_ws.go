package controller

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	perfmetrics "github.com/QuantumNous/new-api/pkg/perf_metrics"
	"github.com/QuantumNous/new-api/relay"
	"github.com/QuantumNous/new-api/relay/channel"
	"github.com/QuantumNous/new-api/relay/channel/openai"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/bytedance/gopkg/util/gopool"
	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
	"github.com/tidwall/gjson"
)

const minResponsesWSReadLimit int64 = 64 << 20 // 64 MiB

var responsesWSUpgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

type responsesWSClientFrame struct {
	msgType int
	data    []byte
}

type responsesWSUpstreamSession struct {
	channel    *model.Channel
	conn       *websocket.Conn
	usingGroup string
}

func (s *responsesWSUpstreamSession) close() {
	if s == nil {
		return
	}
	if s.conn != nil {
		_ = s.conn.Close()
		s.conn = nil
	}
	s.channel = nil
	s.usingGroup = ""
}

func responsesWSReadLimit() int64 {
	if constant.MaxRequestBodyMB > 0 {
		limit := int64(constant.MaxRequestBodyMB) << 20
		if limit >= minResponsesWSReadLimit {
			return limit
		}
	}
	return minResponsesWSReadLimit
}

// RelayResponsesWebSocket handles OpenAI Responses API WebSocket mode
// (GET /v1/responses upgraded to WebSocket). A single persistent client
// WebSocket may issue multiple sequential response.create turns; each turn
// runs full model validation, billing, logging, and channel affinity while
// reusing the open upstream WebSocket connection whenever compatible.
func RelayResponsesWebSocket(c *gin.Context) {
	clientWs, err := responsesWSUpgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		logger.LogError(c, fmt.Sprintf("responses ws upgrade failed: %v", err))
		return
	}
	clientWs.SetReadLimit(responsesWSReadLimit())
	defer clientWs.Close()

	var writeMu sync.Mutex
	writeClient := func(messageType int, data []byte) error {
		writeMu.Lock()
		defer writeMu.Unlock()
		_ = clientWs.SetWriteDeadline(time.Now().Add(30 * time.Second))
		err := clientWs.WriteMessage(messageType, data)
		_ = clientWs.SetWriteDeadline(time.Time{})
		return err
	}

	clientMsgCh := make(chan responsesWSClientFrame, 8)
	clientDone := make(chan struct{})
	gopool.Go(func() {
		defer close(clientDone)
		defer close(clientMsgCh)
		for {
			msgType, data, readErr := clientWs.ReadMessage()
			if readErr != nil {
				if !websocket.IsCloseError(readErr, websocket.CloseNormalClosure, websocket.CloseGoingAway, websocket.CloseNoStatusReceived) {
					logger.LogDebug(c, fmt.Sprintf("responses ws client read closed: %v", readErr))
				}
				return
			}
			select {
			case clientMsgCh <- responsesWSClientFrame{msgType: msgType, data: data}:
			case <-c.Request.Context().Done():
				return
			}
		}
	})

	session := &responsesWSUpstreamSession{}
	defer session.close()

	turnIndex := 0
	for {
		select {
		case <-c.Request.Context().Done():
			return
		case frame, ok := <-clientMsgCh:
			if !ok {
				return
			}
			if frame.msgType != websocket.TextMessage {
				writeResponsesWSError(c, writeClient, http.StatusBadRequest, types.NewErrorWithStatusCode(
					errors.New("websocket frame must be UTF-8 JSON text"),
					types.ErrorCodeInvalidRequest,
					http.StatusBadRequest,
					types.ErrOptionWithSkipRetry(),
				))
				continue
			}

			if !gjson.ValidBytes(frame.data) {
				writeResponsesWSError(c, writeClient, http.StatusBadRequest, types.NewErrorWithStatusCode(
					errors.New("invalid JSON payload"),
					types.ErrorCodeInvalidRequest,
					http.StatusBadRequest,
					types.ErrOptionWithSkipRetry(),
				))
				continue
			}

			eventType := gjson.GetBytes(frame.data, "type").Str
			if eventType != "response.create" {
				if session.conn != nil {
					_ = session.conn.SetWriteDeadline(time.Now().Add(30 * time.Second))
					fwdErr := session.conn.WriteMessage(frame.msgType, frame.data)
					_ = session.conn.SetWriteDeadline(time.Time{})
					if fwdErr != nil {
						session.close()
						writeResponsesWSError(c, writeClient, http.StatusBadGateway, types.NewOpenAIError(fwdErr, types.ErrorCodeDoRequestFailed, http.StatusBadGateway))
					}
					continue
				}
				writeResponsesWSError(c, writeClient, http.StatusBadRequest, types.NewErrorWithStatusCode(
					fmt.Errorf("unsupported websocket event type %q before response.create", eventType),
					types.ErrorCodeInvalidRequest,
					http.StatusBadRequest,
					types.ErrOptionWithSkipRetry(),
				))
				continue
			}

			turnIndex++
			handleResponsesWSTurn(c, clientWs, writeClient, clientDone, session, frame.data, turnIndex)
		}
	}
}

func handleResponsesWSTurn(
	baseCtx *gin.Context,
	clientWs *websocket.Conn,
	writeClient func(messageType int, data []byte) error,
	clientDone <-chan struct{},
	session *responsesWSUpstreamSession,
	rawFrame []byte,
	turnIndex int,
) {
	turnCtx := cloneContextForWSTurn(baseCtx, rawFrame, turnIndex)
	requestId := turnCtx.GetString(common.RequestIdKey)

	var newAPIError *types.NewAPIError
	var wroteToClient bool
	var relayInfo *relaycommon.RelayInfo

	defer func() {
		if newAPIError != nil {
			logger.LogError(turnCtx, fmt.Sprintf("responses ws relay error: %s", common.LocalLogPreview(newAPIError.Error())))
			newAPIError = service.NormalizeViolationFeeError(newAPIError)
			if relayInfo != nil && relayInfo.Billing != nil {
				relayInfo.Billing.Refund(turnCtx)
			}
			if relayInfo != nil {
				service.ChargeViolationFeeIfNeeded(turnCtx, relayInfo, newAPIError)
			}
			if !wroteToClient {
				newAPIError.SetMessage(common.MessageWithRequestId(newAPIError.Error(), requestId))
				writeResponsesWSError(turnCtx, writeClient, newAPIError.StatusCode, newAPIError)
			}
			if relayInfo != nil {
				infoCopy := relayInfo
				gopool.Go(func() {
					perfmetrics.RecordRelaySample(infoCopy, false, 0)
				})
			}
		}
	}()

	req, err := helper.ParseAndValidateResponsesWSRequest(rawFrame)
	if err != nil {
		newAPIError = types.NewErrorWithStatusCode(err, types.ErrorCodeInvalidRequest, http.StatusBadRequest, types.ErrOptionWithSkipRetry())
		return
	}

	if limitErr := validateWSTokenModelLimit(turnCtx, req.Model); limitErr != nil {
		newAPIError = limitErr
		return
	}

	initialChannel, reusableConn, selectErr := selectInitialResponsesWSChannel(turnCtx, session, req.Model)
	if selectErr != nil {
		newAPIError = selectErr
		return
	}
	if setupErr := middleware.SetupContextForSelectedChannel(turnCtx, initialChannel, req.Model); setupErr != nil {
		newAPIError = setupErr
		return
	}

	relayInfo = relaycommon.GenRelayInfoResponses(turnCtx, req)
	relayInfo.ClientWs = clientWs
	relayInfo.IsStream = true
	relayInfo.RequestId = requestId
	relayInfo.StartTime = time.Now()
	relayInfo.StreamStatus = relaycommon.NewStreamStatus()

	needSensitiveCheck := setting.ShouldCheckPromptSensitive()
	needCountToken := constant.CountToken
	var meta *types.TokenCountMeta
	if needSensitiveCheck || needCountToken {
		meta = req.GetTokenCountMeta()
	} else {
		meta = fastTokenCountMetaForPricing(req)
	}

	if needSensitiveCheck && meta != nil {
		contains, words := service.CheckSensitiveText(meta.CombineText)
		if contains {
			logger.LogWarn(turnCtx, fmt.Sprintf("user sensitive words detected: %s", strings.Join(words, ", ")))
			newAPIError = types.NewError(errors.New("sensitive words detected"), types.ErrorCodeSensitiveWordsDetected, types.ErrOptionWithSkipRetry())
			return
		}
	}

	tokens, err := service.EstimateRequestToken(turnCtx, meta, relayInfo)
	if err != nil {
		newAPIError = types.NewError(err, types.ErrorCodeCountTokenFailed, types.ErrOptionWithSkipRetry())
		return
	}
	relayInfo.SetEstimatePromptTokens(tokens)

	priceData, err := helper.ModelPriceHelper(turnCtx, relayInfo, tokens, meta)
	if err != nil {
		newAPIError = types.NewError(err, types.ErrorCodeModelPriceError, types.ErrOptionWithStatusCode(http.StatusBadRequest), types.ErrOptionWithSkipRetry())
		return
	}

	if priceData.FreeModel {
		logger.LogInfo(turnCtx, fmt.Sprintf("模型 %s 免费，跳过预扣费", relayInfo.OriginModelName))
	} else {
		newAPIError = service.PreConsumeBilling(turnCtx, priceData.QuotaToPreConsume, relayInfo)
		if newAPIError != nil {
			return
		}
	}

	retryParam := &service.RetryParam{
		Ctx:         turnCtx,
		TokenGroup:  relayInfo.TokenGroup,
		ModelName:   relayInfo.OriginModelName,
		RequestPath: turnCtx.Request.URL.Path,
		Retry:       common.GetPointer(0),
	}
	relayInfo.RetryIndex = 0
	relayInfo.LastError = nil

	for ; retryParam.GetRetry() <= common.RetryTimes; retryParam.IncreaseRetry() {
		relayInfo.RetryIndex = retryParam.GetRetry()

		var ch *model.Channel
		var targetConn *websocket.Conn
		if retryParam.GetRetry() == 0 {
			ch = initialChannel
			targetConn = reusableConn
		} else {
			session.close()
			var chErr *types.NewAPIError
			ch, chErr = getChannel(turnCtx, relayInfo, retryParam)
			if chErr != nil {
				logger.LogError(turnCtx, chErr.Error())
				newAPIError = chErr
				break
			}
		}

		addUsedChannel(turnCtx, ch.Id)
		relayInfo.InitChannelMeta(turnCtx)

		if relayInfo.ApiType != constant.APITypeOpenAI {
			newAPIError = types.NewErrorWithStatusCode(
				fmt.Errorf("channel #%d (api type %d) does not support OpenAI Responses WebSocket", ch.Id, relayInfo.ApiType),
				types.ErrorCodeInvalidApiType,
				http.StatusBadRequest,
			)
			relayInfo.LastError = newAPIError
			if !shouldRetry(turnCtx, newAPIError, common.RetryTimes-retryParam.GetRetry()) {
				break
			}
			continue
		}

		adaptor := relay.GetAdaptor(relayInfo.ApiType)
		if adaptor == nil {
			newAPIError = types.NewError(fmt.Errorf("invalid api type: %d", relayInfo.ApiType), types.ErrorCodeInvalidApiType, types.ErrOptionWithSkipRetry())
			break
		}
		adaptor.Init(relayInfo)

		outboundPayload, prepErr := openai.PrepareResponsesWSOutboundPayload(turnCtx, relayInfo, rawFrame, req)
		if prepErr != nil {
			newAPIError = prepErr
			break
		}

		statusCodeMappingStr := turnCtx.GetString("status_code_mapping")
		if targetConn == nil {
			var httpResp *http.Response
			var dialErr error
			targetConn, httpResp, dialErr = channel.DialWssWithResponse(adaptor, turnCtx, relayInfo)
			if dialErr != nil {
				if httpResp != nil {
					newAPIError = service.RelayErrorHandler(turnCtx.Request.Context(), httpResp, false)
					service.ResetStatusCode(newAPIError, statusCodeMappingStr)
				} else {
					newAPIError = types.NewOpenAIError(dialErr, types.ErrorCodeDoRequestFailed, http.StatusBadGateway)
				}
				newAPIError = service.NormalizeViolationFeeError(newAPIError)
				relayInfo.LastError = newAPIError
				processChannelError(turnCtx, *types.NewChannelError(ch.Id, ch.Type, ch.Name, ch.ChannelInfo.IsMultiKey, common.GetContextKeyString(turnCtx, constant.ContextKeyChannelKey), ch.GetAutoBan()), newAPIError)
				if !shouldRetry(turnCtx, newAPIError, common.RetryTimes-retryParam.GetRetry()) {
					break
				}
				continue
			}
		}

		relayInfo.TargetWs = targetConn
		usage, wrote, turnErr, upstreamClosed := openai.OaiResponsesWSTurnHandler(
			turnCtx,
			relayInfo,
			targetConn,
			outboundPayload,
			writeClient,
			clientDone,
		)
		wroteToClient = wroteToClient || wrote

		if upstreamClosed {
			if session.conn == targetConn {
				session.close()
			} else {
				_ = targetConn.Close()
			}
		} else {
			session.channel = ch
			session.conn = targetConn
			session.usingGroup = relayInfo.UsingGroup
		}

		if turnErr == nil {
			relayInfo.LastError = nil
			newAPIError = nil
			service.RecordChannelAffinity(turnCtx, ch.Id)
			if strings.HasPrefix(relayInfo.OriginModelName, "gpt-4o-audio") {
				service.PostAudioConsumeQuota(turnCtx, relayInfo, usage, "")
			} else {
				service.PostTextConsumeQuota(turnCtx, relayInfo, usage, nil)
			}
			return
		}

		service.ResetStatusCode(turnErr, statusCodeMappingStr)
		turnErr = service.NormalizeViolationFeeError(turnErr)
		newAPIError = turnErr
		relayInfo.LastError = newAPIError
		processChannelError(turnCtx, *types.NewChannelError(ch.Id, ch.Type, ch.Name, ch.ChannelInfo.IsMultiKey, common.GetContextKeyString(turnCtx, constant.ContextKeyChannelKey), ch.GetAutoBan()), newAPIError)

		if wroteToClient || !shouldRetry(turnCtx, newAPIError, common.RetryTimes-retryParam.GetRetry()) {
			break
		}
		if session.conn == targetConn {
			session.close()
		}
	}
}

func cloneContextForWSTurn(baseCtx *gin.Context, rawFrame []byte, turnIndex int) *gin.Context {
	turnCtx := baseCtx.Copy()
	baseReqID := baseCtx.GetString(common.RequestIdKey)
	if baseReqID == "" {
		baseReqID = common.GetUUID()
	}
	turnCtx.Set(common.RequestIdKey, fmt.Sprintf("%s-t%d", baseReqID, turnIndex))
	delete(turnCtx.Keys, common.KeyBodyStorage)
	turnCtx.Set(common.KeyRequestBody, rawFrame)
	delete(turnCtx.Keys, "use_channel")
	delete(turnCtx.Keys, string(constant.ContextKeyAutoGroup))
	delete(turnCtx.Keys, string(constant.ContextKeyAutoGroupIndex))
	delete(turnCtx.Keys, string(constant.ContextKeyAutoGroupRetryIndex))
	common.SetContextKey(turnCtx, constant.ContextKeyRequestStartTime, time.Now())
	return turnCtx
}

func validateWSTokenModelLimit(c *gin.Context, modelName string) *types.NewAPIError {
	if _, specific := common.GetContextKey(c, constant.ContextKeyTokenSpecificChannelId); specific {
		return nil
	}
	if !common.GetContextKeyBool(c, constant.ContextKeyTokenModelLimitEnabled) {
		return nil
	}
	rawLimit, ok := common.GetContextKey(c, constant.ContextKeyTokenModelLimit)
	if !ok {
		return types.NewErrorWithStatusCode(
			errors.New(i18n.T(c, i18n.MsgDistributorTokenNoModelAccess)),
			types.ErrorCodeAccessDenied,
			http.StatusForbidden,
			types.ErrOptionWithSkipRetry(),
		)
	}
	tokenModelLimit, ok := rawLimit.(map[string]bool)
	if !ok {
		tokenModelLimit = map[string]bool{}
	}
	matchName := ratio_setting.FormatMatchingModelName(modelName)
	if _, allowed := tokenModelLimit[matchName]; !allowed {
		return types.NewErrorWithStatusCode(
			errors.New(i18n.T(c, i18n.MsgDistributorTokenModelForbidden, map[string]any{"Model": modelName})),
			types.ErrorCodeAccessDenied,
			http.StatusForbidden,
			types.ErrOptionWithSkipRetry(),
		)
	}
	return nil
}

func selectInitialResponsesWSChannel(
	c *gin.Context,
	session *responsesWSUpstreamSession,
	modelName string,
) (*model.Channel, *websocket.Conn, *types.NewAPIError) {
	usingGroup := common.GetContextKeyString(c, constant.ContextKeyUsingGroup)

	// 1. Token pinned to a specific channel ID.
	if rawChannelID, ok := common.GetContextKey(c, constant.ContextKeyTokenSpecificChannelId); ok {
		id, err := strconv.Atoi(fmt.Sprint(rawChannelID))
		if err != nil {
			return nil, nil, types.NewErrorWithStatusCode(
				errors.New(i18n.T(c, i18n.MsgDistributorInvalidChannelId)),
				types.ErrorCodeInvalidRequest,
				http.StatusBadRequest,
				types.ErrOptionWithSkipRetry(),
			)
		}
		if session != nil && session.conn != nil && session.channel != nil && session.channel.Id == id {
			return session.channel, session.conn, nil
		}
		session.close()
		ch, err := model.GetChannelById(id, true)
		if err != nil {
			return nil, nil, types.NewErrorWithStatusCode(
				errors.New(i18n.T(c, i18n.MsgDistributorInvalidChannelId)),
				types.ErrorCodeInvalidRequest,
				http.StatusBadRequest,
				types.ErrOptionWithSkipRetry(),
			)
		}
		if ch.Status != common.ChannelStatusEnabled {
			return nil, nil, types.NewErrorWithStatusCode(
				errors.New(i18n.T(c, i18n.MsgDistributorChannelDisabled)),
				types.ErrorCodeAccessDenied,
				http.StatusForbidden,
				types.ErrOptionWithSkipRetry(),
			)
		}
		return ch, nil, nil
	}

	// 2. Reuse existing sticky upstream WebSocket connection when still enabled and compatible.
	if session != nil && session.conn != nil && session.channel != nil {
		targetGroup := usingGroup
		if usingGroup == "auto" && session.usingGroup != "" {
			targetGroup = session.usingGroup
		}
		if fresh, err := model.CacheGetChannel(session.channel.Id); err == nil && fresh != nil &&
			fresh.Status == common.ChannelStatusEnabled &&
			model.IsChannelEnabledForGroupModel(targetGroup, modelName, fresh.Id) {
			if usingGroup == "auto" {
				common.SetContextKey(c, constant.ContextKeyAutoGroup, targetGroup)
			}
			session.channel = fresh
			return fresh, session.conn, nil
		}
		session.close()
	}

	// 3. Channel affinity preference (e.g. prompt_cache_key).
	if preferredID, found := service.GetPreferredChannelByAffinity(c, modelName, usingGroup); found {
		preferred, err := model.CacheGetChannel(preferredID)
		if err == nil && preferred != nil && preferred.Status == common.ChannelStatusEnabled {
			if usingGroup == "auto" {
				userGroup := common.GetContextKeyString(c, constant.ContextKeyUserGroup)
				for _, g := range service.GetUserAutoGroup(userGroup) {
					if model.IsChannelEnabledForGroupModel(g, modelName, preferred.Id) {
						common.SetContextKey(c, constant.ContextKeyAutoGroup, g)
						service.MarkChannelAffinityUsed(c, g, preferred.Id)
						return preferred, nil, nil
					}
				}
			} else if model.IsChannelEnabledForGroupModel(usingGroup, modelName, preferred.Id) {
				service.MarkChannelAffinityUsed(c, usingGroup, preferred.Id)
				return preferred, nil, nil
			}
		}
		if !service.ShouldKeepChannelAffinityOnChannelDisabled() {
			service.ClearCurrentChannelAffinityCache(c)
		}
	}

	// 4. Standard channel selection.
	ch, selectGroup, err := service.CacheGetRandomSatisfiedChannel(&service.RetryParam{
		Ctx:         c,
		ModelName:   modelName,
		TokenGroup:  usingGroup,
		RequestPath: c.Request.URL.Path,
		Retry:       common.GetPointer(0),
	})
	if err != nil {
		showGroup := usingGroup
		if usingGroup == "auto" {
			showGroup = fmt.Sprintf("auto(%s)", selectGroup)
		}
		return nil, nil, types.NewErrorWithStatusCode(
			errors.New(i18n.T(c, i18n.MsgDistributorGetChannelFailed, map[string]any{"Group": showGroup, "Model": modelName, "Error": err.Error()})),
			types.ErrorCodeModelNotFound,
			http.StatusServiceUnavailable,
			types.ErrOptionWithSkipRetry(),
		)
	}
	if ch == nil {
		return nil, nil, types.NewErrorWithStatusCode(
			errors.New(i18n.T(c, i18n.MsgDistributorNoAvailableChannel, map[string]any{"Group": usingGroup, "Model": modelName})),
			types.ErrorCodeModelNotFound,
			http.StatusServiceUnavailable,
			types.ErrOptionWithSkipRetry(),
		)
	}
	return ch, nil, nil
}

func writeResponsesWSError(
	c *gin.Context,
	writeClient func(messageType int, data []byte) error,
	statusCode int,
	apiErr *types.NewAPIError,
) {
	if apiErr == nil {
		return
	}
	if statusCode < 400 || statusCode > 599 {
		statusCode = http.StatusInternalServerError
	}
	payload := map[string]any{
		"type":   "error",
		"status": statusCode,
		"error":  apiErr.ToOpenAIError(),
	}
	raw, err := common.Marshal(payload)
	if err != nil {
		logger.LogError(c, "marshal responses ws error failed: "+err.Error())
		return
	}
	_ = writeClient(websocket.TextMessage, raw)
}
