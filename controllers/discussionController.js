const mongoose = require('mongoose');
const Group = require('../models/Group');
const GroupDiscussion = require('../models/GroupDiscussion');
const GroupMessage = require('../models/GroupMessage');
const { cloudinary } = require('../config/cloudinary');
const supabase = require('../config/supabase');
const streamifier = require('streamifier');

// Helper to upload image to Cloudinary
const uploadToCloudinary = (file) => {
    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            { folder: 'interview_mate/discussion/images' },
            (error, result) => {
                if (result) resolve(result.secure_url);
                else reject(error);
            }
        );
        streamifier.createReadStream(file.buffer).pipe(stream);
    });
};

// Helper to upload document to Supabase
const uploadToSupabase = async (file) => {
    const fileName = `${Date.now()}-${file.originalname.replace(/\s+/g, '_')}`;
    const { data, error } = await supabase.storage
        .from(process.env.SUPABASE_BUCKET || 'interview_mate')
        .upload(`discussions/${fileName}`, file.buffer, {
            contentType: file.mimetype,
            upsert: false
        });

    if (error) throw error;

    const { data: { publicUrl } } = supabase.storage
        .from(process.env.SUPABASE_BUCKET || 'interview_mate')
        .getPublicUrl(`discussions/${fileName}`);

    return publicUrl;
};

