import { useEffect, useRef } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { useLinkingURL } from 'expo-linking';
import * as Notifications from 'expo-notifications';
import * as WebBrowser from 'expo-web-browser';
import { loginCodeFrom, parseWebMessage, toPageScript, type AppMessage } from './src/bridge';
import { colors, webOrigin } from './src/config';
import { ErrorScreen } from './src/ErrorScreen';
import { shareFile } from './src/files';
import {
  clearAccount,
  dismissTimerAlerts,
  getStatus,
  handleResponse,
  openNotificationSettings,
  replaceReminders,
  requestPermission,
  requestPermissionOnce,
  sendTestNotification,
  setTimerAlert,
  setUpNotifications,
} from './src/notifications';
import { useKeyboardHeight, useWebViewShell } from './src/useWebViewShell';

const notificationsReady = setUpNotifications().catch((e) =>
  console.warn('Notification setup failed', e),
);

export default function App() {
  return (
    <SafeAreaProvider>
      <Shell />
    </SafeAreaProvider>
  );
}

function Shell() {
  const { webViewRef, webViewKey, webViewProps, setSourceUri, error, retrying, retry } =
    useWebViewShell();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();

  // Messages for the page wait here until it says hello
  const pageReady = useRef(false);
  const waiting = useRef<AppMessage[]>([]);
  const send = (message: AppMessage) => {
    if (pageReady.current) webViewRef.current?.injectJavaScript(toPageScript(message));
    else waiting.current.push(message);
  };
  const sendStatus = async () => {
    if (pageReady.current) send(await getStatus());
  };

  const onMessage = async ({ nativeEvent }: WebViewMessageEvent) => {
    const message = parseWebMessage(nativeEvent.data, nativeEvent.url);
    if (!message) return;
    await notificationsReady;

    switch (message.type) {
      case 'hello':
        pageReady.current = true;
        await sendStatus();
        waiting.current.splice(0).forEach(send);
        break;
      case 'reminders:replace':
        await replaceReminders(message.userId, message.reminders);
        if (message.reminders.length > 0 && (await requestPermissionOnce())) await sendStatus();
        break;
      case 'account:clear':
        await clearAccount();
        break;
      case 'auth:google':
        // Google refuses to sign in inside a WebView. The browser ends at openpumta://auth,
        // which comes in through useLinkingURL below, even if Android closed us meanwhile.
        await WebBrowser.openBrowserAsync(
          `${webOrigin}/api/auth/google?app_challenge=${message.challenge}`,
          { createTask: false, toolbarColor: colors.background },
        );
        break;
      case 'timer:set':
        await setTimerAlert(message);
        break;
      case 'timer:clear':
        await setTimerAlert(null);
        break;
      case 'file:save':
        await shareFile(message.name, message.mimeType, message.base64);
        break;
      case 'notifications:request':
        await requestPermission();
        await sendStatus();
        break;
      case 'notifications:settings':
        await openNotificationSettings();
        break;
      case 'notifications:test':
        await sendTestNotification();
        break;
    }
  };

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void dismissTimerAlerts();
      if (!pageReady.current) return;
      void sendStatus(); // permission may have changed in Android's settings
      send({ type: 'resume' });
    });
    return () => subscription.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Unlike React Native's own Linking, this also has the link when Android closed the app while
  // the browser was open and restarts it for the link
  const link = useLinkingURL();
  useEffect(() => {
    const code = loginCodeFrom(link);
    if (code) send({ type: 'auth:code', code });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link]);

  const lastResponse = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!lastResponse) return;
    Notifications.clearLastNotificationResponse();
    void handleResponse(lastResponse).then(({ path, ticked }) => {
      if (ticked) send({ type: 'habits:changed' });
      if (!path) return;
      if (pageReady.current) send({ type: 'open', path });
      else setSourceUri(webOrigin + path);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
          onRenderProcessGone={() => {
            pageReady.current = false;
            webViewProps.onRenderProcessGone();
          }}
          onMessage={onMessage}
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

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  webview: { flex: 1, backgroundColor: colors.background },
});
