import { Alert, AppState, Linking, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { File, Paths } from 'expo-file-system';
import * as Notifications from 'expo-notifications';
import { isActionPath, isPath, type AppMessage, type Reminder, type TimerAlert } from './bridge';
import { webOrigin } from './config';

const CHANNEL = 'reminders';
const TIMER_CHANNEL = 'timer';
const REMINDER_PREFIX = 'reminder:';
/** Followed by the end time, so an alert can be recognised as due from its id alone */
const TIMER_PREFIX = 'timer:';
const COLOR = '#ff5c00';

/**
 * Who sends reminders. By default the phone schedules them itself, which needs no push service.
 * `extra.pushReminders: true` in app.json asks for an Expo push token instead (that needs
 * Firebase, see docs/NOTIFICATIONS.md); the website then registers it and schedules nothing here.
 */
const usesPush = Constants.expoConfig?.extra?.pushReminders === true;

// Only asked while the app is on screen, where the page itself says that the timer ended
Notifications.setNotificationHandler({
  handleNotification: async ({ request }) => {
    const show = !request.identifier.startsWith(TIMER_PREFIX);
    return {
      shouldShowBanner: show,
      shouldShowList: show,
      shouldPlaySound: show,
      shouldSetBadge: false,
    };
  },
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
    await Notifications.setNotificationChannelAsync(TIMER_CHANNEL, {
      name: 'Timer',
      description: 'When a focus session or break ends',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 400, 200, 400],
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

/**
 * Alert when the running session ends, or none for null. The page can't do this itself: Android
 * stops its timers in the background.
 */
export const setTimerAlert = (alert: TimerAlert | null) =>
  enqueue(async () => {
    const identifier = alert && TIMER_PREFIX + alert.endsAt;
    const onScreen = AppState.currentState === 'active';

    for (const scheduled of await Notifications.getAllScheduledNotificationsAsync()) {
      if (!scheduled.identifier.startsWith(TIMER_PREFIX)) continue;
      if (scheduled.identifier === identifier) continue;
      // With auto-start on, the page may move on to the break moments before Android rings for
      // the session. Off screen that ring is the only alert, so let it through.
      const endsAt = Number(scheduled.identifier.slice(TIMER_PREFIX.length));
      if (!onScreen && endsAt <= Date.now() + 1000) continue;
      await Notifications.cancelScheduledNotificationAsync(scheduled.identifier);
    }

    if (!alert || !identifier) return;
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: {
        title: alert.title,
        body: alert.body,
        color: COLOR,
        priority: Notifications.AndroidNotificationPriority.HIGH,
        data: { path: '/pomodoro' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: alert.endsAt,
        channelId: TIMER_CHANNEL,
      },
    });
  });

/** Back in the app: the page shows the timer, so its alerts are done */
export async function dismissTimerAlerts() {
  for (const { request } of await Notifications.getPresentedNotificationsAsync()) {
    if (request.identifier.startsWith(TIMER_PREFIX)) {
      await Notifications.dismissNotificationAsync(request.identifier);
    }
  }
}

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
