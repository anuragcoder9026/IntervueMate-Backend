const mongoose = require('mongoose');

const repostSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true
    },
    repostId: {
        type: mongoose.Schema.ObjectId,
        ref: 'Post',
        required: true
    },
    repostContent: {
        type: String,
        default: ''
    }
}, {
    timestamps: true
});

module.exports = mongoose.model('Repost', repostSchema);
