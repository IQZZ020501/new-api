package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestLogCategoryFiltering(t *testing.T) {
	prevLogDB := LOG_DB
	prevLogDBType := common.LogDatabaseType()
	t.Cleanup(func() {
		LOG_DB = prevLogDB
		common.SetLogDatabaseType(prevLogDBType)
	})

	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&Log{}))

	LOG_DB = db
	common.SetLogDatabaseType(common.DatabaseTypeSQLite)

	userID := 7
	seed := []*Log{
		{UserId: userID, CreatedAt: 101, Type: LogTypeTopup, Content: "topup", RequestId: "r1"},
		{UserId: userID, CreatedAt: 102, Type: LogTypeConsume, Content: "consume", ModelName: "gpt-6", RequestId: "r2"},
		{UserId: userID, CreatedAt: 103, Type: LogTypeManage, Content: "manage", RequestId: "r3"},
		{UserId: userID, CreatedAt: 104, Type: LogTypeSystem, Content: "system", RequestId: "r4"},
		{UserId: userID, CreatedAt: 105, Type: LogTypeError, Content: "error", ModelName: "gpt-6", RequestId: "r5"},
		{UserId: userID, CreatedAt: 106, Type: LogTypeRefund, Content: "refund", ModelName: "gpt-6", RequestId: "r6"},
		{UserId: userID, CreatedAt: 107, Type: LogTypeLogin, Content: "login", RequestId: "r7"},
	}
	for _, entry := range seed {
		require.NoError(t, db.Create(entry).Error)
	}

	// Usage category: only Consume (2), Error (5), Refund (6)
	usageLogs, usageTotal, err := GetAllLogsWithFilter(LogFilter{
		LogTypes:         ResolveLogCategoryTypes(LogCategoryUsage),
		IncludeModelTest: true,
	}, 0, 20)
	require.NoError(t, err)
	assert.Equal(t, int64(3), usageTotal)
	usageTypes := make([]int, 0, len(usageLogs))
	for _, l := range usageLogs {
		usageTypes = append(usageTypes, l.Type)
	}
	assert.ElementsMatch(t, []int{LogTypeConsume, LogTypeError, LogTypeRefund}, usageTypes)

	// Audit category: only Topup (1), Manage (3), System (4), Login (7)
	auditLogs, auditTotal, err := GetAllLogsWithFilter(LogFilter{
		LogTypes:         ResolveLogCategoryTypes(LogCategoryAudit),
		IncludeModelTest: true,
	}, 0, 20)
	require.NoError(t, err)
	assert.Equal(t, int64(4), auditTotal)
	auditTypes := make([]int, 0, len(auditLogs))
	for _, l := range auditLogs {
		auditTypes = append(auditTypes, l.Type)
	}
	assert.ElementsMatch(t, []int{LogTypeTopup, LogTypeManage, LogTypeSystem, LogTypeLogin}, auditTypes)

	// Cross-category explicit type must not leak Manage into Usage
	leaked, leakedTotal, err := GetAllLogsWithFilter(LogFilter{
		LogTypes:         ResolveLogCategoryTypes(LogCategoryUsage),
		LogType:          LogTypeManage,
		IncludeModelTest: true,
	}, 0, 20)
	require.NoError(t, err)
	assert.Equal(t, int64(0), leakedTotal)
	assert.Empty(t, leaked)

	// User-scoped audit query filtered to Login only
	loginLogs, loginTotal, err := GetUserLogsWithFilter(LogFilter{
		UserID:           &userID,
		LogTypes:         ResolveLogCategoryTypes(LogCategoryAudit),
		LogType:          LogTypeLogin,
		IncludeModelTest: true,
	}, 0, 20)
	require.NoError(t, err)
	assert.Equal(t, int64(1), loginTotal)
	require.Len(t, loginLogs, 1)
	assert.Equal(t, LogTypeLogin, loginLogs[0].Type)

	// Backward compatibility: empty category returns all 7 rows
	_, allTotal, err := GetAllLogsWithFilter(LogFilter{IncludeModelTest: true}, 0, 20)
	require.NoError(t, err)
	assert.Equal(t, int64(7), allTotal)
}
