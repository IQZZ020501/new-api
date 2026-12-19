package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGroupPricesValidateBeforePersistenceAndReload(t *testing.T) {
	db := useFrontendOptionMigrationDB(t)
	const key = billing_setting.GroupBillingExprOptionKey
	previous, err := common.Marshal(billing_setting.GetGroupBillingExprCopy())
	require.NoError(t, err)
	oldOptions := common.OptionMap
	common.OptionMap = make(map[string]string)
	t.Cleanup(func() {
		common.OptionMap = oldOptions
		require.NoError(t, billing_setting.SetGroupBillingExprFromJSONString(string(previous)))
	})

	const good = `{"retail":{"shared":"p * 2 + cr * 0.2"}}`
	require.NoError(t, UpdateOption(key, good))
	copy := billing_setting.GetGroupBillingExprCopy()
	copy["retail"]["shared"] = "p * 10"
	for _, invalid := range []string{
		"null", "{", `{"retail":null}`, `{"":{}}`, `{"retail":{"shared":""}}`,
		`{"retail":{"shared":"p * 10","bad":"unknown + 10"}}`,
		`{"retail":{"shared":"-p"}}`, `{"retail":{"shared":"p / 0"}}`,
	} {
		require.Error(t, UpdateOption(key, invalid))
		require.Error(t, UpdateOptionsBulk(map[string]string{key: invalid}))
		require.Error(t, updateOptionMap(key, invalid))
		assert.Equal(t, good, common.OptionMap[key])
		assert.Equal(t, good, requireOptionValue(t, db, key))
		expr, ok := billing_setting.GetBillingExprForGroup("shared", "retail")
		require.True(t, ok)
		assert.Equal(t, "p * 2 + cr * 0.2", expr)
	}
	require.NoError(t, billing_setting.SetGroupBillingExprFromJSONString("{}"))
	loadOptionsFromDatabase()
	assert.Equal(t, "p * 2 + cr * 0.2", billing_setting.GetGroupBillingExprCopy()["retail"]["shared"])
	require.NoError(t, UpdateOption(key, "{}"))
	assert.Empty(t, billing_setting.GetGroupBillingExprCopy())
}
