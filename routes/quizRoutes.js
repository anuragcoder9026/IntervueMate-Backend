const express = require('express');
const router = express.Router();

const {
    getQuizzes,
    getQuizById,
    submitQuiz,
    createQuiz,
    generateCustomQuiz,
    submitCustomQuiz,
    getMyAttempts,
    saveQuizProgress,
    startQuiz
} = require('../controllers/quizController');

const { protect } = require('../middleware/auth');

router.use(protect); // All quiz routes protected

router.route('/')
    .get(getQuizzes)
    .post(createQuiz);

router.route('/my-attempts')
    .get(getMyAttempts);

router.post('/:id/start', startQuiz);

router.route('/:id')
    .get(getQuizById);

router.route('/:id/submit')
    .post(submitQuiz);

router.post('/generate', generateCustomQuiz);
router.post('/submit-custom', submitCustomQuiz);
router.post('/save-progress', saveQuizProgress);

module.exports = router;
