const mongoose = require('mongoose');

const RecommendQuizSchema = new mongoose.Schema({
    quiz: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Quiz',
        required: true,
        unique: true
    },
    order: {
        type: Number,
        default: 0
    },
    addedAt: {
        type: Date,
        default: Date.now
    }
});

module.exports = mongoose.model('RecommendQuiz', RecommendQuizSchema);
