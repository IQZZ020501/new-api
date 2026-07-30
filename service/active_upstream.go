package service

import (
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"

	"github.com/gin-gonic/gin"
)

type ActiveUpstreamRequestFilter struct {
	UserID              *int
	StartTimestamp      int64
	EndTimestamp        int64
	ModelName           string
	Username            string
	TokenName           string
	ChannelID           int
	Group               string
	RequestID           string
	UpstreamRequestID   string
	IncludeChannelTests bool
	IncludeChannelNames bool
	Limit               int
}

var (
	// ponytail: live state is process-local; use a shared Redis registry when
	// cross-node live visibility becomes a deployment requirement.
	activeUpstreamRequests sync.Map
	activeUpstreamSequence atomic.Int64
	activeUpstreamVersion  atomic.Uint64
	activeUserVersions     sync.Map
)

func StartActiveUpstreamRequest(c *gin.Context, info *relaycommon.RelayInfo) {
	storeActiveUpstreamRequest(c, info, false)
}

func UpdateActiveUpstreamRequest(c *gin.Context, info *relaycommon.RelayInfo) {
	storeActiveUpstreamRequest(c, info, true)
}

func UpdateActiveUpstreamRequestID(c *gin.Context) {
	if c == nil {
		return
	}
	requestID := c.GetString(common.RequestIdKey)
	upstreamRequestID := c.GetString(common.UpstreamRequestIdKey)
	if requestID == "" || upstreamRequestID == "" {
		return
	}

	value, exists := activeUpstreamRequests.Load(requestID)
	active, ok := value.(*model.Log)
	if !exists || !ok || active.UpstreamRequestId == upstreamRequestID {
		return
	}

	updated := *active
	updated.UpstreamRequestId = upstreamRequestID
	activeUpstreamRequests.CompareAndSwap(requestID, active, &updated)
}

func storeActiveUpstreamRequest(c *gin.Context, info *relaycommon.RelayInfo, requireExisting bool) {
	if c == nil || info == nil {
		return
	}
	requestID := c.GetString(common.RequestIdKey)
	if requestID == "" {
		return
	}

	existingValue, exists := activeUpstreamRequests.Load(requestID)
	if requireExisting && !exists {
		return
	}

	createdAt := time.Now().Unix()
	id := -int(activeUpstreamSequence.Add(1))
	if existing, ok := existingValue.(*model.Log); ok {
		createdAt = existing.CreatedAt
		id = existing.Id
	}

	userID := info.UserId
	if userID == 0 {
		userID = common.GetContextKeyInt(c, constant.ContextKeyUserId)
	}
	tokenID := info.TokenId
	if tokenID == 0 {
		tokenID = common.GetContextKeyInt(c, constant.ContextKeyTokenId)
	}
	modelName := info.OriginModelName
	if modelName == "" {
		modelName = common.GetContextKeyString(c, constant.ContextKeyOriginalModel)
	}
	group := common.GetContextKeyString(c, constant.ContextKeyUsingGroup)
	if group == "" {
		group = info.UsingGroup
	}

	other := map[string]interface{}{}
	requestPath := ""
	if c.Request != nil && c.Request.URL != nil {
		requestPath = c.Request.URL.Path
	}
	if requestPath == "" {
		requestPath = info.RequestURLPath
		if queryIndex := strings.IndexByte(requestPath, '?'); queryIndex >= 0 {
			requestPath = requestPath[:queryIndex]
		}
	}
	if requestPath != "" {
		other["request_path"] = requestPath
	}
	if info.ChannelMeta != nil && info.IsModelMapped {
		other["is_model_mapped"] = true
		other["upstream_model_name"] = info.UpstreamModelName
	}

	activeUpstreamRequests.Store(requestID, &model.Log{
		Id:                id,
		UserId:            userID,
		CreatedAt:         createdAt,
		Type:              model.LogTypeConsume,
		Username:          common.GetContextKeyString(c, constant.ContextKeyUserName),
		TokenName:         c.GetString("token_name"),
		ModelName:         modelName,
		IsStream:          info.IsStream,
		ChannelId:         common.GetContextKeyInt(c, constant.ContextKeyChannelId),
		ChannelName:       common.GetContextKeyString(c, constant.ContextKeyChannelName),
		TokenId:           tokenID,
		Group:             group,
		RequestId:         requestID,
		UpstreamRequestId: c.GetString(common.UpstreamRequestIdKey),
		UpstreamStatus:    model.LogUpstreamStatusUsing,
		Other:             common.MapToJsonStr(other),
	})
}

