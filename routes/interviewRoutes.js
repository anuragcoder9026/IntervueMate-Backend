const express = require('express');
const router = express.Router();
const { startInterview, nextQuestion, finishInterview, generateJobDescription, getFeedbackById, getInterviewHistory } = require('../controllers/interviewController');
const { protect } = require('../middleware/auth');

// All routes are protected
router.use(protect);

router.post('/start', startInterview);
router.post('/next', nextQuestion);
router.post('/finish', finishInterview);
router.post('/generate-desc', generateJobDescription);
router.get('/feedback/:id', getFeedbackById);
router.get('/history', getInterviewHistory);

module.exports = router;
