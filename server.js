require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const morgan = require('morgan');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const passport = require('passport');
const session = require('express-session');
const jwt = require('jsonwebtoken');
const connectDB = require('./config/db');
const User = require('./models/User');
const Conversation = require('./models/Conversation');
const Message = require('./models/Message');
const registerLiveSessionHandlers = require('./sockets/liveSessionSocket');

// Route files
const auth = require('./routes/authRoutes');
const posts = require('./routes/postRoutes');
const users = require('./routes/userRoutes');
const groups = require('./routes/groupRoutes');
const interview = require('./routes/interviewRoutes');
const messages = require('./routes/messageRoutes');
const resources = require('./routes/resourceRoutes');
const quizzes = require('./routes/quizRoutes');
const notifications = require('./routes/notificationRoutes');
const events = require('./routes/eventRoutes');

// Connect to database
connectDB();

// Reset isOnline status for all users on startup
(async () => {
    try {
        await User.updateMany({}, { isOnline: false });
        console.log('✅ Online status reset for all users on startup');
    } catch (err) {
        console.error('Error resetting online status on startup:', err);
    }
})();

const app = express();
app.set('trust proxy', 1); // Trust proxy for secure cookies behind reverse proxy (like Railway)
const server = http.createServer(app);

// CORS origins
const CORS_ORIGINS = [
    process.env.FRONTEND_URL, 
    'https://intervue-mate-frontend.vercel.app', 
    'http://localhost:5173', 
    'http://localhost:5174'
].filter(Boolean);
// Socket.IO setup
const socketManager = require('./utils/socketManager');
const io = socketManager.init(server);

// Make io accessible in controllers
app.set('io', io);

// Body parser
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ limit: '100mb', extended: true }));

// Cookie parser
app.use(cookieParser());

// Dev logging middleware
if (process.env.NODE_ENV === 'development') {
    app.use(morgan('dev'));
}

// CORS
app.use(cors({
    origin: CORS_ORIGINS,
    credentials: true
}));

// Debug logging to file
const fs = require('fs');
const path = require('path');
const debugLog = (msg) => {
    const timestamp = new Date().toISOString();
    fs.appendFileSync(path.join(__dirname, 'antigravity_debug.log'), `[${timestamp}] ${msg}\n`);
};
global.debugLog = debugLog;
debugLog('🚀 Server logging initialized');

app.use((req, res, next) => {
    debugLog(`${req.method} ${req.url}`);
    next();
});

// Sessions for passport
app.use(session({
    secret: process.env.COOKIE_SECRET || 'secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: process.env.NODE_ENV === 'production',
        maxAge: 24 * 60 * 60 * 1000 // 24 hours
    }
}));

// Passport config
require('./config/passport')(passport);
app.use(passport.initialize());
app.use(passport.session());

// Mount routers
app.use('/api/auth', auth);
app.use('/api/posts', posts);
app.use('/api/users', users);
app.use('/api/groups', groups);
app.use('/api/interview', interview);
app.use('/api/messages', messages);
app.use('/api/resources', resources);
app.use('/api/quizzes', quizzes);
app.use('/api/notifications', notifications);
app.use('/api/events', events);

// Error handler (basic)
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(err.statusCode || 500).json({
        success: false,
        error: err.message || 'Server Error',
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
    });
});

// ============================================
// Socket.IO Authentication & Event Handling
// ============================================

// Track online users: Map<userId, Set<socketId>>
const onlineUsers = new Map();

// Socket.IO auth middleware — parse JWT from cookie header
io.use(async (socket, next) => {
    try {
        const cookieHeader = socket.handshake.headers.cookie;
        if (!cookieHeader) {
            return next(new Error('Authentication error: No cookies'));
        }

        // Parse cookies manually
        const cookies = {};
        cookieHeader.split(';').forEach(c => {
            const [key, val] = c.trim().split('=');
            cookies[key] = val;
        });

        const token = cookies.token;
        if (!token || token === 'none') {
            return next(new Error('Authentication error: No token'));
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.id).select('name avatar userId');
        if (!user) {
            return next(new Error('Authentication error: User not found'));
        }

        socket.user = user;
        next();
    } catch (err) {
        console.error('Socket auth error:', err.message);
        next(new Error('Authentication error'));
    }
});

