// Money module bottom bar (consistent navigation, same pattern as Tasks / Health):
//   Activity · Accounts · Overview (centre, home) · Plan · More   + coral "+" = add transaction
// Existing screens are reused as tab roots; detail/form screens stay in the MainStack.
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import FloatingTabBar from "../../../components/FloatingTabBar";
import { useTabTransitionOptions } from "../../../navigation/tabTransitions";
import { useDesktopShell } from "../../../components/DesktopShell";
import { useAppPreferences } from "../../../provider/AppPreferencesProvider";
import { MoneyScreen, MoneyTabRootContext, useMoneyColors, type IconName } from "../components/MoneyUI";
import type { MoneyNoParamScreen } from "../types/moneyNavigation";
import MoneyManagement from "./MoneyManagement";
import MoneyList from "./MoneyList";
import MoneyAccounts from "./MoneyAccounts";

export type MoneyTabsParamList = {
  MoneyTabActivity: undefined;
  MoneyTabAccounts: undefined;
  MoneyTabOverview: undefined;
  MoneyTabPlan: undefined;
  MoneyTabMore: undefined;
};

const Tabs = createBottomTabNavigator<MoneyTabsParamList>();

type HubItem = { label: string; detail: string; icon: IconName; screen: MoneyNoParamScreen };

const PLAN_ITEMS: HubItem[] = [
  { label: "Forecast", detail: "Cash flow for the months ahead", icon: "trending-up-outline", screen: "MoneyForecast" },
  { label: "Recurring", detail: "Bills, subscriptions and income", icon: "repeat-outline", screen: "MoneyRecurring" },
  { label: "Debt planner", detail: "Pay-off strategy and timeline", icon: "git-branch-outline", screen: "MoneyDebtPlanner" },
  { label: "Dashboard", detail: "Spending trends and reports", icon: "stats-chart-outline", screen: "MoneyDashboard" },
];

const MORE_ITEMS: HubItem[] = [
  { label: "Investments", detail: "Holdings and portfolio", icon: "pie-chart-outline", screen: "MoneyInvestments" },
  { label: "Debts", detail: "Loans and credit balances", icon: "card-outline", screen: "MoneyDebts" },
  { label: "Settings", detail: "Money preferences", icon: "settings-outline", screen: "MoneyPreferences" },
];

/** Wraps an existing screen so MoneyScreen renders the tab-root header (chip, no back arrow). */
function asTabRoot(Component: React.ComponentType<any>) {
  function TabRoot(props: any) {
    return (
      <MoneyTabRootContext.Provider value>
        <Component {...props} />
      </MoneyTabRootContext.Provider>
    );
  }
  return TabRoot;
}

function MoneyHub({ title, items, navigation }: { title: string; items: HubItem[]; navigation: any }) {
  const c = useMoneyColors();
  const { tr } = useAppPreferences();
  return (
    <MoneyTabRootContext.Provider value>
      <MoneyScreen title={title} onBack={() => {}}>
        <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
          {items.map((item, i) => (
            <Pressable
              key={item.screen}
              accessibilityRole="button"
              onPress={() => navigation.navigate(item.screen)}
              style={({ pressed }) => [
                styles.row,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
                { opacity: pressed ? 0.6 : 1 },
              ]}
            >
              <View style={[styles.icon, { backgroundColor: "rgba(224,82,76,0.12)" }]}>
                <Ionicons name={item.icon} size={20} color="#E0524C" />
              </View>
              <View style={{ flex: 1 }}>
                <Text fontWeight="bold" style={{ color: c.text }}>{tr(item.label)}</Text>
                <Text size="sm" style={{ color: c.muted, marginTop: 2 }}>{tr(item.detail)}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={c.muted} />
            </Pressable>
          ))}
        </View>
      </MoneyScreen>
    </MoneyTabRootContext.Provider>
  );
}

function MoneyPlanHub(props: any) {
  return <MoneyHub {...props} title="Plan" items={PLAN_ITEMS} />;
}
function MoneyMoreHub(props: any) {
  return <MoneyHub {...props} title="More" items={MORE_ITEMS} />;
}

const ActivityRoot = asTabRoot(MoneyList);
const AccountsRoot = asTabRoot(MoneyAccounts);
const OverviewRoot = asTabRoot(MoneyManagement);

function icon(active: IconName, inactive: IconName) {
  function TabIcon({ focused, color, size }: { focused: boolean; color: string; size: number }) {
    return <Ionicons name={focused ? active : inactive} size={size} color={color} />;
  }
  return TabIcon;
}

export default function MoneyTabs({ navigation }: { navigation: any }) {
  const c = useMoneyColors();
  const { tr } = useAppPreferences();
  const { isDesktopShell } = useDesktopShell();
  // Slide between tabs in the direction of the tapped tab
  const tabTransition = useTabTransitionOptions();
  return (
    <Tabs.Navigator
      initialRouteName="MoneyTabOverview"
      tabBar={(props) => (
        <FloatingTabBar
          {...props}
          backgroundColor={c.page}
          fab={{
            accessibilityLabel: tr("Add transaction"),
            onPress: () => navigation.navigate("MoneyAdd"),
          }}
        />
      )}
      screenOptions={{
        ...tabTransition,
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarStyle: isDesktopShell ? { display: "none" } : undefined,
        sceneStyle: { backgroundColor: c.page },
      }}
    >
      <Tabs.Screen
        name="MoneyTabActivity"
        component={ActivityRoot}
        options={{ tabBarLabel: tr("Activity"), title: "Transactions", tabBarIcon: icon("list", "list-outline") }}
      />
      <Tabs.Screen
        name="MoneyTabAccounts"
        component={AccountsRoot}
        options={{ tabBarLabel: tr("Accounts"), tabBarIcon: icon("wallet", "wallet-outline") }}
      />
      <Tabs.Screen
        name="MoneyTabOverview"
        component={OverviewRoot}
        options={{ tabBarLabel: tr("Overview"), tabBarIcon: icon("home", "home-outline") }}
      />
      <Tabs.Screen
        name="MoneyTabPlan"
        component={MoneyPlanHub}
        options={{ tabBarLabel: tr("Plan"), tabBarIcon: icon("trending-up", "trending-up-outline") }}
      />
      <Tabs.Screen
        name="MoneyTabMore"
        component={MoneyMoreHub}
        options={{ tabBarLabel: tr("More"), tabBarIcon: icon("ellipsis-horizontal-circle", "ellipsis-horizontal-circle-outline") }}
      />
    </Tabs.Navigator>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 14 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
