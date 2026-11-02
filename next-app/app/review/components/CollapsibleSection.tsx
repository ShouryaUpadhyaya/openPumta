'use client';

import React, { useId, useState, useSyncExternalStore } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

const DESKTOP_QUERY = '(min-width: 1024px)';

const subscribeDesktop = (onChange: () => void) => {
  const mql = window.matchMedia(DESKTOP_QUERY);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
};

interface CollapsibleSectionProps {
  title: string;
  icon: LucideIcon;
  /** Shown at the right of the header, e.g. a count. */
  meta?: React.ReactNode;
  /** Start collapsed on phones (below lg); always starts open on desktop. */
  collapsedOnMobile?: boolean;
  /** Fill the remaining height of the desktop column while open. */
  grow?: boolean;
  bodyClassName?: string;
  children: React.ReactNode;
}

export function CollapsibleSection({
  title,
  icon: Icon,
  meta,
  collapsedOnMobile = false,
  grow = false,
  bodyClassName,
  children,
}: CollapsibleSectionProps) {
  const bodyId = useId();
  const isDesktop = useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => true,
  );
  // null until the user toggles: the default open state then comes from CSS
  // (max-lg:hidden), so server markup matches and phones don't flash open.
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const isOpen = userOpen ?? (isDesktop || !collapsedOnMobile);

  const defaultHidden = userOpen === null && collapsedOnMobile;

  return (
    <section
      className={cn(
        'flex flex-col bg-background rounded-xl border shadow-sm overflow-hidden shrink-0',
        grow && (userOpen ?? true) && 'lg:flex-1 lg:min-h-60 lg:shrink',
      )}
    >
      <h2>
        <button
          type="button"
          onClick={() => setUserOpen(!isOpen)}
          aria-expanded={isOpen}
          aria-controls={bodyId}
          className="flex w-full items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:bg-muted/30"
        >
          <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
            {title}
          </span>
          <span className="ml-auto flex items-center gap-2">
            {meta && <span className="text-xs text-muted-foreground tabular-nums">{meta}</span>}
            <ChevronDown
              className={cn(
                'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200',
                defaultHidden ? 'max-lg:-rotate-90' : !isOpen && '-rotate-90',
              )}
            />
          </span>
        </button>
      </h2>
      <div
        id={bodyId}
        className={cn(
          'border-t',
          defaultHidden ? 'max-lg:hidden' : !isOpen && 'hidden',
          bodyClassName,
        )}
      >
        {children}
      </div>
    </section>
  );
}
