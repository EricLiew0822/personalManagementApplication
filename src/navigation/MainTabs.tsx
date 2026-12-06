import React from "react";
import { Ionicons } from "@expo/vector-icons";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useWindowDimensions } from "react-native";

import Home from "../screens/Home";
import Account from "../screens/Account";
import { TaskList } from "../screens/TaskManagement";
import { HealthFitnessTabs } from "../screens/HealthFitness";
import MoneyTabs from "../screens/MoneyManagement/screens/MoneyTabs";
import { radii, useAppTheme } from "../theme/appTheme";
import FloatingTabBar from "../components/FloatingTabBar";
import { useAppPreferences } from "../provider/AppPreferencesProvider";
import type { MainTabsParamList } from "../types/navigation";
import { useTabTransitionOptions } from "./tabTransitions";

const Tabs = createBottomTabNavigator<MainTabsParamList>();
const TodayScreen = Home as React.ComponentType<any>;
const TasksScreen = TaskList as React.ComponentType<any>;
const MoneyScreen = MoneyTabs as React.ComponentType<any>;
const HealthScreen = HealthFitnessTabs as React.ComponentType<any>;
const AccountScreen = Account as React.ComponentType<any>;

const icons = {
  Today: ["grid", "grid-outline"],
  Tasks: ["checkbox", "checkbox-outline"],
  Money: ["wallet", "wallet-outline"],
  Health: ["heart", "heart-outline"],
  // Route key stays "Profile" so existing navigate("MainTabs", { screen: "Profile" }) calls keep working.
  Profile: ["person-circle", "person-circle-outline"],
} as const;

export default function MainTabs() {
  const { colors } = useAppTheme();
  const { tr } = useAppPreferences();
  const { width } = useWindowDimensions();
  // Slide between tabs in the direction of the tapped tab
  const tabTransition = useTabTransitionOptions();
  const desktop = width >= 960;

  // On desktop (>= 960px), DesktopAppShell provides the Asana top bar, icon rail,
  // and collapsible hamburger drawer, so we hide the built-in tab rail.
  const desktopHiddenTabBar = { display: "none" as const };

  return (
    <Tabs.Navigator
      initialRouteName="Today"
      // Back / exit from any module returns to Today (not the first tab in the bar)
      backBehavior="initialRoute"
      // Shared floating pill bar (same look as the Task module bar)
      tabBar={(props) => <FloatingTabBar {...props} backgroundColor={colors.background} />}
      screenOptions={({ route }) => {
        const pair = icons[route.name as keyof typeof icons] ?? icons.Today;
        return {
          ...tabTransition,
          headerShown: false,
          tabBarPosition: "bottom" as const,
          tabBarVariant: "uikit" as const,
          tabBarLabelPosition: "below-icon" as const,
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.textMuted,
          tabBarHideOnKeyboard: true,
          tabBarStyle: desktop
            ? desktopHiddenTabBar
            : {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderTopColor: colors.border,
                paddingTop: 6,
                paddingBottom: 8,
              },
          tabBarItemStyle: {
            borderRadius: radii.md,
            marginHorizontal: 2,
            marginVertical: 0,
          },
          tabBarLabelStyle: {
            fontSize: 11,
            fontWeight: "700",
          },
          tabBarIcon: ({ focused, color, size }) => (
            <Ionicons
              name={(focused ? pair[0] : pair[1]) as React.ComponentProps<typeof Ionicons>["name"]}
              size={size}
              color={color}
            />
          ),
          sceneStyle: { backgroundColor: colors.background },
        };
      }}
    >
      <Tabs.Screen
        name="Tasks"
        component={TasksScreen}
        options={{
          tabBarLabel: tr("Tasks"),
          tabBarStyle: { display: "none" },
        }}
      />
      <Tabs.Screen
        name="Money"
        component={MoneyScreen}
        options={{
          tabBarLabel: tr("Money"),
          // Money shows its own module bar (MoneyTabs)
          tabBarStyle: { display: "none" },
        }}
      />
      <Tabs.Screen
        name="Today"
        component={TodayScreen}
        options={{ tabBarLabel: tr("Today") }}
      />
      <Tabs.Screen
        name="Health"
        component={HealthScreen}
        options={{
          tabBarLabel: tr("Health"),
          tabBarStyle: { display: "none" },
        }}
      />
      <Tabs.Screen
        name="Profile"
        component={AccountScreen}
        options={{ tabBarLabel: tr("Account") }}
      />
    </Tabs.Navigator>
  );
}
