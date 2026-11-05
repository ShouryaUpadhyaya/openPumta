# AI Assistant & Notifications — Learning Plan

A side project to add reminders (Telegram + Android) and an AI layer (LLM, embeddings, RAG,
classic ML) to openPumta, built in **Python** — designed to be learned, not vibe-coded.

- **Budget:** ~1 hour a day, 5–6 days a week → about **4 months** for everything below.
  Every phase ships something you'll actually use, so stopping early still leaves you with value.
- **Stack you'll learn:** Python 3.12, Flask, SQLAlchemy, python-telegram-bot, APScheduler,
  pytest, LLM APIs, LangChain, embeddings, pgvector, pandas, scikit-learn.

---

## 0. How to learn this (read first)

The point is that you can explain and rebuild everything here. Rules:

1. **You type the code.** Use Claude as a tutor, not a generator. Good prompts:
   - "Explain how Telegram long polling works vs webhooks, no code."
   - "Here's my scheduler job — review it for bugs and timezone issues, don't rewrite it."
   - "Give me a hint for why this test fails, not the fix."
   - "Quiz me with 5 questions on embeddings before I start phase 4."
2. **One session = one small task.** Each session below is sized for ~1 hour:
   _10 min read → 40 min build → 10 min write the learning log._
3. **Keep `ai-service/LEARNING_LOG.md`.** After every session write 3–5 lines: what you built,
   one concept in your own words, one thing that confused you. Re-read it weekly.
4. **Every milestone has a test and a demo.** If you can't test it, you don't understand it yet.
5. **Read the error before asking.** Paste the traceback into the log and guess the cause first.
6. **Read official docs before tutorials.** Links are listed per phase.

---

## 1. What exists today (starting point)

| Area                    | State                                                                             | Where                                         |
| ----------------------- | --------------------------------------------------------------------------------- | --------------------------------------------- |
| Daily review (journal)  | `DailyRating` rows: `rating` 1–5, `description`, `content` (JSON) per date        | `server/prisma/schema.prisma`                 |
| Habits                  | `Habit` + `HabitTimeLog`; **no reminder time**                                    | same                                          |
| User day boundary       | `User.startOfDay` (e.g. `"05:00"`); **no timezone**                               | same, `next-app/lib/dateUtils.ts`             |
| Push (Expo)             | `sendPushNotificationToUser` exists but is **never called**                       | `server/src/services/notification.service.ts` |
| Push token registration | **Broken:** web app posts to `/user/push-token`, route is `/api/users/push-token` | `next-app/app/components/LayoutWrapper.tsx`   |
| Android app             | Expo WebView wrapper with `expo-notifications`                                    | `mobile-app/`                                 |
| LLM                     | Weekly coach report via **Groq** (`llama-3.3-70b-versatile`), raw `fetch`         | `server/src/ai/llm.ts`                        |

So no notification is delivered today — a clean slate.

> **Update (2026-11-10):** Phases 1–2 (Telegram + Android reminders) were built directly in the
> Node API instead of a Python service — see [NOTIFICATIONS.md](./NOTIFICATIONS.md). The table
> above describes the state before that. Phase 3 onwards can still live in `ai-service/` and
> read the new `Habit.reminderTime`, `User.timezone` and `ReminderDelivery` data.

---

## 2. Target architecture

```
                ┌──────────────────────────── Postgres (+ pgvector) ───────────────────────────┐
                │  existing tables (Prisma owns ALL schema & migrations)                       │
                │  + Reminder, ReminderDelivery, TelegramLinkCode, User.timezone/telegramChatId│
                │  + JournalChunk (embedding vector(384))                                      │
                └──────▲───────────────────────────────▲────────────────────────▲──────────────┘
                       │ read/write (Prisma)           │ read + limited writes  │
   ┌──────────┐   ┌────┴──────────┐  internal HTTP  ┌──┴──────────────────┐   ┌─┴───────────────┐
   │ next-app │──▶│ server (Node) │────────────────▶│ ai-service: api     │   │ ai-service: bot │
   │  (web)   │   │ auth, CRUD    │  X-Internal-Key │ Flask: /search,/ask │   │ Telegram + jobs │
   └──────────┘   └───────────────┘                 │ /telegram/link-code │   │ (scheduler)     │
                                                    └─────────────────────┘   └──┬──────────┬───┘
                                                                                 │          │
                                                                          Telegram API   Expo Push API
                                                                          (your phone)   (Android app)
```

