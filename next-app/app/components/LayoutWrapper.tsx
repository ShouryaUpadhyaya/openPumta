'use client';

import React, { useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import Navigation from '@/components/Navigation';
import { useLayoutStore } from '@/store/useLayoutStore';
import { useAuthStore } from '@/store/useAuthStore';
import api from '@/lib/api';
import { cn } from '@/lib/utils';

import { OnboardingModal } from '@/components/onboarding/onboarding-modal';

const emptySubscribe = () => () => {};

const subscribeExpoToken = (onChange: () => void) => {
  window.addEventListener('expoTokenReady', onChange);
  return () => window.removeEventListener('expoTokenReady', onChange);
};

// Full-screen auth pages: no app nav (the mobile bottom bar covered the login form)
const AUTH_ROUTES = ['/login', '/signup'];

export default function LayoutWrapper({ children }: { children: React.ReactNode }) {
  const { isSidebarCollapsed } = useLayoutStore();
  const isAuthRoute = AUTH_ROUTES.includes(usePathname());

  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  // Inside the Android app the WebView hands us a push token (window.EXPO_PUSH_TOKEN plus an
  // event). Register it once we also know who is logged in, so it lands on the right account.
  const userId = useAuthStore((s) => s.user?.id);
  const expoPushToken = useSyncExternalStore(
    subscribeExpoToken,
    () => window.EXPO_PUSH_TOKEN ?? null,
    () => null,
  );

  React.useEffect(() => {
    if (!userId || !expoPushToken) return;
    api.post('/users/push-token', { expoPushToken }).catch(() => {
      // the api client already toasts the error
    });
  }, [userId, expoPushToken]);

  return (
    <>
      <OnboardingModal />
      <div className="flex min-h-screen w-full max-w-[100vw] overflow-x-clip">
        {!isAuthRoute && <Navigation mounted={isMounted} />}
        <main
          className={cn(
            'flex-1 transition-all duration-300 min-w-0',
            !isAuthRoute && 'pb-20 max-lg:landscape:pb-12 lg:pb-0',
            !isAuthRoute && (isMounted && isSidebarCollapsed ? 'lg:pl-20' : 'lg:pl-64'),
          )}
        >
          {children}
        </main>
      </div>
    </>
  );
}
