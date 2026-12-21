package controller

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGetPricingScopesGroupExpressionsWithoutChangingCachedPrices(t *testing.T) {
	db := setupModelListControllerTestDB(t)
	originalGroups := setting.UserUsableGroups2JSONString()
	originalExprs, err := common.Marshal(billing_setting.GetGroupBillingExprCopy())
	require.NoError(t, err)
	t.Cleanup(func() {
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(originalGroups))
		require.NoError(t, billing_setting.SetGroupBillingExprFromJSONString(string(originalExprs)))
	})
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"public":"Public","other":"Other"}`))
	require.NoError(t, db.Create(&model.User{Id: 101, Username: "pricing-admin", Group: "internal", Role: common.RoleAdminUser, Status: common.UserStatusEnabled}).Error)
	require.NoError(t, db.Create(&model.Channel{Id: 1, Status: common.ChannelStatusEnabled}).Error)
	require.NoError(t, db.Create(&[]model.Ability{
		{ChannelId: 1, Model: "shared", Group: "public", Enabled: true},
		{ChannelId: 1, Model: "shared", Group: "internal", Enabled: true},
		{ChannelId: 1, Model: "wildcard", Group: "all", Enabled: true},
		{ChannelId: 1, Model: "legacy", Group: "public", Enabled: true},
	}).Error)
	withTieredBillingConfig(t, map[string]string{"shared": "tiered_expr", "wildcard": "tiered_expr"},
		map[string]string{"shared": `tier("base", p * 2)`, "wildcard": `tier("base", p * 3)`})
	require.NoError(t, billing_setting.SetGroupBillingExprFromJSONString(`{
        "public":{"shared":"tier(\"base\", p * 4)","legacy":"tier(\"base\", p * 8)"},
        "internal":{"shared":"tier(\"base\", p * 1)","wildcard":"tier(\"base\", p * 1)"},
        "other":{"shared":"tier(\"base\", p * 5)"}
    }`))

	type price struct {
		Name      string            `json:"model_name"`
		Groups    []string          `json:"enable_groups"`
		Base      string            `json:"billing_expr"`
		Overrides map[string]string `json:"group_billing_expr"`
	}
	request := func(admin bool) map[string]price {
		t.Helper()
		rec := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(rec)
		ctx.Request = httptest.NewRequest(http.MethodGet, "/api/pricing", nil)
		if admin {
			ctx.Set("id", 101)
			ctx.Set("role", common.RoleAdminUser)
		}
		GetPricing(ctx)
		require.Equal(t, http.StatusOK, rec.Code)
		var response struct {
			Data []price `json:"data"`
		}
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
		require.Len(t, response.Data, 3)
		prices := make(map[string]price)
		for _, row := range response.Data {
			prices[row.Name] = row
		}
		return prices
	}
	admin := request(true)
	assert.Equal(t, map[string]string{"internal": `tier("base", p * 1)`, "public": `tier("base", p * 4)`}, admin["shared"].Overrides)
	assert.Equal(t, map[string]string{"internal": `tier("base", p * 1)`}, admin["wildcard"].Overrides)
	guest := request(false)
	assert.Equal(t, `tier("base", p * 2)`, guest["shared"].Base)
	assert.Equal(t, []string{"public"}, guest["shared"].Groups)
	assert.Equal(t, map[string]string{"public": `tier("base", p * 4)`}, guest["shared"].Overrides)
	assert.ElementsMatch(t, []string{"public", "other"}, guest["wildcard"].Groups)
	assert.Nil(t, guest["wildcard"].Overrides)
	assert.Nil(t, guest["legacy"].Overrides)

	require.NoError(t, billing_setting.SetGroupBillingExprFromJSONString("{}"))
	refreshed := request(true)
	assert.Nil(t, refreshed["shared"].Overrides)
	assert.ElementsMatch(t, []string{"public", "internal"}, refreshed["shared"].Groups)
	assert.Equal(t, `tier("base", p * 2)`, refreshed["shared"].Base)
}

func TestGetPricingSortsNewestModelsFirst(t *testing.T) {
	db := setupModelListControllerTestDB(t)
	originalGroups := setting.UserUsableGroups2JSONString()
	t.Cleanup(func() {
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(originalGroups))
		model.InvalidatePricingCache()
	})
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"default":"Default"}`))
	require.NoError(t, db.Create(&model.Channel{Id: 1, Status: common.ChannelStatusEnabled}).Error)
	require.NoError(t, db.Create(&[]model.Ability{
		{ChannelId: 1, Model: "gpt-5.6-sol", Group: "default", Enabled: true},
		{ChannelId: 1, Model: "gpt-6.3-astra", Group: "default", Enabled: true},
		{ChannelId: 1, Model: "codex-auto-review", Group: "default", Enabled: true},
		{ChannelId: 1, Model: "untracked-model", Group: "default", Enabled: true},
	}).Error)
	require.NoError(t, db.Create(&[]model.Model{
		{Id: 10, ModelName: "gpt-5.6-sol", Status: 1, CreatedTime: 1700000100},
		{Id: 11, ModelName: "codex-auto-review", Status: 1, CreatedTime: 1700000200},
		{Id: 12, ModelName: "gpt-6.3-astra", Status: 1, CreatedTime: 1700000200},
	}).Error)
	model.InvalidatePricingCache()

	rec := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(rec)
	ctx.Request = httptest.NewRequest(http.MethodGet, "/api/pricing", nil)
	GetPricing(ctx)
	require.Equal(t, http.StatusOK, rec.Code)

	var response struct {
		Data []struct {
			ModelName   string `json:"model_name"`
			MetaID      int    `json:"meta_id"`
			CreatedTime int64  `json:"created_time"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
	require.Len(t, response.Data, 4)
	assert.Equal(t, []string{
		"gpt-6.3-astra",
		"codex-auto-review",
		"gpt-5.6-sol",
		"untracked-model",
	}, []string{
		response.Data[0].ModelName,
		response.Data[1].ModelName,
		response.Data[2].ModelName,
		response.Data[3].ModelName,
	})
	assert.Equal(t, int64(1700000200), response.Data[0].CreatedTime)
	assert.Equal(t, 12, response.Data[0].MetaID)
}
