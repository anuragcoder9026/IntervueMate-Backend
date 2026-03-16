const Event = require('../models/Event');
const LiveRoomMessage = require('../models/LiveRoomMessage');
const WhiteboardAction = require('../models/WhiteboardAction');

module.exports = (io, socket) => {
    // Join a live session room
    socket.on('join_session', async ({ eventId, isWatcher = false, micMuted = false, videoOff = false }) => {
        try {
            const event = await Event.findById(eventId);
            if (!event) return;

            socket.isWatcher = isWatcher;
            socket.micMuted = micMuted;
            socket.videoOff = videoOff;
            socket.join(`session_${eventId}`);
            console.log(`User ${socket.user.name} joined session ${eventId} (isWatcher: ${isWatcher}, mic: ${micMuted}, videoOff: ${videoOff})`);

            // Get all unique users in this room
            const roomName = `session_${eventId}`;
            const socketsInRoom = await io.in(roomName).fetchSockets();
            const currentParticipants = [];
            const seenUserIds = new Set();

            for (const s of socketsInRoom) {
                // Only count non-watchers as participants
                if (s.user && !s.isWatcher && !seenUserIds.has(s.user._id.toString())) {
                    currentParticipants.push({
                        _id: s.user._id.toString(),
                        name: s.user.name,
                        avatar: s.user.avatar,
                        micMuted: s.micMuted || false,
                        videoOff: s.videoOff || false,
                        isSharingScreen: s.isSharingScreen || false
                    });
                    seenUserIds.add(s.user._id.toString());
                }
            }

            // Fetch message history
            const history = await LiveRoomMessage.find({ eventId })
                .sort({ createdAt: 1 })
                .limit(50)
                .populate('sender', 'name avatar');

            // Fetch whiteboard history
            const wbHistory = await WhiteboardAction.find({ eventId })
                .sort({ createdAt: 1 });

            // Send full list and history to the joiner
            socket.emit('session_participants', { 
                participants: currentParticipants,
                whiteboardHistory: wbHistory,
                whiteboardMaximized: event.whiteboardMaximized,
                screenSharingUser: event.screenSharingUser ? event.screenSharingUser.toString() : null,
                messages: history.map(m => ({
                    _id: m._id,
                    eventId: m.eventId,
                    sender: {
                        _id: m.sender._id,
                        name: m.sender.name,
                        avatar: m.sender.avatar
                    },
                    text: m.text,
                    createdAt: m.createdAt
                }))
            });

            // Only broadcast to others if the joiner is NOT a watcher
            if (!isWatcher) {
                socket.to(roomName).emit('user_joined_session', {
                    user: {
                        _id: socket.user._id.toString(),
                        name: socket.user.name,
                        avatar: socket.user.avatar,
                        micMuted: socket.micMuted,
                        videoOff: socket.videoOff
                    }
                });
            }
        } catch (err) {
            console.error('join_session error:', err);
        }
    });

    // Leave a live session room
    socket.on('leave_session', async ({ eventId }) => {
        const wasWatcher = socket.isWatcher;
        socket.leave(`session_${eventId}`);
        console.log(`User ${socket.user.name} left session ${eventId}`);

        // If the leaving user was sharing their screen, notify others and clear DB
        if (socket.isSharingScreen) {
            socket.to(`session_${eventId}`).emit('session_screen_share', {
                userId: socket.user._id.toString(),
                name: socket.user.name,
                isSharing: false
            });
            socket.isSharingScreen = false;
            try {
                await Event.findByIdAndUpdate(eventId, { screenSharingUser: null });
            } catch (err) {
                console.error('Error clearing screenSharingUser on leave:', err);
            }
        }

        // Only broadcast if the leaver was NOT a watcher
        if (!wasWatcher) {
            socket.to(`session_${eventId}`).emit('user_left_session', {
                userId: socket.user._id
            });
        }
    });

    // Send a message within a live session
    socket.on('send_session_message', async ({ eventId, text }) => {
        if (!text?.trim()) return;

        try {
            const newMessage = await LiveRoomMessage.create({
                eventId,
                sender: socket.user?._id,
                text
            });

            const populatedMsg = await newMessage.populate('sender', 'name avatar');

            const messageData = {
                _id: populatedMsg._id,
                eventId: populatedMsg.eventId,
                sender: {
                    _id: populatedMsg.sender._id,
                    name: populatedMsg.sender.name,
                    avatar: populatedMsg.sender.avatar
                },
                text: populatedMsg.text,
                createdAt: populatedMsg.createdAt
            };

            io.to(`session_${eventId}`).emit('receive_session_message', messageData);
        } catch (err) {
            console.error('Error saving session message:', err);
        }
    });

    // Whiteboard synchronization
    socket.on('whiteboard_draw', async (data) => {
        try {
            // Save to DB
            await WhiteboardAction.create({
                eventId: data.eventId,
                type: data.type,
                data: data.data,
                color: data.color,
                width: data.width,
                filled: data.filled
            });
            // Broadcast to others
            socket.to(`session_${data.eventId}`).emit('whiteboard_draw', data);
        } catch (err) {
            console.error('Error saving whiteboard action:', err);
        }
    });

    socket.on('whiteboard_clear', async ({ eventId }) => {
        try {
            const mongoose = require('mongoose');
            const result = await WhiteboardAction.deleteMany({ eventId: new mongoose.Types.ObjectId(eventId) });
            console.log(`🧹 [Socket] Cleared ${result.deletedCount} whiteboard actions for event ${eventId} from database.`);
            socket.to(`session_${eventId}`).emit('whiteboard_clear', { eventId });
        } catch (err) {
            console.error('Error clearing whiteboard history:', err);
        }
    });

    socket.on('whiteboard_toggle_maximized', async ({ eventId, maximized }) => {
        try {
            // If trying to maximize whiteboard, check if someone is screen sharing
            if (maximized) {
                const event = await Event.findById(eventId);
                if (event?.screenSharingUser) {
                    console.log('[Socket] Whiteboard maximize blocked — screen share is active');
                    return; // Screen share takes priority, don't maximize
                }
            }
            await Event.findByIdAndUpdate(eventId, { whiteboardMaximized: maximized });
            io.to(`session_${eventId}`).emit('whiteboard_maximized_status', { maximized });
        } catch (err) {
            console.error('Error updating whiteboard maximized status:', err);
        }
    });

    // Broadcast whiteboard viewport (pan/zoom) changes to all other users
    socket.on('whiteboard_viewport', ({ eventId, offset, scale }) => {
        socket.to(`session_${eventId}`).emit('whiteboard_viewport', { offset, scale });
    });

    // Broadcast whiteboard cursor position to all other users
    socket.on('whiteboard_cursor', ({ eventId, x, y, color }) => {
        socket.to(`session_${eventId}`).emit('whiteboard_cursor', {
            userId: socket.user._id.toString(),
            name: socket.user.name,
            x,
            y,
            color
        });
    });

    // Broadcast session end to everyone in the room
    socket.on('end_session', ({ eventId }) => {
        // Only broadcast, the status update happens via API
        io.to(`session_${eventId}`).emit('session_ended');
    });

    // Update mic/video status
    socket.on('update_session_media_status', ({ eventId, micMuted, videoOff }) => {
        socket.to(`session_${eventId}`).emit('user_media_status_updated', {
            userId: socket.user._id.toString(),
            micMuted,
            videoOff
        });
    });

    // Signal that local media is ready
    socket.on('peer_ready', ({ eventId }) => {
        console.log(`📡 [Socket] User ${socket.user.name} is ready for P2P in session ${eventId}`);
        socket.to(`session_${eventId}`).emit('peer_ready', {
            userId: socket.user._id.toString()
        });
    });

    // Emoji reaction - broadcast to all users including sender
    socket.on('session_emoji_reaction', ({ eventId, emoji }) => {
        io.to(`session_${eventId}`).emit('session_emoji_reaction', {
            userId: socket.user._id.toString(),
            name: socket.user.name,
            avatar: socket.user.avatar,
            emoji
        });
    });

    // Raise hand - broadcast to all users including sender
    socket.on('session_raise_hand', ({ eventId }) => {
        io.to(`session_${eventId}`).emit('session_raise_hand', {
            userId: socket.user._id.toString(),
            name: socket.user.name,
            avatar: socket.user.avatar
        });
    });

    // Screen Share - broadcast to all other users, persist on socket & in DB
    // Supports TAKEOVER: if another user is already sharing, revoke them first.
    socket.on('session_screen_share', async ({ eventId, isSharing }) => {
        try {
            if (isSharing) {
                // ── Takeover: revoke the previous sharer if someone else is sharing ──
                const event = await Event.findById(eventId);
                if (event?.screenSharingUser && event.screenSharingUser.toString() !== socket.user._id.toString()) {
                    const previousSharerId = event.screenSharingUser.toString();

                    // Find the previous sharer's socket and revoke their share
                    const socketsInRoom = await io.in(`session_${eventId}`).fetchSockets();
                    for (const s of socketsInRoom) {
                        if (s.user && s.user._id.toString() === previousSharerId) {
                            s.isSharingScreen = false;
                            s.screenShareEventId = null;
                            s.emit('screen_share_revoked', { eventId });
                            break;
                        }
                    }

                    // Notify ALL clients that the old sharer stopped
                    io.to(`session_${eventId}`).emit('session_screen_share', {
                        userId: previousSharerId,
                        isSharing: false
                    });
                }

                // Set new sharer
                socket.isSharingScreen = true;
                socket.screenShareEventId = eventId;
                await Event.findByIdAndUpdate(eventId, {
                    screenSharingUser: socket.user._id,
                    whiteboardMaximized: false
                });
                io.to(`session_${eventId}`).emit('whiteboard_maximized_status', { maximized: false });
            } else {
                socket.isSharingScreen = false;
                socket.screenShareEventId = null;
                await Event.findByIdAndUpdate(eventId, { screenSharingUser: null });
            }
        } catch (err) {
            console.error('Error updating screen share state in DB:', err);
        }

        socket.to(`session_${eventId}`).emit('session_screen_share', {
            userId: socket.user._id.toString(),
            name: socket.user.name,
            isSharing
        });
    });

    // Force-exit a user from the session (creator / group admin only)
    socket.on('force_exit_user', async ({ eventId, targetUserId }) => {
        try {
            const event = await Event.findById(eventId);
            if (!event) return;

            const requesterId = socket.user._id.toString();
            const creatorId = event.creator.toString();
            const isCreator = requesterId === creatorId;

            let isGroupAdmin = false;
            if (event.groupId) {
                const Group = require('../models/Group');
                const group = await Group.findById(event.groupId);
                if (group) {
                    isGroupAdmin = group.admins.some(id => id.toString() === requesterId);
                }
            }

            if (!isCreator && !isGroupAdmin) {
                console.log(`[Socket] Force exit denied for ${requesterId}`);
                return;
            }

            // Find the target user's socket
            const socketsInRoom = await io.in(`session_${eventId}`).fetchSockets();
            for (const s of socketsInRoom) {
                if (s.user && s.user._id.toString() === targetUserId) {
                    // If they were sharing, clear their screen share
                    if (s.isSharingScreen) {
                        s.isSharingScreen = false;
                        await Event.findByIdAndUpdate(eventId, { screenSharingUser: null });
                        io.to(`session_${eventId}`).emit('session_screen_share', {
                            userId: targetUserId,
                            isSharing: false
                        });
                    }

                    // Notify the user they've been removed
                    s.emit('force_exited', {
                        eventId,
                        by: socket.user.name
                    });

                    // Notify ALL users (including the admin) BEFORE removing from room
                    io.to(`session_${eventId}`).emit('user_left_session', {
                        userId: targetUserId
                    });

                    // Remove from room AFTER broadcast
                    s.leave(`session_${eventId}`);
                    break;
                }
            }

            console.log(`[Socket] User ${targetUserId} force-exited from ${eventId} by ${socket.user.name}`);
        } catch (err) {
            console.error('Error in force_exit_user:', err);
        }
    });

    // Media and other real-time interaction handlers remain here
};
