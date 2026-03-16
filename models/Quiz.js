const mongoose = require('mongoose');

const OptionSchema = new mongoose.Schema({
    id: {
        type: String,
        required: true
    },
    text: {
        type: String,
        required: true
    }
}, { _id: false });

const QuestionSchema = new mongoose.Schema({
    question: {
        type: String,
        required: true
    },
    options: [OptionSchema],
    correctId: {
        type: String,
        required: true
    }
});

const QuizSchema = new mongoose.Schema({
    title: {
        type: String,
        required: [true, 'Please add a quiz title'],
        trim: true
    },
    description: {
        type: String,
        required: [true, 'Please add a description']
    },
    topic: {
        type: String,
        required: true,
        default: 'All Topics'
    },
    difficulty: {
        type: String,
        enum: ['EASY', 'MEDIUM', 'HARD'],
        default: 'MEDIUM'
    },
    duration: {
        type: Number, // in minutes
        default: 30
    },
    questions: [QuestionSchema],
    attempts: {
        type: Number,
        default: 0
    },
    icon: {
        type: String, // lucide icon name reference
        default: 'Brain'
    },
    iconBg: {
        type: String,
        default: 'bg-indigo-500/20 text-indigo-400'
    },
    creator: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

module.exports = mongoose.model('Quiz', QuizSchema);
