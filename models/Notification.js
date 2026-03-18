const mongoose = require('mongoose');

const NotificationSchema = new mongoose.Schema({
    recipient: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },
    sender: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    category: {
        type: String,
        enum: ['social', 'groups', 'events'],
        required: true,
        index: true
    },
    type: {
        type: String,
        enum: [
            'follow', 
            'like_post', 
            'comment_post', 
            'new_post_following',
            'group_post', 
            'group_like', 
            'group_comment', 
            'group_resource',
            'event_created_following',
            'event_created_group',
            'event_request',
            'event_approved',
            'event_live'
        ],
        required: true
    },
    relatedId: {
        type: mongoose.Schema.Types.ObjectId,
        required: false // Can be Post ID, Event ID, Group ID, etc.
    },
    relatedType: {
        type: String,
        enum: ['Post', 'Event', 'Group', 'Resource', 'User'],
        required: false
    },
    groupId: {
        type: String,
        required: false // For group-specific notifications
    },
    message: {
        type: String,
        required: true
    },
    isRead: {
        type: Boolean,
        default: false,
        index: true
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// Index for getting latest notifications efficiently
NotificationSchema.index({ recipient: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', NotificationSchema);
