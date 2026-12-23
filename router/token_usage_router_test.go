package router

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestTokenUsageRoutesRegistrationAndAuth(t *testing.T) {
	gin.SetMode(gin.TestMode)
	oldDB, oldLog, oldRedis := model.DB, model.LOG_DB, common.RedisEnabled
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() {
		model.DB, model.LOG_DB, common.RedisEnabled = oldDB, oldLog, oldRedis
		_ = sqlDB.Close()
	})
	model.DB, model.LOG_DB, common.RedisEnabled = db, db, false
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Token{}, &model.Log{}))

	engine := gin.New()
	require.NotPanics(t, func() {
		SetApiRouter(engine)
	})

	accessToken := "token-usage-route-member"
	user := model.User{
		Username:    "member",
		Role:        common.RoleCommonUser,
		Status:      common.UserStatusEnabled,
		Group:       "default",
		AuthVersion: 1,
		AffCode:     "member",
		AccessToken: &accessToken,
	}
	require.NoError(t, db.Create(&user).Error)
	token := model.Token{UserId: user.Id, Name: "Key 1", Key: "key-1-route-test"}
	require.NoError(t, db.Create(&token).Error)

	// Unauthenticated requests are rejected
	for _, path := range []string{"/api/token/usage/summary?days=7", "/api/token/1/usage?days=7"} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, path, nil)
		engine.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusUnauthorized, rec.Code, path)
	}

	// Authenticated regular user can reach both summary and detail routes
	for _, path := range []string{"/api/token/usage/summary?days=7", "/api/token/1/usage?days=7"} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Header.Set("Authorization", "Bearer "+accessToken)
		req.Header.Set("New-Api-User", "1")
		engine.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusOK, rec.Code, path)
	}
}
