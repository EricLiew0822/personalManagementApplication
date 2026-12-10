import type { TaskParamList } from "../screens/TaskManagement";
import type { MoneyParamList } from "../screens/MoneyManagement";
import type { HealthParamList } from "../screens/HealthFitness";

// Which Settings popup to open directly (used by the mobile Account tab)
export type SettingsSheetKey = "notifications" | "colorMode" | "language" | "currency" | "units";

export type MainStackParamList = {
  MainTabs: undefined;
  Settings: { open?: SettingsSheetKey } | undefined;
  SettingsSheet: { open: SettingsSheetKey };
  About: undefined;
  ProfileDetails: { action?: "edit" | "qr" | "scan" } | undefined;
} & TaskParamList &
  MoneyParamList &
  HealthParamList;

export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
  ForgetPassword: undefined;
};

export type MainTabsParamList = {
  Today: undefined;
  Tasks: undefined;
  Money: undefined;
  Health: undefined;
  Profile: undefined;
};
