const mongoose = require('mongoose');

const EventSchema = new mongoose.Schema({
    title: {
        type: String,
        required: [true, 'Please add an event title'],
        trim: true,
        maxlength: [100, 'Title cannot be more than 100 characters']
    },
    desc: {
        type: String,
        required: [true, 'Please add a description'],
        maxlength: [500, 'Description cannot be more than 500 characters']
    },
    date: {
        type: Date,
        required: [true, 'Please add a date']
    },
    time: {
        type: String,
        required: [true, 'Please add a time']
    },
    type: {
        type: String,
        required: [true, 'Please select a session type'],
        enum: [
            'General Tech Talk',
            'Interview Training',
            'Job Opportunity',
            'Current News',
            'Group Study',
        ]
    },
    theme: {
        type: String,
        default: 'blue'
    },
    creator: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true
    },
    visibility: {
        type: String,
        enum: ['Anyone', 'Group'],
        default: 'Anyone'
    },
    groupId: {
        type: mongoose.Schema.ObjectId,
        ref: 'Group',
        default: null
    },
    status: {
        type: String,
        enum: ['pending', 'scheduled', 'live', 'completed', 'cancelled', 'rejected'],
        default: 'scheduled'
    },
    attendees: [
        {
            type: mongoose.Schema.ObjectId,
            ref: 'User'
        }
    ],
    whiteboardMaximized: {
        type: Boolean,
        default: false
    },
    screenSharingUser: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        default: null
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});



module.exports = mongoose.model('Event', EventSchema);
