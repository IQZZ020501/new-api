package service

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// Minimal valid 1x1 PNG bytes (passes http.DetectContentType -> "image/png").
var testPNGBytes = []byte{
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

func setupImageStudioTestEnv(t *testing.T) string {
	t.Helper()

	prevDB := model.DB
	prevMaster := common.IsMasterNode
	t.Cleanup(func() {
		model.DB = prevDB
		common.IsMasterNode = prevMaster
	})

	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ImageStudioImage{}))

	model.DB = db
	common.IsMasterNode = true

	dir := t.TempDir()
	t.Setenv("IMAGE_STUDIO_STORAGE_DIR", dir)
	return dir
}

func TestImageStudioStorageSaveResolveAndOwnerIsolation(t *testing.T) {
	dir := setupImageStudioTestEnv(t)

	// Reject non-image payloads (e.g. HTML/SVG).
	_, err := SaveImageStudioImage(SaveImageStudioImageInput{
		UserId: 10,
		Model:  "gpt-image-1",
		Prompt: "bad payload",
		Data:   []byte("<html><script>alert(1)</script></html>"),
	})
	require.ErrorIs(t, err, ErrImageStudioUnsupportedType)

	// Save one image owned by dashboard user 10 (tokenId=0) and one owned by token 201 (user 10).
	userImg, err := SaveImageStudioImage(SaveImageStudioImageInput{
		UserId:  10,
		TokenId: 0,
		Mode:    "generate",
		Model:   "gpt-image-1",
		Prompt:  "user session prompt",
		Size:    "1024x1024",
		Quality: "high",
		Data:    testPNGBytes,
	})
	require.NoError(t, err)
	require.Equal(t, "image/png", userImg.MimeType)
	assert.Equal(t, int64(len(testPNGBytes)), userImg.FileSize)
	assert.Equal(t, int64(ImageStudioRetention.Seconds()), userImg.ExpiresAt-userImg.CreatedAt)

	tokenImg, err := SaveImageStudioImage(SaveImageStudioImageInput{
		UserId:         10,
		TokenId:        201,
		Mode:           "edit",
		ReferenceCount: 2,
		Model:          "gpt-image-1",
		Prompt:         "token prompt",
		Size:           "1024x1024",
		Data:           testPNGBytes,
	})
	require.NoError(t, err)

	// File exists on disk and resolves only with exact access token.
	resolved, fullPath, err := ResolveImageStudioImageFile(userImg.Id, userImg.AccessToken)
	require.NoError(t, err)
	assert.Equal(t, userImg.Id, resolved.Id)
	assert.Equal(t, filepath.Join(dir, userImg.FileName), fullPath)

	_, _, err = ResolveImageStudioImageFile(userImg.Id, "0000000000000000000000000000000000000000000000000000000000000000")
	require.ErrorIs(t, err, ErrImageStudioImageNotFound)

	// Token 201 sees only its own image; user 10 sees both user-owned and token-owned images.
	now := time.Now().Unix()
	tokenItems, err := model.ListActiveImageStudioImages(10, 201, now, 100)
	require.NoError(t, err)
	require.Len(t, tokenItems, 1)
	assert.Equal(t, tokenImg.Id, tokenItems[0].Id)

	userItems, err := model.ListActiveImageStudioImages(10, 0, now, 100)
	require.NoError(t, err)
	require.Len(t, userItems, 2)

	// Token 201 cannot delete userImg (tokenId=0); user 99 cannot delete either.
	require.ErrorIs(t, DeleteImageStudioImage(userImg.Id, 10, 201), ErrImageStudioPermissionDenied)
	require.ErrorIs(t, DeleteImageStudioImage(userImg.Id, 99, 0), ErrImageStudioPermissionDenied)

	// Token 201 deletes its own image; file is removed from disk.
	require.NoError(t, DeleteImageStudioImage(tokenImg.Id, 10, 201))
	_, err = os.Stat(filepath.Join(dir, tokenImg.FileName))
	assert.True(t, os.IsNotExist(err))

	// User 10 clears remaining gallery; file is removed from disk.
	deleted, err := ClearImageStudioImages(10, 0)
	require.NoError(t, err)
	assert.Equal(t, 1, deleted)
	_, err = os.Stat(filepath.Join(dir, userImg.FileName))
	assert.True(t, os.IsNotExist(err))
}

func TestImageStudioCleanupAfter24HoursAndOrphans(t *testing.T) {
	dir := setupImageStudioTestEnv(t)

	expiredImg, err := SaveImageStudioImage(SaveImageStudioImageInput{
		UserId: 1,
		Model:  "gpt-image-1",
		Prompt: "expired item",
		Data:   testPNGBytes,
	})
	require.NoError(t, err)

	freshImg, err := SaveImageStudioImage(SaveImageStudioImageInput{
		UserId: 1,
		Model:  "gpt-image-1",
		Prompt: "fresh item",
		Data:   testPNGBytes,
	})
	require.NoError(t, err)

	// Backdate expiredImg so it is past its 24h expiration window.
	pastExpiry := time.Now().Add(-time.Minute).Unix()
	require.NoError(t, model.DB.Model(&model.ImageStudioImage{}).
		Where("id = ?", expiredImg.Id).
		Update("expires_at", pastExpiry).Error)

	// Immediately rejected on serve even before sweeper runs.
	_, _, err = ResolveImageStudioImageFile(expiredImg.Id, expiredImg.AccessToken)
	require.ErrorIs(t, err, ErrImageStudioImageNotFound)

	// Place an old orphan image file (>24h+5m old) and a stale temp file (>10m old)
	// plus an unrelated file that must NOT be touched.
	oldOrphanPath := filepath.Join(dir, "0123456789abcdef0123456789abcdef.png")
	require.NoError(t, os.WriteFile(oldOrphanPath, testPNGBytes, 0o640))
	oldTime := time.Now().Add(-(ImageStudioRetention + imageStudioOrphanGrace + time.Minute))
	require.NoError(t, os.Chtimes(oldOrphanPath, oldTime, oldTime))

	staleTmpPath := filepath.Join(dir, "fedcba9876543210fedcba9876543210.tmp")
	require.NoError(t, os.WriteFile(staleTmpPath, testPNGBytes, 0o640))
	tmpOldTime := time.Now().Add(-(imageStudioTempGrace + time.Minute))
	require.NoError(t, os.Chtimes(staleTmpPath, tmpOldTime, tmpOldTime))

	unrelatedPath := filepath.Join(dir, "README.txt")
	require.NoError(t, os.WriteFile(unrelatedPath, []byte("keep me"), 0o640))
	require.NoError(t, os.Chtimes(unrelatedPath, oldTime, oldTime))

	dbDeleted, orphansRemoved, err := CleanupExpiredImageStudioImages(time.Now())
	require.NoError(t, err)
	assert.Equal(t, 1, dbDeleted)
	assert.Equal(t, 2, orphansRemoved)

	// Expired record and file removed; fresh record and file preserved.
	_, err = model.GetImageStudioImageById(expiredImg.Id)
	assert.ErrorIs(t, err, gorm.ErrRecordNotFound)
	_, err = os.Stat(filepath.Join(dir, expiredImg.FileName))
	assert.True(t, os.IsNotExist(err))

	_, err = os.Stat(oldOrphanPath)
	assert.True(t, os.IsNotExist(err))
	_, err = os.Stat(staleTmpPath)
	assert.True(t, os.IsNotExist(err))
	_, err = os.Stat(unrelatedPath)
	assert.NoError(t, err)

	_, _, err = ResolveImageStudioImageFile(freshImg.Id, freshImg.AccessToken)
	require.NoError(t, err)
}
