const Quiz = require('../models/Quiz');
const QuizAttempt = require('../models/QuizAttempt');
const RecommendQuiz = require('../models/RecommendQuiz');
const User = require('../models/User');
const Groq = require('groq-sdk');
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY || '' });
const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';

// Helper to track quiz attempt in user model (once per day per attempt)
const trackQuizAttemptDay = async (userId, attemptId) => {
    try {
        const user = await User.findById(userId);
        if (!user) return;

        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);

        const endOfDay = new Date();
        endOfDay.setHours(23, 59, 59, 999);

        const alreadyTrackedToday = user.quizzes.some(q => 
            q.quizAttempt.toString() === attemptId.toString() &&
            q.date >= startOfDay &&
            q.date <= endOfDay
        );

        if (!alreadyTrackedToday) {
            user.quizzes.push({
                quizAttempt: attemptId,
                date: new Date()
            });
            await user.save();
        }
    } catch (err) {
        console.error('Error tracking quiz attempt in user:', err);
    }
};

// @desc    Get all available quizzes
// @route   GET /api/quizzes
// @access  Private
exports.getQuizzes = async (req, res) => {
    try {
        // Find all quizzes, don't return the correctId in the overview
        const quizzes = await Quiz.find().select('-questions.correctId').sort({ createdAt: -1 });

        // Find recommended quizzes
        const recommendedDocs = await RecommendQuiz.find().sort({ order: 1 }).populate({
            path: 'quiz',
            select: '-questions.correctId'
        });

        const recommendedQuizzes = recommendedDocs.map(doc => doc.quiz).filter(q => q != null);

        // Find all active sessions
        const activeSessions = await QuizAttempt.find({
            user: req.user.id,
            status: 'active'
        }).populate('quiz', 'title topic difficulty icon iconBg duration questions').sort({ updatedAt: -1 });

        res.status(200).json({
            success: true,
            count: quizzes.length,
            data: {
                quizzes,
                recommended: recommendedQuizzes,
                activeSessions
            }
        });
    } catch (err) {
        console.error('Error fetching quizzes:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get single quiz by ID
// @route   GET /api/quizzes/:id
// @access  Private
exports.getQuizById = async (req, res) => {
    try {
        const quiz = await Quiz.findById(req.params.id).select('-questions.correctId');

        if (!quiz) {
            return res.status(404).json({ success: false, error: 'Quiz not found' });
        }

        res.status(200).json({
            success: true,
            data: quiz
        });
    } catch (err) {
        console.error('Error fetching quiz by ID:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Submit a quiz and get score
// @route   POST /api/quizzes/:id/submit
// @access  Private
exports.submitQuiz = async (req, res) => {
    try {
        const quiz = await Quiz.findById(req.params.id);

        if (!quiz) {
            return res.status(404).json({ success: false, error: 'Quiz not found' });
        }

        const userAnswers = req.body.answers || {}; // format: { '0': 'A', '1': 'C' }
        let score = 0;
        const results = [];

        quiz.questions.forEach((q, index) => {
            const isCorrect = userAnswers[index] === q.correctId;
            if (isCorrect) score++;

            results.push({
                questionIndex: index,
                userAnswer: userAnswers[index] || null,
                correctAnswer: q.correctId,
                isCorrect
            });
        });

        // Check for existing active attempt
        let attempt = await QuizAttempt.findOne({
            user: req.user.id,
            quiz: quiz._id,
            status: 'active'
        });

        if (attempt) {
            attempt.score = score;
            attempt.answers = userAnswers;
            attempt.attemptedQuestions = quiz.questions.length;
            attempt.status = 'finished';
            attempt.completedAt = Date.now();
            await attempt.save();
        } else {
            attempt = await QuizAttempt.create({
                user: req.user.id,
                quiz: quiz._id,
                score,
                totalQuestions: quiz.questions.length,
                attemptedQuestions: quiz.questions.length,
                answers: userAnswers,
                status: 'finished'
            });
        }

        // Track activity in user model
        await trackQuizAttemptDay(req.user.id, attempt._id);

        // Increment total attempts on the quiz if it's the first time finishing
        quiz.attempts += 1;
        await quiz.save();

        res.status(200).json({
            success: true,
            data: {
                attemptId: attempt._id,
                score,
                total: quiz.questions.length,
                results
            }
        });
    } catch (err) {
        console.error('Error submitting quiz:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Save quiz progress (active session)
// @route   POST /api/quizzes/save-progress
// @access  Private
exports.saveQuizProgress = async (req, res) => {
    try {
        const { quizId, answers, remainingDuration } = req.body;
        const quiz = await Quiz.findById(quizId);

        if (!quiz) {
            return res.status(404).json({ success: false, error: 'Quiz not found' });
        }

        const attemptedQuestions = Object.keys(answers || {}).length;

        let attempt = await QuizAttempt.findOne({
            user: req.user.id,
            quiz: quizId,
            status: 'active'
        });

        const userAnswers = answers || {};
        let score = 0;
        quiz.questions.forEach((q, index) => {
            if (userAnswers[index] === q.correctId) {
                score++;
            }
        });

        if (attempt) {
            attempt.answers = answers;
            attempt.score = score;
            attempt.attemptedQuestions = attemptedQuestions;
            if (remainingDuration !== undefined) {
                attempt.remainingDuration = remainingDuration;
            }
            attempt.completedAt = Date.now(); // Update timestamp to keep it "recent"
            await attempt.save();
            await attempt.populate('quiz', 'title topic difficulty icon iconBg duration questions');
        } else {
            attempt = await QuizAttempt.create({
                user: req.user.id,
                quiz: quizId,
                score,
                totalQuestions: quiz.questions.length,
                attemptedQuestions,
                answers,
                remainingDuration,
                status: 'active'
            });
            await attempt.populate('quiz', 'title topic difficulty icon iconBg duration questions');
        }

        // Track activity in user model
        await trackQuizAttemptDay(req.user.id, attempt._id);

        res.status(200).json({
            success: true,
            data: attempt
        });
    } catch (err) {
        console.error('Error saving quiz progress:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get user's quiz attempts
// @route   GET /api/quizzes/my-attempts
// @access  Private
exports.getMyAttempts = async (req, res) => {
    try {
        const attempts = await QuizAttempt.find({ user: req.user.id })
            .populate('quiz', 'title topic difficulty icon iconBg')
            .sort({ completedAt: -1 });

        res.status(200).json({
            success: true,
            count: attempts.length,
            data: attempts
        });
    } catch (err) {
        console.error('Error fetching user attempts:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Create a new quiz (admin/seed)
// @route   POST /api/quizzes
// @access  Private
exports.createQuiz = async (req, res) => {
    try {
        req.body.creator = req.user.id;
        const quiz = await Quiz.create(req.body);

        res.status(201).json({
            success: true,
            data: quiz
        });
    } catch (err) {
        console.error('Error creating quiz:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Generate a custom quiz using AI
// @route   POST /api/quizzes/generate
// @access  Private
exports.generateCustomQuiz = async (req, res) => {
    try {
        const { topic, difficulty, questionsCount } = req.body;

        // Check for recent identical quiz to prevent duplicates from race conditions
        const recentQuiz = await Quiz.findOne({
            creator: req.user.id,
            topic,
            difficulty,
            createdAt: { $gt: new Date(Date.now() - 60000) } // Created in last 60 seconds
        });

        if (recentQuiz) {
            // Check if an attempt exists for it
            const existingAttempt = await QuizAttempt.findOne({
                user: req.user.id,
                quiz: recentQuiz._id,
                status: 'active'
            }).populate('quiz', 'title topic difficulty icon iconBg duration questions');

            if (existingAttempt) {
                return res.status(200).json({
                    success: true,
                    data: {
                        quiz: recentQuiz,
                        activeSession: existingAttempt
                    }
                });
            }
        }

        if (!process.env.GROQ_API_KEY) {
            return res.status(500).json({ success: false, error: 'GROQ_API_KEY is missing' });
        }

        const prompt = `You are an expert technical interviewer. Generate a JSON quiz about "${topic}".
Difficulty: ${difficulty}. Number of questions: ${questionsCount}. 
Each question MUST have exactly 4 options (A, B, C, D).
The JSON must strictly follow this format, do not include markdown blocks or any other text outside the JSON:
{
  "title": "...",
  "description": "...",
  "topic": "${topic}",
  "difficulty": "${difficulty}",
  "duration": ${parseInt(questionsCount) * 2},
  "icon": "Brain",
  "questions": [
    {
      "question": "...",
      "options": [
        {"id": "A", "text": "..."},
        {"id": "B", "text": "..."},
        {"id": "C", "text": "..."},
        {"id": "D", "text": "..."}
      ],
      "correctId": "A"
    }
  ]
}`;

        const completion = await groq.chat.completions.create({
            model: GROQ_MODEL,
            messages: [{ role: 'user', content: prompt }],
            response_format: { type: 'json_object' }
        });

        const content = completion.choices[0].message.content;

        // Clean markdown blocks if present
        const jsonString = content.replace(/```json/g, '').replace(/```/g, '').trim();
        const generatedData = JSON.parse(jsonString);

        // Fallback: Ensure each question has exactly 4 options
        if (generatedData.questions && Array.isArray(generatedData.questions)) {
            generatedData.questions = generatedData.questions.map(q => {
                if (q.options.length < 4) {
                    const optionIds = ['A', 'B', 'C', 'D'];
                    const existingIds = q.options.map(o => o.id);
                    const missingIds = optionIds.filter(id => !existingIds.includes(id));

                    // Only take what we need to reach 4
                    const neededCount = 4 - q.options.length;
                    for (let i = 0; i < neededCount; i++) {
                        q.options.push({
                            id: missingIds[i] || optionIds[q.options.length],
                            text: "None of the above"
                        });
                    }
                }
                return q;
            });
        }

        // Save the quiz to DB
        generatedData.creator = req.user.id;
        const quiz = await Quiz.create(generatedData);

        // Create initial active attempt
        const attempt = await QuizAttempt.create({
            user: req.user.id,
            quiz: quiz._id,
            totalQuestions: quiz.questions.length,
            attemptedQuestions: 0,
            status: 'active'
        });
        await attempt.populate('quiz', 'title topic difficulty icon iconBg duration questions');

        // Track activity in user model
        await trackQuizAttemptDay(req.user.id, attempt._id);

        res.status(200).json({
            success: true,
            data: {
                quiz: quiz,
                activeSession: attempt
            }
        });
    } catch (err) {
        console.error('Error generating custom quiz:', err);
        res.status(500).json({ success: false, error: 'Failed to generate quiz' });
    }
};

// @desc    Submit a custom quiz and save
// @route   POST /api/quizzes/submit-custom
// @access  Private
exports.submitCustomQuiz = async (req, res) => {
    try {
        const { quizId, answers } = req.body;
        const quiz = await Quiz.findById(quizId);

        if (!quiz) {
            return res.status(404).json({ success: false, error: 'Quiz not found' });
        }

        const userAnswers = answers || {};
        let score = 0;
        const results = [];

        quiz.questions.forEach((q, index) => {
            const isCorrect = userAnswers[index] === q.correctId;
            if (isCorrect) score++;

            results.push({
                questionIndex: index,
                userAnswer: userAnswers[index] || null,
                correctAnswer: q.correctId,
                isCorrect
            });
        });

        // Find existing active attempt
        let attempt = await QuizAttempt.findOne({
            user: req.user.id,
            quiz: quiz._id,
            status: 'active'
        });

        if (attempt) {
            attempt.score = score;
            attempt.answers = userAnswers;
            attempt.attemptedQuestions = quiz.questions.length;
            attempt.status = 'finished';
            attempt.completedAt = Date.now();
            await attempt.save();
        } else {
            attempt = await QuizAttempt.create({
                user: req.user.id,
                quiz: quiz._id,
                score,
                totalQuestions: quiz.questions.length,
                attemptedQuestions: quiz.questions.length,
                answers: userAnswers,
                status: 'finished'
            });
        }

        // Track activity in user model
        await trackQuizAttemptDay(req.user.id, attempt._id);

        res.status(200).json({
            success: true,
            data: {
                attemptId: attempt._id,
                score,
                total: quiz.questions.length,
                results
            }
        });

    } catch (err) {
        console.error('Error submitting custom quiz:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};
// @desc    Start a quiz (create active attempt)
// @route   POST /api/quizzes/:id/start
// @access  Private
exports.startQuiz = async (req, res) => {
    try {
        const quiz = await Quiz.findById(req.params.id);

        if (!quiz) {
            return res.status(404).json({ success: false, error: 'Quiz not found' });
        }

        // Use findOneAndUpdate with upsert to atomically ensure only ONE active attempt exists
        const attempt = await QuizAttempt.findOneAndUpdate(
            {
                user: req.user.id,
                quiz: quiz._id,
                status: 'active'
            },
            {
                $setOnInsert: {
                    user: req.user.id,
                    quiz: quiz._id,
                    totalQuestions: quiz.questions.length,
                    attemptedQuestions: 0,
                    status: 'active',
                    answers: {},
                    score: 0
                }
            },
            {
                upsert: true,
                new: true,
                setDefaultsOnInsert: true
            }
        ).populate('quiz', 'title topic difficulty icon iconBg duration questions');

        // Track activity in user model
        await trackQuizAttemptDay(req.user.id, attempt._id);

        res.status(200).json({
            success: true,
            data: attempt
        });
    } catch (err) {
        console.error('Error starting quiz:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};
