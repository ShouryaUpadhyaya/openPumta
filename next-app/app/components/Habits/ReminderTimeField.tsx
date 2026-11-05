import React from 'react';
import Link from 'next/link';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { TimePicker } from '@/components/ui/time-picker';
import { useNotificationSettings } from '@/hooks/useNotifications';

const DEFAULT_TIME = '09:00';

/** On/off + time for a habit's daily reminder. `null` means no reminder. */
export function ReminderTimeField({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (time: string | null) => void;
}) {
  const { data: settings } = useNotificationSettings();
  const noChannels = settings !== undefined && settings.activeChannels.length === 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-0.5">
          <Label
            htmlFor="habit-reminder"
            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Time to do it
            <span className="ml-1 normal-case font-normal text-muted-foreground/60">
              (optional reminder)
            </span>
          </Label>
          <p className="text-xs text-muted-foreground">
            Get a reminder at this time if it isn&apos;t ticked off yet.
          </p>
        </div>
        <Switch
          id="habit-reminder"
          checked={value !== null}
          onCheckedChange={(on) => onChange(on ? DEFAULT_TIME : null)}
        />
      </div>

      {value !== null && (
        <>
          <TimePicker value={value} onChange={onChange} />
          {noChannels && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              No reminder channel is set up yet.{' '}
              <Link href="/settings#notifications" className="underline underline-offset-2">
                Connect Telegram or your phone
              </Link>{' '}
              to receive it.
            </p>
          )}
          {settings?.timezone && (
            <p className="text-[11px] text-muted-foreground/70">Time zone: {settings.timezone}</p>
          )}
        </>
      )}
    </div>
  );
}
