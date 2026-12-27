package service

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"

	"github.com/bytedance/gopkg/util/gopool"
	"gorm.io/gorm"
)

const (
	ImageStudioRetention        = 24 * time.Hour
	ImageStudioRetentionHours   = 24
	ImageStudioMaxFileSize      = 20 << 20 // 20 MiB
	ImageStudioMaxItemsPerOwner = 100

	imageStudioCleanupInterval  = 10 * time.Minute
	imageStudioCleanupBatchSize = 200
	imageStudioOrphanGrace      = 5 * time.Minute
	imageStudioTempGrace        = 10 * time.Minute
)

var (
	ErrImageStudioImageNotFound    = errors.New("image studio image not found")
	ErrImageStudioInvalidImage     = errors.New("invalid image data")
	ErrImageStudioUnsupportedType  = errors.New("unsupported image format; only PNG, JPEG, and WebP are allowed")
	ErrImageStudioImageTooLarge    = errors.New("image exceeds maximum size limit")
	ErrImageStudioPermissionDenied = errors.New("permission denied")

	imageStudioCleanupOnce    sync.Once
	imageStudioCleanupRunning atomic.Bool
)

type SaveImageStudioImageInput struct {
	UserId         int
	TokenId        int
	Mode           string
	ReferenceCount int
	Model          string
	Prompt         string
	RevisedPrompt  string
	Size           string
	Quality        string
	OutputFormat   string
	Background     string
	Style          string
	DurationMs     int64
	Data           []byte
}

// ImageStudioStorageDir returns the local directory used to store 24h Image
// Studio creations. Defaults to ./image-studio (which resolves to
// /data/image-studio inside the container's WORKDIR /data).
func ImageStudioStorageDir() string {
	dir := strings.TrimSpace(os.Getenv("IMAGE_STUDIO_STORAGE_DIR"))
	if dir == "" {
		dir = "./image-studio"
	}
	return filepath.Clean(dir)
}

func isLowerHexOfLen(s string, expectedLen int) bool {
	if len(s) != expectedLen {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
			return false
		}
	}
	return true
}