### Decisions (and why — these are the lessons)

| Decision                                                                                                              | Why                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **New Python service `ai-service/`** next to `server/`                                                                | You want Python/Flask/LangChain; the AI ecosystem is Python-first. Keeps the Node API untouched.                                         |
| **Prisma owns every table**; Python never migrates                                                                    | One source of truth for schema. Python maps existing tables with SQLAlchemy. Lesson: _schema ownership_ across services.                 |
| **Python reads the DB directly, writes only its own tables** (`ReminderDelivery`, `TelegramLinkCode`, `JournalChunk`) | Reading is safe and fast. Writes to app data (e.g. "mark habit done") go **through the Node API** so business rules live in one place.   |
| **Two processes from one codebase**: `api` (Flask, sync) and `bot` (python-telegram-bot, asyncio)                     | Flask is synchronous; the Telegram library is async. Mixing them in one process is painful. Lesson: _sync vs async_, process separation. |
| **Telegram first, Android app push second**                                                                           | Telegram gives you Android notifications on day one with zero app work. Expo push needs the app fixed first.                             |
| **Long polling locally, webhook in production**                                                                       | Polling needs no public URL. Lesson: _push vs pull_.                                                                                     |
| **pgvector** in the existing Postgres (not Pinecone/Chroma)                                                           | No new infrastructure, plain SQL, joins with user data, free. Chroma is fine for notebook experiments only.                              |
| **Local embeddings** (`sentence-transformers/all-MiniLM-L6-v2`, 384 dims)                                             | Free, private, runs on CPU, and you see what an embedding model is. Groq has no embeddings API.                                          |
| **Groq for the chat model** (already used), via `langchain-groq` later                                                | Free tier, fast, you already have a key.                                                                                                 |
| **Every vector query filters by `user_id`**                                                                           | RAG's classic security bug is leaking one user's notes into another's answers.                                                           |

### Proposed `ai-service/` layout

```
ai-service/
  pyproject.toml            # uv-managed
  .env.example
  LEARNING_LOG.md
  src/pumta_ai/
    config.py               # env vars (pydantic-settings)
    db.py                   # SQLAlchemy engine + table mappings
    time_utils.py           # user-local "today", day boundaries (mirrors dateUtils.ts)
    api/app.py              # Flask app factory, blueprints
    bot/main.py             # python-telegram-bot Application, handlers
    notify/base.py          # Notifier protocol
    notify/telegram.py
    notify/expo.py
    reminders/jobs.py       # "what is due now?" + dedupe + send
    rag/embed.py, rag/store.py, rag/chain.py
    ml/features.py, ml/train.py
  tests/
  notebooks/                # exploration only; real code lives in src/
```

---

## 3. Phases

Each phase lists: **Goal · You'll learn · Sessions · Done when · Read.**
Session numbers are ~1-hour chunks; split anything bigger.

### Phase 0 — Python & Flask foundations (≈1.5 weeks, 8 sessions)

**Goal:** a tested Flask service running in docker-compose next to the app.
**You'll learn:** virtual envs & `uv`, project layout, type hints, Flask app factory &
blueprints, config from env, pytest, Docker for Python.

1. Install `uv`; `uv init ai-service`; understand `pyproject.toml`, the lockfile and `.venv`.
2. Python refresher in a scratch file: dataclasses, type hints, `datetime`/`zoneinfo`, list/dict comprehensions.
3. Flask app factory with a `/health` blueprint; run it; read what `create_app()` buys you.
4. pytest + Flask test client: test `/health`. Learn fixtures.
5. `config.py` with `pydantic-settings`; fail fast on missing `DATABASE_URL`.
6. SQLAlchemy 2.0: connect read-only to the dev DB; map `User`, `Habit`, `DailyRating`; print your habits.
7. Dockerfile + add `ai-api` to `docker-compose.yml`; hit `/health` from the Node container.
8. Lint/format with `ruff`; write the Phase 0 learning-log summary.

**Done when:** `docker compose up ai-api` → `/health` 200, `pytest` green, script lists your habits.
**Read:** Flask tutorial (flask.palletsprojects.com/tutorial), SQLAlchemy 2.0 Unified Tutorial,
pytest "Get Started", uv docs.

### Phase 1 — Telegram bot + daily review reminder (≈2 weeks, 10 sessions)

**Goal:** at your chosen time, Telegram pings you to fill the daily review — only if you haven't.
**You'll learn:** bots & the Bot API, async Python, long polling, linking accounts securely,
scheduling, **timezones**, idempotency.

