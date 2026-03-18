const Group = require('../models/Group');
const Post = require('../models/Post');
const User = require('../models/User');
const Resource = require('../models/Resource');
const { cloudinary } = require('../config/cloudinary');
const supabase = require('../config/supabase');
const streamifier = require('streamifier');
const { createNotification } = require('./notificationController');

// @desc    Create a group
// @route   POST /api/groups
// @access  Private
exports.createGroup = async (req, res) => {
    try {
        // Generate a 6-character unique groupId
        let isUnique = false;
        let generatedId = '';
        while (!isUnique) {
            generatedId = Math.random().toString(36).substring(2, 8).toUpperCase();
            const existingGroup = await Group.findOne({ groupId: generatedId });
            if (!existingGroup) isUnique = true;
        }
        req.body.groupId = generatedId;

        // Add creator (current user) to data
        req.body.creator = req.user.id;
        // Initially, the creator is the first member and the first admin
        req.body.members = [{ user: req.user.id, joinedAt: new Date() }];
        req.body.admins = [req.user.id];

        // Handle Logo Upload to Cloudinary
        if (req.body.logo && req.body.logo.startsWith('data:image')) {
            const uploadRes = await cloudinary.uploader.upload(req.body.logo, {
                folder: 'interview_mate/groups/logos',
            });
            req.body.logo = uploadRes.secure_url;
        }

        // Handle Cover Image Upload to Cloudinary
        if (req.body.coverImage && req.body.coverImage.startsWith('data:image')) {
            const uploadRes = await cloudinary.uploader.upload(req.body.coverImage, {
                folder: 'interview_mate/groups/covers',
            });
            req.body.coverImage = uploadRes.secure_url;
        }

        const group = await Group.create(req.body);

        // Create Root Folder for the group
        const rootFolder = await Resource.create({
            name: 'Root',
            type: 'folder',
            group: group._id,
            creator: req.user.id,
            visibility: 'public',
            children: []
        });

        // Update group with rootFolder ID
        group.rootFolder = rootFolder._id;
        await group.save();

        res.status(201).json({
            success: true,
            group
        });
    } catch (err) {
        console.error('Create Group Error:', err);
        res.status(400).json({ success: false, error: err.message });
    }
};

