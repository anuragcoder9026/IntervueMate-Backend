const Event = require('../models/Event');
const Group = require('../models/Group');
const User = require('../models/User');
const { createNotification } = require('./notificationController');
const Notification = require('../models/Notification');

// Helper to resolve group from ID or Slug
const resolveGroup = async (id) => {
    if (!id) return null;
    try {
        const idStr = id.toString();
        if (idStr.match(/^[0-9a-fA-F]{24}$/)) {
            return await Group.findById(idStr);
        } else {
            const parts = idStr.split('-');
            const groupId = parts.length > 1 ? parts.pop() : idStr;
            return await Group.findOne({ groupId: groupId });
        }
    } catch (err) {
        if (global.debugLog) global.debugLog(`❌ resolveGroup error: ${err.message}`);
        return null;
    }
};


// @desc    Create an event
// @route   POST /api/events
// @access  Private
exports.createEvent = async (req, res) => {
    try {
        const { title, desc, date, time, type, theme, visibility, groupId } = req.body;
        let isPending = false;

        let resolvedGroupId = null;

        // If visibility is Group, verify the user is a member/admin of that group
        if (visibility === 'Group' && groupId) {
            if (global.debugLog) global.debugLog(`🔍 createEvent: Group visibility detected for groupId=${groupId}`);
            const group = await resolveGroup(groupId);
            if (!group) {
                if (global.debugLog) global.debugLog(`⚠️ createEvent: Group not found for ${groupId}`);
                return res.status(404).json({ success: false, error: 'Group not found' });
            }

            if (global.debugLog) global.debugLog(`🏢 createEvent: Resolved group ${group.name} (${group.groupId})`);
            resolvedGroupId = group._id;

            const isMember = group.members.some(m => m.user && m.user.toString() === req.user.id);
            const isAdmin = group.admins.some(a => a && a.toString() === req.user.id);

            if (!isMember && !isAdmin) {
                return res.status(403).json({ success: false, error: 'You must be a member of the group to create a group event' });
            }

            // If not admin, add to group's eventRequests
            if (!isAdmin) {
                isPending = true;
            }

            const event = await Event.create({
                title,
                desc,
                date: new Date(date),
                time,
                type,
                theme,
                visibility,
                groupId: resolvedGroupId,
                creator: req.user.id,
                status: isPending ? 'pending' : 'scheduled'
            });

            if (isPending) {
                group.eventRequests.push(event._id);
                await group.save();

                // Notify all members about the new event request/creation
                const recipients = new Set();
                
                // Add creator
                if (group.creator && group.creator.toString() !== req.user.id) recipients.add(group.creator.toString());
                
                // Add admins
                if (group.admins && group.admins.length > 0) {
                    group.admins.forEach(a => {
                        if (a && a.toString() !== req.user.id) recipients.add(a.toString());
                    });
                }
                
                // Add members
                if (group.members && group.members.length > 0) {
                    group.members.forEach(m => {
                        if (m && m.user && m.user.toString() !== req.user.id) {
                            recipients.add(m.user.toString());
                        }
                    });
                }

                if (recipients.size > 0) {
                    if (global.debugLog) global.debugLog(`📢 Notifying ${recipients.size} members about new group event creation`);
                    const notifications = Array.from(recipients).map(rid => ({
                        recipient: rid,
                        sender: req.user.id,
                        category: 'groups',
                        type: 'event_request',
                        relatedId: event._id,
                        relatedType: 'Event',
                        groupId: group.groupId,
                        message: `New session created in ${group.name} (Waiting for approval)`
                    }));

                    await Notification.insertMany(notifications).then(async (docs) => {
                        const { getIO } = require('../utils/socketManager');
                        let io;
                        try { io = getIO(); } catch (e) {}
                        if (io) {
                            for (const doc of docs) {
                                const populatedNotification = await Notification.findById(doc._id)
                                    .populate('sender', 'name avatar userId');
                                io.to(doc.recipient.toString()).emit('new_notification', populatedNotification);
                            }
                        }
                    });
                }
            }

            if (!isPending) {
                // Notify all group members
                const recipients = new Set();
                
                // Add creator
                if (group.creator && group.creator.toString() !== req.user.id) recipients.add(group.creator.toString());
                
                // Add admins
                if (group.admins && group.admins.length > 0) {
                    group.admins.forEach(a => {
                        if (a && a.toString() !== req.user.id) recipients.add(a.toString());
                    });
                }
                
                // Add members
                if (group.members && group.members.length > 0) {
                    group.members.forEach(m => {
                        if (m && m.user && m.user.toString() !== req.user.id) {
                            recipients.add(m.user.toString());
                        }
                    });
                }

                if (recipients.size > 0) {
                    if (global.debugLog) global.debugLog(`👥 Found ${recipients.size} unique recipients for group event`);
                    const notifications = Array.from(recipients).map(rid => ({
                        recipient: rid,
                        sender: req.user.id,
                        category: 'groups',
                        type: 'event_created_group',
                        relatedId: event._id,
                        relatedType: 'Event',
                        groupId: group.groupId,
                        message: `New event in ${group.name}: ${event.title}`
                    }));

                    if (global.debugLog) global.debugLog(`📢 Creating ${notifications.length} notifications`);
                    await Notification.insertMany(notifications).then(async (docs) => {
                        if (global.debugLog) global.debugLog(`✅ Saved ${docs.length} notifications to DB`);
                        const { getIO } = require('../utils/socketManager');
                        let io;
                        try { io = getIO(); } catch (e) {}
                        
                        if (io) {
                            for (const doc of docs) {
                                const populatedNotification = await Notification.findById(doc._id)
                                    .populate('sender', 'name avatar userId');
                                if (global.debugLog) global.debugLog(`🔌 Socket emitting to ${doc.recipient}`);
                                io.to(doc.recipient.toString()).emit('new_notification', populatedNotification);
                            }
                        }
                    }).catch(err => {
                        if (global.debugLog) global.debugLog(`❌ Notification creation failed: ${err.message}`);
                    });
                } else {
                    if (global.debugLog) global.debugLog(`⚠️ No recipients found for group event (other than sender)`);
                }
            }

            return res.status(201).json({
                success: true,
                data: event
            });
        }

        const event = await Event.create({
            title,
            desc,
            date: new Date(date),
            time,
            type,
            theme,
            visibility,
            groupId: null,
            creator: req.user.id,
            status: 'scheduled'
        });

        // Trigger notifications for followers if status is scheduled
        if (event.status === 'scheduled') {
            const author = await User.findById(req.user.id).populate('followers', '_id');
            const followerIds = author.followers.map(f => f._id);
            if (followerIds.length > 0) {
                const notifications = followerIds.map(fid => ({
                    recipient: fid,
                    sender: req.user.id,
                    category: 'events',
                    type: 'event_created_following',
                    relatedId: event._id,
                    relatedType: 'Event',
                    message: `${req.user.name} created a new event: ${event.title}`
                }));
                await Notification.insertMany(notifications);
            }
        }

        res.status(201).json({
            success: true,
            data: event
        });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message, details: err.errors });
    }
};