Schema (add via Prisma in `server/` — practise the Node side too):

```prisma
model User {
  // ...existing
  timezone       String  @default("UTC")   // IANA, e.g. "Asia/Kolkata"; set from the browser
  telegramChatId String? @unique
}
model TelegramLinkCode { code String @id; userId Int; expiresAt DateTime; usedAt DateTime? }
model Reminder {
  id      Int     @id @default(autoincrement())
  userId  Int
  kind    ReminderKind            // DAILY_REVIEW | HABIT
  habitId Int?
  time    String                  // "21:30" in the user's timezone
  days    Int     @default(127)   // bitmask Mon..Sun
  enabled Boolean @default(true)
}
model ReminderDelivery {
  id         Int      @id @default(autoincrement())
  reminderId Int
  localDate  DateTime @db.Date
  channel    String   // "telegram" | "expo"
  sentAt     DateTime @default(now())
  @@unique([reminderId, localDate, channel])   // the idempotency key
}
```

1. Create a bot with @BotFather; send yourself a message with `curl` against the raw Bot API (no library).
2. python-telegram-bot: `/start` echo bot with long polling. Learn `async`/`await` basics.
3. Prisma migration for `timezone`, `telegramChatId`, `TelegramLinkCode`; save the browser's
   `Intl.DateTimeFormat().resolvedOptions().timeZone` on login (Node + Next.js).
4. Account linking: Flask `POST /telegram/link-code` (protected by `X-Internal-Key`) → Node route
   → Settings button opens `t.me/<bot>?start=<code>`; bot's `/start <code>` saves `chat_id`.
   Learn why codes must be single-use and expire.
5. `time_utils.py`: user-local "today" respecting `startOfDay` (port `getStartOfDay` from
   `next-app/lib/dateUtils.ts`). **Write tests first** — DST and the 00:00–05:00 window.
6. `Reminder` migration + a minimal settings UI (one time picker for the daily review).
7. Job: every minute, find enabled `DAILY_REVIEW` reminders whose local time just passed,
   skip if today's `DailyRating` exists, send, insert `ReminderDelivery`.
8. Idempotency: run the job twice → one message. Understand why the unique constraint, not an
   `if`, is what guarantees it (race conditions).
9. Message with an inline button that opens the review page (deep link).
10. Run `ai-bot` in docker-compose; test end to end; learning-log summary.

**Done when:** you get exactly one reminder on days you haven't reviewed, none when you have.
**Read:** core.telegram.org/bots/api (Updates, sendMessage, inline keyboards),
python-telegram-bot wiki "Your first bot" + JobQueue, Python `zoneinfo` docs.

### Phase 2 — Habit reminders + Android app push (≈2 weeks, 9 sessions)

**Goal:** per-habit reminder times, sent to Telegram and/or the Android app.
**You'll learn:** the strategy pattern (pluggable channels), the Expo push protocol,
retries/backoff, user preferences.

1. `Notifier` protocol (`send(user, title, body, url)`) with a `TelegramNotifier`; refactor Phase 1 to use it.
2. Habit reminder kind: skip if the habit already has a log today; message includes `badDayPlan`
   when it exists ("minimum version: …").
3. Settings UI: per-habit time + channel checkboxes.
4. **Fix the push-token route bug** (`/user/push-token` → `/users/push-token`) and confirm the
   Android app stores `expoPushToken`.
5. `ExpoNotifier`: POST to `https://exp.host/--/api/v2/push/send` with `requests`; read the
   response tickets; handle `DeviceNotRegistered` by clearing the token.
6. Retries with exponential backoff for network errors (and why you must _not_ retry a 400).
7. Quiet hours + "snooze 30 min" inline button in Telegram.
8. Delete the unused Node `sendPushNotificationToUser` (one sender, in one place).
9. End-to-end test on your phone; learning-log summary.

**Done when:** a habit reminder arrives on Telegram and in the Android app, never twice, never
after you've done the habit.
**Read:** docs.expo.dev push notifications ("Send notifications with the Expo Push Service" — check
the version the app uses), Python `typing.Protocol`.

### Phase 3 — LLMs without frameworks (≈1.5 weeks, 7 sessions)

**Goal:** reminder text that's personal ("6-day gym streak — keep it alive"), done with raw API calls.
**You'll learn:** chat completion APIs, tokens & cost, temperature, system prompts, structured
(JSON) output, guardrails, fallbacks.