// @desc    Get all groups
// @route   GET /api/groups
// @access  Public
exports.getGroups = async (req, res) => {
    try {
        let query = {};

        // Filter by admin if provided
        if (req.query.admin) {
            query.admins = req.query.admin;
        }

        // Exclude groups the user is already part of (member, admin, or creator)
        // Note: joinRequests are NOT excluded so user can see groups they've requested
        if (req.query.excludeUser) {
            const mongoose = require('mongoose');
            const userId = new mongoose.Types.ObjectId(req.query.excludeUser);
            query.$and = [
                { "members.user": { $nin: [userId] } },
                { admins: { $nin: [userId] } },
                { creator: { $ne: userId } }
            ];
        }

        const groups = await Group.find(query)
            .select('name groupId category description privacy logo coverImage members.user admins joinRequests.user createdAt')
            .sort({ createdAt: -1 })
            .lean();

        const lightGroups = groups.map(group => ({
            _id: group._id,
            name: group.name,
            groupId: group.groupId,
            category: group.category,
            description: group.description,
            privacy: group.privacy,
            logo: group.logo,
            coverImage: group.coverImage,
            admins: group.admins,
            members: group.members,
            memberCount: group.members?.length || 0,
            joinRequests: group.joinRequests,
            joinRequestCount: group.joinRequests?.length || 0,
            createdAt: group.createdAt,
        }));

        res.status(200).json({
            success: true,
            count: lightGroups.length,
            groups: lightGroups
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get featured group (most members, optionally excluding user's groups)
// @route   GET /api/groups/featured?excludeUser=<userId>
// @access  Public
exports.getFeaturedGroup = async (req, res) => {
    try {
        const pipeline = [];

        // If excludeUser is provided, filter out groups the user is already in
        // Note: joinRequests are NOT excluded so user can see groups they've requested
        if (req.query.excludeUser) {
            const mongoose = require('mongoose');
            const userId = new mongoose.Types.ObjectId(req.query.excludeUser);
            pipeline.push({
                $match: {
                    "members.user": { $nin: [userId] },
                    admins: { $nin: [userId] }
                }
            });
        }

        pipeline.push(
            {
                $addFields: {
                    memberCount: { $size: { $ifNull: ['$members', []] } }
                }
            },
            { $sort: { memberCount: -1 } },
            { $limit: 1 }
        );

        const result = await Group.aggregate(pipeline);

        if (!result || result.length === 0) {
            return res.status(404).json({ success: false, error: 'No groups found' });
        }

        // Populate creator info
        const featured = await Group.populate(result[0], {
            path: 'creator',
            select: 'name avatar'
        });

        res.status(200).json({
            success: true,
            data: {
                ...featured,
                memberCount: result[0].memberCount
            }
        });
    } catch (err) {
        console.error('Get Featured Group Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get single group
// @route   GET /api/groups/:id
// @access  Public
exports.getGroup = async (req, res) => {
    try {
        let group;
        const id = req.params.id;

        // Check if ID is a valid MongoDB ObjectId or our custom slug-groupId format
        if (id.match(/^[0-9a-fA-F]{24}$/)) {
            group = await Group.findById(id);
        } else {
            // Extract groupId from the end (last 6 characters)
            const groupId = id.split('-').pop();
            group = await Group.findOne({ groupId: groupId });
        }

        if (!group) {
            return res.status(404).json({ success: false, error: 'Group not found' });
        }

        // Check if the requesting user is a member, admin, or creator
        const userId = req.user.id;
        const isMember = group.members.some(m => (m.user?._id || m.user || m).toString() === userId);
        const isAdmin = group.admins.some(a => (a._id || a).toString() === userId);
        const isCreator = group.creator.toString() === userId;
        const hasRequested = group.joinRequests.some(r => (r.user?._id || r.user || r).toString() === userId);

        if (!isMember && !isAdmin && !isCreator) {
            return res.status(403).json({
                success: false,
                notMember: true,
                hasRequested,
                group: {
                    _id: group._id,
                    name: group.name,
                    groupId: group.groupId,
                    description: group.description,
                    privacy: group.privacy,
                    logo: group.logo,
                    coverImage: group.coverImage,
                    memberCount: group.members?.length || 0,
                },
                error: 'You are not a member of this group'
            });
        }

        // Populate both admins for the about section, and announcements for the sidebar
        await group.populate([
            { path: 'admins', select: 'name avatar userId' },
            { path: 'announcements.author', select: 'name avatar userId' }
        ]);

        const groupObj = group.toObject();

        res.status(200).json({
            success: true,
            group: {
                _id: groupObj._id,
                name: groupObj.name,
                groupId: groupObj.groupId,
                category: groupObj.category,
                description: groupObj.description,
                privacy: groupObj.privacy,
                logo: groupObj.logo,
                coverImage: groupObj.coverImage,
                website: groupObj.website,
                tags: groupObj.tags,
                rules: groupObj.rules,
                announcements: groupObj.announcements,
                creator: groupObj.creator,
                admins: groupObj.admins,
                memberCount: groupObj.members?.length || 0,
                members: groupObj.members,
                joinRequestCount: groupObj.joinRequests?.length || 0,
                createdAt: groupObj.createdAt,
            }
        });
    } catch (err) {
        console.error('Get Group Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};
// @desc    Update group details
// @route   PUT /api/groups/:id
// @access  Private/Admin
exports.updateGroup = async (req, res) => {
    try {
        let group;
        const id = req.params.id;

        // Support both MongoDB ID and slug format
        if (id.match(/^[0-9a-fA-F]{24}$/)) {
            group = await Group.findById(id);
        } else {
            const groupId = id.split('-').pop();
            group = await Group.findOne({ groupId });
        }

        if (!group) {
            return res.status(404).json({ success: false, error: 'Group not found' });
        }

        // Robust Admin Check: Creator or inside admins array
        const isCreator = group.creator.toString() === req.user.id;
        const isAdmin = group.admins.some(adminId => adminId.toString() === req.user.id);

        if (!isCreator && !isAdmin) {
            return res.status(403).json({ success: false, error: 'Not authorized to update this group' });
        }

        // Update the group
        group = await Group.findByIdAndUpdate(group._id, req.body, {
            new: true,
            runValidators: true
        });

        // Populate populated fields for frontend
        await group.populate([
            { path: 'admins', select: 'name avatar userId' },
            { path: 'announcements.author', select: 'name avatar userId' }
        ]);

        res.status(200).json({
            success: true,
            group
        });
    } catch (err) {
        console.error('Update Group Error:', err);
        res.status(400).json({ success: false, error: err.message || 'Error updating group' });
    }
};


// @desc    Join a group
// @route   PUT /api/groups/:id/join
// @access  Private
exports.joinGroup = async (req, res) => {
    try {
        let group;
        const id = req.params.id;

        if (id.match(/^[0-9a-fA-F]{24}$/)) {
            group = await Group.findById(id);
        } else {
            const groupId = id.split('-').pop();
            group = await Group.findOne({ groupId: groupId });
        }

        if (!group) {
            return res.status(404).json({ success: false, error: 'Group not found' });
        }

        const userId = req.user.id;

        // Check if user is already a member
        if (group.members.some(m => (m.user?._id || m.user || m).toString() === userId)) {
            return res.status(400).json({ success: false, error: 'Already a member of this group' });
        }

        if (group.privacy === 'private') {
            // Private group — add to joinRequests
            if (group.joinRequests.some(r => (r.user?._id || r.user || r).toString() === userId)) {
                return res.status(400).json({ success: false, error: 'Join request already pending' });
            }

            group.joinRequests.push({ user: userId, requestedAt: new Date() });
            await group.save();

            // Push group ID to user's requestedGroups
            await User.findByIdAndUpdate(userId, {
                $push: { requestedGroups: { group: group._id, requestedAt: new Date() } }
            });

            return res.status(200).json({
                success: true,
                message: 'Join request sent successfully',
                status: 'requested'
            });
        } else {
            // Public group — add directly to members
            group.members.push({ user: userId, joinedAt: new Date() });
            await group.save();

            // Push group ID to user's joinedGroups
            await User.findByIdAndUpdate(userId, {
                $push: { joinedGroups: { group: group._id, joinedAt: new Date() } }
            });

            return res.status(200).json({
                success: true,
                message: 'Joined group successfully',
                status: 'joined'
            });
        }
    } catch (err) {
        console.error('Join Group Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// Helper to upload image to Cloudinary
const uploadToCloudinary = (file) => {
    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            { folder: 'interview_mate/images' },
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
        .upload(`documents/${fileName}`, file.buffer, {
            contentType: file.mimetype,
            upsert: false
        });

    if (error) throw error;

    const { data: { publicUrl } } = supabase.storage
        .from(process.env.SUPABASE_BUCKET || 'interview_mate')
        .getPublicUrl(`documents/${fileName}`);

    return publicUrl;
};

// @desc    Create a post in a group (admin only)
// @route   POST /api/groups/:id/posts
// @access  Private (Admin only)
exports.createGroupPost = async (req, res) => {
    try {
        let group = req.group;

        if (!group) {
            const id = req.params.id;
            if (id.match(/^[0-9a-fA-F]{24}$/)) {
                group = await Group.findById(id);
            } else {
                const groupId = id.split('-').pop();
                group = await Group.findOne({ groupId });
            }

            if (!group) {
                return res.status(404).json({ success: false, error: 'Group not found' });
            }

            // Manually check if user is an admin if middleware was bypassed
            const isAdmin = group.admins.some(adminId => adminId.toString() === req.user.id.toString());
            if (!isAdmin) {
                return res.status(403).json({ success: false, error: 'Only group admins can create posts' });
            }
        }

        // Process file uploads
        const images = [];
        const files = [];

        if (req.files && req.files.length > 0) {
            console.log(`Processing ${req.files.length} file uploads for group post...`);
            for (const file of req.files) {
                console.log(`File: ${file.originalname}, Mimetype: ${file.mimetype}, Size: ${file.size}`);
                if (file.mimetype.startsWith('image/')) {
                    const url = await uploadToCloudinary(file);
                    console.log('Image uploaded to Cloudinary:', url);
                    images.push(url);
                } else {
                    const url = await uploadToSupabase(file);
                    console.log('File uploaded to Supabase:', url);
                    files.push({
                        name: file.originalname,
                        url: url,
                        size: (file.size / 1024).toFixed(2) + ' KB'
                    });
                }
            }
        } else {
            console.log('No files received in req.files');
        }

        // Parse tags and links from FormData strings
        let tags = req.body.tags || [];
        if (typeof tags === 'string') {
            try {
                tags = JSON.parse(tags);
            } catch (e) {
                tags = tags.split(',').map(tag => tag.trim().replace(/^#/, ''));
            }
        }

        let links = req.body.links || [];
        if (typeof links === 'string') {
            try {
                const parsedLinks = JSON.parse(links);
                if (Array.isArray(parsedLinks)) {
                    links = parsedLinks.map(link => {
                        if (typeof link === 'string') {
                            return { url: link, title: link.split('//').pop().split('/')[0] };
                        }
                        return link;
                    });
                }
            } catch (e) { }
        }

        const audience = group.privacy === 'private' ? 'privateGroup' : 'publicGroup';

        const post = await Post.create({
            author: req.user._id,
            groupId: group._id,
            content: (req.body.content && req.body.content.trim() !== '') ? req.body.content : ' ',
            images,
            files,
            links,
            tags,
            audience
        });

        console.log('Group post created:', post._id, '| Images:', images.length, '| Files:', files.length);

        // Add post to user's posts array and group's posts array
        await User.findByIdAndUpdate(req.user._id, {
            $push: { posts: post._id }
        });
        await Group.findByIdAndUpdate(group._id, {
            $push: { posts: post._id }
        });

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
            const notifications = Array.from(recipients).map(rid => ({
                recipient: rid,
                sender: req.user.id,
                category: 'groups',
                type: 'group_post',
                relatedId: post._id,
                relatedType: 'Post',
                groupId: group.groupId,
                message: `${req.user.name} posted in ${group.name}`
            }));
            const Notification = require('../models/Notification');
            if (global.debugLog) global.debugLog(`📢 Creating ${notifications.length} group post notifications in groupController`);
            await Notification.insertMany(notifications).then(async (docs) => {
                if (global.debugLog) global.debugLog(`✅ Saved ${docs.length} notifications to DB`);
                // Manually trigger socket emission for each notification
                for (const doc of docs) {
                    const populatedNotification = await require('../models/Notification').findById(doc._id)
                        .populate('sender', 'name avatar userId');
                    const { getIO } = require('../utils/socketManager');
                    try {
                        const io = getIO();
                        if (global.debugLog) global.debugLog(`🔌 Socket emitting to ${doc.recipient} from groupController`);
                        io.to(doc.recipient.toString()).emit('new_notification', populatedNotification);
                    } catch (e) {
                         if (global.debugLog) global.debugLog(`❌ Socket error in groupController: ${e.message}`);
                    }
                }
            }).catch(err => {
                if (global.debugLog) global.debugLog(`❌ insertMany error in groupController: ${err.message}`);
            });
        }

        const populatedPost = await Post.findById(post._id)
            .populate('author', 'name avatar role userId headline')
            .populate('groupId', 'name groupId logo');

        res.status(201).json({
            success: true,
            data: populatedPost
        });
    } catch (err) {
        console.error('Create Group Post Error:', err);
        if (err.name === 'ValidationError') {
            const messages = Object.values(err.errors).map(val => val.message);
            return res.status(400).json({ success: false, error: messages.join(', ') });
        }
        res.status(500).json({ success: false, error: err.message || 'Server Error' });
    }
};

// @desc    Get all posts for a group
// @route   GET /api/groups/:id/posts
// @access  Public
exports.getGroupPosts = async (req, res) => {
    try {
        const id = req.params.id;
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

        const posts = await Post.find({ groupId: group._id })
            .populate('author', 'name avatar role userId headline')
            .populate('groupId', 'name groupId logo')
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            count: posts.length,
            data: posts
        });
    } catch (err) {
        console.error('Get Group Posts Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get group members (admins + members)
// @route   GET /api/groups/:id/members
exports.getGroupMembers = async (req, res) => {
    try {
        let group = req.group;

        if (!group) {
            const id = req.params.id;
            if (id.match(/^[0-9a-fA-F]{24}$/)) {
                group = await Group.findById(id);
            } else {
                const groupId = id.split('-').pop();
                group = await Group.findOne({ groupId });
            }
        }

        if (!group) {
            return res.status(404).json({ success: false, error: 'Group not found' });
        }

        // Populate admins and members with detailed user info
        await group.populate([
            { path: 'admins', select: 'name avatar headline education userId createdAt isOnline lastSeen' },
            { path: 'members.user', select: 'name avatar headline education userId createdAt isOnline lastSeen' }
        ]);

        // Separate admins from regular members, trying to find joinedAt for admins too
        const adminIds = group.admins.map(a => a._id.toString());

        const adminsWithJoinedAt = (group.admins || []).map(admin => {
            const adminObj = admin.toObject ? admin.toObject() : admin;
            // Admin is often also in the members array
            const membership = (group.members || []).find(m => m.user && m.user._id.toString() === admin._id.toString());
            return {
                ...adminObj,
                joinedAt: membership ? membership.joinedAt : admin.createdAt
            };
        });

        const regularMembers = group.members
            .filter(m => m.user)
            .map(m => {
                const u = m.user.toObject ? m.user.toObject() : m.user;
                return { ...u, joinedAt: m.joinedAt };
            })
            .filter(m => !adminIds.includes(m._id.toString()));

        res.status(200).json({
            success: true,
            admins: adminsWithJoinedAt,
            members: regularMembers,
            totalCount: group.members.length
        });
    } catch (err) {
        console.error('Get Group Members Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get recent group members
// @route   GET /api/groups/:id/members/recent
// @access  Private
exports.getRecentGroupMembers = async (req, res) => {
    try {
        let group = req.group;

        if (!group) {
            const id = req.params.id;
            if (id.match(/^[0-9a-fA-F]{24}$/)) {
                group = await Group.findById(id);
            } else {
                const groupId = id.split('-').pop();
                group = await Group.findOne({ groupId });
            }
        }

        if (!group) {
            return res.status(404).json({ success: false, error: 'Group not found' });
        }

        // Sort members by joinedAt descending and take top 5
        const sortedMembers = [...group.members]
            .sort((a, b) => new Date(b.joinedAt) - new Date(a.joinedAt))
            .slice(0, 5);

        // Populate the user info for these members
        const populatedGroup = await Group.populate(
            { members: sortedMembers },
            { path: 'members.user', select: 'name avatar headline education userId createdAt isOnline lastSeen' }
        );

        const recentMembers = populatedGroup.members
            .filter(m => m.user)
            .map(m => {
                const u = m.user.toObject ? m.user.toObject() : m.user;
                return { ...u, joinedAt: m.joinedAt };
            });

        res.status(200).json({
            success: true,
            data: recentMembers,
            count: recentMembers.length
        });
    } catch (err) {
        console.error('Get Recent Members Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get group join requests
// @route   GET /api/groups/:id/requests
// @access  Private
exports.getGroupJoinRequests = async (req, res) => {
    try {
        let group = req.group;

        if (!group) {
            const id = req.params.id;
            if (id.match(/^[0-9a-fA-F]{24}$/)) {
                group = await Group.findById(id);
            } else {
                const groupId = id.split('-').pop();
                group = await Group.findOne({ groupId });
            }

            if (!group) {
                return res.status(404).json({ success: false, error: 'Group not found' });
            }

            // Manually check if user is an admin if middleware was bypassed
            const isAdmin = group.admins.some(adminId => adminId.toString() === req.user.id.toString());
            if (!isAdmin) {
                return res.status(403).json({ success: false, error: 'Only group admins can see join requests' });
            }
        }

        // Populate joinRequests ONLY
        await group.populate([
            { path: 'joinRequests.user', select: 'name avatar role headline education userId createdAt' }
        ]);

        const requests = (group.joinRequests || [])
            .filter(r => r.user)
            .map(r => {
                const u = r.user.toObject ? r.user.toObject() : r.user;
                return { ...u, requestedAt: r.requestedAt };
            });

        res.status(200).json({
            success: true,
            joinRequests: requests,
            count: requests.length
        });
    } catch (err) {
        console.error('Get Join Requests Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Approve join request
// @route   PUT /api/groups/:id/requests/:userId/approve
// @access  Private (Admin only)
exports.approveJoinRequest = async (req, res) => {
    try {
        let group = req.group;
        const userId = req.params.userId;

        if (!group) {
            const id = req.params.id;
            if (id.match(/^[0-9a-fA-F]{24}$/)) {
                group = await Group.findById(id);
            } else {
                const groupId = id.split('-').pop();
                group = await Group.findOne({ groupId });
            }

            if (!group) {
                return res.status(404).json({ success: false, error: 'Group not found' });
            }

            // Manually check if user is an admin if middleware was bypassed
            const isAdmin = group.admins.some(adminId => adminId.toString() === req.user.id.toString());
            if (!isAdmin) {
                return res.status(403).json({ success: false, error: 'Only group admins can approve requests' });
            }
        }

        // 1. Remove user from joinRequests of Group
        const requestIndex = group.joinRequests.findIndex(
            r => (r.user?._id || r.user || r).toString() === userId
        );

        if (requestIndex === -1) {
            return res.status(404).json({ success: false, error: 'Join request not found' });
        }

        group.joinRequests.splice(requestIndex, 1);

        // 2. Add user to members of Group
        group.members.push({ user: userId, joinedAt: new Date() });
        await group.save();

        // 3. Update User document: remove from requestedGroups, add to joinedGroups
        await User.findByIdAndUpdate(userId, {
            $pull: { requestedGroups: { group: group._id } },
            $push: { joinedGroups: { group: group._id, joinedAt: new Date() } }
        });

        res.status(200).json({
            success: true,
            message: 'Join request approved successfully'
        });
    } catch (err) {
        console.error('Approve Join Request Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Reject join request
// @route   DELETE /api/groups/:id/requests/:userId/reject
// @access  Private (Admin only)
exports.rejectJoinRequest = async (req, res) => {
    try {
        let group = req.group;
        const userId = req.params.userId;

        if (!group) {
            const id = req.params.id;
            if (id.match(/^[0-9a-fA-F]{24}$/)) {
                group = await Group.findById(id);
            } else {
                const groupId = id.split('-').pop();
                group = await Group.findOne({ groupId });
            }

            if (!group) {
                return res.status(404).json({ success: false, error: 'Group not found' });
            }

            // Manually check if user is an admin if middleware was bypassed
            const isAdmin = group.admins.some(adminId => adminId.toString() === req.user.id.toString());
            if (!isAdmin) {
                return res.status(403).json({ success: false, error: 'Only group admins can reject requests' });
            }
        }

        // 1. Remove user from joinRequests of Group
        const requestIndex = group.joinRequests.findIndex(
            r => (r.user?._id || r.user || r).toString() === userId
        );

        if (requestIndex === -1) {
            return res.status(404).json({ success: false, error: 'Join request not found' });
        }

        group.joinRequests.splice(requestIndex, 1);
        await group.save();

        // 2. Remove group from requestedGroups of User
        await User.findByIdAndUpdate(userId, {
            $pull: { requestedGroups: { group: group._id } }
        });

        res.status(200).json({
            success: true,
            message: 'Join request rejected successfully'
        });
    } catch (err) {
        console.error('Reject Join Request Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Remove a member from a group (with reason)
// @route   DELETE /api/groups/:id/members/:userId
// @access  Private (Admin only)
exports.removeMember = async (req, res, next) => {
    try {
        const { id, userId } = req.params;

        let group;
        if (id.match(/^[0-9a-fA-F]{24}$/)) {
            group = await Group.findById(id);
        } else {
            const groupIdList = id.split('-');
            const customGroupId = groupIdList[groupIdList.length - 1];
            group = await Group.findOne({ groupId: customGroupId });
        }

        if (!group) {
            return res.status(404).json({ success: false, error: 'Group not found' });
        }

        // Must be an admin to remove a member
        const isAdmin = group.admins.some(adminIndex => adminIndex.toString() === req.user.id.toString());
        if (!isAdmin) {
            return res.status(401).json({ success: false, error: 'Not authorized to remove members' });
        }

        // Cannot remove yourself with this endpoint (maybe add leaveGroup for that)
        if (userId === req.user.id.toString()) {
            return res.status(400).json({ success: false, error: 'Cannot remove yourself' });
        }

        const memberIndex = group.members.findIndex(m => (m.user?._id || m.user || m).toString() === userId);
        if (memberIndex === -1) {
            return res.status(404).json({ success: false, error: 'User is not a member of this group' });
        }

        group.members.splice(memberIndex, 1);

        // Remove from admins if they are an admin
        const adminIndex = group.admins.findIndex(a => a.toString() === userId);
        if (adminIndex !== -1) {
            group.admins.splice(adminIndex, 1);
        }

        await group.save();

        await User.findByIdAndUpdate(userId, {
            $pull: { joinedGroups: { group: group._id } }
        });

        res.status(200).json({ success: true, data: { userId } });
    } catch (err) {
        console.error('Remove member error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};
