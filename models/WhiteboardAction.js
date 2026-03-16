const mongoose = require('mongoose');

const WhiteboardActionSchema = new mongoose.Schema({
    eventId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Event',
        required: true,
        index: true
    },
    type: {
        type: String,
        enum: ['pen', 'line', 'rect', 'circle', 'text', 'erase', 'arrow'],
        required: true
    },
    data: {
        // For lines: x0, y0, x1, y1
        // For rect/circle: x, y, width, height / radius
        // For text: x, y, content
        type: Object,
        required: true
    },
    color: {
        type: String,
        default: '#3b82f6'
    },
    width: {
        type: Number,
        default: 3
    },
    filled: {
        type: Boolean,
        default: false
    },
    createdAt: {
        type: Date,
        default: Date.now,
        index: true
    }
});

module.exports = mongoose.model('WhiteboardAction', WhiteboardActionSchema);
