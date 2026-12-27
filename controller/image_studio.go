package controller

import (
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"

	"github.com/gin-gonic/gin"
)

const maxImageStudioJSONBodyBytes = 32 << 20 // 32 MiB (base64 overhead for <= 20 MiB image)

type saveImageStudioRequest struct {
	Mode           string `json:"mode"`
	ReferenceCount int    `json:"reference_count"`
	Model          string `json:"model"`
	Prompt         string `json:"prompt"`
	RevisedPrompt  string `json:"revised_prompt"`
	Size           string `json:"size"`
	Quality        string `json:"quality"`
	OutputFormat   string `json:"output_format"`
	Background     string `json:"background"`
	Style          string `json:"style"`
	DurationMs     int64  `json:"duration_ms"`
	B64JSON        string `json:"b64_json"`
	DataURL        string `json:"data_url"`
}

type imageStudioImageResponse struct {
	Id             string `json:"id"`
	Mode           string `json:"mode"`
	ReferenceCount int    `json:"reference_count,omitempty"`
	Url            string `json:"url"`
	MimeType       string `json:"mime_type"`
	Prompt         string `json:"prompt"`
	RevisedPrompt  string `json:"revised_prompt,omitempty"`
	Model          string `json:"model"`
	Size           string `json:"size"`
	Quality        string `json:"quality"`
	OutputFormat   string `json:"output_format,omitempty"`
	Background     string `json:"background,omitempty"`
	Style          string `json:"style,omitempty"`
	DurationMs     int64  `json:"duration_ms"`
	FileSize       int64  `json:"file_size"`
	CreatedAt      int64  `json:"created_at"`
	ExpiresAt      int64  `json:"expires_at"`
}

func formatImageStudioImageResponse(item *model.ImageStudioImage) imageStudioImageResponse {
	return imageStudioImageResponse{
		Id:             item.Id,
		Mode:           item.Mode,
		ReferenceCount: item.ReferenceCount,
		Url:            fmt.Sprintf("/api/image-studio/images/%s/file?token=%s", item.Id, item.AccessToken),
		MimeType:       item.MimeType,
		Prompt:         item.Prompt,
		RevisedPrompt:  item.RevisedPrompt,
		Model:          item.Model,
		Size:           item.Size,
		Quality:        item.Quality,
		OutputFormat:   item.OutputFormat,
		Background:     item.Background,
		Style:          item.Style,
		DurationMs:     item.DurationMs,
		FileSize:       item.FileSize,
		CreatedAt:      item.CreatedAt,
		ExpiresAt:      item.ExpiresAt,
	}
}

func resolveImageStudioOwner(c *gin.Context) (int, int, bool) {
	userId := c.GetInt("id")
	tokenId := c.GetInt("token_id")
	if userId <= 0 {
		return 0, 0, false
	}
	return userId, tokenId, true
}

func decodeBase64ImagePayload(b64 string, dataURL string) ([]byte, error) {
	raw := strings.TrimSpace(b64)
	if raw == "" {
		raw = strings.TrimSpace(dataURL)
	}
	if raw == "" {
		return nil, service.ErrImageStudioInvalidImage
	}
	if strings.HasPrefix(raw, "data:") {
		commaIdx := strings.IndexByte(raw, ',')
		if commaIdx <= 0 || !strings.Contains(strings.ToLower(raw[:commaIdx]), ";base64") {
			return nil, service.ErrImageStudioInvalidImage
		}
		raw = raw[commaIdx+1:]
	}
	decoded, err := base64.StdEncoding.DecodeString(raw)
	if err != nil {
		decoded, err = base64.RawStdEncoding.DecodeString(raw)
		if err != nil {
			return nil, service.ErrImageStudioInvalidImage
		}
	}
	return decoded, nil
}

