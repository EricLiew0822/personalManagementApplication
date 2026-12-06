// "•••" menu for Health tab screens: actions for the current tab + reminders/units
// ("Back to Today" is added by the shared ModuleMoreMenu).
import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import ModuleMoreMenu, { type MoreMenuItem } from '../../../components/ModuleMoreMenu';

export type HealthMenuSection = 'HealthToday' | 'HealthDiary' | 'HealthCoach' | 'HealthProgress' | 'HealthGoals';

export default function HealthMoreMenu({
  section,
  variant,
  style,
}: {
  section: HealthMenuSection;
  variant?: 'default' | 'overlay';
  style?: StyleProp<ViewStyle>;
}) {
  const navigation = useNavigation<any>();
  const go = (screen: string) => () => navigation.navigate(screen);

  // Reminders and units open their Settings popup directly (SettingsSheet route)
  const reminders: MoreMenuItem = {
    label: 'Health reminders',
    icon: 'notifications-outline',
    onPress: () => navigation.navigate('SettingsSheet', { open: 'notifications' }),
  };
  const units: MoreMenuItem = {
    label: 'Units',
    icon: 'speedometer-outline',
    onPress: () => navigation.navigate('SettingsSheet', { open: 'units' }),
  };
  const workouts: MoreMenuItem = { label: 'Workouts library', icon: 'barbell-outline', onPress: go('HealthWorkouts') };

  const bySection: Record<HealthMenuSection, { title: string; items: MoreMenuItem[] }> = {
    HealthToday: {
      title: 'Today',
      items: [workouts, { label: 'Goals', icon: 'flag-outline', onPress: go('HealthGoals') }, reminders, units],
    },
    HealthDiary: {
      title: 'Diary',
      items: [
        { label: 'Log meal', icon: 'restaurant-outline', onPress: go('HealthLogMeal') },
        { label: 'Log sleep', icon: 'moon-outline', onPress: go('HealthLogSleep') },
        reminders,
        units,
      ],
    },
    HealthCoach: { title: 'Coach', items: [workouts, reminders, units] },
    HealthProgress: {
      title: 'Progress',
      items: [{ label: 'Log weight', icon: 'scale-outline', onPress: go('HealthLogWeight') }, reminders, units],
    },
    HealthGoals: { title: 'Goals', items: [reminders, units] },
  };
  const menu = bySection[section];
  return <ModuleMoreMenu title={menu.title} items={menu.items} footer="exit" themeToggle={false} variant={variant} style={style} />;
}
