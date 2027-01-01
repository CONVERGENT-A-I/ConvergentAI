// /api/la/* — mounted behind requireStaff in index.ts (auth routes are mounted separately, before it).
import { Router } from 'express';
import contacts from './contacts.js';
import presence from './presence.js';
import notifications from './notifications.js';
import transfers from './transfers.js';
import events from './events.js';

const router = Router();
router.use('/contacts', contacts);
router.use('/presence', presence);
router.use('/notifications', notifications);
router.use('/transfers', transfers);
router.use('/events', events);
export default router;
