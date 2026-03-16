const mongoose = require('mongoose');

const InterviewSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    role: {
        type: String,
        required: true
    },
    experience: {
        type: String,
        required: true
    },
    type: {
        type: String,
        required: true
    },
    focusAreas: {
        type: [String],
        default: []
    },
    jobDescription: {
        type: String,
        default: ''
    },
    companyName: {
        type: String,
        default: 'Unknown Company'
    },
    status: {
        type: String,
        enum: ['started', 'completed'],
        default: 'started'
    },
    chatHistory: {
        type: Array, // Could be more specific, array of { role, parts: [{ text }] }
        default: []
    },
    questions: {
        type: [String],
        default: []
    },
    feedback: {
        type: String,
        default: null
    },
    score: {
        type: Number,
        default: null
    }
}, { timestamps: true });

module.exports = mongoose.model('Interview', InterviewSchema);