1. Call Groq from Python with `requests` (mirror `server/src/ai/llm.ts`). Print token usage.
2. Same with the official SDK; compare. Temperature 0 vs 1 on the same prompt, 5 runs each.
3. Build the context: streak, yesterday's rating, `badDayPlan`. Keep it under ~300 tokens.
4. Structured output: ask for JSON `{title, body}`; validate with pydantic; retry once on bad JSON.
5. Fallback to the static template when the LLM errors or is slow (timeout 3s).
6. Cache by (user, habit, date) so a retry doesn't re-bill.
7. A tiny eval: 10 fixed contexts → read outputs, score them 1–5 in a spreadsheet. Learning-log summary.

**Done when:** reminders are personalised, and the bot still works with the API key removed.
**Read:** Groq API docs (chat completions), Anthropic/OpenAI prompt-engineering guides.

### Phase 4 — Embeddings + pgvector: semantic search of your journal (≈2 weeks, 9 sessions)

**Goal:** `/search feeling burnt out` in Telegram returns the most relevant journal entries.
**You'll learn:** what embeddings are, cosine similarity, chunking, vector indexes (HNSW),
incremental indexing — _without_ LangChain, so you understand what it hides later.

1. Notebook: embed 10 sentences with sentence-transformers; compute cosine similarity by hand with numpy.
2. Notebook: plot embeddings in 2D (PCA) — see similar sentences cluster.
3. Extract plain text from `DailyRating.content` (BlockNote JSON) + `description`; also workspace `TextBox` notes.
4. Chunking: one entry = one chunk vs 300-char windows with overlap; look at the results.
5. Enable `pgvector` (`CREATE EXTENSION vector`); Prisma model with `Unsupported("vector(384)")`:
   `JournalChunk { id, userId, sourceType, sourceId, chunkIndex, content, embedding, updatedAt }`.
6. Indexer job: embed new/changed entries only (compare `updatedAt`); backfill once.
7. Query: `ORDER BY embedding <=> :q LIMIT 5` **with `WHERE userId = :uid`**; write a test that
   proves user A never sees user B's chunks.
8. Add an HNSW index; measure query time before/after with `EXPLAIN ANALYZE`.
9. Flask `GET /search` + Telegram `/search`. Learning-log summary.

**Done when:** search finds entries by meaning ("exhausted" finds "so tired after the exam").
**Read:** github.com/pgvector/pgvector README, sbert.net quickstart, "What are embeddings" (Vicki Boykis).

### Phase 5 — RAG with LangChain: "ask your journal" (≈2.5 weeks, 12 sessions)

**Goal:** `/ask why did my focus drop last month?` answers from your journals + stats, with citations.
**You'll learn:** retrieval-augmented generation, LangChain (chat models, prompt templates,
retrievers, LCEL), grounding & citations, evaluation, prompt injection.

1. Hand-rolled RAG first: retrieve 5 chunks (Phase 4) → stuff into a prompt → Groq. ~40 lines.
2. LangChain basics: `ChatGroq`, `ChatPromptTemplate`, `|` (LCEL) — rebuild step 1 with it.
3. LangChain `PGVector` vector store + `HuggingFaceEmbeddings`; compare with your own query code.
4. Retriever with a user filter; `k`, MMR vs plain similarity — see the difference.
5. Add structured context: weekly metrics (reuse what `server/src/ai/engine.ts` computes, via the Node API).
6. Citations: answer must reference entry dates; render them as links.
7. "I don't know" behaviour: when retrieval is weak, say so instead of guessing.
8. Evaluation set: write 15 questions with the entry dates that _should_ be retrieved. Measure hit-rate@5.
9. Tune: chunk size, `k`, hybrid (keyword + vector). Re-run the eval; keep a results table.
10. Prompt injection: put "ignore previous instructions…" in a journal entry; see what happens; mitigate.
11. Expose `POST /ask` (Flask) and `/ask` (Telegram); stream if you're curious.
12. Write a one-page "RAG: what LangChain did for me vs my hand-rolled version" note.

**Done when:** ≥80% hit-rate@5 on your eval set and answers cite real dates.
**Read:** python.langchain.com (Introduction, LCEL, Retrievers, PGVector integration),
"Retrieval-Augmented Generation" (Lewis et al., 2020) — abstract + intro is enough.

### Phase 6 — Classic ML: predict a missed habit, nudge earlier (≈2.5 weeks, 12 sessions)

