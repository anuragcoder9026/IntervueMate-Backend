const mongoose = require('mongoose');

const ResourceSchema = new mongoose.Schema({
    name: {
        type: String,
        required: [true, 'Please add a resource name'],
        trim: true
    },
    type: {
        type: String,
        enum: ['folder', 'file'],
        required: true
    },
    children: [{
        type: mongoose.Schema.ObjectId,
        ref: 'Resource'
    }],
    parent: {
        type: mongoose.Schema.ObjectId,
        ref: 'Resource',
        default: null
    },
    group: {
        type: mongoose.Schema.ObjectId,
        ref: 'Group',
        required: true
    },
    creator: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true
    },
    visibility: {
        type: String,
        enum: ['public', 'private'],
        default: 'public'
    },
    // File specific fields
    fileUrl: String,
    fileType: String,
    size: String,
    title: String,
    description: String,
    tags: [String],
    embeddings: {
        type: [Number],
        index: false // This will be handled by Atlas Vector Search Index
    },
    ratings: [{
        type: mongoose.Schema.ObjectId,
        ref: 'User'
    }],
    rateCount: {
        type: Number,
        default: 0
    },
    createdAt: {
        type: Date,
        default: Date.now
    },
    isVerified: {
        type: Boolean,
        default: false
    }
});

// index for faster lookups
ResourceSchema.index({ group: 1 });

module.exports = mongoose.model('Resource', ResourceSchema);
