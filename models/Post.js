const mongoose = require('mongoose');

const postSchema = new mongoose.Schema({
    author: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true
    },
    groupId: {
        type: mongoose.Schema.ObjectId,
        ref: 'Group',
    },

    content: {
        type: String,
        required: [true, 'Please add some content']
    },
    tags: [String],
    images: [String],
    files: [{
        name: String,
        url: String,
        size: String
    }],
    links: [{
        title: String,
        url: String
    }],
    likes: [{
        type: mongoose.Schema.ObjectId,
        ref: 'User'
    }],
    comments: [{
        type: mongoose.Schema.ObjectId,
        ref: 'Comment'
    }],
    shareCount: {
        type: Number,
        default: 0
    },
    audience: {
        type: String,
        enum: ['Anyone', 'publicGroup', 'privateGroup'],
        default: 'Anyone'
    },
}, {
    timestamps: true
});

// Cascade delete comments when a post is deleted
postSchema.pre('deleteOne', { document: true, query: false }, async function (next) {
    console.log(`Cleaning up comments for post: ${this._id}`);
    await mongoose.model('Comment').deleteMany({ post: this._id });
    next();
});

module.exports = mongoose.model('Post', postSchema);