func generateRandomHex(numBytes int) (string, error) {
	buf := make([]byte, numBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

func extensionForImageMime(mimeType string) (string, bool) {
	switch mimeType {
	case "image/png":
		return ".png", true
	case "image/jpeg":
		return ".jpg", true
	case "image/webp":
		return ".webp", true
	default:
		return "", false
	}
}

func truncateString(s string, maxLen int) string {
	s = strings.TrimSpace(s)
	if maxLen <= 0 || len(s) <= maxLen {
		return s
	}
	runes := []rune(s)
	if len(runes) <= maxLen {
		return s
	}
	return string(runes[:maxLen])
}

func isValidImageStudioFileName(name string) bool {
	if name == "" || filepath.Base(name) != name {
		return false
	}
	ext := filepath.Ext(name)
	if ext != ".png" && ext != ".jpg" && ext != ".webp" {
		return false
	}
	stem := strings.TrimSuffix(name, ext)
	return isLowerHexOfLen(stem, 32)
}

func SaveImageStudioImage(input SaveImageStudioImageInput) (*model.ImageStudioImage, error) {
	if input.UserId <= 0 {
		return nil, ErrImageStudioPermissionDenied
	}
	if len(input.Data) == 0 {
		return nil, ErrImageStudioInvalidImage
	}
	if len(input.Data) > ImageStudioMaxFileSize {
		return nil, ErrImageStudioImageTooLarge
	}

	mimeType := http.DetectContentType(input.Data)
	ext, ok := extensionForImageMime(mimeType)
	if !ok {
		return nil, ErrImageStudioUnsupportedType
	}

	id, err := generateRandomHex(16)
	if err != nil {
		return nil, fmt.Errorf("generate image id: %w", err)
	}
	accessToken, err := generateRandomHex(32)
	if err != nil {
		return nil, fmt.Errorf("generate access token: %w", err)
	}

	dir := ImageStudioStorageDir()
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return nil, fmt.Errorf("create image studio storage dir: %w", err)
	}

	fileName := id + ext
	finalPath := filepath.Join(dir, fileName)
	tmpPath := filepath.Join(dir, id+".tmp")

	if err := os.WriteFile(tmpPath, input.Data, 0o640); err != nil {
		return nil, fmt.Errorf("write image studio temp file: %w", err)
	}
	if err := os.Rename(tmpPath, finalPath); err != nil {
		_ = os.Remove(tmpPath)
		return nil, fmt.Errorf("finalize image studio file: %w", err)
	}

	mode := strings.ToLower(strings.TrimSpace(input.Mode))
	if mode != "edit" {
		mode = "generate"
	}
	refCount := input.ReferenceCount
	if refCount < 0 {
		refCount = 0
	} else if refCount > 10 {
		refCount = 10
	}
	durationMs := input.DurationMs
	if durationMs < 0 {
		durationMs = 0
	}

	now := time.Now()
	item := &model.ImageStudioImage{
		Id:             id,
		AccessToken:    accessToken,
		UserId:         input.UserId,
		TokenId:        input.TokenId,
		Mode:           mode,
		ReferenceCount: refCount,
		Model:          truncateString(input.Model, 128),
		Prompt:         strings.TrimSpace(input.Prompt),
		RevisedPrompt:  strings.TrimSpace(input.RevisedPrompt),
		Size:           truncateString(input.Size, 64),
		Quality:        truncateString(input.Quality, 32),
		OutputFormat:   truncateString(input.OutputFormat, 16),
		Background:     truncateString(input.Background, 32),
		Style:          truncateString(input.Style, 32),
		DurationMs:     durationMs,
		MimeType:       mimeType,
		FileName:       fileName,
		FileSize:       int64(len(input.Data)),
		CreatedAt:      now.Unix(),
		ExpiresAt:      now.Add(ImageStudioRetention).Unix(),
	}

	if err := model.CreateImageStudioImage(item); err != nil {
		_ = os.Remove(finalPath)
		return nil, fmt.Errorf("save image studio metadata: %w", err)
	}

	pruneOverflowImageStudioImages(input.UserId, input.TokenId, now.Unix())
	return item, nil
}

func pruneOverflowImageStudioImages(userId int, tokenId int, now int64) {
	overflow, err := model.ListOverflowImageStudioImages(userId, tokenId, now, ImageStudioMaxItemsPerOwner)
	if err != nil || len(overflow) == 0 {
		return
	}
	ids := make([]string, 0, len(overflow))
	for _, item := range overflow {
		ids = append(ids, item.Id)
	}
	if err := model.DeleteImageStudioImagesByIds(ids); err != nil {
		common.SysError("failed to prune overflow image studio records: " + err.Error())
		return
	}
	dir := ImageStudioStorageDir()
	for _, item := range overflow {
		removeImageStudioFile(dir, item.FileName)
	}
}

func removeImageStudioFile(dir string, fileName string) {
	if !isValidImageStudioFileName(fileName) {
		return
	}
	if err := os.Remove(filepath.Join(dir, fileName)); err != nil && !errors.Is(err, os.ErrNotExist) {
		common.SysError(fmt.Sprintf("failed to remove image studio file %s: %v", fileName, err))
	}
}

func ResolveImageStudioImageFile(id string, accessToken string) (*model.ImageStudioImage, string, error) {
	if !isLowerHexOfLen(id, 32) || !isLowerHexOfLen(accessToken, 64) {
		return nil, "", ErrImageStudioImageNotFound
	}
	item, err := model.GetImageStudioImageById(id)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, "", ErrImageStudioImageNotFound
		}
		return nil, "", err
	}
	if subtle.ConstantTimeCompare([]byte(item.AccessToken), []byte(accessToken)) != 1 {
		return nil, "", ErrImageStudioImageNotFound
	}
	if item.ExpiresAt <= time.Now().Unix() {
		return nil, "", ErrImageStudioImageNotFound
	}
	if !isValidImageStudioFileName(item.FileName) {
		return nil, "", ErrImageStudioImageNotFound
	}
	fullPath := filepath.Join(ImageStudioStorageDir(), item.FileName)
	info, err := os.Stat(fullPath)
	if err != nil || info.IsDir() {
		return nil, "", ErrImageStudioImageNotFound
	}
	return item, fullPath, nil
}

