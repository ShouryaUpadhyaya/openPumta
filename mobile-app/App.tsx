import { useState, useEffect, useRef } from 'react';
import { Linking, Platform, StyleSheet, StatusBar } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Set this to your local IP address for development testing on physical devices.
// E.g., http://192.168.1.100:3000
// For iOS simulator, http://localhost:3000 works.
// For Android emulator, http://10.0.2.2:3000 works.
const webUrl = process.env.EXPO_PUBLIC_WEB_URL || 'https://openpumta.com/';
// (RN's URL polyfill has no `origin`, so take it from the string)
const webOrigin = webUrl.match(/^https?:\/\/[^/]+/)?.[0] ?? webUrl;

// Links the WebView should hand to another app instead of loading itself
const isExternalLink = (url: string) =>
  !/^(https?|about|data|blob):/i.test(url) || // ntfy://, tg://, intent://, market://, mailto:
  /^https?:\/\/(t\.me|telegram\.me|play\.google\.com|f-droid\.org)\//i.test(url);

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
  const [expoPushToken, setExpoPushToken] = useState('');
  const [sourceUri, setSourceUri] = useState(webUrl);
  const webViewRef = useRef<WebView>(null);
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
    <SafeAreaProvider>
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor="#ffffff" />
        <WebView
          ref={webViewRef}
          source={{ uri: sourceUri }}
          onLoadEnd={() => {
            loadedRef.current = true;
            if (expoPushToken) webViewRef.current?.injectJavaScript(tokenScript(expoPushToken));
          }}
          onShouldStartLoadWithRequest={(request) => {
            if (!isExternalLink(request.url)) return true;
            Linking.openURL(request.url).catch(() => {});
            return false;
          }}
          onOpenWindow={(event) => {
            Linking.openURL(event.nativeEvent.targetUrl).catch(() => {});
          }}
          onMessage={(event) => {
            // If the web app wants to talk back to the native shell, it uses:
            // window.ReactNativeWebView.postMessage(...)
            console.log('Message from web app:', event.nativeEvent.data);
          }}
          style={styles.webview}
          allowsBackForwardNavigationGestures
          bounces={false}
        />
      </SafeAreaView>
    </SafeAreaProvider>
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
  container: {
    flex: 1,
    backgroundColor: '#ffffff', // Match your web app's background color
  },
  webview: {
    flex: 1,
  },
});
