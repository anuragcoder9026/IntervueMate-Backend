const mongoose = require('mongoose');

const GroupSchema = new mongoose.Schema({
    name: {
        type: String,
        required: [true, 'Please add a group name'],
        unique: true,
        trim: true,
        maxlength: [50, 'Name can not be more than 50 characters']
    },
    groupId: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        minlength: 6,
        maxlength: 6
    },
    category: {
        type: String,
        required: [true, 'Please add a category']
    },
    website: {
        type: String,
        match: [
            /^(https?:\/\/)?([\da-z\.-]+)\.([a-z\.]{2,6})([\/\w \.-]*)*\/?$/,
            'Please use a valid URL with HTTP or HTTPS'
        ]
    },
    description: {
        type: String,
        required: [true, 'Please add a description'],
        maxlength: [500, 'Description can not be more than 500 characters']
    },
    tags: [String],
    rules: [
        {
            title: String,
            description: String
        }
    ],
    announcements: [
        {
            title: String,
            content: String,
            important: { type: Boolean, default: false },
            author: { type: mongoose.Schema.ObjectId, ref: 'User' },
            date: { type: Date, default: Date.now }
        }
    ],
    posts: [
        {
            type: mongoose.Schema.ObjectId,
            ref: 'Post'
        }
    ],
    privacy: {
        type: String,
        enum: ['public', 'private'],
        default: 'public'
    },
    logo: {
        type: String,
        default: null
    },
    coverImage: {
        type: String,
        default: null
    },
    creator: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true
    },
    admins: [
        {
            type: mongoose.Schema.ObjectId,
            ref: 'User'
        }
    ],
    members: [
        {
            user: { type: mongoose.Schema.ObjectId, ref: 'User' },
            joinedAt: { type: Date, default: Date.now }
        }
    ],
    joinRequests: [
        {
            user: { type: mongoose.Schema.ObjectId, ref: 'User' },
            requestedAt: { type: Date, default: Date.now }
        }
    ],
    createdAt: {
        type: Date,
        default: Date.now
    },
    rootFolder: {
        type: mongoose.Schema.ObjectId,
        ref: 'Resource'
    },
    eventRequests: [
        {
            type: mongoose.Schema.ObjectId,
            ref: 'Event'
        }
    ]
});

module.exports = mongoose.model('Group', GroupSchema);
