package model

import (
	"math"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm/clause"
)

type ChannelModelTestHistory struct {
	ChannelId     int    `json:"-" gorm:"primaryKey;autoIncrement:false"`
	Model         string `json:"-" gorm:"type:varchar(255);primaryKey;autoIncrement:false"`
	HourTs        int64  `json:"-" gorm:"primaryKey;autoIncrement:false;index"`
	TestedAt      int64  `json:"-" gorm:"bigint;default:0"`
	TestSucceeded bool   `json:"-"`
	LatencyMs     int64  `json:"-" gorm:"bigint;default:0"`
}

func (ChannelModelTestHistory) TableName() string {
	return "channel_model_test_histories"
}

type ModelChannelTestSummary struct {
	TestedAt    int64   `json:"tested_at"`
	SuccessRate float64 `json:"success_rate"`
}

type ModelChannelTestHourlySummary struct {
	HourlySuccessRates []*float64 `json:"hourly_success_rates,omitempty"`
	SuccessRate        float64    `json:"success_rate"`
	AvgLatencyMs       int64      `json:"avg_latency_ms"`
}

// RecordChannelModelTest updates every group binding for the original model
// name and persists the latest test result for that channel/model in the clock
// hour. Rebuilding a channel's abilities invalidates its ability test fields.
func RecordChannelModelTest(channelID int, modelName string, succeeded bool, testedAt int64, latencyMs int64) error {
	if latencyMs < 0 {
		latencyMs = 0
	}
	if err := DB.Model(&Ability{}).
		Where("channel_id = ? AND model = ?", channelID, modelName).
		Where("test_time IS NULL OR test_time <= ?", testedAt).
		Updates(map[string]interface{}{
			"test_time":      testedAt,
			"test_succeeded": succeeded,
		}).Error; err != nil {
		return err
	}
	hourTs := time.Unix(testedAt, 0).UTC().Truncate(time.Hour).Unix()
	entry := ChannelModelTestHistory{
		ChannelId:     channelID,
		Model:         modelName,
		HourTs:        hourTs,
		TestedAt:      testedAt,
		TestSucceeded: succeeded,
		LatencyMs:     latencyMs,
	}
	result := DB.Clauses(clause.OnConflict{DoNothing: true}).Create(&entry)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 1 {
		return nil
	}
	return DB.Model(&ChannelModelTestHistory{}).
		Where("channel_id = ? AND model = ? AND hour_ts = ? AND tested_at <= ?", channelID, modelName, hourTs, testedAt).
		Updates(map[string]interface{}{
			"tested_at":      testedAt,
			"test_succeeded": succeeded,
			"latency_ms":     latencyMs,
		}).Error
}

func DeleteChannelModelTestHistoriesBefore(cutoffTs int64) error {
	if cutoffTs <= 0 {
		return nil
	}
	return DB.Where("hour_ts < ?", cutoffTs).Delete(&ChannelModelTestHistory{}).Error
}

// GetModelChannelTestSummaries counts each tested channel once within the
// caller's groups. Manually disabled channels do not contribute health results.
func GetModelChannelTestSummaries(groups []string, startTs, endTs int64) (map[string]*ModelChannelTestSummary, error) {
	summaries := make(map[string]*ModelChannelTestSummary)
	if groups != nil && len(groups) == 0 {
		return summaries, nil
	}
	query := DB.Model(&Ability{}).
		Select("DISTINCT model, channel_id, test_time, test_succeeded").
		Where("test_time >= ? AND test_time <= ? AND test_succeeded IS NOT NULL", startTs, endTs).
		Where("channel_id IN (?)", DB.Model(&Channel{}).Select("id").Where("status <> ?", common.ChannelStatusManuallyDisabled))
	if groups != nil {
		query = query.Where(commonGroupCol+" IN ?", groups)
	}
	var results []Ability
	if err := query.Find(&results).Error; err != nil {
		return nil, err
	}
	type testCounts struct{ tested, succeeded int }
	counts := make(map[string]testCounts)
	for _, result := range results {
		count := counts[result.Model]
		count.tested++
		if *result.TestSucceeded {
			count.succeeded++
		}
		counts[result.Model] = count
		summary := summaries[result.Model]
		if summary == nil {
			summary = &ModelChannelTestSummary{}
			summaries[result.Model] = summary
		}
		if result.TestTime > summary.TestedAt {
			summary.TestedAt = result.TestTime
		}
	}
	for name, count := range counts {
		summaries[name].SuccessRate = float64(count.succeeded) * 100 / float64(count.tested)
	}
	return summaries, nil
}

