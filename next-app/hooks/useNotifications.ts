import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';

export type NotificationChannel = 'telegram' | 'ntfy' | 'push';

export interface NotificationSettings {
  timezone: string;
  reviewReminderTime: string | null;
  habits: { id: number; name: string; reminderTime: string | null }[];
  activeChannels: NotificationChannel[];
  telegram: { available: boolean; linked: boolean; botUsername: string | null };
  ntfy: {
    server: string;
    topic: string | null;
    subscribeUrl: string | null;
    webUrl: string | null;
  };
  push: { registered: boolean; enabled: boolean };
}

const KEY = ['notificationSettings'];

export const useNotificationSettings = (options?: { refetchInterval?: number | false }) =>
  useQuery<NotificationSettings>({
    queryKey: KEY,
    queryFn: async () => {
      const { data } = await api.get('/notifications/settings');
      return data.data;
    },
    refetchInterval: options?.refetchInterval,
  });

/** Mutations that answer with the full settings object, which then replaces the cached one */
function useSettingsMutation<T = void>(
  request: (vars: T) => Promise<{ data: { data: NotificationSettings } }>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: T) => (await request(vars)).data.data,
    onSuccess: (settings) => queryClient.setQueryData(KEY, settings),
  });
}

export const useUpdateNotificationSettings = () =>
  useSettingsMutation(
    (patch: { reviewReminderTime?: string | null; pushRemindersEnabled?: boolean }) =>
      api.patch('/notifications/settings', patch),
  );

export const useUnlinkTelegram = () =>
  useSettingsMutation(() => api.delete('/notifications/telegram'));

export const useEnableNtfy = () => useSettingsMutation(() => api.post('/notifications/ntfy'));

export const useDisableNtfy = () => useSettingsMutation(() => api.delete('/notifications/ntfy'));

/** A one-time t.me link that connects the chat it's opened in */
export const useTelegramLink = () =>
  useMutation({
    mutationFn: async () => {
      const { data } = await api.post('/notifications/telegram/link');
      return data.data as { url: string; expiresAt: string };
    },
  });

export const useSendTestNotification = () =>
  useMutation({
    mutationFn: async (channel?: NotificationChannel) => {
      const { data } = await api.post('/notifications/test', { channel });
      // "sent" or the error message, per channel
      return data.data as Partial<Record<NotificationChannel, string>>;
    },
  });
