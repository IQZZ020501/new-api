package model

import "github.com/QuantumNous/new-api/common"

type ModelChannelTestSummary struct {
	TestedAt    int64   `json:"tested_at"`
	SuccessRate float64 `json:"success_rate"`
}

// RecordChannelModelTest updates every group binding for the original model
// name. Rebuilding a channel's abilities invalidates its previous test results.
func RecordChannelModelTest(channelID int, modelName string, succeeded bool, testedAt int64) error {
	return DB.Model(&Ability{}).
		Where("channel_id = ? AND model = ?", channelID, modelName).
		Where("test_time IS NULL OR test_time <= ?", testedAt).
		Updates(map[string]interface{}{
			"test_time":      testedAt,
			"test_succeeded": succeeded,
		}).Error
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
