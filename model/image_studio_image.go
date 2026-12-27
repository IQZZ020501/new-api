package model

import (
	"gorm.io/gorm"
)

type ImageStudioImage struct {
	Id             string `json:"id" gorm:"type:varchar(32);primaryKey"`
	AccessToken    string `json:"-" gorm:"type:varchar(64);not null"`
	UserId         int    `json:"user_id" gorm:"index;not null"`
	TokenId        int    `json:"token_id" gorm:"index;not null"`
	Mode           string `json:"mode" gorm:"type:varchar(16);not null"`
	ReferenceCount int    `json:"reference_count" gorm:"not null"`
	Model          string `json:"model" gorm:"type:varchar(128);not null"`
	Prompt         string `json:"prompt" gorm:"type:text;not null"`
	RevisedPrompt  string `json:"revised_prompt" gorm:"type:text"`
	Size           string `json:"size" gorm:"type:varchar(64)"`
	Quality        string `json:"quality" gorm:"type:varchar(32)"`
	OutputFormat   string `json:"output_format" gorm:"type:varchar(16)"`
	Background     string `json:"background" gorm:"type:varchar(32)"`
	Style          string `json:"style" gorm:"type:varchar(32)"`
	DurationMs     int64  `json:"duration_ms" gorm:"not null"`
	MimeType       string `json:"mime_type" gorm:"type:varchar(64);not null"`
	FileName       string `json:"-" gorm:"type:varchar(128);not null"`
	FileSize       int64  `json:"file_size" gorm:"not null"`
	CreatedAt      int64  `json:"created_at" gorm:"index;not null"`
	ExpiresAt      int64  `json:"expires_at" gorm:"index;not null"`
}

func (ImageStudioImage) TableName() string {
	return "image_studio_images"
}

func imageStudioOwnerScope(db *gorm.DB, userId int, tokenId int) *gorm.DB {
	if tokenId > 0 {
		return db.Where("token_id = ?", tokenId)
	}
	return db.Where("user_id = ?", userId)
}

func CreateImageStudioImage(item *ImageStudioImage) error {
	return DB.Create(item).Error
}

func GetImageStudioImageById(id string) (*ImageStudioImage, error) {
	var item ImageStudioImage
	err := DB.Where("id = ?", id).First(&item).Error
	if err != nil {
		return nil, err
	}
	return &item, nil
}

func ListActiveImageStudioImages(userId int, tokenId int, now int64, limit int) ([]*ImageStudioImage, error) {
	var items []*ImageStudioImage
	query := imageStudioOwnerScope(DB.Model(&ImageStudioImage{}), userId, tokenId).
		Where("expires_at > ?", now).
		Order("created_at desc, id desc")
	if limit > 0 {
		query = query.Limit(limit)
	}
	err := query.Find(&items).Error
	return items, err
}

func ListImageStudioImagesByOwner(userId int, tokenId int) ([]*ImageStudioImage, error) {
	var items []*ImageStudioImage
	err := imageStudioOwnerScope(DB.Model(&ImageStudioImage{}), userId, tokenId).
		Select("id", "file_name").
		Find(&items).Error
	return items, err
}

func ListOverflowImageStudioImages(userId int, tokenId int, now int64, keep int) ([]*ImageStudioImage, error) {
	if keep <= 0 {
		return nil, nil
	}
	var items []*ImageStudioImage
	err := imageStudioOwnerScope(DB.Model(&ImageStudioImage{}), userId, tokenId).
		Select("id", "file_name").
		Where("expires_at > ?", now).
		Order("created_at desc, id desc").
		Offset(keep).
		Find(&items).Error
	return items, err
}

func ListExpiredImageStudioImages(now int64, limit int) ([]*ImageStudioImage, error) {
	var items []*ImageStudioImage
	query := DB.Model(&ImageStudioImage{}).
		Select("id", "file_name").
		Where("expires_at <= ?", now).
		Order("expires_at asc")
	if limit > 0 {
		query = query.Limit(limit)
	}
	err := query.Find(&items).Error
	return items, err
}

func DeleteImageStudioImageById(id string) error {
	return DB.Where("id = ?", id).Delete(&ImageStudioImage{}).Error
}

func DeleteImageStudioImagesByIds(ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	return DB.Where("id IN ?", ids).Delete(&ImageStudioImage{}).Error
}
