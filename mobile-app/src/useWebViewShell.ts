import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Keyboard, Linking, Platform, ToastAndroid } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import type { WebView, WebViewProps } from 'react-native-webview';
import { isAppUrl, webUrl } from './config';
import type { LoadError } from './ErrorScreen';

SplashScreen.preventAutoHideAsync().catch(() => {});

// Don't leave people looking at the logo when the site is slow
const MAX_SPLASH_MS = 8_000;

/** Hand a link to whichever app handles it: the browser, Telegram, ntfy, mail… */
function openExternally(url: string) {
  if (/^(file|content|javascript|data|intent):/i.test(url)) return;
  Linking.openURL(url).catch(() => {
    if (Platform.OS === 'android') {
      ToastAndroid.show('No app on this phone can open that link', ToastAndroid.LONG);
    }
  });
}

/** Everything that makes a WebView behave like an app: back button, load errors, links, crashes */
export function useWebViewShell() {
  const webViewRef = useRef<WebView>(null);
  // Changing the key replaces the WebView, the only way back after its process has died
  const [webViewKey, setWebViewKey] = useState(0);
  const [sourceUri, setSourceUri] = useState(webUrl);
  const [error, setError] = useState<LoadError | null>(null);
  const [retrying, setRetrying] = useState(false);

  const current = useRef({ url: webUrl, canGoBack: false });
  const errorRef = useRef<LoadError | null>(null);
  const loadedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const timer = setTimeout(() => SplashScreen.hide(), MAX_SPLASH_MS);
    return () => clearTimeout(timer);
  }, []);

  const fail = (reason: LoadError) => {
    clearTimeout(loadedTimer.current);
    errorRef.current = reason;
    setError(reason);
    setRetrying(false);
    SplashScreen.hide();
  };

  const retry = useCallback(() => {
    if (!errorRef.current) return;
    setRetrying(true);
    webViewRef.current?.reload();
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') retry();
    });
    return () => subscription.remove();
  }, [retry]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (errorRef.current || !current.current.canGoBack) return false; // leave the app
      webViewRef.current?.goBack();
      return true;
    });
    return () => subscription.remove();
  }, []);

  const webViewProps = {
    source: { uri: sourceUri },
    // Every link goes through onShouldStartLoadWithRequest. The default whitelist would drop
    // ntfy:// and tg:// links before asking us.
    originWhitelist: ['*'],
    onShouldStartLoadWithRequest: ({ url }) => {
      if (isAppUrl(url) || /^(about|blob):/i.test(url)) return true;
      openExternally(url);
      return false;
    },
    // Makes target="_blank" an ordinary navigation, handled above
    setSupportMultipleWindows: false,
    onNavigationStateChange: ({ url, canGoBack }) => {
      current.current = { url, canGoBack };
    },
    onLoad: () => {
      // Android reports a failed load as finished first and as an error right after
      clearTimeout(loadedTimer.current);
      loadedTimer.current = setTimeout(() => {
        errorRef.current = null;
        setError(null);
        setRetrying(false);
        SplashScreen.hide();
      }, 200);
    },
    onError: () => fail('offline'),
    onHttpError: ({ nativeEvent }) => {
      if (nativeEvent.statusCode >= 500) fail('server');
    },
    // Android kills the page's process when memory runs out
    onRenderProcessGone: () => {
      if (isAppUrl(current.current.url)) setSourceUri(current.current.url);
      current.current.canGoBack = false;
      setWebViewKey((key) => key + 1);
    },
  } satisfies WebViewProps;

  return { webViewRef, webViewKey, webViewProps, setSourceUri, error, retrying, retry };
}

/** Height of the open keyboard; the app draws edge to edge, so Android doesn't resize it for us */
export function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}