func parseSaveImageStudioInput(c *gin.Context, userId int, tokenId int) (service.SaveImageStudioImageInput, error) {
	if strings.HasPrefix(strings.ToLower(c.ContentType()), "multipart/form-data") {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, service.ImageStudioMaxFileSize+2<<20)
		fileHeader, err := c.FormFile("image")
		if err != nil {
			return service.SaveImageStudioImageInput{}, service.ErrImageStudioInvalidImage
		}
		if fileHeader.Size > service.ImageStudioMaxFileSize {
			return service.SaveImageStudioImageInput{}, service.ErrImageStudioImageTooLarge
		}
		f, err := fileHeader.Open()
		if err != nil {
			return service.SaveImageStudioImageInput{}, service.ErrImageStudioInvalidImage
		}
		defer f.Close()

		data, err := io.ReadAll(io.LimitReader(f, service.ImageStudioMaxFileSize+1))
		if err != nil {
			return service.SaveImageStudioImageInput{}, service.ErrImageStudioInvalidImage
		}
		refCount, _ := strconv.Atoi(c.PostForm("reference_count"))
		durationMs, _ := strconv.ParseInt(c.PostForm("duration_ms"), 10, 64)
		return service.SaveImageStudioImageInput{
			UserId:         userId,
			TokenId:        tokenId,
			Mode:           c.PostForm("mode"),
			ReferenceCount: refCount,
			Model:          c.PostForm("model"),
			Prompt:         c.PostForm("prompt"),
			RevisedPrompt:  c.PostForm("revised_prompt"),
			Size:           c.PostForm("size"),
			Quality:        c.PostForm("quality"),
			OutputFormat:   c.PostForm("output_format"),
			Background:     c.PostForm("background"),
			Style:          c.PostForm("style"),
			DurationMs:     durationMs,
			Data:           data,
		}, nil
	}

	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxImageStudioJSONBodyBytes)
	var req saveImageStudioRequest
	if err := common.DecodeJson(c.Request.Body, &req); err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			return service.SaveImageStudioImageInput{}, service.ErrImageStudioImageTooLarge
		}
		return service.SaveImageStudioImageInput{}, service.ErrImageStudioInvalidImage
	}
	data, err := decodeBase64ImagePayload(req.B64JSON, req.DataURL)
	if err != nil {
		return service.SaveImageStudioImageInput{}, err
	}
	return service.SaveImageStudioImageInput{
		UserId:         userId,
		TokenId:        tokenId,
		Mode:           req.Mode,
		ReferenceCount: req.ReferenceCount,
		Model:          req.Model,
		Prompt:         req.Prompt,
		RevisedPrompt:  req.RevisedPrompt,
		Size:           req.Size,
		Quality:        req.Quality,
		OutputFormat:   req.OutputFormat,
		Background:     req.Background,
		Style:          req.Style,
		DurationMs:     req.DurationMs,
		Data:           data,
	}, nil
}

func ListImageStudioImages(c *gin.Context) {
	userId, tokenId, ok := resolveImageStudioOwner(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"success": false, "message": "unauthorized"})
		return
	}

	items, err := model.ListActiveImageStudioImages(userId, tokenId, common.GetTimestamp(), service.ImageStudioMaxItemsPerOwner)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": err.Error()})
		return
	}

	resp := make([]imageStudioImageResponse, 0, len(items))
	for _, item := range items {
		resp = append(resp, formatImageStudioImageResponse(item))
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data": gin.H{
			"retention_hours": service.ImageStudioRetentionHours,
			"items":           resp,
		},
	})
}

func SaveImageStudioImage(c *gin.Context) {
	userId, tokenId, ok := resolveImageStudioOwner(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"success": false, "message": "unauthorized"})
		return
	}

	input, err := parseSaveImageStudioInput(c, userId, tokenId)
	if err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, service.ErrImageStudioImageTooLarge) {
			status = http.StatusRequestEntityTooLarge
		}
		c.JSON(status, gin.H{"success": false, "message": err.Error()})
		return
	}

	saved, err := service.SaveImageStudioImage(input)
	if err != nil {
		status := http.StatusInternalServerError
		switch {
		case errors.Is(err, service.ErrImageStudioInvalidImage), errors.Is(err, service.ErrImageStudioUnsupportedType):
			status = http.StatusBadRequest
		case errors.Is(err, service.ErrImageStudioImageTooLarge):
			status = http.StatusRequestEntityTooLarge
		case errors.Is(err, service.ErrImageStudioPermissionDenied):
			status = http.StatusForbidden
		}
		c.JSON(status, gin.H{"success": false, "message": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    formatImageStudioImageResponse(saved),
	})
}

func GetImageStudioImageFile(c *gin.Context) {
	id := c.Param("id")
	token := c.Query("token")

	item, fullPath, err := service.ResolveImageStudioImageFile(id, token)
	if err != nil {
		if errors.Is(err, service.ErrImageStudioImageNotFound) {
			c.Status(http.StatusNotFound)
			return
		}
		c.Status(http.StatusInternalServerError)
		return
	}

	c.Header("Content-Type", item.MimeType)
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Cache-Control", "private, max-age=3600")
	c.Header("Content-Disposition", fmt.Sprintf("inline; filename=%q", item.FileName))
	c.File(fullPath)
}

func DeleteImageStudioImage(c *gin.Context) {
	userId, tokenId, ok := resolveImageStudioOwner(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"success": false, "message": "unauthorized"})
		return
	}

	err := service.DeleteImageStudioImage(c.Param("id"), userId, tokenId)
	if err != nil {
		switch {
		case errors.Is(err, service.ErrImageStudioImageNotFound):
			c.JSON(http.StatusNotFound, gin.H{"success": false, "message": err.Error()})
		case errors.Is(err, service.ErrImageStudioPermissionDenied):
			c.JSON(http.StatusForbidden, gin.H{"success": false, "message": err.Error()})
		default:
			c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": err.Error()})
		}
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "message": ""})
}

func ClearImageStudioImages(c *gin.Context) {
	userId, tokenId, ok := resolveImageStudioOwner(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"success": false, "message": "unauthorized"})
		return
	}

	deleted, err := service.ClearImageStudioImages(userId, tokenId)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data": gin.H{
			"deleted": deleted,
		},
	})
}
