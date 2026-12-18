import { Alert, Linking, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { File, Paths } from 'expo-file-system';
import * as Notifications from 'expo-notifications';
import { isActionPath, isPath, type AppMessage, type Reminder } from './bridge';
import { webOrigin } from './config';

const CHANNEL = 'reminders';
const REMINDER_PREFIX = 'reminder:';
const COLOR = '#ff5c00';

/**
 * Who sends reminders. By default the phone schedules them itself, which needs no push service.
 * `extra.pushReminders: true` in app.json asks for an Expo push token instead (that needs
 * Firebase, see docs/NOTIFICATIONS.md); the website then registers it and schedules nothing here.
 */
const usesPush = Constants.expoConfig?.extra?.pushReminders === true;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Channels and buttons. Android wants a channel before it asks for permission. */
export async function setUpNotifications() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Reminders',
      description: 'Habit and daily review reminders',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: COLOR,
    });
    // Left over from version 1.0, never used
    await Notifications.deleteNotificationChannelAsync('default');
  }

  // Opening the app is what lets the response handler run
  const button = (identifier: string, buttonTitle: string) => ({
    identifier,
    buttonTitle,
    options: { opensAppToForeground: true },
  });
  const done = button('done', '✅ Done');
  const badDay = button('bad-day', '🪫 Did bad-day plan');
  await Notifications.setNotificationCategoryAsync('habit-reminder', [done]);
  await Notifications.setNotificationCategoryAsync('habit-reminder-bad-day', [done, badDay]);
}

let pushToken: string | null = null;

async function loadPushToken() {
  if (!usesPush || pushToken || !Device.isDevice) return;
  try {
    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    pushToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch (e) {
    // No Firebase credentials in this build: the phone keeps scheduling reminders itself
    console.warn('No push token', e);
  }
}

export async function getStatus(): Promise<AppMessage> {
  const { granted, canAskAgain } = await Notifications.getPermissionsAsync();
  if (granted) await loadPushToken();
  return { type: 'status', granted, canAskAgain, pushToken };
}

let asking: Promise<unknown> | null = null;

/** Ask for permission; two callers at once share one question */
export const requestPermission = () =>
  (asking ??= Notifications.requestPermissionsAsync().finally(() => {
    asking = null;
  }));

/**
 * Ask the first time there is something to notify about, when the question makes sense. After a
 * "no", only the button in Settings asks again.
 */
export async function requestPermissionOnce(): Promise<boolean> {
  // Android reports "denied" both before the question and after a "no", so remember asking
  const asked = new File(Paths.document, 'asked-for-notifications');
  if (asked.exists) return false;
  asked.create();
  const { status } = await Notifications.getPermissionsAsync();
  if (status === 'granted') return false;
  await requestPermission();
  return true;
}

export const openNotificationSettings = () =>
  Linking.sendIntent('android.settings.APP_NOTIFICATION_SETTINGS', [
    {
      key: 'android.provider.extra.APP_PACKAGE',
      value: Constants.expoConfig?.android?.package ?? 'com.openpumta.app',
    },
  ]).catch(() => Linking.openSettings());

// Changes to the schedule run one after another, so two quick syncs can't interleave
let queue: Promise<unknown> = Promise.resolve();
const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
  const result = queue.then(task);
  queue = result.catch((e) => console.warn('Scheduling failed', e));
  return result;
};

/** Make `reminders` the complete schedule, whatever was scheduled before */
export const replaceReminders = (userId: number, reminders: Reminder[]) =>
  enqueue(async () => {
    const keep = new Set(reminders.map((r) => REMINDER_PREFIX + r.id));

    // New ones first: the same id overwrites, so a crash halfway loses nothing
    for (const { id, at, title, body, categoryId, data } of reminders) {
      await Notifications.scheduleNotificationAsync({
        identifier: REMINDER_PREFIX + id,
        content: {
          title,
          body,
          color: COLOR,
          priority: Notifications.AndroidNotificationPriority.HIGH,
          categoryIdentifier: categoryId,
          data: { ...data, userId },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: at,
          channelId: CHANNEL,
        },
      });
    }

    for (const { identifier } of await Notifications.getAllScheduledNotificationsAsync()) {
      if (identifier.startsWith(REMINDER_PREFIX) && !keep.has(identifier)) {
        await Notifications.cancelScheduledNotificationAsync(identifier);
      }
    }

    // Another account's reminders have no business in the tray any more
    for (const { request } of await Notifications.getPresentedNotificationsAsync()) {
      const owner = request.content.data?.userId;
      if (typeof owner === 'number' && owner !== userId) {
        await Notifications.dismissNotificationAsync(request.identifier);
      }
    }
  });

/** Logged out: nothing of the old account may show up on this phone */
export const clearAccount = () =>
  enqueue(async () => {
    await Notifications.cancelAllScheduledNotificationsAsync();
    await Notifications.dismissAllNotificationsAsync();
  });

export const sendTestNotification = () =>
  Notifications.scheduleNotificationAsync({
    content: {
      title: 'Test notification',
      body: 'Reminders from OpenPumta will show up like this.',
      color: COLOR,
      data: { path: '/habits' },
    },
    trigger: { channelId: CHANNEL },
  });

/**
 * Carry out a tap on a notification or on one of its buttons. Returns the page to open and
 * whether a habit was ticked off.
 */
export async function handleResponse({
  notification,
  actionIdentifier,
}: Notifications.NotificationResponse): Promise<{ path: string | null; ticked: boolean }> {
  const { identifier, content } = notification.request;
  const { path, donePath, badDayPath } = content.data ?? {};
  const action = { done: donePath, 'bad-day': badDayPath }[actionIdentifier];

  let ticked = false;
  if (isActionPath(action)) {
    let problem: string | null = 'Check your connection, then tick it off in the app.';
    try {
      const res = await fetch(webOrigin + action, { method: 'POST' });
      problem = res.ok ? null : ((await res.json()).message ?? problem);
    } catch {
      // offline, or an error page instead of JSON: keep the default message
    }
    ticked = problem === null;
    if (problem) Alert.alert("Couldn't tick the habit off", problem);
    Notifications.dismissNotificationAsync(identifier).catch(() => {});
  }
  return { path: isPath(path) ? path : null, ticked };
}
