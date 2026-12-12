import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import logo from '../assets/splash-icon.png';
import { colors } from './config';

export type LoadError = 'offline' | 'server';

const MESSAGES: Record<LoadError, { title: string; body: string }> = {
  offline: {
    title: "Can't reach OpenPumta",
    body: 'Check your internet connection. Your reminders and timer alerts still go off.',
  },
  server: {
    title: 'OpenPumta is having trouble',
    body: 'The server did not answer properly. It is usually back in a few minutes.',
  },
};

/** Shown over the WebView instead of Chrome's own error page */
export function ErrorScreen({
  error,
  retrying,
  onRetry,
}: {
  error: LoadError;
  retrying: boolean;
  onRetry: () => void;
}) {
  const { title, body } = MESSAGES[error];
  return (
    <View style={styles.screen}>
      <Image source={logo} style={styles.logo} />
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.body}>{body}</Text>
      <Pressable
        accessibilityRole="button"
        disabled={retrying}
        onPress={onRetry}
        style={({ pressed }) => [styles.button, (pressed || retrying) && styles.buttonPressed]}
      >
        {retrying ? (
          <ActivityIndicator size="small" color={colors.foreground} />
        ) : (
          <Text style={styles.buttonText}>Try again</Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    backgroundColor: colors.background,
  },
  logo: { width: 112, height: 112, marginBottom: 16 },
  title: { color: colors.foreground, fontSize: 20, fontWeight: '700', textAlign: 'center' },
  body: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginTop: 8,
    maxWidth: 300,
  },
  button: {
    marginTop: 24,
    minWidth: 140,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  buttonPressed: { opacity: 0.7 },
  buttonText: { color: colors.foreground, fontSize: 15, fontWeight: '600' },
});
