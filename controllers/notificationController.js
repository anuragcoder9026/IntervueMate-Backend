const Notification = require('../models/Notification');

// @desc    Get all notifications for current user
// @route   GET /api/notifications
// @access  Private
exports.getNotifications = async (req, res) => {
    try {
        const { category } = req.query;
        let query = { recipient: req.user.id };

        if (category && category !== 'all') {
            if (category === 'events') {
                // Show items explicitly categorized as events OR anything related to an Event
                query.$or = [
                    { category: 'events' },
                    { relatedType: 'Event' }
                ];
            } else if (category === 'groups') {
                // Show items explicitly categorized as groups OR anything with a groupId
                query.$or = [
                    { category: 'groups' },
                    { groupId: { $ne: null } }
                ];
            } else {
                query.category = category;
            }
        }

        const notifications = await Notification.find(query)
            .populate('sender', 'name avatar userId')
            .sort({ createdAt: -1 })
            .limit(50);

        res.status(200).json({
            success: true,
            count: notifications.length,
            data: notifications
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Mark notification as read
// @route   PUT /api/notifications/:id/read
// @access  Private
exports.markAsRead = async (req, res) => {
    try {
        let notification = await Notification.findById(req.params.id);

        if (!notification) {
            return res.status(404).json({ success: false, error: 'Notification not found' });
        }

        if (notification.recipient.toString() !== req.user.id) {
            return res.status(401).json({ success: false, error: 'Not authorized' });
        }

        notification = await Notification.findByIdAndUpdate(req.params.id, { isRead: true }, {
            new: true,
            runValidators: true
        });

        res.status(200).json({ success: true, data: notification });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Mark all notifications as read
// @route   PUT /api/notifications/read-all
// @access  Private
exports.markAllRead = async (req, res) => {
    try {
        await Notification.updateMany(
            { recipient: req.user.id, isRead: false },
            { isRead: true }
        );

        res.status(200).json({ success: true, message: 'All notifications marked as read' });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Delete a notification
// @route   DELETE /api/notifications/:id
// @access  Private
exports.deleteNotification = async (req, res) => {
    try {
        const notification = await Notification.findById(req.params.id);

        if (!notification) {
            return res.status(404).json({ success: false, error: 'Notification not found' });
        }

        if (notification.recipient.toString() !== req.user.id) {
            return res.status(401).json({ success: false, error: 'Not authorized' });
        }

        await notification.deleteOne();

        res.status(200).json({ success: true, data: {} });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// Helper function to create notifications (not an exported route)
exports.createNotification = async (data) => {
    try {
        if (global.debugLog) {
            global.debugLog(`🔔 Creating notification: recipient=${data.recipient}, type=${data.type}`);
        }

        const notification = await Notification.create(data);
        const populatedNotification = await Notification.findById(notification._id)
            .populate('sender', 'name avatar userId');
        
        // Emit socket event to the recipient
        const { getIO } = require('../utils/socketManager');
        try {
            const io = getIO();
            const recipientRoom = data.recipient.toString();
            if (global.debugLog) {
                global.debugLog(`🔌 Emitting notification to room: ${recipientRoom}`);
            }
            io.to(recipientRoom).emit('new_notification', populatedNotification);
        } catch (socketErr) {
            if (global.debugLog) global.debugLog(`❌ Socket notification error: ${socketErr.message}`);
        }
    } catch (err) {
        if (global.debugLog) global.debugLog(`❌ Error creating notification: ${err.message}`);
    }
};
