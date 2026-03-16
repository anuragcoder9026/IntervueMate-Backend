const mongoose = require('mongoose');

const groupDiscussionSchema = new mongoose.Schema({
    groupId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Group',
        required: true
    },
    name: {
        type: String,
        required: [true, 'Please add a discussion name'],
        trim: true,
        maxlength: [30, 'Name can not be more than 30 characters']
    },
    category: {
        type: String,
        enum: ['general', 'preparation', 'voice'],
        required: [true, 'Please select a category (general or preparation)']
    },
    type: {
        type: String,
        enum: ['chat', 'voice'],
        default: 'chat'
    },
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    }
}, {
    timestamps: true
});

module.exports = mongoose.model('GroupDiscussion', groupDiscussionSchema);
