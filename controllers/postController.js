const Post = require('../models/Post');
const User = require('../models/User');
const { createNotification } = require('./notificationController');
const Comment = require('../models/Comment');
const supabase = require('../config/supabase');
const { cloudinary } = require('../config/cloudinary');
const streamifier = require('streamifier');
const Group = require('../models/Group');
const Repost = require('../models/Repost');
// Helper to upload to Cloudinary (Images)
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

// Helper to upload to Supabase (Documents)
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

// @desc    Get all posts
// @route   GET /api/posts
// @access  Private
exports.getPosts = async (req, res, next) => {
    try {
        const posts = await Post.find({ groupId: { $eq: null } })
            .populate('author', 'name avatar role userId headline isOnline')
            .lean();
        console.log("posts.length:", posts.length);
        const reposts = await Repost.find({})
            .populate('userId', 'name avatar role userId headline isOnline')
            .populate({
                path: 'repostId',
                populate: [
                    { path: 'author', select: 'name avatar role userId headline isOnline' },
                    { path: 'groupId', select: 'name description coverImage logo privacy members admins joinRequests category website tags createdAt groupId' }
                ]
            })
            .lean();

        const formattedReposts = reposts.map(r => {
            if (!r.repostId) return null;
            return {
                ...r.repostId,
                _id: r._id, // Set the repost's ID as the main ID for the feed item
                isRepost: true,
                repostUser: r.userId,
                repostContent: r.repostContent,
                createdAt: r.createdAt, // Sort by repost time
                originalPostId: r.repostId._id
            };
        }).filter(r => r !== null);

        const feed = [...posts, ...formattedReposts]
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

        res.status(200).json({
            success: true,
            count: feed.length,
            data: feed
        });
    } catch (err) {
        console.error('getPosts error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get single post
// @route   GET /api/posts/:id
// @access  Private
exports.getPost = async (req, res, next) => {
    try {
        const post = await Post.findById(req.params.id)
            .populate('author', 'name avatar role userId isOnline')
            .populate({
                path: 'groupId',
                select: 'name description coverImage logo privacy members admins joinRequests category website tags createdAt groupId',
                populate: {
                    path: 'admins',
                    select: 'name avatar userId isOnline'
                }
            });

        if (!post) {
            return res.status(404).json({ success: false, error: 'Post not found' });
        }

        res.status(200).json({
            success: true,
            data: post
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get comments for a single post
// @route   GET /api/posts/:id/comments
// @access  Private
exports.getPostComments = async (req, res, next) => {
    try {
        const post = await Post.findById(req.params.id).populate({
            path: 'comments',
            options: { sort: { createdAt: -1 } },
            populate: [
                { path: 'user', select: 'name avatar role userId isOnline' },
                { path: 'replies.user', select: 'name avatar role userId isOnline' }
            ]
        });

        if (!post) {
            return res.status(404).json({ success: false, error: 'Post not found' });
        }

        res.status(200).json({
            success: true,
            data: post.comments
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Create new post
// @route   POST /api/posts
// @access  Private
exports.createPost = async (req, res, next) => {
    try {
        console.log('--- POST CREATION START (Supabase + Cloudinary) ---');

        // Add user to req.body
        req.body.author = req.user.id;

        const images = [];
        const files = [];

        // Manual upload processing
        if (req.files && req.files.length > 0) {
            console.log(`Processing ${req.files.length} uploads...`);

            for (const file of req.files) {
                if (file.mimetype.startsWith('image/')) {
                    // Upload image to Cloudinary
                    console.log(`Uploading image to Cloudinary: ${file.originalname}`);
                    const url = await uploadToCloudinary(file);
                    images.push(url);
                } else {
                    // Upload document to Supabase
                    console.log(`Uploading file to Supabase: ${file.originalname}`);
                    const url = await uploadToSupabase(file);
                    files.push({
                        name: file.originalname,
                        url: url,
                        size: (file.size / 1024).toFixed(2) + ' KB'
                    });
                }
            }
        }

        req.body.images = images;
        req.body.files = files;

        // Parse tags and links from FormData strings
        if (typeof req.body.tags === 'string') {
            try {
                req.body.tags = JSON.parse(req.body.tags);
            } catch (e) {
                req.body.tags = req.body.tags.split(',').map(tag => tag.trim().replace(/^#/, ''));
            }
        }

        if (typeof req.body.links === 'string') {
            try {
                const parsedLinks = JSON.parse(req.body.links);
                if (Array.isArray(parsedLinks)) {
                    req.body.links = parsedLinks.map(link => {
                        if (typeof link === 'string') {
                            return { url: link, title: link.split('//').pop().split('/')[0] };
                        }
                        return link;
                    });
                }
            } catch (e) { }
        }
        if (req.body.groupId) {
            const group = await Group.findById(req.body.groupId);
            if (!group) {
                return res.status(404).json({ success: false, error: 'Group not found' });
            }
            // Set audience based on group privacy
            req.body.audience = group.privacy === 'private' ? 'privateGroup' : 'publicGroup';
        }

        const postFields = {
            author: req.user._id,
            groupId: req.body.groupId || null,
            content: (req.body.content && req.body.content.trim() !== '') ? req.body.content : ' ',
            images: req.body.images || [],
            files: req.body.files || [],
            links: req.body.links || [],
            tags: req.body.tags || [],
            audience: req.body.audience || 'Anyone'
        };

        const post = await Post.create(postFields);
        console.log('Post created in DB:', post._id);

        if (req.body.groupId) {
            await Group.findByIdAndUpdate(req.body.groupId, {
                $push: { posts: post._id }
            });
        }
        // Add post to user's posts array
        await User.findByIdAndUpdate(req.user._id, {
            $push: { posts: post._id }
        });

        if (global.debugLog) {
            global.debugLog(`📝 createPost: id=${post._id}, groupId=${req.body.groupId || 'none'}`);
        }

        // Trigger notifications
        if (!req.body.groupId) {
            const author = await User.findById(req.user._id).populate('followers', '_id');
            const followerIds = author.followers.map(f => f._id);
            
            if (followerIds.length > 0) {
                const notifications = followerIds.map(fid => ({
                    recipient: fid,
                    sender: req.user.id,
                    category: 'social',
                    type: 'new_post_following',
                    relatedId: post._id,
                    relatedType: 'Post',
                    message: `${req.user.name} shared a new post`
                }));
                const Notification = require('../models/Notification');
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
        } else {
            // Notifications for all group members
            const group = await Group.findById(req.body.groupId);
            if (group) {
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
                    if (global.debugLog) global.debugLog(`📢 Creating ${notifications.length} group post notifications`);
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
                        if (global.debugLog) global.debugLog(`❌ insertMany error: ${err.message}`);
                    });
                }
            }
        }

        const populatedPost = await Post.findById(post._id).populate('author', 'name avatar role userId isOnline');

        res.status(201).json({
            success: true,
            data: populatedPost
        });
    } catch (err) {
        console.error('POST CREATION ERROR:', err);

        // Handle Mongoose validation errors
        if (err.name === 'ValidationError') {
            const messages = Object.values(err.errors).map(val => val.message);
            return res.status(400).json({
                success: false,
                error: messages.join(', ')
            });
        }

        res.status(500).json({ success: false, error: err.message || 'Server Error' });
    }
};

// @desc    Update post
// @route   PUT /api/posts/:id
// @access  Private
exports.updatePost = async (req, res, next) => {
    try {
        let post = await Post.findById(req.params.id);

        if (!post) {
            return res.status(404).json({ success: false, error: 'Post not found' });
        }

        // Make sure user is post author
        if (post.author.toString() !== req.user.id && req.user.role !== 'admin') {
            return res.status(401).json({ success: false, error: 'Not authorized to update this post' });
        }

        post = await Post.findByIdAndUpdate(req.params.id, req.body, {
            returnDocument: 'after',
            runValidators: true
        }).populate('author', 'name avatar role userId isOnline');

        res.status(200).json({
            success: true,
            data: post
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Delete post
// @route   DELETE /api/posts/:id
// @access  Private
exports.deletePost = async (req, res, next) => {
    try {
        const post = await Post.findById(req.params.id);

        if (!post) {
            return res.status(404).json({ success: false, error: 'Post not found' });
        }

        // Authorization check
        let isAuthorized = post.author.toString() === req.user.id || req.user.role === 'admin';

        // Check if user is an admin of the group the post belongs to
        if (!isAuthorized && post.groupId) {
            const group = await Group.findById(post.groupId);
            if (group && group.admins.some(adminId => adminId.toString() === req.user.id)) {
                isAuthorized = true;
            }
        }

        if (!isAuthorized) {
            return res.status(401).json({ success: false, error: 'Not authorized to delete this post' });
        }

        await post.deleteOne();

        // Remove post from user's posts array
        await User.findByIdAndUpdate(post.author, {
            $pull: { posts: post._id }
        });

        // Also remove from group's posts array if it was a group post
        if (post.groupId) {
            await Group.findByIdAndUpdate(post.groupId, {
                $pull: { posts: post._id }
            });
        }

        res.status(200).json({
            success: true,
            data: {}
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Like/Unlike post
// @route   PUT /api/posts/:id/like
// @access  Private
exports.likePost = async (req, res, next) => {
    try {
        console.log(`👍 likePost called for post: ${req.params.id} by user: ${req.user.id}`);
        const post = await Post.findById(req.params.id);

        if (!post) {
            return res.status(404).json({ success: false, error: 'Post not found' });
        }

        // Check if the post has already been liked by this user
        const alreadyLiked = post.likes.includes(req.user.id);

        if (alreadyLiked) {
            // Unlike
            post.likes = post.likes.filter(id => id.toString() !== req.user.id);
        } else {
            // Like
            post.likes.push(req.user.id);
        }

        await post.save();

        // Notification logic
        if (!alreadyLiked) {
            if (post.groupId) {
                if (global.debugLog) global.debugLog(`🔍 Finding group for post: ${post._id}`);
                const group = await Group.findById(post.groupId);
                if (group) {
                    if (global.debugLog) global.debugLog(`🏢 Group found: ${group.name} (${group.groupId}) - Notifying all members`);
                    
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

                    // Add author if not listed and not the liker
                    if (post.author && post.author.toString() !== req.user.id) recipients.add(post.author.toString());

                    if (recipients.size > 0) {
                        const notifications = Array.from(recipients).map(rid => ({
                            recipient: rid,
                            sender: req.user.id,
                            category: 'groups',
                            type: 'group_like',
                            relatedId: post._id,
                            relatedType: 'Post',
                            groupId: group.groupId,
                            message: rid === post.author.toString() 
                                ? `${req.user.name} liked your post` 
                                : `${req.user.name} liked a post in ${group.name}`
                        }));

                        const NotificationModel = require('../models/Notification');
                        if (global.debugLog) global.debugLog(`📢 Creating ${notifications.length} notifications for group like`);
                        
                        await NotificationModel.insertMany(notifications).then(async (docs) => {
                            if (global.debugLog) global.debugLog(`✅ Saved ${docs.length} notifications to DB`);
                            const { getIO } = require('../utils/socketManager');
                            let io;
                            try { io = getIO(); } catch (e) {}
                            
                            if (io) {
                                for (const doc of docs) {
                                    const populatedNotification = await NotificationModel.findById(doc._id)
                                        .populate('sender', 'name avatar userId');
                                    io.to(doc.recipient.toString()).emit('new_notification', populatedNotification);
                                }
                            }
                        });
                    }
                } else {
                    if (global.debugLog) global.debugLog(`⚠️ Group not found for ID: ${post.groupId}`);
                }
            } else if (post.author.toString() !== req.user.id) {
                // Regular post notification
                await createNotification({
                    recipient: post.author,
                    sender: req.user.id,
                    category: 'social',
                    type: 'like_post',
                    relatedId: post._id,
                    relatedType: 'Post',
                    message: `${req.user.name} liked your post`
                });
            }
        }

        res.status(200).json({
            success: true,
            data: post.likes
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get users who liked a post
// @route   GET /api/posts/:id/likes
// @access  Private
exports.getPostLikes = async (req, res, next) => {
    try {
        const post = await Post.findById(req.params.id)
            .populate('likes', 'name avatar role userId headline isOnline');

        if (!post) {
            return res.status(404).json({ success: false, error: 'Post not found' });
        }

        res.status(200).json({
            success: true,
            data: post.likes
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Add comment to post
// @route   POST /api/posts/:id/comment
// @access  Private
exports.addComment = async (req, res, next) => {
    try {
        const post = await Post.findById(req.params.id);

        if (!post) {
            return res.status(404).json({ success: false, error: 'Post not found' });
        }

        const comment = await Comment.create({
            post: req.params.id,
            user: req.user.id,
            text: req.body.text
        });

        // Add comment ID to post
        post.comments.unshift(comment._id);
        await post.save();

        // Notification logic
        if (post.groupId) {
            if (global.debugLog) global.debugLog(`🔍 Finding group for comment on post: ${post._id}`);
            const group = await Group.findById(post.groupId);
            if (group) {
                if (global.debugLog) global.debugLog(`🏢 Group found: ${group.name} (${group.groupId}) - Notifying all members`);
                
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

                // Add author if not listed and not the commentator
                if (post.author && post.author.toString() !== req.user.id) recipients.add(post.author.toString());

                if (recipients.size > 0) {
                    const notifications = Array.from(recipients).map(rid => ({
                        recipient: rid,
                        sender: req.user.id,
                        category: 'groups',
                        type: 'group_comment',
                        relatedId: post._id,
                        relatedType: 'Post',
                        groupId: group.groupId,
                        message: rid === post.author.toString() 
                            ? `${req.user.name} commented on your post` 
                            : `${req.user.name} commented in ${group.name}`
                    }));

                    const NotificationModel = require('../models/Notification');
                    if (global.debugLog) global.debugLog(`📢 Creating ${notifications.length} notifications for group comment`);
                    
                    await NotificationModel.insertMany(notifications).then(async (docs) => {
                        if (global.debugLog) global.debugLog(`✅ Saved ${docs.length} notifications to DB`);
                        const { getIO } = require('../utils/socketManager');
                        let io;
                        try { io = getIO(); } catch (e) {}
                        
                        if (io) {
                            for (const doc of docs) {
                                const populatedNotification = await NotificationModel.findById(doc._id)
                                    .populate('sender', 'name avatar userId');
                                io.to(doc.recipient.toString()).emit('new_notification', populatedNotification);
                            }
                        }
                    });
                }
            } else {
                if (global.debugLog) global.debugLog(`⚠️ Group not found for ID: ${post.groupId}`);
            }
        } else if (post.author.toString() !== req.user.id) {
            // Regular post notification
            await createNotification({
                recipient: post.author,
                sender: req.user.id,
                category: 'social',
                type: 'comment_post',
                relatedId: post._id,
                relatedType: 'Post',
                message: `${req.user.name} commented on your post`
            });
        }

        // Get the full comments list with population to return to frontend
        const updatedPost = await Post.findById(req.params.id).populate({
            path: 'comments',
            options: { sort: { createdAt: -1 } },
            populate: { path: 'user', select: 'name avatar role userId isOnline' }
        });

        res.status(200).json({
            success: true,
            data: updatedPost.comments
        });
    } catch (err) {
        console.error('ADD COMMENT ERROR:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Like/Unlike comment
// @route   PUT /api/posts/comment/:commentId/like
// @access  Private
exports.likeComment = async (req, res, next) => {
    try {
        const comment = await Comment.findById(req.params.commentId);

        if (!comment) {
            return res.status(404).json({ success: false, error: 'Comment not found' });
        }

        // Check if already liked
        const alreadyLiked = comment.likes.includes(req.user.id);

        if (alreadyLiked) {
            comment.likes = comment.likes.filter(id => id.toString() !== req.user.id);
        } else {
            comment.likes.push(req.user.id);
        }

        await comment.save();

        res.status(200).json({
            success: true,
            data: {
                commentId: req.params.commentId,
                likes: comment.likes,
                postId: comment.post
            }
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Add reply to comment
// @route   POST /api/posts/comment/:commentId/reply
// @access  Private
exports.addReply = async (req, res, next) => {
    try {
        const comment = await Comment.findById(req.params.commentId);

        if (!comment) {
            return res.status(404).json({ success: false, error: 'Comment not found' });
        }

        const newReply = {
            user: req.user.id,
            text: req.body.text
        };

        comment.replies.push(newReply);
        await comment.save();

        // Populate to return updated comment to frontend
        const populatedComment = await Comment.findById(req.params.commentId)
            .populate('user', 'name avatar role userId isOnline')
            .populate('replies.user', 'name avatar role userId isOnline');

        res.status(200).json({
            success: true,
            data: populatedComment
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Repost a post
// @route   POST /api/posts/:id/repost
// @access  Private
exports.repostPost = async (req, res, next) => {
    try {
        const post = await Post.findById(req.params.id);
        if (!post) {
            return res.status(404).json({ success: false, error: 'Post not found' });
        }

        // Check if user already reposted this post
        const alreadyReposted = await Repost.findOne({ userId: req.user.id, repostId: post._id });
        if (alreadyReposted) {
            return res.status(400).json({ success: false, error: 'Post is already been posted by you' });
        }

        const repost = await Repost.create({
            userId: req.user.id,
            repostId: post._id,
            repostContent: req.body.repostContent || ''
        });

        await User.findByIdAndUpdate(req.user.id, {
            $push: { reposts: repost._id }
        });

        const newRepost = await Repost.findById(repost._id)
            .populate('userId', 'name avatar role userId headline isOnline')
            .populate({
                path: 'repostId',
                populate: [
                    { path: 'author', select: 'name avatar role userId headline isOnline' },
                    { path: 'groupId', select: 'name description coverImage logo privacy members admins joinRequests category website tags createdAt groupId' }
                ]
            })
            .lean();

        const formattedRepost = {
            ...newRepost.repostId,
            _id: newRepost._id,
            isRepost: true,
            repostUser: newRepost.userId,
            repostContent: newRepost.repostContent,
            createdAt: newRepost.createdAt,
            originalPostId: newRepost.repostId._id
        };

        res.status(201).json({
            success: true,
            data: formattedRepost
        });
    } catch (err) {
        console.error('Repost Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Delete a repost
// @route   DELETE /api/posts/repost/:id
// @access  Private
exports.deleteRepost = async (req, res, next) => {
    try {
        const repost = await Repost.findById(req.params.id);

        if (!repost) {
            return res.status(404).json({ success: false, error: 'Repost not found' });
        }

        // Make sure user owns the repost
        if (repost.userId.toString() !== req.user.id) {
            return res.status(401).json({ success: false, error: 'Not authorized to delete this repost' });
        }

        await repost.deleteOne();

        // Remove from user's reposts array
        await User.findByIdAndUpdate(req.user.id, {
            $pull: { reposts: req.params.id }
        });

        res.status(200).json({
            success: true,
            data: {}
        });
    } catch (err) {
        console.error('Delete Repost Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};
// @desc    Share a post (increment share count)
// @route   PUT /api/posts/:id/share
// @access  Private
exports.sharePost = async (req, res, next) => {
    try {
        const { count } = req.body;
        const post = await Post.findByIdAndUpdate(
            req.params.id,
            { $inc: { shareCount: count || 1 } },
            { new: true }
        );

        if (!post) {
            return res.status(404).json({ success: false, error: 'Post not found' });
        }

        res.status(200).json({
            success: true,
            data: post.shareCount
        });
    } catch (err) {
        console.error('Share Post Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Save/Unsave post
// @route   PUT /api/posts/:id/save
// @access  Private
exports.toggleSavePost = async (req, res, next) => {
    try {
        const user = await User.findById(req.user.id);
        const post = await Post.findById(req.params.id);

        if (!post) {
            return res.status(404).json({ success: false, error: 'Post not found' });
        }

        const alreadySaved = user.savedPosts.includes(req.params.id);

        if (alreadySaved) {
            // Unsave
            user.savedPosts = user.savedPosts.filter(id => id.toString() !== req.params.id);
        } else {
            // Save
            user.savedPosts.push(req.params.id);
        }

        await user.save();

        res.status(200).json({
            success: true,
            message: alreadySaved ? 'Post unsaved' : 'Post saved',
            isSaved: !alreadySaved
        });
    } catch (err) {
        console.error('Toggle Save Post Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get all saved posts for current user
// @route   GET /api/posts/saved
// @access  Private
exports.getSavedPosts = async (req, res, next) => {
    try {
        const user = await User.findById(req.user.id).populate({
            path: 'savedPosts',
            populate: [
                { path: 'author', select: 'name avatar role userId headline isOnline' },
                { path: 'groupId', select: 'name logo' }
            ]
        });

        res.status(200).json({
            success: true,
            count: user.savedPosts.length,
            data: user.savedPosts
        });
    } catch (err) {
        console.error('Get Saved Posts Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};
