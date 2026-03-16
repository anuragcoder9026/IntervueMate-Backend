const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const User = require('../models/User');
const { cloudinary } = require('../config/cloudinary');
const streamifier = require('streamifier');
const supabase = require('../config/supabase');

// Helper to upload via stream
const uploadToCloudinary = (file) => {
    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            { folder: 'interview_mate/messages', resource_type: 'auto' },
            (error, result) => {
                if (result) resolve(result.secure_url);
                else reject(error);
            }
        );
        streamifier.createReadStream(file.buffer).pipe(stream);
    });
};

// Helper to upload to Supabase (Documents & Files)
const uploadToSupabase = async (file) => {
    const fileName = `${Date.now()}-${file.originalname.replace(/\s+/g, '_')}`;
    const { data, error } = await supabase.storage
        .from(process.env.SUPABASE_BUCKET || 'interview_mate')
        .upload(`messages/${fileName}`, file.buffer, {
            contentType: file.mimetype,
            upsert: false
        });

    if (error) throw error;

    const { data: { publicUrl } } = supabase.storage
        .from(process.env.SUPABASE_BUCKET || 'interview_mate')
        .getPublicUrl(`messages/${fileName}`);

    return publicUrl;
};

// @desc    Get all conversations for logged-in user
// @route   GET /api/messages/conversations
// @access  Private
exports.getConversations = async (req, res) => {
    try {
        const conversations = await Conversation.find({
            $or: [{ user1: req.user._id }, { user2: req.user._id }]
        })
            .populate('user1', 'name avatar userId headline lastSeen isOnline')
            .populate('user2', 'name avatar userId headline lastSeen isOnline')
            .populate('lastMessage.sender', 'name')
            .sort({ updatedAt: -1 })
            .lean();

        // Count unread messages for each conversation
        for (let conv of conversations) {
            const unreadCount = await Message.countDocuments({
                conversationId: conv._id,
                receiver: req.user._id,
                status: { $ne: 'read' }
            });
            conv.unreadCount = unreadCount;
        }

        res.status(200).json({ success: true, data: conversations });
    } catch (err) {
        console.error('getConversations error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get messages for a conversation
// @route   GET /api/messages/:conversationId
// @access  Private
exports.getMessages = async (req, res) => {
    try {
        const { conversationId } = req.params;
        const page = parseInt(req.query.page) || 1;
        const limit = 50;
        const skip = (page - 1) * limit;

        // Verify user is a participant
        const conversation = await Conversation.findOne({
            _id: conversationId,
            $or: [{ user1: req.user._id }, { user2: req.user._id }]
        });

        if (!conversation) {
            return res.status(404).json({ success: false, error: 'Conversation not found' });
        }

        const messages = await Message.find({ conversationId })
            .populate('sender', 'name avatar userId lastSeen isOnline')
            .populate('receiver', 'name avatar userId lastSeen isOnline')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean();

        // Return in chronological order
        messages.reverse();

        const total = await Message.countDocuments({ conversationId });

        res.status(200).json({
            success: true,
            data: messages,
            pagination: { page, totalPages: Math.ceil(total / limit), total }
        });
    } catch (err) {
        console.error('getMessages error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get or create a conversation with another user (must follow them)
// @route   POST /api/messages/conversations
// @access  Private
exports.getOrCreateConversation = async (req, res) => {
    try {
        const { targetUserId } = req.body;

        if (!targetUserId) {
            return res.status(400).json({ success: false, error: 'Target user ID is required' });
        }

        if (targetUserId === req.user._id.toString()) {
            return res.status(400).json({ success: false, error: 'Cannot start a conversation with yourself' });
        }

        const targetUser = await User.findById(targetUserId);
        if (!targetUser) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        // Check if logged-in user follows the target user
        const currentUser = await User.findById(req.user._id);

        // Block check
        if (currentUser.blockedUsers?.includes(targetUserId)) {
            return res.status(403).json({ success: false, error: 'You have blocked this user. Unblock them first.', blocked: true });
        }
        if (targetUser.blockedUsers?.includes(req.user._id.toString())) {
            return res.status(403).json({ success: false, error: 'This user has blocked you', blocked: true });
        }

        const isFollowing = currentUser.following.some(id => id.toString() === targetUserId);
        if (!isFollowing) {
            return res.status(403).json({ success: false, error: 'You can only message users you follow' });
        }

        // Find existing conversation
        let conversation = await Conversation.findOne({
            $or: [
                { user1: req.user._id, user2: targetUserId },
                { user1: targetUserId, user2: req.user._id }
            ]
        })
            .populate('user1', 'name avatar userId headline lastSeen isOnline')
            .populate('user2', 'name avatar userId headline lastSeen isOnline')
            .populate('lastMessage.sender', 'name');

        if (!conversation) {
            conversation = await Conversation.create({
                user1: req.user._id,
                user2: targetUserId,
                messages: []
            });

            // Add to both users
            await User.findByIdAndUpdate(req.user._id, { $addToSet: { conversations: conversation._id } });
            await User.findByIdAndUpdate(targetUserId, { $addToSet: { conversations: conversation._id } });

            conversation = await Conversation.findById(conversation._id)
                .populate('user1', 'name avatar userId headline')
                .populate('user2', 'name avatar userId headline')
                .populate('lastMessage.sender', 'name');
        }

        res.status(200).json({ success: true, data: conversation });
    } catch (err) {
        console.error('getOrCreateConversation error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get following users for chat sidebar
// @route   GET /api/messages/following
// @access  Private
exports.getFollowingUsers = async (req, res) => {
    try {
        const currentUser = await User.findById(req.user._id)
            .populate('following', 'name avatar userId headline')
            .lean();

        if (!currentUser) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        res.status(200).json({ success: true, data: currentUser.following || [] });
    } catch (err) {
        console.error('getFollowingUsers error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Search users (from following list only)
// @route   GET /api/messages/search-users?q=...
// @access  Private
exports.searchUsers = async (req, res) => {
    try {
        const query = req.query.q;
        if (!query || query.trim().length < 2) {
            return res.status(200).json({ success: true, data: [] });
        }

        const currentUser = await User.findById(req.user._id).lean();
        const followingIds = currentUser.following || [];

        if (followingIds.length === 0) {
            return res.status(200).json({ success: true, data: [] });
        }

        const users = await User.find({
            _id: { $in: followingIds },
            name: { $regex: query.trim(), $options: 'i' }
        })
            .select('name avatar userId headline')
            .limit(15)
            .lean();

        res.status(200).json({ success: true, data: users });
    } catch (err) {
        console.error('searchUsers error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Upload media for messages
// @route   POST /api/messages/upload
// @access  Private
exports.uploadMedia = async (req, res) => {
    try {
        if (!req.files || req.files.length === 0) {
            return res.status(400).json({ success: false, error: 'No files uploaded' });
        }

        const uploadPromises = req.files.map(file => {
            if (file.mimetype.startsWith('image/')) {
                return uploadToCloudinary(file);
            } else {
                return uploadToSupabase(file);
            }
        });

        const urls = await Promise.all(uploadPromises);

        const results = req.files.map((file, index) => {
            const isImage = file.mimetype.startsWith('image/');
            const isAudio = file.mimetype.startsWith('audio/');
            const isVideo = file.mimetype.startsWith('video/');
            const type = isImage ? 'image' : (isAudio ? 'audio' : (isVideo ? 'video' : 'file'));

            return {
                url: urls[index],
                type,
                name: file.originalname,
                size: file.size,
                mimetype: file.mimetype
            };
        });

        res.status(200).json({ success: true, data: results });
    } catch (err) {
        console.error('Upload error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Delete a conversation and all its messages
// @route   DELETE /api/messages/conversations/:id
// @access  Private
exports.deleteConversation = async (req, res) => {
    try {
        const conversationId = req.params.id;

        const conversation = await Conversation.findOne({
            _id: conversationId,
            $or: [{ user1: req.user._id }, { user2: req.user._id }]
        });

        if (!conversation) {
            return res.status(404).json({ success: false, error: 'Conversation not found or unauthorized' });
        }

        await Message.deleteMany({ conversationId });
        await Conversation.deleteOne({ _id: conversationId });

        res.status(200).json({ success: true, message: 'Conversation deleted successfully' });
    } catch (err) {
        console.error('deleteConversation error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};
