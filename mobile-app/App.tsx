import { useState, useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { WebView } from 'react-native-webview';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { colors, webOrigin } from './src/config';
import { ErrorScreen } from './src/ErrorScreen';
import { useKeyboardHeight, useWebViewShell } from './src/useWebViewShell';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Shape of `data` the server attaches to reminders (server/src/notifications/channels.ts) */
interface ReminderData {
  path?: string;
  donePath?: string;
  badDayPath?: string;
}

const tokenScript = (token: string) => `
  window.EXPO_PUSH_TOKEN = ${JSON.stringify(token)};
  window.dispatchEvent(new CustomEvent('expoTokenReady', { detail: ${JSON.stringify(token)} }));
  true;
`;

export default function App() {
  return (
    <SafeAreaProvider>
      <Shell />
    </SafeAreaProvider>
  );
}

function Shell() {
  const [expoPushToken, setExpoPushToken] = useState('');
  const { webViewRef, webViewKey, webViewProps, setSourceUri, error, retrying, retry } =
    useWebViewShell();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const loadedRef = useRef(false);
  const handledResponseRef = useRef<string | null>(null);
  const lastResponse = Notifications.useLastNotificationResponse();

  useEffect(() => {
    registerForPushNotificationsAsync().then((token) => {
      if (token) setExpoPushToken(token);
    });
  }, []);

  // Hand the token to the web app, which registers it for the logged-in account
  useEffect(() => {
    if (expoPushToken && loadedRef.current) {
      webViewRef.current?.injectJavaScript(tokenScript(expoPushToken));
    }
  }, [expoPushToken]);

  const openPath = (path: string) => {
    const url = webOrigin + path;
    if (loadedRef.current) {
      webViewRef.current?.injectJavaScript(`window.location.assign(${JSON.stringify(url)}); true;`);
    } else {
      setSourceUri(url);
    }
  };

  // A tap on a reminder opens its page; "Done" / "Did bad-day plan" ticks the habit off first
  useEffect(() => {
    if (!lastResponse) return;
    const { notification, actionIdentifier } = lastResponse;
    const responseId = `${notification.request.identifier}:${actionIdentifier}`;
    if (handledResponseRef.current === responseId) return;
    handledResponseRef.current = responseId;

    const data = notification.request.content.data as ReminderData;
    const actionPath =
      actionIdentifier === 'done'
        ? data.donePath
        : actionIdentifier === 'bad-day'
          ? data.badDayPath
          : undefined;

    (async () => {
      if (actionPath) {
        try {
          await fetch(webOrigin + actionPath, { method: 'POST' });
        } catch (e) {
          console.log('Failed to tick habit from notification', e);
        }
        Notifications.dismissNotificationAsync(notification.request.identifier).catch(() => {});
      }
      if (data.path) openPath(data.path);
    })();
  }, [lastResponse]);

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: insets.top,
          paddingLeft: insets.left,
          paddingRight: insets.right,
          paddingBottom: Math.max(insets.bottom, keyboardHeight),
        },
      ]}
    >
      <StatusBar style="light" />
      <View style={styles.webview}>
        <WebView
          key={webViewKey}
          ref={webViewRef}
          {...webViewProps}
          onLoadEnd={() => {
            loadedRef.current = true;
            if (expoPushToken) webViewRef.current?.injectJavaScript(tokenScript(expoPushToken));
          }}
          onMessage={(event) => {
            console.log('Message from web app:', event.nativeEvent.data);
          }}
          style={styles.webview}
          allowsBackForwardNavigationGestures
          bounces={false}
          overScrollMode="never"
        />
        {error && <ErrorScreen error={error} retrying={retrying} onRetry={retry} />}
      </View>
    </View>
  );
}

async function registerForPushNotificationsAsync() {
  let token;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF231F7C',
    });
    // Habit and daily review reminders: HIGH importance pops them up over other apps
    await Notifications.setNotificationChannelAsync('reminders', {
      name: 'Reminders',
      description: 'Habit and daily review reminders',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF231F7C',
    });
  }

  // Action buttons on habit reminders; the server picks the category by whether the habit
  // has a bad-day plan. They open the app, which is what lets the response handler run.
  const done = {
    identifier: 'done',
    buttonTitle: '✅ Done',
    options: { opensAppToForeground: true },
  };
  const badDay = {
    identifier: 'bad-day',
    buttonTitle: '🪫 Did bad-day plan',
    options: { opensAppToForeground: true },
  };
  await Notifications.setNotificationCategoryAsync('habit-reminder', [done]);
  await Notifications.setNotificationCategoryAsync('habit-reminder-bad-day', [done, badDay]);

  if (Device.isDevice) {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') {
      console.log('Failed to get push token for push notification!');
      return;
    }

    // Learn more about projectId: https://docs.expo.dev/push-notifications/push-notifications-setup/#configure-projectid
    try {
      const projectId =
        Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
      if (!projectId) {
        // Fallback for local development without EAS configured
        token = (await Notifications.getExpoPushTokenAsync()).data;
      } else {
        token = (
          await Notifications.getExpoPushTokenAsync({
            projectId,
          })
        ).data;
      }
      console.log('Expo Push Token:', token);
    } catch (e) {
      console.log(e);
    }
  } else {
    console.log('Must use physical device for Push Notifications');
  }

  return token;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  webview: { flex: 1, backgroundColor: colors.background },
});