// @desc    Get all discussions for a group
// @route   GET /api/groups/:id/discussions
// @access  Private
exports.getGroupDiscussions = async (req, res) => {
    try {
        const { id } = req.params;
        let group;

        if (id.match(/^[0-9a-fA-F]{24}$/)) {
            group = await Group.findById(id);
        } else {
            const groupId = id.split('-').pop();
            group = await Group.findOne({ groupId });
        }

        if (!group) {
            return res.status(404).json({ success: false, error: 'Group not found' });
        }

        // Check membership
        const isMember = group.members?.some(m => m.user && m.user.toString() === req.user.id) || false;
        const isAdmin = group.admins?.some(a => a && a.toString() === req.user.id) || false;
        const isCreator = group.creator && group.creator.toString() === req.user.id;

        if (!isMember && !isAdmin && !isCreator) {
            return res.status(403).json({ success: false, error: 'Not authorized to view discussions' });
        }

        const discussions = await GroupDiscussion.find({ groupId: group._id })
            .populate('createdBy', 'name avatar userId headline')
            .lean();
        res.status(200).json({ success: true, count: discussions.length, data: discussions });
    } catch (err) {
        console.error('Get Discussions Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Create a new discussion channel
// @route   POST /api/groups/:id/discussions
// @access  Private
exports.createGroupDiscussion = async (req, res) => {
    try {
        const { id } = req.params;
        console.log(id);
        const { name, category, type } = req.body;

        let group;
        if (id.match(/^[0-9a-fA-F]{24}$/)) {
            group = await Group.findById(id);
        } else {
            const groupId = id.split('-').pop();
            group = await Group.findOne({ groupId });
        }

        if (!group) {
            return res.status(404).json({ success: false, error: 'Group not found' });
        }

        // Check membership
        const isMember = group.members?.some(m => m.user && m.user.toString() === req.user.id) || false;
        const isAdmin = group.admins?.some(a => a && a.toString() === req.user.id) || false;
        const isCreator = group.creator && group.creator.toString() === req.user.id;

        if (!isMember && !isAdmin && !isCreator) {
            return res.status(403).json({ success: false, error: 'Not authorized to create discussions' });
        }

        const discussion = await GroupDiscussion.create({
            groupId: group._id,
            name,
            category,
            type: type || 'chat',
            createdBy: req.user.id
        });

        await discussion.populate('createdBy', 'name avatar userId headline');

        res.status(201).json({ success: true, data: discussion });
    } catch (err) {
        console.error('Create Discussion Error:', err);
        res.status(500).json({ success: false, error: err.message || 'Server Error' });
    }
};

// @desc    Get messages for a discussion
// @route   GET /api/groups/:id/discussions/:discussionId/messages
// @access  Private
exports.getGroupDiscussionMessages = async (req, res) => {
    try {
        const { id, discussionId } = req.params;

        // Verify that the discussion belongs to the group
        const discussion = await GroupDiscussion.findOne({ _id: discussionId });
        if (!discussion) {
            return res.status(404).json({ success: false, error: 'Discussion not found' });
        }

        // Check if discussion.groupId matches the group 'id'
        // Handle both ObjectId and groupId string
        let groupMatch = false;
        if (id.match(/^[0-9a-fA-F]{24}$/)) {
            groupMatch = discussion.groupId.toString() === id;
        } else {
            const group = await Group.findOne({ groupId: id.split('-').pop() });
            groupMatch = group && discussion.groupId.toString() === group._id.toString();
        }

        if (!groupMatch) {
            return res.status(404).json({ success: false, error: 'Discussion not found' });
        }

        // Optional: verify user membership here against group `id` for heavy security
        const messages = await GroupMessage.find({
            discussionId,
            isDeletedEveryone: { $ne: true },
            deletedFor: { $ne: req.user._id }
        })
            .populate('sender', 'name avatar userId')
            .sort({ createdAt: 1 })
            .limit(150)
            .lean();

        res.status(200).json({ success: true, count: messages.length, data: messages });
    } catch (err) {
        console.error('Get Discussion Messages Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Upload media/files for discussion
// @route   POST /api/groups/:id/discussions/:discussionId/upload
// @access  Private
exports.uploadDiscussionMedia = async (req, res) => {
    try {
        const { id, discussionId } = req.params;

        // Check group & discussion exists
        const group = await Group.findById(id);
        if (!group) return res.status(404).json({ success: false, error: 'Group not found' });

        const discussion = await GroupDiscussion.findById(discussionId);
        if (!discussion) return res.status(404).json({ success: false, error: 'Discussion not found' });

        if (!req.files || req.files.length === 0) {
            return res.status(400).json({ success: false, error: 'Please upload at least one file' });
        }

        const uploadedFiles = [];

        for (const file of req.files) {
            let fileType = 'file';
            if (file.mimetype.startsWith('image/')) fileType = 'image';
            else if (file.mimetype.startsWith('video/')) fileType = 'video';
            else if (file.mimetype.startsWith('audio/')) fileType = 'audio';

            let fileUrl;
            try {
                // Determine destination based on file type
                if (fileType === 'image') {
                    // Images to Cloudinary
                    fileUrl = await uploadToCloudinary(file);
                } else {
                    // Videos and Files to Supabase
                    fileUrl = await uploadToSupabase(file);
                }

                uploadedFiles.push({
                    url: fileUrl,
                    type: fileType,
                    name: file.originalname
                });
            } catch (uploadError) {
                console.error(`Error uploading file ${file.originalname}:`, uploadError);
                // Continue to next file if one fails, or could choose to abort
            }
        }

        if (uploadedFiles.length === 0) {
            return res.status(500).json({ success: false, error: 'Failed to upload any files' });
        }

        res.status(200).json({
            success: true,
            files: uploadedFiles
        });

    } catch (err) {
        console.error('Upload Discussion Media Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Delete multiple messages (for me or everyone)
// @route   DELETE /api/groups/:id/discussions/:discussionId/messages
// @access  Private
exports.deleteGroupMessages = async (req, res) => {
    try {
        const { id, discussionId } = req.params;
        const { messageIds, mode } = req.body; // array of IDs, 'me' or 'everyone'

        if (!messageIds || !Array.isArray(messageIds) || messageIds.length === 0) {
            return res.status(400).json({ success: false, error: 'No message IDs provided' });
        }

        const messages = await GroupMessage.find({ _id: { $in: messageIds } });

        if (messages.length === 0) {
            return res.status(404).json({ success: false, error: 'Messages not found' });
        }

        // Verify discussion belongs to group
        const discussion = await GroupDiscussion.findById(discussionId);
        if (!discussion) {
            return res.status(404).json({ success: false, error: 'Discussion not found' });
        }

        let group;
        if (id.match(/^[0-9a-fA-F]{24}$/)) {
            group = await Group.findById(id);
        } else {
            const groupIdStr = id.split('-').pop();
            group = await Group.findOne({ groupId: groupIdStr });
        }

        if (!group || discussion.groupId.toString() !== group._id.toString()) {
            return res.status(404).json({ success: false, error: 'Discussion not found' });
        }

        if (mode === 'everyone') {
            // Check permissions for the group
            // Group and discussion are already fetched above
            const isAdmin = group.admins?.some(a => a && a.toString() === req.user._id.toString()) || group.creator.toString() === req.user._id.toString();
            const isModerator = (discussion.creator || discussion.createdBy)?.toString() === req.user._id.toString();

            // For each message, check if user is owner or admin/moderator
            for (const msg of messages) {
                const isOwner = msg.sender.toString() === req.user._id.toString();
                if (!isOwner && !isAdmin && !isModerator) {
                    return res.status(403).json({ success: false, error: `Unauthorized to delete message ${msg._id} for everyone` });
                }
            }

            // Permanently delete from DB
            await GroupMessage.deleteMany({ _id: { $in: messageIds } });
        } else {
            // mode === 'me'
            // Add current user to deletedFor for all these messages
            await GroupMessage.updateMany(
                { _id: { $in: messageIds } },
                { $addToSet: { deletedFor: req.user._id } }
            );
        }

        res.status(200).json({ success: true, message: 'Messages deleted successfully' });
    } catch (err) {
        console.error('Delete Messages error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Pin/Unpin a message
// @route   PUT /api/groups/:id/discussions/:discussionId/messages/:messageId/pin
// @access  Private
exports.togglePinMessage = async (req, res) => {
    try {
        const { id, discussionId, messageId } = req.params;
        console.log('--- Toggle Pin Request ---');
        console.log('User ID:', req.user._id);
        console.log('Group ID:', id);
        console.log('Discussion ID:', discussionId);
        console.log('Message ID:', messageId);

        const discussion = await GroupDiscussion.findById(discussionId);
        if (!discussion) return res.status(404).json({ success: false, error: 'Discussion not found' });

        let group;
        if (id.match(/^[0-9a-fA-F]{24}$/)) {
            group = await Group.findById(id);
        } else {
            group = await Group.findOne({ groupId: id.split('-').pop() });
        }

        if (!group || discussion.groupId.toString() !== group._id.toString()) {
            return res.status(404).json({ success: false, error: 'Discussion not found' });
        }

        // Check permission (Admin or Moderator)
        const currentUserId = (req.user.id || req.user._id || req.user).toString();

        console.log('--- Toggle Pin Permission Debug ---');
        console.log('Current User ID:', currentUserId);

        // Ensure group.admins and group.creator are available
        const groupAdminIds = (group.admins || []).map(a => (a._id || a).toString());
        const groupCreatorId = (group.creator?._id || group.creator)?.toString();
        const discussionCreatorId = (discussion.createdBy?._id || discussion.createdBy)?.toString();

        console.log('Group Admins:', groupAdminIds);
        console.log('Group Creator:', groupCreatorId);
        console.log('Discussion Creator:', discussionCreatorId);

        const isAdmin = groupAdminIds.includes(currentUserId) || groupCreatorId === currentUserId;
        const isModerator = discussionCreatorId === currentUserId;

        console.log('Check Results -> isAdmin:', isAdmin, '| isModerator:', isModerator);

        if (!isAdmin && !isModerator) {
            console.log('Access Denied: 403');
            return res.status(403).json({ success: false, error: 'Only admins or moderators can pin messages' });
        }

        const message = await GroupMessage.findById(messageId);
        if (!message || message.discussionId.toString() !== discussionId) {
            console.log('Message not found or discussion mismatch');
            return res.status(404).json({ success: false, error: 'Message not found' });
        }

        message.isPinned = !message.isPinned;
        await message.save();

        console.log('Toggled Pinned Status:', message.isPinned);
        res.status(200).json({ success: true, data: message });
    } catch (err) {
        console.error('Toggle Pin Message Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get pinned messages for a discussion
// @route   GET /api/groups/:id/discussions/:discussionId/pinned
// @access  Private
exports.getPinnedMessages = async (req, res) => {
    try {
        const { discussionId } = req.params;

        const pinnedMessages = await GroupMessage.find({
            discussionId,
            isPinned: true,
            isDeletedEveryone: { $ne: true }
        }).populate('sender', 'name avatar userId headline');

        res.status(200).json({ success: true, data: pinnedMessages });
    } catch (err) {
        console.error('Get Pinned Messages Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};
