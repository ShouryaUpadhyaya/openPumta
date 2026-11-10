'use client';

import React, { useId } from 'react';
import { cn } from '@/lib/utils';
import type { NewPageStart, SpaceRefresh, SpaceView } from '@/types/space';

export interface SpaceOptionValues {
  view: SpaceView;
  refresh: SpaceRefresh;
  newPageStart: NewPageStart;
}

export const DEFAULT_SPACE_OPTIONS: SpaceOptionValues = {
  view: 'NOTES',
  refresh: 'NONE',
  newPageStart: 'TEMPLATE',
};

const VIEWS: { value: SpaceView; label: string }[] = [
  { value: 'NOTES', label: 'Notes' },
  { value: 'KANBAN', label: 'Kanban board' },
];

const REFRESH: { value: SpaceRefresh; label: string }[] = [
  { value: 'NONE', label: 'Never' },
  { value: 'DAILY', label: 'Daily' },
  { value: 'WEEKLY', label: 'Weekly' },
  { value: 'MONTHLY', label: 'Monthly' },
];

const NEW_PAGE_START: { value: NewPageStart; label: string }[] = [
  { value: 'CARRY_OVER', label: 'The last page' },
  { value: 'TEMPLATE', label: 'My template' },
];

const REFRESH_HINT: Record<SpaceRefresh, string> = {
  NONE: 'Everything stays on one page.',
  DAILY: 'A fresh page every day. Earlier days are kept and can be reopened.',
  WEEKLY: 'A fresh page every Monday. Earlier weeks are kept and can be reopened.',
  MONTHLY: 'A fresh page on the 1st. Earlier months are kept and can be reopened.',
};

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  hint,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <span
        id={id}
        className="text-xs font-semibold text-muted-foreground uppercase tracking-wider"
      >
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={id}
        className="flex gap-1 p-1 rounded-xl bg-muted/30 border border-border/40"
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              'flex-1 rounded-lg px-2 py-1.5 text-sm font-medium transition-colors',
              value === option.value
                ? 'bg-primary/20 text-foreground ring-1 ring-primary/50'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/60',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** View and refresh settings, shared by the create and edit dialogs */
export function SpaceOptions({
  value,
  onChange,
  hasTemplate = false,
}: {
  value: SpaceOptionValues;
  onChange: (value: SpaceOptionValues) => void;
  hasTemplate?: boolean;
}) {
  const startHint =
    value.newPageStart === 'CARRY_OVER'
      ? 'Notes are copied as you left them, along with unfinished cards.'
      : hasTemplate
        ? 'Starts from your saved template, with checklists unticked.'
        : 'No template saved yet, so pages start empty. Set one up on a page, then choose "Save as template" in the workspace menu.';

  return (
    <>
      <Choice
        label="View"
        options={VIEWS}
        value={value.view}
        onChange={(view) => onChange({ ...value, view })}
      />
      <Choice
        label="Start a fresh page"
        options={REFRESH}
        value={value.refresh}
        onChange={(refresh) => onChange({ ...value, refresh })}
        hint={REFRESH_HINT[value.refresh]}
      />
      {value.refresh !== 'NONE' && (
        <Choice
          label="New pages start from"
          options={NEW_PAGE_START}
          value={value.newPageStart}
          onChange={(newPageStart) => onChange({ ...value, newPageStart })}
          hint={startHint}
        />
      )}
    </>
  );
}