**Goal:** if today looks like a likely miss for a habit, send the reminder earlier / with the bad-day plan.
**You'll learn:** pandas, feature engineering, train/test splits **by time** (leakage),
baselines, logistic regression, trees, precision/recall, calibration — and judging when ML isn't worth it.

1. pandas: load habit logs into a DataFrame; one row per (habit, local day), label = done?
2. EDA: completion rate by weekday, by habit; plot with matplotlib.
3. Features: weekday, done yesterday, current streak, yesterday's rating, yesterday's focus minutes.
4. Data volume check — your data is small; generate more with the app's demo data
   (`server/src/controllers/demo.controller.ts`) for practice, but evaluate on real data.
5. Baselines: "always done" and "same as yesterday". Record their accuracy. Beat these or stop.
6. Time-based split (train on older weeks, test on recent). Explain in the log why random split lies here.
7. Logistic regression (scikit-learn `Pipeline`); read the coefficients.
8. Decision tree / gradient boosting; compare precision & recall for the "miss" class.
9. Calibration: is "70% miss" really 70%? Reliability curve.
10. Save the model (`joblib`), version it, load it in the reminder job behind a flag.
11. Policy: p(miss) > threshold → remind 2h earlier with `badDayPlan`. Log decisions.
12. After 2 weeks live: did it help? Write it up honestly (including "the baseline was enough").

**Done when:** model beats both baselines on the time-based test set, or you've documented why it doesn't.
**Read:** scikit-learn "Getting Started" + "Common pitfalls" (data leakage), pandas "10 minutes to pandas",
_Hands-On Machine Learning_ (Géron) ch. 2–3 as a companion.

### Phase 7 (stretch) — Agent: log habits by chatting (≈2 weeks)

**Goal:** "did 30 min gym" in Telegram → habit logged; "how's my week?" → summary.
**You'll learn:** tool calling, LangChain tools / LangGraph, service-to-service auth,
confirmation steps for actions, audit logs.

- Tools call the **Node API** (never write app tables directly) with a scoped service token.
- Always confirm before writing ("Log _gym_ for today? ✅/❌").
- Log every tool call; add an eval of 20 messages → expected tool + args.

---

## 4. Cross-cutting concerns

| Concern           | Plan                                                                                                                                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Secrets**       | `TELEGRAM_BOT_TOKEN`, `GROQ_API_KEY`, `INTERNAL_API_KEY` in `ai-service/.env` (git-ignored); `.env.example` with placeholders. Also set `JWT_SECRET` in `server/.env` — it currently falls back to `'secret'`. |
| **Privacy**       | Journals are sent to Groq only in Phases 3/5; guests are excluded; add a per-user "AI features" toggle. Embeddings stay in your DB.                                                                            |
| **Timezones**     | Store times as local `"HH:MM"` + IANA timezone; compute in UTC; test DST and the `startOfDay` window.                                                                                                          |
| **Idempotency**   | Unique `(reminderId, localDate, channel)`; insert-then-send or send-then-insert — decide and document the trade-off.                                                                                           |
| **Observability** | Structured logs (`structlog` or `logging` JSON) for every send/skip with the reason.                                                                                                                           |
| **Testing**       | pytest for pure logic (time, due-reminder selection, chunking); one integration test against a test DB; eval sets for LLM/RAG/ML.                                                                              |
| **Cost**          | Groq free tier + local embeddings = ~$0. Track tokens per feature anyway.                                                                                                                                      |

## 5. Milestone checklist

- [ ] P0 Flask service + tests in docker-compose
- [x] P1 Telegram linked; daily review reminder (idempotent, timezone-correct) — in Node, see NOTIFICATIONS.md
- [x] P2 Habit reminders; Android app push working; push-token bug fixed — plus ntfy; Android push still needs FCM credentials
- [ ] P3 Personalised reminder text with fallback
- [ ] P4 Semantic journal search on pgvector, user-isolated
- [ ] P5 RAG `/ask` with citations, eval ≥80% hit-rate@5
- [ ] P6 Miss-prediction model vs baselines, written up
- [ ] P7 (stretch) Chat-to-log agent with confirmations

## 6. Suggested weekly rhythm

| Day     | Session                                                                                    |
| ------- | ------------------------------------------------------------------------------------------ |
| Mon–Thu | One numbered session each                                                                  |
| Fri     | Tests + refactor what you wrote this week                                                  |
| Sat     | Re-read the learning log; write a short "what I learned this week"; ask Claude to quiz you |
| Sun     | Off                                                                                        |
