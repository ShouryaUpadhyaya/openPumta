'use client';

import React, { useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import Navigation from '@/components/Navigation';
import { useLayoutStore } from '@/store/useLayoutStore';
import { useNativeBridge } from '@/hooks/useNativeBridge';
import { cn } from '@/lib/utils';

import { OnboardingModal } from '@/components/onboarding/onboarding-modal';

const emptySubscribe = () => () => {};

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

  useNativeBridge(isAuthRoute);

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
