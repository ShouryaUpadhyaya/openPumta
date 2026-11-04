import express from 'express';
import { handleTelegramUpdate, isValidWebhookSecret } from '../notifications/telegramBot.js';

const router = express.Router();

// Telegram calls this when the bot runs in webhook mode (TELEGRAM_WEBHOOK_SECRET set)
router.post('/webhook', async (req, res) => {
  if (!isValidWebhookSecret(req.get('X-Telegram-Bot-Api-Secret-Token'))) {
    return res.sendStatus(401);
  }
  try {
    await handleTelegramUpdate(req.body);
  } catch (err) {
    console.error('[telegram] update failed:', err);
  }
  // Always 200: a non-2xx makes Telegram redeliver the same update again and again
  res.sendStatus(200);
});

export default router;
