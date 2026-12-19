import React, { useState } from 'react';
import Link from 'next/link';
import { Bell, Copy, ExternalLink, Send, Smartphone, BellRing } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { TimePicker } from '@/components/ui/time-picker';
import { cn } from '@/lib/utils';
import {
  useDisableNtfy,
  useEnableNtfy,
  useNotificationSettings,
  useSendTestNotification,
  useTelegramLink,
  useUnlinkTelegram,
  useUpdateNotificationSettings,
  type NotificationChannel,
  type NotificationSettings as Settings,
} from '@/hooks/useNotifications';
import { postToNative, useNativeApp } from '@/lib/nativeApp';

const DEFAULT_REVIEW_TIME = '21:30';

// Every button here sits inside the settings page's timer <form>, so each one is type="button"

function StatusPill({ on, label }: { on: boolean; label?: string }) {
  return (
    <span
      className={cn(
        'text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full',
        on
          ? 'bg-green-500/15 text-green-600 dark:text-green-400'
          : 'bg-muted text-muted-foreground',
      )}
    >
      {label ?? (on ? 'Connected' : 'Not set up')}
    </span>
  );
}

function ChannelBlock({
  icon: Icon,
  title,
  status,
  description,
  children,
}: {
  icon: React.ElementType;
  title: string;
  status: React.ReactNode;
  description: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border/40 p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Icon className="h-4 w-4 text-primary shrink-0" />
          <span className="text-sm font-semibold truncate">{title}</span>
        </div>
        {status}
      </div>
      <div className="text-xs text-muted-foreground leading-relaxed">{description}</div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

/** Reminders from the OpenPumta app; inside the app it also shows what Android allows */
function AndroidAppBlock({
  push,
  switchPending,
  onSwitch,
  testPending,
  onTestPush,
}: {
  push: Settings['push'];
  switchPending: boolean;
  onSwitch: (on: boolean) => void;
  testPending: boolean;
  onTestPush: () => void;
}) {
  const phone = useNativeApp((s) => s.status);
  const blocked = phone !== null && !phone.granted;

  let label: string;
  let description: string;
  if (phone) {
    label = blocked ? 'Not allowed' : push.enabled ? 'On' : 'Off';
    description = !blocked
      ? 'This phone shows your reminders with a Done button, also without an internet connection. Open the app at least once a week to keep them coming.'
      : phone.canAskAgain
        ? 'Allow notifications so this phone can show your reminders and tell you when a session ends.'
        : "Notifications are blocked for OpenPumta. Turn them on in your phone's settings.";
  } else {
    label = !push.registered ? 'In the app' : push.enabled ? 'On' : 'Off';
    description = push.registered
      ? 'Your phone is registered for push notifications from the OpenPumta app.'
      : 'Open OpenPumta in the Android app and allow notifications; your phone sets itself up.';
  }

  return (
    <ChannelBlock
      icon={Smartphone}
      title="OpenPumta Android app"
      status={
        <StatusPill on={push.enabled && (phone ? !blocked : push.registered)} label={label} />
      }
      description={description}
    >
      {blocked ? (
        <Button
          type="button"
          size="sm"
          className="rounded-lg"
          onClick={() =>
            postToNative({
              type: phone.canAskAgain ? 'notifications:request' : 'notifications:settings',
            })
          }
        >
          {phone.canAskAgain ? 'Allow notifications' : 'Open phone settings'}
        </Button>
      ) : (
        (phone || push.registered) && (
          <>
            <div className="flex items-center gap-2 mr-2">
              <Switch
                id="push-reminders"
                checked={push.enabled}
                disabled={switchPending}
                onCheckedChange={onSwitch}
              />
              <Label htmlFor="push-reminders" className="text-xs">
                Send reminders here
              </Label>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-lg"
              onClick={() =>
                phone && !phone.pushToken
                  ? postToNative({ type: 'notifications:test' })
                  : onTestPush()
              }
              disabled={testPending || !push.enabled}
            >
              Send test
            </Button>
          </>
        )
      )}
    </ChannelBlock>
  );
}

export function NotificationSettings() {
  const [telegramLink, setTelegramLink] = useState<string | null>(null);
  const [pollTelegram, setPollTelegram] = useState(false);
  // While the user is off in Telegram pressing Start, poll until the bot reports the chat linked
  const { data: settings, isLoading } = useNotificationSettings({
    refetchInterval: pollTelegram ? 3000 : false,
  });
  const waitingForTelegram = pollTelegram && !settings?.telegram.linked;

  const updateSettings = useUpdateNotificationSettings();
  const createTelegramLink = useTelegramLink();
  const unlinkTelegram = useUnlinkTelegram();
  const enableNtfy = useEnableNtfy();
  const disableNtfy = useDisableNtfy();
  const sendTest = useSendTestNotification();

  const test = (channel: NotificationChannel) =>
    sendTest.mutate(channel, {
      onSuccess: (report) => {
        if (report[channel] === 'sent') toast.success('Test notification sent');
        else toast.error(`Could not send: ${report[channel] ?? 'channel not set up'}`);
      },
    });

  const connectTelegram = () =>
    createTelegramLink.mutate(undefined, {
      onSuccess: ({ url }) => {
        setTelegramLink(url);
        setPollTelegram(true);
      },
    });

  const copyTopic = async (topic: string) => {
    try {
      await navigator.clipboard.writeText(topic);
      toast.success('Topic copied');
    } catch {
      toast.error('Could not copy, select the topic and copy it by hand');
    }
  };

  const reviewTime = settings?.reviewReminderTime ?? null;
  const setReviewTime = (time: string | null) =>
    updateSettings.mutate(
      { reviewReminderTime: time },
      {
        onSuccess: () =>
          toast.success(
            time ? `Daily review reminder set for ${time}` : 'Daily review reminder off',
          ),
      },
    );

  const habitsWithTimes = settings?.habits.filter((h) => h.reminderTime) ?? [];

  return (
    <Card id="notifications" className="bg-background border-border/40 shadow-sm scroll-mt-4">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Bell className="h-5 w-5 text-primary" />
          <CardTitle>Notifications &amp; Reminders</CardTitle>
        </div>
        <CardDescription>
          Get reminded to do your habits and your daily review, on Telegram or your phone. You only
          get a reminder if it isn&apos;t done yet.
          {settings && ` Times are in your time zone (${settings.timezone}).`}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {isLoading || !settings ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <>
            {/* ── What to remind about ─────────────────────────── */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <Label htmlFor="review-reminder" className="text-sm font-medium">
                    Daily review reminder
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    A nudge to rate your day, skipped once today&apos;s review is written.
                  </p>
                </div>
                <Switch
                  id="review-reminder"
                  checked={reviewTime !== null}
                  disabled={updateSettings.isPending}
                  onCheckedChange={(on) => setReviewTime(on ? DEFAULT_REVIEW_TIME : null)}
                />
              </div>
              {reviewTime && <TimePicker value={reviewTime} onChange={setReviewTime} />}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-4">
                <Label className="text-sm font-medium">Habit reminders</Label>
                <Link
                  href="/habits"
                  className="text-xs text-primary underline-offset-2 hover:underline"
                >
                  Set times on Habits
                </Link>
              </div>
              {settings.habits.length === 0 ? (
                <p className="text-xs text-muted-foreground">No habits yet.</p>
              ) : (
                <ul className="grid gap-1.5 sm:grid-cols-2">
                  {settings.habits.map((h) => (
                    <li
                      key={h.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-muted/30 px-3 py-2 text-xs"
                    >
                      <span className="truncate">{h.name}</span>
                      <span
                        className={cn(
                          'shrink-0 tabular-nums',
                          h.reminderTime
                            ? 'font-semibold text-foreground'
                            : 'text-muted-foreground',
                        )}
                      >
                        {h.reminderTime ?? 'Off'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {settings.habits.length > 0 && habitsWithTimes.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Edit a habit and turn on &quot;Time to do it&quot; to get reminded.
                </p>
              )}
            </div>

            <Separator className="bg-border/40" />

            {/* ── Where to send them ───────────────────────────── */}
            <div className="space-y-3">
              <div className="space-y-0.5">
                <Label className="text-sm font-medium">Where to send reminders</Label>
                <p className="text-xs text-muted-foreground">
                  Set up one or more. Every reminder goes to all of them.
                </p>
              </div>

              <ChannelBlock
                icon={Send}
                title="Telegram"
                status={<StatusPill on={settings.telegram.linked} />}
                description={
                  !settings.telegram.available ? (
                    'The Telegram bot is not configured on this server.'
                  ) : settings.telegram.linked ? (
                    <>
                      Reminders arrive in your chat with{' '}
                      {settings.telegram.botUsername
                        ? `@${settings.telegram.botUsername}`
                        : 'the bot'}
                      . Tap ✅ on a reminder, or send <code>done gym</code> to tick a habit off.
                    </>
                  ) : waitingForTelegram && telegramLink ? (
                    <>
                      Open the link and press <strong>Start</strong> in Telegram. This page updates
                      once you&apos;re connected (the link works for 15 minutes).
                    </>
                  ) : (
                    'Chat with the OpenPumta bot: it sends your reminders and you can reply "done gym" to tick a habit off.'
                  )
                }
              >
                {settings.telegram.available && !settings.telegram.linked && (
                  <>
                    {waitingForTelegram && telegramLink ? (
                      <Button asChild size="sm" className="rounded-lg">
                        <a href={telegramLink} target="_blank" rel="noreferrer">
                          <ExternalLink className="h-3.5 w-3.5" />
                          Open Telegram
                        </a>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        className="rounded-lg"
                        onClick={connectTelegram}
                        disabled={createTelegramLink.isPending}
                      >
                        Connect Telegram
                      </Button>
                    )}
                  </>
                )}
                {settings.telegram.linked && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="rounded-lg"
                      onClick={() => test('telegram')}
                      disabled={sendTest.isPending}
                    >
                      Send test
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="rounded-lg text-muted-foreground"
                      onClick={() =>
                        unlinkTelegram.mutate(undefined, {
                          onSuccess: () => {
                            setPollTelegram(false);
                            setTelegramLink(null);
                            toast.success('Telegram disconnected');
                          },
                        })
                      }
                      disabled={unlinkTelegram.isPending}
                    >
                      Disconnect
                    </Button>
                  </>
                )}
              </ChannelBlock>

              <ChannelBlock
                icon={BellRing}
                title="ntfy (Android, iPhone, desktop)"
                status={<StatusPill on={Boolean(settings.ntfy.topic)} />}
                description={
                  settings.ntfy.topic ? (
                    <ol className="list-decimal pl-4 space-y-1">
                      <li>
                        Install ntfy from{' '}
                        <a
                          href="https://play.google.com/store/apps/details?id=io.heckel.ntfy"
                          target="_blank"
                          rel="noreferrer"
                          className="underline underline-offset-2"
                        >
                          Google Play
                        </a>{' '}
                        or{' '}
                        <a
                          href="https://f-droid.org/packages/io.heckel.ntfy/"
                          target="_blank"
                          rel="noreferrer"
                          className="underline underline-offset-2"
                        >
                          F-Droid
                        </a>
                        .
                      </li>
                      <li>
                        On your phone, tap <strong>Subscribe in ntfy</strong>, or add this topic by
                        hand on server <code>{settings.ntfy.server}</code>:
                        <code className="mt-1 block w-fit max-w-full break-all rounded bg-muted px-2 py-1 text-[11px] text-foreground">
                          {settings.ntfy.topic}
                        </code>
                      </li>
                      <li>Send a test. Keep the topic private: anyone who has it can read it.</li>
                    </ol>
                  ) : (
                    'Free, open-source notification app; no account needed. Reminders pop up on your lock screen with a Done button that ticks the habit off.'
                  )
                }
              >
                {settings.ntfy.topic ? (
                  <>
                    {settings.ntfy.subscribeUrl && (
                      <Button asChild size="sm" className="rounded-lg">
                        <a href={settings.ntfy.subscribeUrl}>
                          <Smartphone className="h-3.5 w-3.5" />
                          Subscribe in ntfy
                        </a>
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="rounded-lg"
                      onClick={() => copyTopic(settings.ntfy.topic!)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy topic
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="rounded-lg"
                      onClick={() => test('ntfy')}
                      disabled={sendTest.isPending}
                    >
                      Send test
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="rounded-lg text-muted-foreground"
                      onClick={() =>
                        disableNtfy.mutate(undefined, {
                          onSuccess: () => toast.success('ntfy reminders turned off'),
                        })
                      }
                      disabled={disableNtfy.isPending}
                    >
                      Turn off
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-lg"
                    onClick={() => enableNtfy.mutate()}
                    disabled={enableNtfy.isPending}
                  >
                    Set up ntfy
                  </Button>
                )}
              </ChannelBlock>

              <AndroidAppBlock
                push={settings.push}
                switchPending={updateSettings.isPending}
                onSwitch={(on) => updateSettings.mutate({ pushRemindersEnabled: on })}
                testPending={sendTest.isPending}
                onTestPush={() => test('push')}
              />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