func DeleteImageStudioImage(id string, userId int, tokenId int) error {
	if !isLowerHexOfLen(id, 32) {
		return ErrImageStudioImageNotFound
	}
	item, err := model.GetImageStudioImageById(id)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrImageStudioImageNotFound
		}
		return err
	}
	if tokenId > 0 {
		if item.TokenId != tokenId {
			return ErrImageStudioPermissionDenied
		}
	} else if item.UserId != userId {
		return ErrImageStudioPermissionDenied
	}
	if err := model.DeleteImageStudioImageById(item.Id); err != nil {
		return err
	}
	removeImageStudioFile(ImageStudioStorageDir(), item.FileName)
	return nil
}

func ClearImageStudioImages(userId int, tokenId int) (int, error) {
	items, err := model.ListImageStudioImagesByOwner(userId, tokenId)
	if err != nil {
		return 0, err
	}
	if len(items) == 0 {
		return 0, nil
	}
	ids := make([]string, 0, len(items))
	for _, item := range items {
		ids = append(ids, item.Id)
	}
	if err := model.DeleteImageStudioImagesByIds(ids); err != nil {
		return 0, err
	}
	dir := ImageStudioStorageDir()
	for _, item := range items {
		removeImageStudioFile(dir, item.FileName)
	}
	return len(items), nil
}

// StartImageStudioCleanupTask periodically removes Image Studio files and
// database records after their 24-hour retention window expires.
func StartImageStudioCleanupTask() {
	imageStudioCleanupOnce.Do(func() {
		gopool.Go(func() {
			logger.LogInfo(context.Background(), fmt.Sprintf("image studio cleanup task started: retention=%s interval=%s dir=%s", ImageStudioRetention, imageStudioCleanupInterval, ImageStudioStorageDir()))

			ticker := time.NewTicker(imageStudioCleanupInterval)
			defer ticker.Stop()

			runImageStudioCleanupOnce()
			for range ticker.C {
				runImageStudioCleanupOnce()
			}
		})
	})
}

func runImageStudioCleanupOnce() {
	if !imageStudioCleanupRunning.CompareAndSwap(false, true) {
		return
	}
	defer imageStudioCleanupRunning.Store(false)

	dbDeleted, orphansRemoved, err := CleanupExpiredImageStudioImages(time.Now())
	if err != nil {
		common.SysError("image studio cleanup failed: " + err.Error())
		return
	}
	if dbDeleted > 0 || orphansRemoved > 0 {
		logger.LogInfo(context.Background(), fmt.Sprintf("image studio cleanup completed: expired_records=%d orphan_files=%d", dbDeleted, orphansRemoved))
	}
}

func CleanupExpiredImageStudioImages(now time.Time) (int, int, error) {
	dir := ImageStudioStorageDir()
	nowUnix := now.Unix()
	dbDeleted := 0

	if common.IsMasterNode && model.DB != nil {
		for {
			expired, err := model.ListExpiredImageStudioImages(nowUnix, imageStudioCleanupBatchSize)
			if err != nil {
				return dbDeleted, 0, err
			}
			if len(expired) == 0 {
				break
			}
			ids := make([]string, 0, len(expired))
			for _, item := range expired {
				ids = append(ids, item.Id)
			}
			if err := model.DeleteImageStudioImagesByIds(ids); err != nil {
				return dbDeleted, 0, err
			}
			for _, item := range expired {
				removeImageStudioFile(dir, item.FileName)
			}
			dbDeleted += len(expired)
			if len(expired) < imageStudioCleanupBatchSize {
				break
			}
		}
	}

	orphansRemoved := sweepExpiredImageStudioFiles(dir, now)
	return dbDeleted, orphansRemoved, nil
}

func sweepExpiredImageStudioFiles(dir string, now time.Time) int {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return 0
	}
	removed := 0
	expiredCutoff := now.Add(-(ImageStudioRetention + imageStudioOrphanGrace))
	tmpCutoff := now.Add(-imageStudioTempGrace)

	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		isImageFile := isValidImageStudioFileName(name)
		isTempFile := strings.HasSuffix(name, ".tmp") && isLowerHexOfLen(strings.TrimSuffix(name, ".tmp"), 32)
		if !isImageFile && !isTempFile {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		cutoff := expiredCutoff
		if isTempFile {
			cutoff = tmpCutoff
		}
		if info.ModTime().Before(cutoff) {
			if err := os.Remove(filepath.Join(dir, name)); err == nil {
				removed++
			}
		}
	}
	return removed
}