func FinishActiveUpstreamRequest(requestID string) {
	value, loaded := activeUpstreamRequests.LoadAndDelete(requestID)
	if !loaded {
		return
	}
	activeUpstreamVersion.Add(1)
	if active, ok := value.(*model.Log); ok {
		version, _ := activeUserVersions.LoadOrStore(active.UserId, &atomic.Uint64{})
		version.(*atomic.Uint64).Add(1)
	}
}

func ActiveUpstreamCompletionVersion(userID *int) uint64 {
	if userID == nil {
		return activeUpstreamVersion.Load()
	}
	version, ok := activeUserVersions.Load(*userID)
	if !ok {
		return 0
	}
	return version.(*atomic.Uint64).Load()
}

func ListActiveUpstreamRequests(filter ActiveUpstreamRequestFilter) []*model.Log {
	logs := make([]*model.Log, 0)
	activeUpstreamRequests.Range(func(_, value interface{}) bool {
		active, ok := value.(*model.Log)
		if !ok || !matchesActiveUpstreamRequest(active, filter) {
			return true
		}
		log := *active
		log.UseTime = int(time.Since(time.Unix(log.CreatedAt, 0)).Seconds())
		if !filter.IncludeChannelNames {
			log.ChannelName = ""
		}
		logs = append(logs, &log)
		return true
	})

	sort.Slice(logs, func(i, j int) bool {
		if logs[i].CreatedAt == logs[j].CreatedAt {
			return logs[i].RequestId > logs[j].RequestId
		}
		return logs[i].CreatedAt > logs[j].CreatedAt
	})
	if filter.Limit > 0 && len(logs) > filter.Limit {
		logs = logs[:filter.Limit]
	}
	return logs
}

func matchesActiveUpstreamRequest(log *model.Log, filter ActiveUpstreamRequestFilter) bool {
	if filter.UserID != nil && log.UserId != *filter.UserID {
		return false
	}
	if filter.StartTimestamp != 0 && log.CreatedAt < filter.StartTimestamp {
		return false
	}
	if filter.EndTimestamp != 0 && log.CreatedAt > filter.EndTimestamp {
		return false
	}
	if !matchesActiveLogText(log.ModelName, filter.ModelName) ||
		!matchesActiveLogText(log.Username, filter.Username) {
		return false
	}
	if filter.TokenName != "" && log.TokenName != filter.TokenName {
		return false
	}
	if filter.ChannelID != 0 && log.ChannelId != filter.ChannelID {
		return false
	}
	if filter.Group != "" && log.Group != filter.Group {
		return false
	}
	if filter.RequestID != "" && log.RequestId != filter.RequestID {
		return false
	}
	if filter.UpstreamRequestID != "" && log.UpstreamRequestId != filter.UpstreamRequestID {
		return false
	}
	return filter.IncludeChannelTests || log.TokenName != model.ChannelTestLogLabel
}

func matchesActiveLogText(value string, pattern string) bool {
	if pattern == "" {
		return true
	}
	if !strings.Contains(pattern, "%") {
		return value == pattern
	}

	parts := strings.Split(pattern, "%")
	position := 0
	if parts[0] != "" {
		if !strings.HasPrefix(value, parts[0]) {
			return false
		}
		position = len(parts[0])
	}
	for _, part := range parts[1 : len(parts)-1] {
		if part == "" {
			continue
		}
		index := strings.Index(value[position:], part)
		if index < 0 {
			return false
		}
		position += index + len(part)
	}

	last := parts[len(parts)-1]
	if last == "" {
		return true
	}
	index := strings.LastIndex(value, last)
	return index >= position && index+len(last) == len(value)
}
