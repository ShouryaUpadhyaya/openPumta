# Android app

`mobile-app/` is a thin Expo app around the website: one WebView showing
<https://openpumta.com>, plus the things a website can't do on a phone. New features on the
website show up in the app without a new build.

| What                         | How                                                                          |
| ---------------------------- | ---------------------------------------------------------------------------- |
| Habit and review reminders   | Scheduled on the phone as exact alarms, with **Done** buttons; no Firebase   |
| End of a focus session/break | An alarm while the app is in the background, the usual toast while it's open |
| Google sign-in               | Through the phone's browser (Google blocks it in WebViews)                   |
| Data export                  | Android's share sheet: save to Files or Drive, or send it                    |
| Shell                        | Back button, offline screen with retry, links to other sites open outside    |

## Build an APK

Needs the Android SDK (`~/Android/Sdk` or `ANDROID_HOME`) and a JDK 17+.

```bash
pnpm install
bash mobile-app/scripts/build-apk.sh
# mobile-app/android/app/build/outputs/apk/release/app-release.apk
```

It builds for 64-bit phones and <https://openpumta.com>. `ABIS=arm64-v8a,armeabi-v7a` adds old
32-bit phones, and `EXPO_PUBLIC_WEB_URL=https://…` points it at another server. The `android/`
folder is generated from `app.json` on every build and isn't committed: change `app.json`.

**Release order:** deploy the server and website first. The app relies on
`/api/notifications/upcoming` and `/api/auth/app/exchange`, and on the page answering it.

**New version:** raise `version` and `android.versionCode` in `app.json`. Android refuses to
install a lower `versionCode` over a higher one.

**Signing:** the script signs with the debug keystore of the React Native template. That is fine
for installing it yourself, but anyone can sign with that key, so use your own keystore (or
`eas build`) before giving the APK to other people. Android only updates an app when the
signature stays the same. After changing keys, uninstall the old app first; the account and its
data are on the server, but **guest data is lost** with the app's cookies, so sign up before.

## Reminders

The page asks the server for the next 7 days (`GET /api/notifications/upcoming`) and gives the
list to the app, which replaces everything it had scheduled. That happens when the page loads,
when the app comes back to the front, and after ticking a habit, saving a review or changing a
reminder time.

- **Only one side sends them.** The phone schedules by default and the server's Expo push stays
  off for that user. With push set up (below) and a token registered, the phone schedules none.
- **They run out after 7 days** without opening the app. Settings says so.
- **The phone can't know what happened elsewhere.** A habit ticked off on another device still
  rings here until the app has been opened again.
- **Done** posts the signed link from [NOTIFICATIONS.md](NOTIFICATIONS.md), so it works after a
  cold start and without a login cookie. It needs a connection; offline, the app says so.
- **Logging out** or switching account clears every scheduled alert.

**Permission.** Asked once, when there is a first reminder to schedule or at the first focus
session. After that, Settings → Notifications shows whether the phone allows it, and leads to
the phone's own settings if it was refused.

**Exact alarms.** `USE_EXACT_ALARM` makes alerts ring on the minute without a question to the
user. Google Play only accepts it for apps whose core is an alarm, timer or calendar. The
Pomodoro timer is an argument for that, but the review may disagree. If so, remove it from
`app.json`; `SCHEDULE_EXACT_ALARM` stays, users then allow it under _Alarms & reminders_, and
until they do alerts can be some minutes late. It makes no difference when installing the APK
directly.

**Battery savers.** Some makers (Xiaomi, Huawei, Samsung's "deep sleeping apps") stop alarms of
apps they consider unused. If alerts don't come, exempt OpenPumta from battery optimisation.

### Optional: server push

Only useful to be reminded without ever opening the app. Needs Firebase: follow
[NOTIFICATIONS.md](NOTIFICATIONS.md#optional-expo-push), set `extra.pushReminders` to `true` in
`app.json` and rebuild.

## Google sign-in

```
page (WebView)            app                 phone's browser            server
 make verifier
 ──auth:google(hash)──▶ open ───────────▶ /api/auth/google?app_challenge=hash ──▶ Google
                                            ◀── openpumta://auth?code=… ──────── callback
 ◀──auth:code(code)──── gets the link
 ──POST /api/auth/app/exchange {code, verifier}─────────────────────────────▶ login cookie
```

The code is valid for two minutes and useless without the verifier, which never leaves the page
until the last step, so another app that grabs the link gains nothing. The exchange comes from
the WebView with the guest's cookie, which is how guest data carries over. Nothing has to change
in the Google console: the callback address is the same. Code: `server/src/auth/appLogin.ts`,
`next-app/lib/googleSignIn.ts`.

## Messages between page and app

The page calls `ReactNativeWebView.postMessage(json)`; the app answers with a `openpumta:native`
event on `window`. Types live in `mobile-app/src/bridge.ts` and `next-app/lib/nativeApp.ts`.

| Page → app                                    |                                                        |
| --------------------------------------------- | ------------------------------------------------------ |
| `hello`                                       | Page is ready; the app replies with `status`           |
| `reminders:replace {userId, reminders}`       | Schedule exactly these                                 |
| `timer:set {endsAt, title, body}`             | A session is running until then; replaces the last one |
| `timer:clear`                                 | It was stopped                                         |
| `account:clear`                               | Logged out                                             |
| `auth:google {challenge}`                     | Start signing in                                       |
| `file:save {name, mimeType, base64}`          | Share or save a file                                   |
| `notifications:request` / `settings` / `test` | Ask permission, open the phone's settings, send a test |

| App → page                                 |                                        |
| ------------------------------------------ | -------------------------------------- |
| `status {granted, canAskAgain, pushToken}` | Notification permission                |
| `resume`                                   | Back in front: sync                    |
| `habits:changed`                           | A habit was ticked from a notification |
| `open {path}`                              | A notification was tapped              |
| `auth:code {code}`                         | Google sign-in finished                |

The app only listens to pages from its own web address and checks every field
(`parseWebMessage`), so another site can't schedule alerts or open links. Old apps ignore
messages they don't know, and so does the page: add new ones, don't change existing ones.

## Development

The login cookie is `Secure`, so the WebView only keeps it on `https` or `localhost`. Bring the
dev server to the phone as localhost instead of using the computer's IP address:

```bash
adb reverse tcp:3000 tcp:3000
cd mobile-app && EXPO_PUBLIC_WEB_URL=http://localhost:3000 npx expo run:android
```

Tests: `pnpm --filter mobile-app test`. To look inside the page, open `chrome://inspect` with a
debug build.

**No pull-to-refresh, on purpose.** Pages such as the workspace scroll inside their own
containers, so the WebView always thinks it is at the top and would reload while scrolling up.
