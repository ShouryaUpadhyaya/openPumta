import 'dotenv/config';
import express from 'express';
import userRoute from './routes/user.route.js';
import habitRoute from './routes/habit.route.js';
import authRoute from './routes/auth.route.js';
import subjectRoute from './routes/subject.route.js';
import todoRoute from './routes/todo.route.js';
import statsRoute from './routes/stats.route.js';
import dailyRatingRoute from './routes/dailyRating.route.js';
import exportRoute from './routes/export.route.js';
import aiRoute from './routes/ai.route.js';
import spaceRoute from './routes/space.route.js';
import textboxRoute from './routes/textbox.route.js';
import kanbanRoute from './routes/kanban.route.js';
import demoRoute from './routes/demo.route.js';
import notificationRoute from './routes/notification.route.js';
import telegramRoute from './routes/telegram.route.js';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import passport from 'passport';
import { errorHandler } from './middlewares/error.middleware.js';
import { ApiResponse } from './utils/ApiResponse.js';
import { connectRedis } from './config/redis.js';
import { invalidateStatsOnWrite } from './middlewares/statsCache.middleware.js';
import { apiLimiter } from './middlewares/rateLimit.middleware.js';
import { startReminderScheduler } from './notifications/reminders.js';
import { startTelegramBot } from './notifications/telegramBot.js';

let app = express();

// Believe X-Forwarded-For only from our own nginx (loopback / Docker network); trusting everyone
// let a client send a fake address and dodge the rate limits
app.set('trust proxy', 'loopback, linklocal, uniquelocal');

app.use(express.json({ limit: '10mb' }));
app.use((req, _res, next) => {
  req.body ??= {}; // Express 5 leaves it undefined when there is no body
  next();
});
app.use(cookieParser());
app.use(
  cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:3000',
    credentials: true,
  }),
);

app.use(passport.initialize());
await connectRedis();

app.listen(process.env.PORT || 4000, () => {
  console.log(`Running on http://localhost:${process.env.PORT || 4000}`);
});

app.get('/', (req: express.Request, res: express.Response) =>
  res.json(new ApiResponse(200, null, 'OpenPumTa API')),
);
app.get('/health', async (req: express.Request, res: express.Response) =>
  res.json(new ApiResponse(200, { health: 'very nice!!' }, 'success')),
);
app.use('/api', apiLimiter);
app.use('/api/users', userRoute);
app.use('/api/subject', invalidateStatsOnWrite, subjectRoute);
app.use('/api/habits', invalidateStatsOnWrite, habitRoute);
app.use('/api/todo', invalidateStatsOnWrite, todoRoute);
app.use('/api/auth', authRoute);
app.use('/api/stats', statsRoute);
app.use('/api/daily-rating', dailyRatingRoute);
app.use('/api/export', exportRoute);
app.use('/api/ai', aiRoute);
app.use('/api/demo', invalidateStatsOnWrite, demoRoute);
app.use('/api/notifications', notificationRoute);
app.use('/api/telegram', telegramRoute);
// Workspace routes
app.use('/api/spaces', spaceRoute);
app.use('/api/spaces/:spaceId/textboxes', textboxRoute);
app.use('/api/spaces/:spaceId/cards', kanbanRoute);

app.use(errorHandler);

startReminderScheduler();
void startTelegramBot();
