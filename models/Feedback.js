const mongoose = require('mongoose');

const feedbackSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true
    },
    interview: {
        type: mongoose.Schema.ObjectId,
        ref: 'Interview',
        required: true
    },
    overallScore: {
        type: Number,
        default: 0
    },
    questionsAnswered: {
        type: Number,
        default: 0
    },
    totalQuestions: {
        type: Number,
        default: 5
    },
    performanceSummary: {
        type: String,
        default: ''
    },
    strengths: [{
        type: String
    }],
    improvements: [{
        type: String
    }],
    detailedAnalysis: [{
        question: String,
        response: String,
        score: {
            type: Number,
            default: 0
        },
        feedback: String
    }]
}, {
    timestamps: true
});

module.exports = mongoose.model('Feedback', feedbackSchema);
