const express = require('express');
const {
    createEvent,
    getEvents,
    approveEvent,
    toggleAttendance,
    getGroupPendingEvents,
    deleteEvent,
    rejectEvent,
    startEvent,
    endEvent,
    getEvent
} = require('../controllers/eventController');
const { protect } = require('../middleware/auth');

const router = express.Router();

router.route('/')
    .get(protect, getEvents)
    .post(protect, createEvent);

router.route('/:id')
    .get(protect, getEvent)
    .delete(protect, deleteEvent);

router.put('/:id/approve', protect, approveEvent);
router.put('/:id/reject', protect, rejectEvent);
router.put('/:id/attend', protect, toggleAttendance);
router.put('/:id/start', protect, startEvent);
router.put('/:id/end', protect, endEvent);
router.get('/group/:groupId/pending', protect, getGroupPendingEvents);

module.exports = router;
