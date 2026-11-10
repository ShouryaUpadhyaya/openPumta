'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { CURRENT_PAGE_LABEL, describePage, formatPagePeriod } from '@/lib/spacePages';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import type { Space, SpacePages } from '@/types/space';

const ARROW_CLASS =
  'p-1 hover:bg-muted rounded-full transition-colors disabled:opacity-30 disabled:hover:bg-transparent';

/** Step through a workspace's days/weeks/months, or pick one from the list */
export function PageNav({
  space,
  pages,
  pageId,
}: {
  space: Space;
  pages: SpacePages | undefined;
  pageId: number | null | undefined;
}) {
  const setViewedPage = useWorkspaceStore((s) => s.setViewedPage);
  const [isOpen, setIsOpen] = useState(false);

  const currentId = pages?.currentPageId ?? null;
  const currentLabel = CURRENT_PAGE_LABEL[space.refresh] ?? CURRENT_PAGE_LABEL.NONE;

  // Newest first. With refreshing turned off the current contents aren't a page themselves, but
  // earlier pages can still be opened.
  const entries: { id: number | null; label: string; period?: string; detail?: string }[] = (
    pages?.pages ?? []
  ).map((page) => ({
    id: page.id,
    label: page.id === currentId ? currentLabel : formatPagePeriod(page),
    period: page.id === currentId ? formatPagePeriod(page) : undefined,
    detail: describePage(page),
  }));
  if (entries.length === 0) return null;
  if (currentId === null) entries.unshift({ id: null, label: currentLabel });

  const index = entries.findIndex((e) => e.id === pageId);
  const shown = entries[index];
  const open = (id: number | null) => {
    setViewedPage(id === currentId ? null : id);
    setIsOpen(false);
  };

  return (
    <div className="flex items-center gap-0.5 shrink-0">
      <button
        type="button"
        className={ARROW_CLASS}
        disabled={index === -1 || index === entries.length - 1}
        onClick={() => open(entries[index + 1].id)}
        aria-label="Earlier page"
      >
        <ChevronLeft className="h-5 w-5 text-muted-foreground" />
      </button>

      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex flex-col items-center rounded-lg px-2 py-0.5 min-w-24 hover:bg-muted/50 transition-colors"
            aria-label={`${shown?.label ?? 'Pages'}, show all pages`}
          >
            <span className="flex items-center gap-1 text-sm font-medium leading-tight">
              {shown?.label ?? '…'}
              <ChevronDown className="h-3 w-3 text-muted-foreground" />
            </span>
            {shown?.period && (
              <span className="text-[10px] text-muted-foreground leading-tight">
                {shown.period}
              </span>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 p-1.5 gap-0.5 max-h-80 overflow-y-auto">
          {entries.map((entry) => (
            <button
              key={entry.id ?? 'now'}
              type="button"
              onClick={() => open(entry.id)}
              aria-current={entry.id === pageId ? 'page' : undefined}
              className={cn(
                'flex flex-col items-start rounded-xl px-3 py-2 text-left transition-colors hover:bg-muted/60',
                entry.id === pageId && 'bg-muted/50',
              )}
            >
              <span className="text-sm font-medium">
                {entry.label}
                {entry.period && (
                  <span className="ml-1.5 font-normal text-muted-foreground">{entry.period}</span>
                )}
              </span>
              {entry.detail && (
                <span className="text-xs text-muted-foreground">{entry.detail}</span>
              )}
            </button>
          ))}
        </PopoverContent>
      </Popover>

      <button
        type="button"
        className={ARROW_CLASS}
        disabled={index <= 0}
        onClick={() => open(entries[index - 1].id)}
        aria-label="Later page"
      >
        <ChevronRight className="h-5 w-5 text-muted-foreground" />
      </button>
    </div>
  );
}
