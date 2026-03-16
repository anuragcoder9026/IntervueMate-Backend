const mongoose = require('mongoose');

const QuizAttemptSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    quiz: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Quiz',
        required: true
    },
    score: {
        type: Number,
        default: 0
    },
    totalQuestions: {
        type: Number,
        required: true
    },
    attemptedQuestions: {
        type: Number,
        default: 0
    },
    status: {
        type: String,
        enum: ['active', 'finished'],
        default: 'active'
    },
    answers: {
        // Map of question index to selected option id
        type: Map,
        of: String,
        default: {}
    },
    remainingDuration: {
        type: Number, // in seconds
        default: null
    },
    completedAt: {
        type: Date,
        default: Date.now
    }
});

module.exports = mongoose.model('QuizAttempt', QuizAttemptSchema);
