const User = require('../models/User');
const { cloudinary } = require('../config/cloudinary');
const supabase = require('../config/supabase');
const pdf = require('pdf-parse');

// @desc    Follow a user
// @route   PUT /api/users/:id/follow
// @access  Private
exports.followUser = async (req, res) => {
    try {
        const userToFollow = await User.findById(req.params.id);
        const currentUser = await User.findById(req.user.id);

        if (!userToFollow) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        if (req.params.id === req.user.id) {
            return res.status(400).json({ success: false, error: 'You cannot follow yourself' });
        }

        // Block check
        if (userToFollow.blockedUsers?.includes(req.user.id)) {
            return res.status(403).json({ success: false, error: 'This user has blocked you', blocked: true });
        }
        if (currentUser.blockedUsers?.includes(req.params.id)) {
            return res.status(403).json({ success: false, error: 'You have blocked this user. Unblock them first.', blocked: true });
        }

        if (currentUser.following.includes(req.params.id)) {
            return res.status(400).json({ success: false, error: 'You are already following this user' });
        }

        await userToFollow.updateOne({ $push: { followers: req.user.id } });
        await currentUser.updateOne({ $push: { following: req.params.id } });

        res.status(200).json({
            success: true,
            message: 'User has been followed'
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Unfollow a user
// @route   PUT /api/users/:id/unfollow
// @access  Private
exports.unfollowUser = async (req, res) => {
    try {
        const userToUnfollow = await User.findById(req.params.id);
        const currentUser = await User.findById(req.user.id);

        if (!userToUnfollow) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        if (req.params.id === req.user.id) {
            return res.status(400).json({ success: false, error: 'You cannot unfollow yourself' });
        }

        if (!currentUser.following.includes(req.params.id)) {
            return res.status(400).json({ success: false, error: 'You are not following this user' });
        }

        await userToUnfollow.updateOne({ $pull: { followers: req.user.id } });
        await currentUser.updateOne({ $pull: { following: req.params.id } });

        res.status(200).json({
            success: true,
            message: 'User has been unfollowed'
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get user profile by handle (userId)
// @route   GET /api/users/handle/:handle
// @access  Public
exports.getUserByHandle = async (req, res) => {
    try {
        const user = await User.findOne({ userId: req.params.handle })
            .populate('followers', 'name avatar headline')
            .populate('following', 'name avatar headline');

        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        res.status(200).json({
            success: true,
            user
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get user profile
// @route   GET /api/users/:id
// @access  Public
exports.getUserProfile = async (req, res) => {
    try {
        const user = await User.findById(req.params.id)
            .populate('followers', 'name avatar headline')
            .populate('following', 'name avatar headline');

        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        res.status(200).json({
            success: true,
            user
        });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};
// @desc    Update user profile
// @route   PUT /api/users/profile
// @access  Private
exports.updateUserProfile = async (req, res) => {
    try {
        const fieldsToUpdate = {
            name: req.body.name,
            headline: req.body.headline,
            location: req.body.location,
            education: req.body.education,
            website: req.body.website,
            role: req.body.role
        };

        // Handle Avatar Upload to Cloudinary
        if (req.body.avatar && req.body.avatar.startsWith('data:image')) {
            const uploadRes = await cloudinary.uploader.upload(req.body.avatar, {
                folder: 'interview_mate/profiles/avatars',
            });
            fieldsToUpdate.avatar = uploadRes.secure_url;
        } else if (req.body.avatar === null || req.body.avatar === '') {
            fieldsToUpdate.avatar = 'https://cdn-icons-png.flaticon.com/512/149/149071.png';
        }

        // Handle Banner Upload to Cloudinary
        if (req.body.banner && req.body.banner.startsWith('data:image')) {
            const uploadRes = await cloudinary.uploader.upload(req.body.banner, {
                folder: 'interview_mate/profiles/banners',
            });
            fieldsToUpdate.banner = uploadRes.secure_url;
        } else if (req.body.banner === null || req.body.banner === '') {
            fieldsToUpdate.banner = null;
        }

        // Handle Resume Deletion
        if (req.body.resumeUrl === null) {
            fieldsToUpdate.resumeUrl = null;
            fieldsToUpdate.resumeInfo = null;
        }

        // Remove undefined fields
        Object.keys(fieldsToUpdate).forEach(key => fieldsToUpdate[key] === undefined && delete fieldsToUpdate[key]);

        const user = await User.findByIdAndUpdate(req.user.id, fieldsToUpdate, {
            new: true,
            runValidators: true
        });

        res.status(200).json({
            success: true,
            user
        });
    } catch (err) {
        console.error('Update Profile Error:', err);
        res.status(400).json({ success: false, error: err.message });
    }
};

// @desc    Upload resume
// @route   PUT /api/users/resume
// @access  Private
exports.uploadResume = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, error: 'Please upload a file' });
        }

        const file = req.file;
        const fileName = `resume-${req.user.id}-${Date.now()}-${file.originalname.replace(/\s+/g, '_')}`;

        // 1. Upload to Supabase
        const { data, error } = await supabase.storage
            .from(process.env.SUPABASE_BUCKET || 'interview_mate')
            .upload(`resumes/${fileName}`, file.buffer, {
                contentType: file.mimetype,
                upsert: false
            });

        if (error) throw error;

        // 2. Get Public URL
        const { data: { publicUrl } } = supabase.storage
            .from(process.env.SUPABASE_BUCKET || 'interview_mate')
            .getPublicUrl(`resumes/${fileName}`);

        // 3. Extract Text (if PDF)
        let resumeInfo = '';
        if (file.mimetype === 'application/pdf') {
            try {
                const pdfData = await pdf(file.buffer);
                resumeInfo = pdfData.text;
            } catch (err) {
                console.error('PDF Extraction Error:', err);
            }
        }

        // 4. Update User
        const user = await User.findByIdAndUpdate(req.user.id, {
            resumeUrl: publicUrl,
            resumeInfo: resumeInfo
        }, {
            new: true,
            runValidators: true
        });

        res.status(200).json({
            success: true,
            user
        });
    } catch (err) {
        console.error('Resume Upload Error:', err);
        res.status(400).json({ success: false, error: err.message });
    }
};

// @desc    Get all joined groups of the current user
// @route   GET /api/users/profile/groups
// @access  Private
// @desc    Block a user
// @route   PUT /api/users/:id/block
// @access  Private
exports.blockUser = async (req, res) => {
    try {
        const targetId = req.params.id;
        const currentUserId = req.user.id;

        if (targetId === currentUserId) {
            return res.status(400).json({ success: false, error: 'You cannot block yourself' });
        }

        const targetUser = await User.findById(targetId);
        const currentUser = await User.findById(currentUserId);

        if (!targetUser) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        if (currentUser.blockedUsers?.includes(targetId)) {
            return res.status(400).json({ success: false, error: 'User is already blocked' });
        }

        // Add to blocked lists
        await currentUser.updateOne({ $addToSet: { blockedUsers: targetId } });
        await targetUser.updateOne({ $addToSet: { blockedBy: currentUserId } });

        // Remove from following/followers in both directions
        await currentUser.updateOne({
            $pull: { following: targetId, followers: targetId }
        });
        await targetUser.updateOne({
            $pull: { following: currentUserId, followers: currentUserId }
        });

        res.status(200).json({
            success: true,
            message: 'User has been blocked'
        });
    } catch (err) {
        console.error('Block user error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Unblock a user
// @route   PUT /api/users/:id/unblock
// @access  Private
exports.unblockUser = async (req, res) => {
    try {
        const targetId = req.params.id;
        const currentUserId = req.user.id;

        if (targetId === currentUserId) {
            return res.status(400).json({ success: false, error: 'You cannot unblock yourself' });
        }

        const targetUser = await User.findById(targetId);
        const currentUser = await User.findById(currentUserId);

        if (!targetUser) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        if (!currentUser.blockedUsers?.includes(targetId)) {
            return res.status(400).json({ success: false, error: 'User is not blocked' });
        }

        await currentUser.updateOne({ $pull: { blockedUsers: targetId } });
        await targetUser.updateOne({ $pull: { blockedBy: currentUserId } });

        res.status(200).json({
            success: true,
            message: 'User has been unblocked'
        });
    } catch (err) {
        console.error('Unblock user error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

exports.getJoinedGroups = async (req, res) => {
    try {
        const user = await User.findById(req.user.id)
            .populate({
                path: 'joinedGroups.group',
                select: 'name logo coverImage description members privacy joinedAt groupId'
            });

        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        // Transform to return a cleaner array of group objects with joinedAt info
        const joinedGroups = user.joinedGroups
            .filter(jg => jg.group) // Filter out any entries where group might have been deleted
            .map(jg => {
                const groupObj = jg.group.toObject();
                return {
                    ...groupObj,
                    joinedAt: jg.joinedAt,
                    memberCount: groupObj.members?.length || 0
                };
            });

        res.status(200).json({
            success: true,
            count: joinedGroups.length,
            data: joinedGroups
        });
    } catch (err) {
        console.error('Get Joined Groups Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Get user activity (interviews and quizzes) for consistency graph
// @route   GET /api/users/profile/activity
// @access  Private
exports.getActivity = async (req, res) => {
    try {
        const user = await User.findById(req.user.id)
            .select('interviews quizzes')
            .populate('interviews.interview')
            .populate({
                path: 'quizzes.quizAttempt',
                populate: { path: 'quiz' }
            });

        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        res.status(200).json({
            success: true,
            interviews: user.interviews || [],
            quizzes: user.quizzes || []
        });
    } catch (err) {
        console.error('Get Activity Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};
