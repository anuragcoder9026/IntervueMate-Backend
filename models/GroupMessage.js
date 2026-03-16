const mongoose = require('mongoose');

const groupMessageSchema = new mongoose.Schema({
    discussionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'GroupDiscussion',
        required: true
    },
    sender: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    groupId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Group',
        required: true
    },
    text: {
        type: String,
        trim: true,
        default: ''
    },
    type: {
        type: String,
        enum: ['text', 'media', 'code'],
        default: 'text'
    },
    media: [{
        url: { type: String, required: true },
        type: { type: String, required: true }, // 'image', 'file', 'audio'
        name: { type: String }
    }],
    deletedFor: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    }],
    isDeletedEveryone: {
        type: Boolean,
        default: false
    },
    isPinned: {
        type: Boolean,
        default: false
    }
}, {
    timestamps: true
});

// Compound index for querying a discussion's messages rapidly
groupMessageSchema.index({ discussionId: 1, createdAt: -1 });

module.exports = mongoose.model('GroupMessage', groupMessageSchema);
