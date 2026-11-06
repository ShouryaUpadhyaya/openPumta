import { Router } from 'express';
import passport from '../config/passport.js';
import {
  getCards,
  createCard,
  updateCard,
  deleteCard,
  moveCard,
} from '../controllers/kanban.controller.js';

// Base route: /api/spaces/:spaceId/cards
const router = Router({ mergeParams: true });

router.use(passport.authenticate('jwt', { session: false }));

router.route('/').get(getCards).post(createCard);
router.route('/:id').patch(updateCard).delete(deleteCard);
router.route('/:id/move').patch(moveCard);

export default router;
