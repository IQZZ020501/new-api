package model

import (
	"context"
	"errors"
	"math"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

type Stat struct {
	Quota int `json:"quota"`
	Rpm   int `json:"rpm"`
	Tpm   int `json:"tpm"`
	*LogUsageSummary
}

type LogUsageSummary struct {
	TotalRequests    int64    `json:"total_requests"`
	TotalTokens      int64    `json:"total_tokens"`
	InputTokens      int64    `json:"input_tokens"`
	OutputTokens     int64    `json:"output_tokens"`
	CacheReadTokens  int64    `json:"cache_read_tokens"`
	CacheWriteTokens int64    `json:"cache_write_tokens"`
	ReasoningTokens  *int64   `json:"reasoning_tokens"`
	CacheRate        *float64 `json:"cache_rate"`
	TPS              *float64 `json:"tps"`
}

func (f LogFilter) Stats(ctx context.Context, detailed bool) (Stat, error) {
	var stat Stat
	if detailed {
		stat.LogUsageSummary = &LogUsageSummary{}
		if f.LogType != LogTypeUnknown && f.LogType != LogTypeConsume {
			stat.CacheRate = new(float64)
			return stat, nil
		}
	}
	f.LogType = LogTypeConsume
	db := LOG_DB.WithContext(ctx).Model(&Log{})
	query, err := f.query(db.Session(&gorm.Session{}))
	if err != nil {
		return Stat{}, err
	}
	if detailed {
		err = stat.sumUsage(query)
	} else {
		err = query.Select("COALESCE(sum(quota), 0) quota").Scan(&stat).Error
	}
	if err != nil {
		common.SysError("failed to query log stat: " + err.Error())
		return Stat{}, errors.New("查询统计数据失败")
	}

	// RPM and TPM describe the last minute even when the selected day is historical.
	f.StartTimestamp = time.Now().Add(-time.Minute).Unix()
	f.EndTimestamp = 0
	recent, err := f.query(db)
	if err != nil {
		return Stat{}, err
	}
	if err = recent.Select("count(*) rpm, COALESCE(sum(prompt_tokens), 0) + COALESCE(sum(completion_tokens), 0) tpm").Scan(&stat).Error; err != nil {
		common.SysError("failed to query rpm/tpm stat: " + err.Error())
		return Stat{}, errors.New("查询统计数据失败")
	}
	return stat, nil
}

// Stream just the fields needed for the filtered summary. The JSON in other
// can use different provider conventions within the same result set.
func (s *Stat) sumUsage(query *gorm.DB) error {
	rows, err := query.Select("COALESCE(quota, 0), COALESCE(prompt_tokens, 0), COALESCE(completion_tokens, 0), COALESCE(use_time, 0), COALESCE(is_stream, ?), COALESCE(other, '')", false).Rows()
	if err != nil {
		return err
	}
	defer rows.Close()
	var cache UserCacheUsage
	var generationMs, timedTokens float64
	for rows.Next() {
		var quota int
		var prompt, output, seconds int64
		var stream bool
		var other string
		if err := rows.Scan(&quota, &prompt, &output, &seconds, &stream, &other); err != nil {
			return err
		}
		var usage loggedTokenUsage
		if other != "" && common.UnmarshalJsonStr(other, &usage) != nil {
			usage = loggedTokenUsage{}
		}
		s.TotalRequests++
		s.Quota += quota
		cache.HasRequests = true
		total, read, written := usage.inputTokens(prompt)
		if usage.measuredCache(total, read) {
			cache.input += float64(total)
			cache.cached += float64(read)
		}
		if total < 0 || read < 0 || read > total || written < 0 || written > total-read {
			total, read, written = max(0, prompt), 0, 0
		}
		s.InputTokens += total - read - written
		s.CacheReadTokens += read
		s.CacheWriteTokens += written
		s.OutputTokens += max(0, output)
		if usage.ReasoningTokens != nil && *usage.ReasoningTokens >= 0 && *usage.ReasoningTokens <= output {
			if s.ReasoningTokens == nil {
				s.ReasoningTokens = new(int64)
			}
			*s.ReasoningTokens += *usage.ReasoningTokens
		}
		duration := float64(usage.GenerationMs)
		if duration <= 0 {
			// Legacy logs have only whole seconds and the time to first token.
			duration = float64(seconds) * 1000
			if stream && usage.FirstResponseMs > 0 && usage.FirstResponseMs < duration {
				duration -= usage.FirstResponseMs
			}
		}
		if output > 0 && duration > 0 {
			timedTokens += float64(output)
			generationMs += duration
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	s.CacheRate = cache.Percentage()
	s.TotalTokens = s.InputTokens + s.CacheReadTokens + s.CacheWriteTokens + s.OutputTokens
	if generationMs > 0 {
		rate := math.Round(timedTokens*10000/generationMs) / 10
		s.TPS = &rate
	}
	return nil
}
