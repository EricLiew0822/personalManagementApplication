import React, { type ComponentProps } from "react";
import { type ColorValue } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useNavigation } from "@react-navigation/native";

import { useTheme } from "../hooks/healthTheme";
import { useDesktopShell } from "../../../components/DesktopShell";
import FloatingTabBar from "../../../components/FloatingTabBar";
import { useTabTransitionOptions } from "../../../navigation/tabTransitions";
import HealthMoreMenu, { type HealthMenuSection } from "../components/HealthMoreMenu";
import ModuleSwitcher from "../../../components/ModuleSwitcher";
import { useAppPreferences } from "../../../provider/AppPreferencesProvider";
import { type AppLanguageCode, translateText } from "../../../i18n/translations";
import type { HealthTabsParamList } from "../types/healthNavigation";

import HealthToday from "./HealthToday";
import HealthDiary from "./HealthDiary";
import HealthCoach from "./HealthCoach";
import HealthProgress from "./HealthProgress";
import HealthGoals from "./HealthGoals";
import HealthLogExercise from "./HealthLogExercise";
import HealthLogMeal from "./HealthLogMeal";
import HealthLogSleep from "./HealthLogSleep";
import HealthLogWeight from "./HealthLogWeight";
import HealthWorkouts from "./HealthWorkouts";
import HealthVideo from "./HealthVideo";

export { HealthProvider, useHealth } from "../hooks/HealthProvider";
export { ToastProvider, useToast } from "../components/HealthToast";
export type {
  HealthParamList,
  HealthTabsParamList,
} from "../types/healthNavigation";

type IconName = ComponentProps<typeof Ionicons>["name"];

function tabIcon(active: IconName, inactive: IconName) {
  function TabIcon({
    color,
    size,
    focused,
  }: {
    color: ColorValue;
    size: number;
    focused: boolean;
  }) {
    return (
      <Ionicons
        name={focused ? active : inactive}
        size={size}
        color={color as string}
      />
    );
  }
  return TabIcon;
}

const HomeIcon = tabIcon("home", "home-outline");
const DiaryIcon = tabIcon("book", "book-outline");
const CoachIcon = tabIcon("chatbubbles", "chatbubbles-outline");
const ProgressIcon = tabIcon("stats-chart", "stats-chart-outline");
const GoalsIcon = tabIcon("flag", "flag-outline");

const HealthTabs = createBottomTabNavigator<HealthTabsParamList>();