// GetModelChannelTestHourlySummaries aggregates hourly channel test results
// over the 24 clock-hour slots beginning at startTs. Each visible channel is
// counted once per model per hour; manually disabled channels are excluded.
// Ability test fields fill any hour not yet present in the history table.
func GetModelChannelTestHourlySummaries(groups []string, startTs, endTs int64) (map[string]*ModelChannelTestHourlySummary, error) {
	summaries := make(map[string]*ModelChannelTestHourlySummary)
	if groups != nil && len(groups) == 0 {
		return summaries, nil
	}
	windowEnd := startTs + 24*3600
	abilitySub := DB.Model(&Ability{}).
		Select("1").
		Where("abilities.channel_id = channel_model_test_histories.channel_id AND abilities.model = channel_model_test_histories.model")
	if groups != nil {
		abilitySub = abilitySub.Where("abilities."+commonGroupCol+" IN ?", groups)
	}

	var histories []ChannelModelTestHistory
	if err := DB.Model(&ChannelModelTestHistory{}).
		Where("hour_ts >= ? AND hour_ts < ? AND tested_at <= ?", startTs, windowEnd, endTs).
		Where("channel_id IN (?)", DB.Model(&Channel{}).Select("id").Where("status <> ?", common.ChannelStatusManuallyDisabled)).
		Where("EXISTS (?)", abilitySub).
		Find(&histories).Error; err != nil {
		return nil, err
	}

	abilityQuery := DB.Model(&Ability{}).
		Select("DISTINCT model, channel_id, test_time, test_succeeded").
		Where("test_time >= ? AND test_time <= ? AND test_succeeded IS NOT NULL", startTs, endTs).
		Where("channel_id IN (?)", DB.Model(&Channel{}).Select("id").Where("status <> ?", common.ChannelStatusManuallyDisabled))
	if groups != nil {
		abilityQuery = abilityQuery.Where(commonGroupCol+" IN ?", groups)
	}
	var latestAbilities []Ability
	if err := abilityQuery.Find(&latestAbilities).Error; err != nil {
		return nil, err
	}

	type historyKey struct {
		channelID int
		model     string
		hourTs    int64
	}
	type hourCount struct {
		tested    int
		succeeded int
	}
	type modelAggregate struct {
		hours        [24]hourCount
		tested       int
		succeeded    int
		latencySumMs int64
		latencyCount int64
	}

	seen := make(map[historyKey]struct{}, len(histories))
	aggregates := make(map[string]*modelAggregate)
	addSample := func(channelID int, modelName string, hourTs int64, succeeded bool, latencyMs int64) {
		if hourTs < startTs || hourTs >= windowEnd {
			return
		}
		key := historyKey{channelID: channelID, model: modelName, hourTs: hourTs}
		if _, exists := seen[key]; exists {
			return
		}
		seen[key] = struct{}{}
		slot := int((hourTs - startTs) / 3600)
		agg := aggregates[modelName]
		if agg == nil {
			agg = &modelAggregate{}
			aggregates[modelName] = agg
		}
		agg.hours[slot].tested++
		agg.tested++
		if succeeded {
			agg.hours[slot].succeeded++
			agg.succeeded++
			if latencyMs > 0 {
				agg.latencySumMs += latencyMs
				agg.latencyCount++
			}
		}
	}

	for _, row := range histories {
		addSample(row.ChannelId, row.Model, row.HourTs, row.TestSucceeded, row.LatencyMs)
	}
	for _, row := range latestAbilities {
		hourTs := time.Unix(row.TestTime, 0).UTC().Truncate(time.Hour).Unix()
		addSample(row.ChannelId, row.Model, hourTs, *row.TestSucceeded, 0)
	}

	for name, agg := range aggregates {
		rates := make([]*float64, len(agg.hours))
		for i, hour := range agg.hours {
			if hour.tested == 0 {
				continue
			}
			rate := math.Round(float64(hour.succeeded)*10000/float64(hour.tested)) / 100
			rates[i] = &rate
		}
		avgLatency := int64(0)
		if agg.latencyCount > 0 {
			avgLatency = agg.latencySumMs / agg.latencyCount
		}
		summaries[name] = &ModelChannelTestHourlySummary{
			HourlySuccessRates: rates,
			SuccessRate:        math.Round(float64(agg.succeeded)*10000/float64(agg.tested)) / 100,
			AvgLatencyMs:       avgLatency,
		}
	}
	return summaries, nil
}
