import { create } from 'zustand';
import api from '@/lib/api';
import { queryClient } from '@/lib/queryClient';

interface User {
  id: number;
  email: string | null;
  name: string | null;
  avatarUrl: string | null;
  isGuest: boolean;
  startOfDay?: string;
  activeAvatar?: string;
  timezone?: string;
}

interface AuthState {
  user: User | null;
  lifetimeFocusMs: number;
  loading: boolean;
  fetchUser: (opts?: { guestFallback?: boolean }) => Promise<void>;
  fetchLifetimeFocus: () => Promise<void>;
  guestLogin: () => Promise<void>;
  logout: () => Promise<void>;
  updateUserPreferences: (prefs: { startOfDay?: string; activeAvatar?: string }) => Promise<void>;
}

const PERSISTED_CACHE_KEY = 'REACT_QUERY_OFFLINE_CACHE';
const CACHE_OWNER_KEY = 'REACT_QUERY_CACHE_OWNER';

const dropQueries = (userId: number | null) => {
  if (userId === null) {
    queryClient.clear();
    return;
  }
  // Queries on screen must load again for this user. clear() would only cut them loose, leaving
  // a page that asked for its data before the account was known loading forever.
  queryClient.removeQueries({ type: 'inactive' });
  queryClient.resetQueries();
};

// Query keys aren't user-scoped, so a cache filled by one account (e.g. the guest created on
// /login) would be served to the next one as fresh data. Drop it whenever the user changes.
const claimQueryCache = (userId: number | null) => {
  try {
    const owner = userId === null ? '' : String(userId);
    if (localStorage.getItem(CACHE_OWNER_KEY) === owner) return;
    dropQueries(userId);
    localStorage.removeItem(PERSISTED_CACHE_KEY);
    localStorage.setItem(CACHE_OWNER_KEY, owner);
  } catch {
    dropQueries(userId);
  }
};

const browserTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return null;
  }
};

// Reminders fire at local times in the account's timezone, so keep it in step with the device
const syncTimeZone = async (user: User): Promise<User> => {
  const timezone = browserTimeZone();
  if (!timezone || user.timezone === timezone) return user;
  try {
    await api.patch(`/users/${user.id}`, { timezone });
    return { ...user, timezone };
  } catch {
    return user;
  }
};

const RETRY_MS = 15_000;
const isSignedOut = (error: unknown) =>
  (error as { response?: { status?: number } })?.response?.status === 401;

// Navigation and the auth forms all call fetchUser on mount; share one request so a
// logged-out visit doesn't create several guest users at once.
let inflightFetch: Promise<void> | null = null;

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  lifetimeFocusMs: 0,
  loading: true,
  fetchUser: ({ guestFallback = true } = {}) => {
    if (inflightFetch) return inflightFetch;
    inflightFetch = (async () => {
      try {
        const { data } = await api.get('/auth/user');
        claimQueryCache(data.id);
        set({ user: data, loading: false });
        set({ user: await syncTimeZone(data) });
        await get().fetchLifetimeFocus();
      } catch (error) {
        if (!isSignedOut(error)) {
          // Offline or a server problem: the account is still signed in, so don't replace its
          // session with a new guest. Try again shortly.
          set({ user: null, loading: false });
          setTimeout(() => get().fetchUser({ guestFallback }), RETRY_MS);
        } else if (guestFallback) {
          await get().guestLogin();
        } else {
          claimQueryCache(null);
          set({ user: null, loading: false });
        }
      }
    })().finally(() => {
      inflightFetch = null;
    });
    return inflightFetch;
  },
  fetchLifetimeFocus: async () => {
    try {
      const { data } = await api.get('/users/lifetime-focus');
      set({ lifetimeFocusMs: data.data.lifetimeFocusMs });
    } catch (e) {
      console.error('Failed to fetch lifetime focus', e);
    }
  },
  guestLogin: async () => {
    try {
      const { data } = await api.post('/auth/guest-login');
      claimQueryCache(data.id);
      set({ user: data, loading: false });
      set({ user: await syncTimeZone(data) });
    } catch (error) {
      console.error('Guest login failed', error);
      set({ user: null, loading: false });
    }
  },
  logout: async () => {
    try {
      await api.post('/auth/logout');

      claimQueryCache(null);
      set({ user: null });
      window.location.href = '/login';
    } catch (error) {
      console.error('Logout failed', error);
    }
  },
  updateUserPreferences: async (prefs) => {
    try {
      const user = get().user;
      if (!user) return;
      const { data } = await api.patch(`/users/${user.id}`, prefs);
      set({ user: { ...user, ...data.data } });
    } catch (error) {
      console.error('Failed to update user preferences', error);
      throw error;
    }
  },
}));
