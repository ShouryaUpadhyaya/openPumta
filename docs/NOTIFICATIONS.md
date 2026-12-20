# Reminders & Notifications

OpenPumta can remind you to do each habit at a time you choose, and to write your daily review.
A reminder is only sent if the thing isn't done yet, and never twice for the same day.

Reminders go to every channel a user has set up:

| Channel                   | What the user does                                        | Ticking a habit off                           |
| ------------------------- | --------------------------------------------------------- | --------------------------------------------- |
| **Telegram bot**          | Settings → Notifications → _Connect Telegram_ → **Start** | ✅ button on the reminder, or type `done gym` |
| **ntfy** (open source)    | Settings → _Set up ntfy_ → install ntfy → _Subscribe_     | **Done** button on the notification           |
| **OpenPumta Android app** | Open the app and allow notifications                      | **✅ Done** button on the notification        |

Times are set per habit in **Edit habit → Time to do it**, and for the review in
**Settings → Notifications**. All times are local to the user's timezone, which the web app
keeps in sync with the device (`User.timezone`, IANA name).

---

## Server setup

All configuration lives in `server/.env` (see `.env.example`).

### Telegram

1. In Telegram, message [@BotFather](https://t.me/BotFather) → `/newbot` → pick a name and a
   username ending in `bot`. Copy the token.
2. Set `TELEGRAM_BOT_TOKEN=<token>` and restart the API. On start it registers the command menu.
3. **Local dev:** nothing else. The API long-polls Telegram, so no public URL is needed.
4. **Production:** set `TELEGRAM_WEBHOOK_SECRET` to a long random string
   (`openssl rand -hex 32`). On start the API calls `setWebhook` with
   `${FRONTEND_URL}/api/telegram/webhook` and checks the secret header on every call.
   nginx already proxies `/api/` to the API.

Use **separate bots for dev and production**: two processes polling one token fight over
updates (Telegram returns 409, which the logs call out).

### ntfy

Works with no setup against the public server `https://ntfy.sh`. Two things to know:

- **Topic = password.** Each user gets a random topic (`openpumta-<20 random chars>`). Anyone
  who knows it can read that user's reminders (habit names), so the UI tells users to keep it
  private.
- **ntfy.sh limits a sending IP to 250 messages a day.** All reminders come from the API's IP,
  so once you have more than a few dozen active users,
  [self-host ntfy](https://docs.ntfy.sh/install/) (one small Docker container) and set
  `NTFY_BASE_URL`. If your server requires auth, create a token with write access and set
  `NTFY_ACCESS_TOKEN`.

The **Done** button is an ntfy `http` action that POSTs to
`${FRONTEND_URL}/api/notifications/action/<signed token>` from the phone, so it only works when
`FRONTEND_URL` is reachable from the phone (i.e. not `localhost`).

### Android app

Nothing to set up. The app fetches the coming week from `GET /api/notifications/upcoming` and
schedules it on the phone; see [MOBILE_APP.md](MOBILE_APP.md). The server then doesn't push to
that user, so nothing arrives twice.

#### Optional: Expo push

To have the server send them instead, the **app build** needs Firebase Cloud Messaging
credentials, or Expo can't deliver to Android:

1. Create a Firebase project, add an Android app with the package from `mobile-app/app.json`
   (`com.openpumta.app`), download `google-services.json` into `mobile-app/`, and add
   `"googleServicesFile": "./google-services.json"` under `expo.android` in `app.json`.
2. Upload an FCM v1 service-account key to EAS: `eas credentials` → Android → Google Service
   Account → FCM V1.
3. Set `extra.pushReminders` to `true` in `app.json` and rebuild the app.

Guide: <https://docs.expo.dev/push-notifications/fcm-credentials/>. An account has one push
token, so only the phone that opened the app last gets them, and logging out anywhere stops them.

---

## How it works

```
 web app ──PATCH reminder times──▶ API (Express) ──every minute──▶ reminders.ts
                                     │   ▲                          │ due? not done? claim row
                                     │   │ /api/telegram/webhook    ▼
                                     │   └──────── Telegram ◀── channels.ts ──▶ ntfy ──▶ phone
 phone "Done" button ──POST /api/notifications/action/<token>──▶ habits.ts   └──▶ Expo ──▶ app
                                                                        (only in push mode)
 Android app ──GET /api/notifications/upcoming──▶ next 7 days ──▶ alarms on the phone
```

Code lives in `server/src/notifications/`:

| File             | Responsibility                                                                                      |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| `time.ts`        | Timezone math on `Intl`: local time → UTC, logical day (respects `startOfDay`), DST-safe            |
| `reminders.ts`   | Scheduler: once a minute, find due reminders, skip done ones, claim a delivery row, send            |
| `channels.ts`    | One `ReminderMessage`, rendered per channel (Telegram, ntfy, Expo); one failing never blocks others |
| `telegramBot.ts` | Linking, `done`/`undo` by name, `/habits` checklist, buttons, webhook/polling                       |
| `habits.ts`      | Tick/untick a habit for a logical day; fuzzy habit-name matching                                    |
| `actionToken.ts` | Signed tokens behind the cookie-less "Done" buttons, valid until 3 days after the reminder          |

**Due window.** A reminder is due from its time until 15 minutes after, so a restart or a slow
tick still sends it (late) but setting an 08:00 reminder at 15:00 doesn't fire it immediately.

**Exactly once per day.** Before sending, the scheduler inserts
`ReminderDelivery(userId, key, localDate)`. The unique index rejects a second insert, even
from a second API instance, so a reminder can't go out twice. The trade-off: if every
channel fails, that day's reminder is not retried.

**Which day.** Habits use the user's logical day (`startOfDay`, e.g. 05:00), like the habit
tracker. The review uses the calendar date, like the review page. A habit reminder set before
`startOfDay` (e.g. 01:00 with a 05:00 start) belongs to the end of the previous logical day.

**Self-cleaning.** Telegram 403 (bot blocked) unlinks the chat; Expo `DeviceNotRegistered`
clears the push token. Delivery rows older than 14 days and expired link codes are pruned
hourly.

**Security.**

- Telegram linking uses a single-use code that expires after 15 minutes (`TelegramLinkCode`).
  A chat belongs to one account: linking it moves it from any account that had it before.
- Bot actions resolve the user from the chat id, and every habit lookup checks `userId`.
- Set `JWT_SECRET` in production. Without it a well-known default is used, anyone could sign
  logins and action tokens, and the API prints a warning at every start.
- Action tokens are signed with a key derived from `JWT_SECRET` but different from the login
  key, so neither kind of token can stand in for the other. They are accepted by POST only.

## Telegram commands

| Message                       | Effect                                         |
| ----------------------------- | ---------------------------------------------- |
| `done gym` / `/done gym`      | Tick Gym off today (also `did`, `finished`)    |
| `done gym, read and meditate` | Several at once                                |
| `undo gym`                    | Untick                                         |
| `/habits` (or `today`)        | Today's checklist; tap a habit to toggle it    |
| `/review`                     | Whether today's review is written, with a link |
| `/unlink`                     | Disconnect this chat                           |

Names match case-insensitively by exact name, prefix, word or a small typo (`meditaton` →
Meditate). If a name is ambiguous (`read` → "Read 30 min" / "Reading notes"), the bot asks
with buttons.

## API

| Method & path                             | Auth          | Purpose                                                         |
| ----------------------------------------- | ------------- | --------------------------------------------------------------- |
| `GET /api/notifications/settings`         | cookie        | Times, timezone, channel status                                 |
| `PATCH /api/notifications/settings`       | cookie        | `{ reviewReminderTime: "21:30" \| null, pushRemindersEnabled }` |
| `POST /api/notifications/telegram/link`   | cookie        | `{ url }`: one-time `t.me/<bot>?start=<code>` link              |
| `DELETE /api/notifications/telegram`      | cookie        | Unlink Telegram                                                 |
| `POST` / `DELETE /api/notifications/ntfy` | cookie        | Create (or rotate) / remove the ntfy topic                      |
| `POST /api/notifications/test`            | cookie        | `{ channel? }`: send a test; returns per-channel result         |
| `GET /api/notifications/upcoming?days=7`  | cookie        | What the Android app should schedule (1–14 days)                |
| `DELETE /api/notifications/push`          | cookie        | Forget the Expo push token                                      |
| `POST /api/notifications/action/:token`   | signed token  | Tick a habit off from a notification button                     |
| `POST /api/telegram/webhook`              | secret header | Telegram updates (webhook mode)                                 |
| `PATCH /api/habits/:id`                   | cookie        | `reminderTime: "HH:MM" \| null` (also on create)                |
| `PATCH /api/users/:id`                    | cookie        | `timezone` (IANA), sent automatically by the web app            |