// @desc    Get all scheduled events
// @route   GET /api/events
// @access  Public
exports.getEvents = async (req, res) => {
    try {
        // Fetch scheduled events OR pending events created by the logged-in user
        let query;

        if (req.user) {
            // Find all groups where the user is an admin or member
            const userGroups = await Group.find({
                $or: [
                    { 'members.user': req.user.id },
                    { admins: req.user.id }
                ]
            }).select('_id');

            const userGroupIds = userGroups.map(g => g._id);

            query = {
                $or: [
                    // Public scheduled or live events
                    { status: { $in: ['scheduled', 'live'] }, visibility: 'Anyone' },
                    // Group scheduled or live events (only if member/admin)
                    { status: { $in: ['scheduled', 'live'] }, visibility: 'Group', groupId: { $in: userGroupIds } },
                    // My own requests (pending/rejected)
                    { creator: req.user.id, status: { $in: ['pending', 'rejected', 'scheduled', 'live'] } }
                ]
            };
        } else {
            // Public events for guests
            query = { status: { $in: ['scheduled', 'live'] }, visibility: 'Anyone' };
        }

        const events = await Event.find(query)
            .populate('creator', 'name avatar userId headline')
            .populate('groupId', 'name logo groupId')
            .sort({ date: 1, time: 1 });


        res.status(200).json({
            success: true,
            count: events.length,
            data: events
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Approve a group event
// @route   PUT /api/events/:id/approve
// @access  Private (Group Admin only)
exports.approveEvent = async (req, res) => {
    try {
        const event = await Event.findById(req.params.id);
        if (!event) {
            return res.status(404).json({ success: false, error: 'Event not found' });
        }

        if (event.visibility !== 'Group' || !event.groupId) {
            return res.status(400).json({ success: false, error: 'This is not a group event' });
        }

        const group = await Group.findById(event.groupId);
        if (!group) {
            return res.status(404).json({ success: false, error: 'Associated group not found' });
        }

        const isAdmin = group.admins.some(a => a && a.toString() === req.user.id);
        if (!isAdmin) {
            return res.status(403).json({ success: false, error: 'Only group admins can approve events' });
        }

        event.status = 'scheduled';
        await event.save();

        // Remove from group's eventRequests
        group.eventRequests = group.eventRequests.filter(reqId => reqId.toString() !== event._id.toString());
        await group.save();

        // Notify all group members
        const recipients = new Set();
        
        // Add creator
        if (group.creator && group.creator.toString() !== req.user.id) recipients.add(group.creator.toString());
        
        // Add admins
        if (group.admins && group.admins.length > 0) {
            group.admins.forEach(a => {
                if (a && a.toString() !== req.user.id) recipients.add(a.toString());
            });
        }
        
        // Add members
        if (group.members && group.members.length > 0) {
            group.members.forEach(m => {
                if (m && m.user && m.user.toString() !== req.user.id) {
                    recipients.add(m.user.toString());
                }
            });
        }

        // Add event creator if they haven't been added (they might not be in admins/members set)
        if (event.creator && event.creator.toString() !== req.user.id) {
            recipients.add(event.creator.toString());
        }

        if (recipients.size > 0) {
            const notifications = Array.from(recipients).map(rid => ({
                recipient: rid,
                sender: req.user.id,
                category: 'groups',
                type: 'event_approved',
                relatedId: event._id,
                relatedType: 'Event',
                groupId: group.groupId,
                message: rid === event.creator.toString()
                    ? `Your event "${event.title}" was approved in ${group.name}`
                    : `New event in ${group.name}: ${event.title}`
            }));

            if (global.debugLog) global.debugLog(`📢 Creating ${notifications.length} group event approval notifications`);
            await Notification.insertMany(notifications).then(async (docs) => {
                if (global.debugLog) global.debugLog(`✅ Saved ${docs.length} notifications to DB`);
                const { getIO } = require('../utils/socketManager');
                let io;
                try { io = getIO(); } catch (e) {}
                
                if (io) {
                    for (const doc of docs) {
                        const populatedNotification = await Notification.findById(doc._id)
                            .populate('sender', 'name avatar userId');
                        if (global.debugLog) global.debugLog(`🔌 Socket emitting to ${doc.recipient}`);
                        io.to(doc.recipient.toString()).emit('new_notification', populatedNotification);
                    }
                }
            });
        }


        res.status(200).json({
            success: true,
            data: event
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Reject a group event
// @route   PUT /api/events/:id/reject
// @access  Private (Group Admin only)
exports.rejectEvent = async (req, res) => {
    try {
        const event = await Event.findById(req.params.id);
        if (!event) {
            return res.status(404).json({ success: false, error: 'Event not found' });
        }

        if (event.visibility !== 'Group' || !event.groupId) {
            return res.status(400).json({ success: false, error: 'This is not a group event' });
        }

        const group = await Group.findById(event.groupId);
        if (!group) {
            return res.status(404).json({ success: false, error: 'Associated group not found' });
        }

        const isAdmin = group.admins.some(a => a && a.toString() === req.user.id);
        if (!isAdmin) {
            return res.status(403).json({ success: false, error: 'Only group admins can reject events' });
        }

        event.status = 'rejected';
        await event.save();

        // Remove from group's eventRequests
        group.eventRequests = group.eventRequests.filter(reqId => reqId.toString() !== event._id.toString());
        await group.save();

        res.status(200).json({
            success: true,
            data: event
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};


// @desc    Join/Unjoin an event
// @route   PUT /api/events/:id/attend
// @access  Private
exports.toggleAttendance = async (req, res) => {
    try {
        const event = await Event.findById(req.params.id);
        if (!event) {
            return res.status(404).json({ success: false, error: 'Event not found' });
        }

        if (event.status !== 'scheduled') {
            return res.status(400).json({ success: false, error: 'Can only join scheduled events' });
        }

        const userIdStr = req.user.id.toString();
        const isAttending = event.attendees.some(a => a.toString() === userIdStr);

        if (isAttending) {
            event.attendees = event.attendees.filter(a => a.toString() !== userIdStr);
        } else {
            event.attendees.push(userIdStr);
        }

        await event.save();

        res.status(200).json({
            success: true,
            data: {
                ...event.toObject(),
                attendees: event.attendees.map(a => a.toString())
            }
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get pending events for group admin
// @route   GET /api/events/group/:groupId/pending
// @access  Private (Group Admin only)
exports.getGroupPendingEvents = async (req, res) => {
    try {
        const group = await resolveGroup(req.params.groupId);
        if (!group) {
            return res.status(404).json({ success: false, error: 'Group not found' });
        }


        const isAdmin = group.admins.some(a => a && a.toString() === req.user.id);
        if (!isAdmin) {
            return res.status(403).json({ success: false, error: 'Access denied' });
        }

        const events = await Event.find({
            groupId: group._id,
            status: 'pending'
        }).populate('creator', 'name avatar userId');

        res.status(200).json({
            success: true,
            data: events
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Start an event (Set status to 'live')
// @route   PUT /api/events/:id/start
// @access  Private
exports.startEvent = async (req, res) => {
    try {
        const event = await Event.findById(req.params.id);
        if (!event) {
            return res.status(404).json({ success: false, error: 'Event not found' });
        }

        // Check if creator
        if (event.creator.toString() !== req.user.id) {
            return res.status(403).json({ success: false, error: 'Only the creator can start this session' });
        }

        event.status = 'live';
        await event.save();

        // Notify all group members if it's a group event, else notify attendees
        const recipients = new Set();
        if (event.groupId) {
            const group = await Group.findById(event.groupId);
            if (group) {
                // Add creator
                if (group.creator && group.creator.toString() !== req.user.id) recipients.add(group.creator.toString());
                
                // Add admins
                if (group.admins && group.admins.length > 0) {
                    group.admins.forEach(a => {
                        if (a && a.toString() !== req.user.id) recipients.add(a.toString());
                    });
                }
                
                // Add members
                if (group.members && group.members.length > 0) {
                    group.members.forEach(m => {
                        if (m && m.user && m.user.toString() !== req.user.id) {
                            recipients.add(m.user.toString());
                        }
                    });
                }
            }
        }

        // Always add attendees (they might not be in the group set or it's a public event)
        if (event.attendees && event.attendees.length > 0) {
            event.attendees.forEach(aid => {
                if (aid.toString() !== req.user.id) recipients.add(aid.toString());
            });
        }

        if (recipients.size > 0) {
            const notifications = Array.from(recipients).map(rid => ({
                recipient: rid,
                sender: req.user.id,
                category: event.groupId ? 'groups' : 'events',
                type: 'event_live',
                relatedId: event._id,
                relatedType: 'Event',
                groupId: event.groupId ? (event.groupId.groupId || event.groupId) : null,
                message: `Session is now live: ${event.title}`
            }));

            if (global.debugLog) global.debugLog(`📢 Creating ${notifications.length} live event notifications`);
            await Notification.insertMany(notifications).then(async (docs) => {
                const { getIO } = require('../utils/socketManager');
                let io;
                try { io = getIO(); } catch (e) {}
                
                if (io) {
                    for (const doc of docs) {
                        const populatedNotification = await Notification.findById(doc._id)
                            .populate('sender', 'name avatar userId');
                        io.to(doc.recipient.toString()).emit('new_notification', populatedNotification);
                    }
                }
            });
        }

        // Broadcast status update via global io if available
        if (req.app.get('io')) {
            req.app.get('io').emit('event_status_updated', {
                eventId: event._id,
                status: 'live'
            });
        }

        res.status(200).json({
            success: true,
            data: event
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    End an event (Set status to 'completed')
// @route   PUT /api/events/:id/end
// @access  Private
exports.endEvent = async (req, res) => {
    try {
        const event = await Event.findById(req.params.id);
        if (!event) {
            return res.status(404).json({ success: false, error: 'Event not found' });
        }

        // Check if creator
        if (event.creator.toString() !== req.user.id) {
            return res.status(403).json({ success: false, error: 'Only the creator can end this session' });
        }

        event.status = 'completed';
        await event.save();

        if (req.app.get('io')) {
            req.app.get('io').emit('event_status_updated', {
                eventId: event._id,
                status: 'completed'
            });
        }

        res.status(200).json({
            success: true,
            data: event
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Delete an event
// @route   DELETE /api/events/:id
// @access  Private
exports.deleteEvent = async (req, res) => {
    try {
        const event = await Event.findById(req.params.id);
        if (!event) {
            return res.status(404).json({ success: false, error: 'Event not found' });
        }

        // Check if creator
        const isCreator = event.creator.toString() === req.user.id;

        // Or check if group admin (if it's a group event)
        let isGroupAdmin = false;
        if (event.groupId) {
            const group = await Group.findById(event.groupId);
            if (group) {
                isGroupAdmin = group.admins.some(a => a && a.toString() === req.user.id);
            }
        }

        if (!isCreator && !isGroupAdmin) {
            return res.status(403).json({ success: false, error: 'Not authorized' });
        }

        await event.deleteOne();

        res.status(200).json({
            success: true,
            message: 'Event deleted'
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};
// @desc    Get single event
// @route   GET /api/events/:id
// @access  Private
exports.getEvent = async (req, res) => {
    try {
        const event = await Event.findById(req.params.id)
            .populate('creator', 'name avatar userId headline')
            .populate('groupId', 'name logo groupId')
            .populate('attendees', 'name avatar userId headline');

        if (!event) {
            return res.status(404).json({ success: false, error: 'Event not found' });
        }

        res.status(200).json({
            success: true,
            data: event
        });
    } catch (err) {
        console.error('getEvent error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};
