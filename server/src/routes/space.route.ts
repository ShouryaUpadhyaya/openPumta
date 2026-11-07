import express from 'express';
import passport from '../config/passport.js';
import {
  getSpaces,
  createSpace,
  updateSpace,
  deleteSpace,
  reorderSpaces,
  getPages,
  saveSpaceTemplate,
  updateColumns,
} from '../controllers/space.controller.js';

const router = express.Router();
router.use(passport.authenticate('jwt', { session: false }));

router.route('/').get(getSpaces).post(createSpace);
router.route('/reorder').patch(reorderSpaces);
router.route('/:id').patch(updateSpace).delete(deleteSpace);
router.route('/:id/pages').get(getPages);
router.route('/:id/template').put(saveSpaceTemplate);
router.route('/:id/columns').put(updateColumns);

export default router;
