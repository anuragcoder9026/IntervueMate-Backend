const User = require('../models/User');
const { cloudinary } = require('../config/cloudinary');
const supabase = require('../config/supabase');
const pdf = require('pdf-parse');
const Repost = require('../models/Repost');
const Post = require('../models/Post');
const Feedback = require('../models/Feedback');
const QuizAttempt = require('../models/QuizAttempt');
const Groq = require('groq-sdk');
const { createNotification } = require('./notificationController');

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY || '' });
const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';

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

        // Create notification
        await createNotification({
            recipient: req.params.id,
            sender: req.user.id,
            category: 'social',
            type: 'follow',
            relatedId: req.user.id,
            relatedType: 'User',
            message: `${currentUser.name} started following you`
        });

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
            .populate('followers', 'name avatar headline userId')
            .populate('following', 'name avatar headline userId');

        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        // Increment profile views if viewer is not the profile owner
        // Check for authenticated user first, then anonymous
        const viewerId = req.user ? req.user.id.toString() : null;
        if (viewerId !== user._id.toString()) {
            user.profileViews = (user.profileViews || 0) + 1;
            await user.save();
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
            .populate('followers', 'name avatar headline userId')
            .populate('following', 'name avatar headline userId');

        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        // Increment profile views if viewer is not the profile owner
        const viewerId = req.user ? req.user.id.toString() : null;
        if (viewerId !== user._id.toString()) {
            user.profileViews = (user.profileViews || 0) + 1;
            await user.save();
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
            about: req.body.about,
            skills: req.body.skills,
            experience: req.body.experience,
            achievements: req.body.achievements,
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

// @desc    Get user posts and reposts
// @route   GET /api/users/:id/posts
// @access  Public
exports.getPostsByUser = async (req, res) => {
    try {
        const userId = req.params.id;

        // Get direct posts
        const posts = await Post.find({ author: userId })
            .populate('author', 'name avatar role userId headline isOnline')
            .lean();

        // Get reposts
        const reposts = await Repost.find({ userId: userId })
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
                _id: r._id,
                isRepost: true,
                repostUser: r.userId,
                repostContent: r.repostContent,
                createdAt: r.createdAt,
                originalPostId: r.repostId._id
            };
        }).filter(r => r !== null);

        const allPosts = [...posts, ...formattedReposts]
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

        res.status(200).json({
            success: true,
            count: allPosts.length,
            data: allPosts
        });
    } catch (err) {
        console.error('Get User Posts Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

// @desc    Generate AI Snapshot for the user
// @route   POST /api/users/profile/ai-snapshot
// @access  Private
exports.getAISnapshot = async (req, res) => {
    try {
        const user = await User.findById(req.user.id);
        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        // 1. Gather Data
        const feedbacks = await Feedback.find({ user: req.user.id }).sort({ createdAt: -1 }).limit(10);
        const quizAttempts = await QuizAttempt.find({ user: req.user.id, status: 'finished' }).populate('quiz').sort({ completedAt: -1 }).limit(10);

        const resumeInfo = user.resumeInfo || 'No detailed resume info available';
        const interviewData = feedbacks.map(f => ({
            score: f.overallScore,
            summary: f.performanceSummary,
            strengths: f.strengths,
            improvements: f.improvements
        }));

        const quizData = quizAttempts.map(q => ({
            title: q.quiz?.title || 'Unknown Quiz',
            score: q.score,
            total: q.totalQuestions
        }));

        // 2. Prepare AI Prompt
        const prompt = `You are a professional career coach and talent analyst. Based on the following user data from "InterviewMate", generate a comprehensive "AI Snapshot" of their professional profile and readiness.

DATA:
- Resume Background: ${resumeInfo}
- Recent Interview Feedbacks: ${JSON.stringify(interviewData)}
- Recent Quiz Performances: ${JSON.stringify(quizData)}

Return ONLY a valid JSON object with the following structure, no markdown, no conversational text:
{
    "career_readiness": {
        "score": number (0-100),
        "level": "string (e.g. Junior, Mid, Senior, Expert)",
        "label": "string (e.g. Job Ready, Needs Practice, Highly Competitive)"
    },
    "technical_proficiency": [
        { "skill": "string", "rating": number (0-100) }
    ],
    "interview_performance": {
        "summary": "string (concise analyst summary)",
        "comm_score": number (0-100),
        "logic_score": number (0-100)
    },
    "top_traits": ["string", "string", "string"],
    "action_plan": ["string (step 1)", "string (step 2)"],
    "summary_verdict": "string (1-2 sentences overall takeaway)"
}

Keep it professional, insightful, and data-driven. If data is sparse, give a conservative but encouraging snapshot.`;

        // 3. Call AI
        const completion = await groq.chat.completions.create({
            model: GROQ_MODEL,
            messages: [{ role: 'user', content: prompt }],
            temperature: 0.7,
            max_tokens: 1000
        });

        const snapshotText = completion.choices[0].message.content;
        let aiSnapshot = {};

        try {
            aiSnapshot = JSON.parse(snapshotText.replace(/```json/gi, '').replace(/```/gi, '').trim());
        } catch (e) {
            console.error('Failed to parse AI Snapshot JSON:', snapshotText);
            return res.status(500).json({ success: false, error: 'Failed to generate a valid snapshot format.' });
        }

        // 4. Save to User
        user.aiSnapshot = aiSnapshot;
        await user.save();

        res.status(200).json({
            success: true,
            data: aiSnapshot
        });

    } catch (err) {
        console.error('Get AI Snapshot Error:', err);
        res.status(500).json({ success: false, error: 'Server Error during AI Snapshot generation' });
    }
};

// @desc    Get suggested users to follow
// @route   GET /api/users/profile/suggested
// @access  Private
exports.getSuggestedUsers = async (req, res) => {
    try {
        const currentUser = await User.findById(req.user.id);
        
        if (!currentUser) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        // Users to exclude: current user, users already followed, and users you blocked
        const excludeIds = [
            req.user.id,
            ...(currentUser.following || []),
            ...(currentUser.blockedUsers || [])
        ];

        // Suggest users not in the exclude list and who haven't blocked current user
        const suggestions = await User.find({
            _id: { $nin: excludeIds },
            blockedBy: { $ne: req.user.id }
        })
        .select('name userId avatar headline skills followers')
        .limit(5)
        .sort({ updatedAt: -1 });

        res.status(200).json({
            success: true,
            data: suggestions
        });
    } catch (err) {
        console.error('Get Suggested Users Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};