io.on('connection', (socket) => {
    const userId = socket.user._id.toString();
    console.log(`⚡ Socket connected: ${socket.user.name} (${userId})`);

    // Track online status
    if (!onlineUsers.has(userId)) {
        onlineUsers.set(userId, new Set());
        // Update isOnline in database when first socket connects
        (async () => {
            try {
                await User.findByIdAndUpdate(userId, { isOnline: true });
            } catch (err) {
                console.error('Error updating isOnline on connection:', err);
            }
        })();
    }
    onlineUsers.get(userId).add(socket.id);

    // Broadcast online status
    io.emit('user_online', userId);

    // Send current online users list to the connecting client
    const onlineList = Array.from(onlineUsers.keys());
    socket.emit('online_users', onlineList);

    // Join user's personal room for receiving messages
    socket.join(userId);

    // ---- SEND MESSAGE ----
    socket.on('send_message', async (data) => {
        try {
            const { conversationId, text, type = 'text', media = [], tempId } = data;
            if (!conversationId) return;
            if (type === 'text' && !text?.trim()) return;
            if (type !== 'text' && (!media || media.length === 0)) return;

            // Verify user is participant
            const conversation = await Conversation.findOne({
                _id: conversationId,
                $or: [{ user1: socket.user._id }, { user2: socket.user._id }]
            });
            if (!conversation) return;

            const otherUserId = conversation.user1.toString() === userId
                ? conversation.user2.toString()
                : conversation.user1.toString();

            // Block check
            const sender = await User.findById(userId);
            const receiver = await User.findById(otherUserId);
            if (sender?.blockedUsers?.includes(otherUserId) || receiver?.blockedUsers?.includes(userId)) {
                socket.emit('message_error', { error: 'This conversation is blocked.' });
                return;
            }

            // Create Message document
            const message = await Message.create({
                conversationId,
                sender: socket.user._id,
                receiver: otherUserId,
                type,
                text: text?.trim() || '',
                media,
                status: 'sent'
            });

            // Add message ref to conversation and update lastMessage
            let lastMsgText = text?.trim();
            if (!lastMsgText && media.length > 0) {
                if (media.length === 1) {
                    const m = media[0];
                    lastMsgText = m.type === 'image' ? '📷 Image' : (m.type === 'audio' ? '🎵 Audio' : (m.type === 'video' ? '🎥 Video' : '📄 File'));
                } else {
                    const allImages = media.every(m => m.type === 'image');
                    const allVideos = media.every(m => m.type === 'video');
                    const allAudio = media.every(m => m.type === 'audio');

                    if (allImages) lastMsgText = `📷 ${media.length} Images`;
                    else if (allVideos) lastMsgText = `🎥 ${media.length} Videos`;
                    else if (allAudio) lastMsgText = `🎵 ${media.length} Audio files`;
                    else lastMsgText = `📎 ${media.length} files`;
                }
            }

            conversation.messages.push(message._id);
            conversation.lastMessage = {
                text: lastMsgText || '',
                type: media.length > 0 ? 'media' : 'text',
                sender: socket.user._id,
                timestamp: message.createdAt
            };
            await conversation.save();

            // Build populated message for clients
            const populatedMsg = {
                _id: message._id,
                conversationId,
                sender: { _id: socket.user._id, name: socket.user.name, avatar: socket.user.avatar, userId: socket.user.userId },
                receiver: otherUserId,
                type: message.type,
                text: message.text,
                media: message.media,
                status: message.status,
                createdAt: message.createdAt,
                tempId
            };

            io.to(userId).emit('receive_message', populatedMsg);
            io.to(otherUserId).emit('receive_message', populatedMsg);

            // If receiver is online, mark as reached
            if (onlineUsers.has(otherUserId)) {
                message.status = 'reached';
                await message.save();
                io.to(userId).emit('message_status_update', { messageId: message._id, conversationId, status: 'reached' });
            }

            // Emit conversation update
            const updatedConversation = await Conversation.findById(conversationId)
                .populate('user1', 'name avatar userId headline')
                .populate('user2', 'name avatar userId headline')
                .populate('lastMessage.sender', 'name')
                .lean();
            delete updatedConversation.messages;

            io.to(userId).emit('conversation_updated', updatedConversation);
            io.to(otherUserId).emit('conversation_updated', updatedConversation);

        } catch (err) {
            console.error('send_message error:', err);
            socket.emit('message_error', { error: 'Failed to send message' });
        }
    });

    // ---- GROUP DISCUSSIONS ----
    socket.on('join_discussion', (discussionId) => {
        socket.join(discussionId);
    });

    socket.on('leave_discussion', (discussionId) => {
        socket.leave(discussionId);
    });

    socket.on('send_group_message', async (data) => {
        try {
            const { discussionId, groupId, text, type = 'text', media = [], tempId } = data;
            if (!discussionId || !groupId) return;
            if (type === 'text' && !text?.trim()) return;

            const GroupMessage = require('./models/GroupMessage');

            const message = await GroupMessage.create({
                discussionId,
                groupId,
                sender: socket.user._id,
                text: text?.trim() || '',
                type,
                media
            });

            const populatedMsg = {
                _id: message._id,
                discussionId,
                groupId,
                sender: { _id: socket.user._id, name: socket.user.name, avatar: socket.user.avatar },
                text: message.text,
                type: message.type,
                media: message.media,
                createdAt: message.createdAt,
                tempId
            };

            // Broadcast to everyone currently viewing this discussion
            io.to(discussionId).emit('receive_group_message', populatedMsg);
        } catch (err) {
            console.error('send_group_message error:', err);
            socket.emit('message_error', { error: 'Failed to send group message' });
        }
    });

    // ---- TYPING ----
    socket.on('typing', ({ conversationId, recipientId }) => {
        if (recipientId) {
            socket.to(recipientId).emit('user_typing', {
                conversationId,
                userId,
                userName: socket.user.name
            });
        }
    });

    socket.on('stop_typing', ({ conversationId, recipientId }) => {
        if (recipientId) {
            socket.to(recipientId).emit('user_stop_typing', {
                conversationId,
                userId
            });
        }
    });

    // ---- MARK AS READ ----
    socket.on('mark_read', async ({ conversationId }) => {
        try {
            const result = await Message.updateMany(
                {
                    conversationId,
                    receiver: socket.user._id,
                    status: { $ne: 'read' }
                },
                { $set: { status: 'read' } }
            );

            if (result.modifiedCount > 0) {
                const conversation = await Conversation.findById(conversationId);
                if (conversation) {
                    const otherUserId = conversation.user1.toString() === userId
                        ? conversation.user2.toString()
                        : conversation.user1.toString();

                    io.to(otherUserId).emit('messages_read', {
                        conversationId,
                        readBy: userId
                    });
                }
            }
        } catch (err) {
            console.error('mark_read error:', err);
        }
    });

    // ---- ACTIVITY TRACKING ----
    socket.on('enter_messaging', async () => {
        try {
            await User.findByIdAndUpdate(userId, { lastSeen: new Date() });
        } catch (err) {
            console.error('Error updating lastSeen on enter_messaging:', err);
        }
    });

    socket.on('leave_messaging', async () => {
        try {
            await User.findByIdAndUpdate(userId, { lastSeen: new Date() });
        } catch (err) {
            console.error('Error updating lastSeen on leave_messaging:', err);
        }
    });

    // ============================================
    // WebRTC Voice Call Signaling
    // ============================================

    socket.on('call_user', async (data) => {
        const { userToCall, signalData, from, name, avatar, callType } = data;

        try {
            // Block check
            const sender = await User.findById(from);
            const receiver = await User.findById(userToCall);
            if (sender?.blockedUsers?.includes(userToCall) || receiver?.blockedUsers?.includes(from)) {
                socket.emit('call_rejected'); // Auto-reject on caller end
                return;
            }

            // userToCall is the receiver's userId
            io.to(userToCall).emit('incoming_call', {
                ...data,
                signal: signalData
            });
        } catch (error) {
            console.error('call_user error:', error);
            socket.emit('call_rejected');
        }
    });

    socket.on('answer_call', (data) => {
        const { to, signal } = data;
        io.to(to).emit('call_accepted', {
            signal: signal,
            from: socket.user?._id || data.from
        });
    });

    socket.on('reject_call', async (data) => {
        const { to, conversationId, from, callType } = data;
        const currentUserId = socket.user._id;
        console.log(`📞 Server: reject_call from ${from} to ${to}`);
        io.to(to).emit('call_rejected');

        if (conversationId && from) {
            try {
                const message = await Message.create({
                    conversationId,
                    sender: from,            // The person who called
                    receiver: currentUserId, // The person rejecting
                    type: 'call_event',
                    callEventType: 'rejected',
                    callMode: callType || 'voice',
                    status: 'read'
                });
                const populatedMsg = await message.populate('sender', 'name avatar');

                // Emit to both the caller (who got rejected) and the receiver (who did the rejecting)
                io.to(to).emit('receive_message', populatedMsg);
                socket.emit('receive_message', populatedMsg);

                // Update conversation's latest message
                const textPrefix = callType === 'video' ? '🎥 Video Call' : '📞 Call';
                await Conversation.findByIdAndUpdate(conversationId, {
                    lastMessage: {
                        text: `${textPrefix} Rejected`,
                        type: 'text',
                        sender: from,
                        timestamp: new Date()
                    },
                    updatedAt: new Date()
                });

                const updatedConversation = await Conversation.findById(conversationId)
                    .populate('user1', 'name avatar userId headline')
                    .populate('user2', 'name avatar userId headline')
                    .populate('lastMessage.sender', 'name')
                    .lean();
                delete updatedConversation.messages;

                io.to(currentUserId.toString()).emit('conversation_updated', updatedConversation);
                io.to(to).emit('conversation_updated', updatedConversation);
            } catch (err) {
                console.error('Error saving rejected call message:', err);
            }
        }
    });

    socket.on('missed_call', async (data) => {
        const { to, conversationId, from, callType } = data;
        console.log(`📞 Server: missed_call to ${to}`);
        io.to(to).emit('call_missed'); // Tell receiver to close modal if open

        if (conversationId && from) {
            try {
                const message = await Message.create({
                    conversationId,
                    sender: from,
                    receiver: to,
                    type: 'call_event',
                    callEventType: 'missed',
                    callMode: callType || 'voice',
                    status: 'sent'
                });
                const populatedMsg = await message.populate('sender', 'name avatar');

                // Emit to both caller (from) and receiver (to)
                io.to(to).emit('receive_message', populatedMsg);
                socket.emit('receive_message', populatedMsg);

                const textPrefix = callType === 'video' ? '🎥 Missed Video Call' : '📞 Missed Call';
                await Conversation.findByIdAndUpdate(conversationId, {
                    lastMessage: {
                        text: textPrefix,
                        type: 'text',
                        sender: from,
                        timestamp: new Date()
                    },
                    updatedAt: new Date()
                });

                const updatedConversation = await Conversation.findById(conversationId)
                    .populate('user1', 'name avatar userId headline')
                    .populate('user2', 'name avatar userId headline')
                    .populate('lastMessage.sender', 'name')
                    .lean();
                delete updatedConversation.messages;

                io.to(socket.user._id.toString()).emit('conversation_updated', updatedConversation);
                io.to(to).emit('conversation_updated', updatedConversation);
            } catch (err) {
                console.error('Error saving missed call message:', err);
            }
        }
    });

    socket.on('end_call', async (data) => {
        const { to, conversationId, from, callerId, duration, callType } = data;
        console.log(`📞 Server: end_call to ${to}`);
        io.to(to).emit('call_ended');

        // Log answered calls (if conversationId is present)
        if (conversationId && from && (duration > 0 || data.isAnswered)) {
            try {
                // Ensure caller is recorded accurately
                const otherPartyId = from === callerId ? to : from;
                const message = await Message.create({
                    conversationId,
                    sender: callerId,       // The person who initiated
                    receiver: otherPartyId,   // The person who received
                    type: 'call_event',
                    callEventType: 'answered',
                    callMode: callType || 'voice',
                    callDuration: duration,
                    status: 'read'
                });
                const populatedMsg = await message.populate('sender', 'name avatar');
                io.to(to).emit('receive_message', populatedMsg);
                socket.emit('receive_message', populatedMsg);

                const textPrefix = callType === 'video' ? '🎥 Video Call' : '📞 Voice Call';
                await Conversation.findByIdAndUpdate(conversationId, {
                    lastMessage: {
                        text: textPrefix,
                        type: 'text',
                        sender: callerId,
                        timestamp: new Date()
                    },
                    updatedAt: new Date()
                });

                const updatedConversation = await Conversation.findById(conversationId)
                    .populate('user1', 'name avatar userId headline')
                    .populate('user2', 'name avatar userId headline')
                    .populate('lastMessage.sender', 'name')
                    .lean();
                delete updatedConversation.messages;

                io.to(socket.user._id.toString()).emit('conversation_updated', updatedConversation);
                io.to(to).emit('conversation_updated', updatedConversation);
            } catch (err) {
                console.error('Error saving ended call message:', err);
            }
        }
    });

    socket.on('ice_candidate', (data) => {
        const { to, candidate } = data;
        io.to(to).emit('ice_candidate', {
            candidate: candidate,
            from: socket.user?._id || data.from
        });
    });

    // ---- LIVE SESSIONS ----
    registerLiveSessionHandlers(io, socket);

    // ---- DISCONNECT ----
    socket.on('disconnect', async () => {
        console.log(`🔌 Socket disconnected: ${socket.user.name}`);

        // Clean up screen share state if the user was sharing
        if (socket.isSharingScreen && socket.screenShareEventId) {
            io.to(`session_${socket.screenShareEventId}`).emit('session_screen_share', {
                userId: socket.user._id.toString(),
                name: socket.user.name,
                isSharing: false
            });
            // Note: We DO NOT clear Event.screenSharingUser from the database here.
            // This allows the user to refresh the page and have the DB remember they are the active presenter
            // while they click the "Resume Screen Share" browser prompt.
            console.log(`📺 [Screen Share] Auto-stopped for ${socket.user.name} on disconnect, db state preserved for resume`);
        }

        const userSockets = onlineUsers.get(userId);
        if (userSockets) {
            userSockets.delete(socket.id);
            if (userSockets.size === 0) {
                onlineUsers.delete(userId);
                io.emit('user_offline', userId);

                // Update lastSeen and isOnline in database
                try {
                    await User.findByIdAndUpdate(userId, {
                        lastSeen: new Date(),
                        isOnline: false
                    });
                } catch (err) {
                    console.error('Error updating status on disconnect:', err);
                }
            }
        }
    });
});

const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
    console.log(`Server running in ${process.env.NODE_ENV} mode on port ${PORT}`);
});
