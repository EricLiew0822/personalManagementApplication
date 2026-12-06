import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useTheme } from "react-native-rapi-ui";
import { useAppPreferences } from "../provider/AppPreferencesProvider";

import MainTabs from "./MainTabs";
import About from "../screens/About";
import Settings from "../screens/Settings";
import Profile from "../screens/Profile";
import {
  DesktopAppShell,
  DesktopShellProvider,
} from "../components/DesktopShell";

// --- TaskManagement Module ---
import { taskScreens } from "../screens/TaskManagement";

// --- MoneyManagement Module ---
import { MoneyProvider, moneyScreens } from "../screens/MoneyManagement";

// --- HealthFitness Module ---
import {
  HealthProvider,
  ToastProvider,
  healthScreens,
} from "../screens/HealthFitness";
import type { MainStackParamList } from "../types/navigation";

const MainStack = createNativeStackNavigator<MainStackParamList>();

interface MainProps {
  currentRouteName?: string;
  navigateTo?: (routeName: string, params?: Record<string, any>) => void;
}

const Main = ({
  currentRouteName = "Today",
  navigateTo = () => {},
}: MainProps) => {
  const { isDarkmode } = useTheme();
  const { language } = useAppPreferences();

  return (
    <MoneyProvider>
      <HealthProvider>
        <ToastProvider>
          <DesktopShellProvider
            currentRouteName={currentRouteName}
            navigateTo={navigateTo}
          >
            <DesktopAppShell>
              <MainStack.Navigator
                initialRouteName="MainTabs"
                screenOptions={{
                  headerShown: false,
                  // Swipe-right-to-go-back is turned off; use the back buttons
                  gestureEnabled: false,
                }}
              >
                <MainStack.Screen name="MainTabs" component={MainTabs} />
                <MainStack.Screen name="Settings" component={Settings} />
                {/* Same Settings screen, shown only as a popup over the current screen */}
                <MainStack.Screen
                  name="SettingsSheet"
                  component={Settings as React.ComponentType<any>}
                  options={{
                    presentation: "transparentModal",
                    animation: "fade",
                    contentStyle: { backgroundColor: "transparent" },
                  }}
                />
                <MainStack.Screen name="About" component={About} />
                <MainStack.Screen
                  name="ProfileDetails"
                  component={Profile as React.ComponentType<any>}
                />

                {/* TaskManagement Module */}
                {taskScreens(MainStack)}

                {/* MoneyManagement Module */}
                {moneyScreens(MainStack)}

                {/* HealthFitness Module */}
                {healthScreens(MainStack, Boolean(isDarkmode), language)}
              </MainStack.Navigator>
            </DesktopAppShell>
          </DesktopShellProvider>
        </ToastProvider>
      </HealthProvider>
    </MoneyProvider>
  );
};

export default Main;
