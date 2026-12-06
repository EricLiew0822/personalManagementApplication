// "•••" menu for Money tab screens: actions for the current tab + Money settings
// ("Back to Today" is added by the shared ModuleMoreMenu).
import React from "react";
import { useNavigation, useRoute } from "@react-navigation/native";
import ModuleMoreMenu, { type MoreMenuItem } from "../../../components/ModuleMoreMenu";

export default function MoneyMoreMenu() {
  const navigation = useNavigation<any>();
  const route = useRoute();
  const go = (screen: string) => () => navigation.navigate(screen);

  const settings: MoreMenuItem = { label: "Money settings", icon: "settings-outline", onPress: go("MoneyPreferences") };
  const addAccount: MoreMenuItem = { label: "Add account", icon: "add-circle-outline", onPress: go("MoneyAccountForm") };
  const addRecurring: MoreMenuItem = { label: "Add recurring bill", icon: "repeat-outline", onPress: go("MoneyRecurringForm") };
  const addDebt: MoreMenuItem = { label: "Add debt", icon: "card-outline", onPress: go("MoneyDebtForm") };

  const byTab: Record<string, { title: string; items: MoreMenuItem[] }> = {
    MoneyTabOverview: { title: "Overview", items: [addAccount, addRecurring, settings] },
    MoneyTabActivity: {
      title: "Activity",
      items: [
        { label: "Add transaction", icon: "add-circle-outline", onPress: go("MoneyAdd") },
        { label: "Dashboard report", icon: "stats-chart-outline", onPress: go("MoneyDashboard") },
        settings,
      ],
    },
    MoneyTabAccounts: { title: "Accounts", items: [addAccount, settings] },
    MoneyTabPlan: { title: "Plan", items: [addRecurring, addDebt, settings] },
    MoneyTabMore: {
      title: "More",
      items: [
        { label: "Add investment", icon: "pie-chart-outline", onPress: go("MoneyHoldingForm") },
        addDebt,
        settings,
      ],
    },
  };
  const menu = byTab[route.name] ?? { title: "Money", items: [settings] };
  return <ModuleMoreMenu title={menu.title} items={menu.items} footer="exit" themeToggle={false} />;
}