export function HealthFitnessTabs() {
  const { c } = useTheme();
  // Slide between tabs in the direction of the tapped tab
  const tabTransition = useTabTransitionOptions();
  const navigation = useNavigation<any>();
  const { isDesktopShell } = useDesktopShell();
  const { tr } = useAppPreferences();
  return (
    <HealthTabs.Navigator
      // Shared floating pill bar (same look as the Task module bar)
      initialRouteName="HealthToday"
      tabBar={(props) => (
        <FloatingTabBar
          {...props}
          backgroundColor={c.bg}
          fab={{
            accessibilityLabel: tr("Quick log"),
            sheetTitle: tr("Quick log"),
            hiddenOn: ["HealthCoach"],
            actions: [
              { label: tr("Log meal"), icon: "restaurant-outline", onPress: () => navigation.navigate("HealthLogMeal") },
              { label: tr("Log exercise"), icon: "walk-outline", onPress: () => navigation.navigate("HealthLogExercise") },
              { label: tr("Log sleep"), icon: "moon-outline", onPress: () => navigation.navigate("HealthLogSleep") },
              { label: tr("Log weight"), icon: "scale-outline", onPress: () => navigation.navigate("HealthLogWeight") },
            ],
          }}
        />
      )}
      screenOptions={({ route }) => ({
        ...tabTransition,
        tabBarActiveTintColor: c.primary,
        tabBarHideOnKeyboard: true,
        tabBarInactiveTintColor: c.textMuted,
        tabBarStyle: isDesktopShell
          ? { display: "none" }
          : { backgroundColor: c.surface, borderTopColor: c.border, paddingTop: 5 },
        tabBarLabelStyle: { fontWeight: "600", fontSize: 11 },
        headerStyle: { backgroundColor: c.bg },
        headerTitleStyle: { color: c.text, fontWeight: "800", fontSize: 18 },
        headerShadowVisible: false,
        // Consistent module switcher chip (replaces the old "‹ Home" back button)
        headerLeft: isDesktopShell
          ? undefined
          : () => <ModuleSwitcher current="health" style={{ marginLeft: 12 }} />,
        // Consistent "•••" menu (same on every module)
        headerRight: () => (
          <HealthMoreMenu section={route.name as HealthMenuSection} style={{ marginRight: 12 }} />
        ),
        sceneStyle: { backgroundColor: c.bg },
      })}
    >
      <HealthTabs.Screen
        name="HealthDiary"
        component={HealthDiary}
        options={{ title: tr("Diary"), tabBarIcon: DiaryIcon }}
      />
      <HealthTabs.Screen
        name="HealthCoach"
        component={HealthCoach}
        options={{ title: tr("Coach"), tabBarIcon: CoachIcon }}
      />
      <HealthTabs.Screen
        name="HealthToday"
        component={HealthToday}
        options={{ title: tr("Today"), headerShown: false, tabBarIcon: HomeIcon }}
      />
      <HealthTabs.Screen
        name="HealthProgress"
        component={HealthProgress}
        options={{ title: tr("Progress"), tabBarIcon: ProgressIcon }}
      />
      <HealthTabs.Screen
        name="HealthGoals"
        component={HealthGoals}
        options={{ title: tr("Goals"), tabBarIcon: GoalsIcon }}
      />
    </HealthTabs.Navigator>
  );
}

/**
 * Registers all Health & Fitness module screens inside the host MainStack navigator.
 * Call as `{healthScreens(MainStack, Boolean(isDarkmode), language)}`.
 */
export function healthScreens(
  Stack: { Screen: any; Group: any },
  isDarkmode = true,
  language: AppLanguageCode = "en-MY"
) {
  const tr = (text: string) => translateText(text, language);
  const colors = isDarkmode
    ? {
        bg: "#171719",
        surface: "#202124",
        text: "#F7F7F8",
        primary: "#FF756A",
      }
    : {
        bg: "#F7F7F8",
        surface: "#FFFFFF",
        text: "#202124",
        primary: "#E75246",
      };

  return (
    <Stack.Group
      screenOptions={{
        headerShown: true,
        headerTintColor: colors.primary,
        headerStyle: { backgroundColor: colors.surface },
        headerTitleStyle: { color: colors.text, fontWeight: "700" },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen
        name="HealthFitness"
        component={HealthFitnessTabs}
        options={{ headerShown: false }}
      />
      {/* Log sheets: pull down to close (iOS). MainStack turns gestures off,
          which would otherwise also block the sheet's swipe-down. */}
      <Stack.Screen
        name="HealthLogExercise"
        component={HealthLogExercise}
        options={{ title: tr("Log workout"), presentation: "modal", gestureEnabled: true }}
      />
      <Stack.Screen
        name="HealthLogMeal"
        component={HealthLogMeal}
        options={{ title: tr("Add food"), presentation: "modal", gestureEnabled: true }}
      />
      <Stack.Screen
        name="HealthLogSleep"
        component={HealthLogSleep}
        options={{ title: tr("Log sleep"), presentation: "modal", gestureEnabled: true }}
      />
      <Stack.Screen
        name="HealthLogWeight"
        component={HealthLogWeight}
        options={{ title: tr("Log weight"), presentation: "modal", gestureEnabled: true }}
      />
      <Stack.Screen
        name="HealthWorkouts"
        component={HealthWorkouts}
        options={{ title: tr("Video workouts") }}
      />
      <Stack.Screen
        name="HealthVideo"
        component={HealthVideo}
        options={{ title: tr("Workout video") }}
      />
    </Stack.Group>
  );
}
