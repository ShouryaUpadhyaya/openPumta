import express from 'express';
import passport from '../config/passport.js';
import {
  getSettings,
  updateSettings,
  linkTelegram,
  unlinkTelegram,
  enableNtfy,
  disableNtfy,
  getUpcoming,
  unregisterPush,
  sendTest,
  performAction,
} from '../controllers/notification.controller.js';

const router = express.Router();

// Called by notification buttons, which carry a signed token instead of a login cookie
router.post('/action/:token', performAction);

router.use(passport.authenticate('jwt', { session: false }));

router.get('/settings', getSettings);
router.patch('/settings', updateSettings);
router.post('/telegram/link', linkTelegram);
router.delete('/telegram', unlinkTelegram);
router.post('/ntfy', enableNtfy);
router.delete('/ntfy', disableNtfy);
router.get('/upcoming', getUpcoming);
router.delete('/push', unregisterPush);
router.post('/test', sendTest);

export default router;
