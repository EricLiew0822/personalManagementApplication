// Daily reminder of planned activities, using local notifications.
// Scoped to its own reminder identifier so TaskManagement and MoneyManagement reminders stay intact.

import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { CHANNELS, requestNotificationPermission } from '../../../notifications/appNotifications';

export const remindersSupported = Platform.OS !== 'web';

const HEALTH_REMINDER_ID = 'health-daily-reminder';

/** Parses "HH:MM"; returns null when invalid. */
export function parseTime(text: string): { hour: number; minute: number } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  return hour < 24 && minute < 60 ? { hour, minute } : null;
}

/**
 * Replaces any existing HealthFitness daily reminder with one at `time` every day.
 * Pass an empty string to turn reminders off. Returns a message for the user.
 */
export async function scheduleDailyReminder(time: string): Promise<string> {
  if (!remindersSupported) return 'Reminders work on a phone, not in the web preview.';
  await Notifications.cancelScheduledNotificationAsync(HEALTH_REMINDER_ID).catch(() => {});
  if (!time) return 'Daily reminder turned off.';

  const t = parseTime(time);
  if (!t) throw new Error('Enter the reminder time as HH:MM, e.g. 18:00.');

  // Shared permission + channel (also creates the 'reminders' channel on Android)
  const perm = await requestNotificationPermission('health');
  if (perm !== 'granted') throw new Error('Notifications are not allowed. Turn them on in the phone settings.');

  await Notifications.scheduleNotificationAsync({
    identifier: HEALTH_REMINDER_ID,
    content: {
      title: 'Time for your plan',
      body: "Open the app to see today's workout, log your meals and check your progress.",
      data: { module: 'health' }, // tap opens Health (shared NotificationRouter)
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: t.hour,
      minute: t.minute,
      channelId: CHANNELS.health.id,
    },
  });
  return `Reminder set for ${time} every day.`;
}
