package controller

import (
	"bytes"
	"encoding/base64"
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

var testControllerPNGBytes = []byte{
	0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
	0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
	0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
	0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
	0x89, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x44, 0x41,
	0x54, 0x78, 0x9C, 0x63, 0x60, 0x00, 0x02, 0x00,
	0x00, 0x05, 0x00, 0x01, 0xE2, 0x26, 0x05, 0x9B,
	0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44,
	0xAE, 0x42, 0x60, 0x82,
}

func setupImageStudioControllerRouter(t *testing.T, userId int, tokenId int) *gin.Engine {
	t.Helper()

	prevDB := model.DB
	t.Cleanup(func() {
		model.DB = prevDB
	})

	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ImageStudioImage{}))
	model.DB = db

	t.Setenv("IMAGE_STUDIO_STORAGE_DIR", t.TempDir())

	gin.SetMode(gin.TestMode)
	r := gin.New()
	authMW := func(c *gin.Context) {
		if userId > 0 {
			c.Set("id", userId)
		}
		if tokenId > 0 {
			c.Set("token_id", tokenId)
		}
		c.Next()
	}
	r.GET("/api/image-studio/images", authMW, ListImageStudioImages)
	r.POST("/api/image-studio/images", authMW, SaveImageStudioImage)
	r.DELETE("/api/image-studio/images/:id", authMW, DeleteImageStudioImage)
	r.DELETE("/api/image-studio/images", authMW, ClearImageStudioImages)
	r.GET("/api/image-studio/images/:id/file", GetImageStudioImageFile)
	return r
}

func TestImageStudioControllerEndToEnd(t *testing.T) {
	r := setupImageStudioControllerRouter(t, 42, 0)

	payload, err := common.Marshal(map[string]any{
		"mode":        "generate",
		"model":       "gpt-image-1",
		"prompt":      "sunset over singapore",
		"size":        "1024x1024",
		"quality":     "high",
		"duration_ms": 2400,
		"b64_json":    base64.StdEncoding.EncodeToString(testControllerPNGBytes),
	})
	require.NoError(t, err)

	// 1. Save image
	req := httptest.NewRequest(http.MethodPost, "/api/image-studio/images", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)

	var saveResp struct {
		Success bool                     `json:"success"`
		Data    imageStudioImageResponse `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &saveResp))
	require.True(t, saveResp.Success)
	require.NotEmpty(t, saveResp.Data.Id)
	require.Contains(t, saveResp.Data.Url, "/api/image-studio/images/"+saveResp.Data.Id+"/file?token=")
	assert.Equal(t, "sunset over singapore", saveResp.Data.Prompt)
	assert.Equal(t, int64(24*3600), saveResp.Data.ExpiresAt-saveResp.Data.CreatedAt)

	// 2. Serve image file with token succeeds, without token returns 404
	fileReq := httptest.NewRequest(http.MethodGet, saveResp.Data.Url, nil)
	fileRec := httptest.NewRecorder()
	r.ServeHTTP(fileRec, fileReq)
	require.Equal(t, http.StatusOK, fileRec.Code)
	assert.Equal(t, "image/png", fileRec.Header().Get("Content-Type"))
	assert.Equal(t, "nosniff", fileRec.Header().Get("X-Content-Type-Options"))
	assert.Equal(t, testControllerPNGBytes, fileRec.Body.Bytes())

	noTokenReq := httptest.NewRequest(http.MethodGet, "/api/image-studio/images/"+saveResp.Data.Id+"/file", nil)
	noTokenRec := httptest.NewRecorder()
	r.ServeHTTP(noTokenRec, noTokenReq)
	assert.Equal(t, http.StatusNotFound, noTokenRec.Code)

	// 3. List returns saved image
	listReq := httptest.NewRequest(http.MethodGet, "/api/image-studio/images", nil)
	listRec := httptest.NewRecorder()
	r.ServeHTTP(listRec, listReq)
	require.Equal(t, http.StatusOK, listRec.Code)
	var listResp struct {
		Success bool `json:"success"`
		Data    struct {
			RetentionHours int                        `json:"retention_hours"`
			Items          []imageStudioImageResponse `json:"items"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(listRec.Body.Bytes(), &listResp))
	require.True(t, listResp.Success)
	assert.Equal(t, 24, listResp.Data.RetentionHours)
	require.Len(t, listResp.Data.Items, 1)
	assert.Equal(t, saveResp.Data.Id, listResp.Data.Items[0].Id)

	// 4. Delete removes record & file
	delReq := httptest.NewRequest(http.MethodDelete, "/api/image-studio/images/"+saveResp.Data.Id, nil)
	delRec := httptest.NewRecorder()
	r.ServeHTTP(delRec, delReq)
	require.Equal(t, http.StatusOK, delRec.Code)

	afterDelReq := httptest.NewRequest(http.MethodGet, saveResp.Data.Url, nil)
	afterDelRec := httptest.NewRecorder()
	r.ServeHTTP(afterDelRec, afterDelReq)
	assert.Equal(t, http.StatusNotFound, afterDelRec.Code)
}
