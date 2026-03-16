const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
    conversationId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Conversation',
        required: true
    },
    sender: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    receiver: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    // Message type: text, image, audio, mixed, call_event
    type: {
        type: String,
        default: 'text',
        enum: ['text', 'media', 'call_event']
    },
    text: {
        type: String,
        trim: true,
        default: ''
    },
    // Array of media attachments
    media: [{
        url: { type: String, required: true },
        type: { type: String, required: true }, // 'image', 'file', 'audio'
        name: { type: String }
    }],
    status: {
        type: String,
        enum: ['sent', 'reached', 'read'],
        default: 'sent'
    },
    // For call events
    callEventType: {
        type: String,
        enum: ['missed', 'rejected', 'answered', 'ended']
    },
    callMode: {
        type: String,
        enum: ['voice', 'video'],
        default: 'voice'
    },
    callDuration: {
        type: Number // duration in seconds
    }
}, {
    timestamps: true
});

// Compound index for fetching conversation messages in order
messageSchema.index({ conversationId: 1, createdAt: -1 });

module.exports = mongoose.model('Message', messageSchema);
