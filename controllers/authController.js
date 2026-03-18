const User = require('../models/User');
const Post = require('../models/Post');
const jwt = require('jsonwebtoken');

// Generate JWT and set cookie
const sendTokenResponse = async (user, statusCode, res) => {
    // Create token
    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
        expiresIn: '30d'
    });

    // Calculate total likes from all posts by user for fresh stats
    const posts = await Post.find({ author: user._id });
    const totalPostLikes = posts.reduce((acc, current) => acc + (current.likes?.length || 0), 0);

    const isProduction = process.env.NODE_ENV === 'production' || process.env.RAILWAY_ENVIRONMENT || true;
    const options = {
        expires: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
        httpOnly: true,
        secure: isProduction,
        sameSite: isProduction ? 'none' : 'lax'
    };

    res.status(statusCode)
        .cookie('token', token, options)
        .json({
            success: true,
            user: {
                id: user._id,
                userId: user.userId,
                name: user.name,
                email: user.email,
                avatar: user.avatar,
                banner: user.banner,
                headline: user.headline,
                location: user.location,
                education: user.education,
                website: user.website,
                role: user.role,
                followers: user.followers || [],
                following: user.following || [],
                interviews: user.interviews || [],
                quizzes: user.quizzes || [],
                totalPostLikes: totalPostLikes,
                profileViews: user.profileViews || 0,
                savedPosts: user.savedPosts || [],
                joinedGroups: user.joinedGroups || []
            }
        });
};

// @desc    Register user
// @route   POST /api/auth/register
// @access  Public
exports.register = async (req, res, next) => {
    try {
        const { name, email, password } = req.body;
        const user = await User.create({
            name,
            email,
            password
        });

        await sendTokenResponse(user, 201, res);
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
exports.login = async (req, res, next) => {
    try {
        const { email, password } = req.body;

        // Validate email & password
        if (!email || !password) {
            return res.status(400).json({ success: false, error: 'Please provide email and password' });
        }

        // Check for user
        const user = await User.findOne({ email }).select('+password');

        if (!user || !user.password) {
            return res.status(401).json({ success: false, error: 'Invalid credentials' });
        }

        // Check if password matches
        const isMatch = await user.matchPassword(password);

        if (!isMatch) {
            return res.status(401).json({ success: false, error: 'Invalid credentials' });
        }

        await sendTokenResponse(user, 200, res);
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};

// @desc    Log user out / clear cookie
// @route   GET /api/auth/logout
// @access  Private
exports.logout = async (req, res, next) => {
    const isProduction = process.env.NODE_ENV === 'production' || process.env.RAILWAY_ENVIRONMENT || true;
    res.cookie('token', 'none', {
        expires: new Date(Date.now() + 10 * 1000),
        httpOnly: true,
        secure: isProduction,
        sameSite: isProduction ? 'none' : 'lax'
    });

    res.status(200).json({
        success: true,
        data: {}
    });
};

// @desc    Get current logged in user
// @route   GET /api/auth/me
// @access  Private
exports.getMe = async (req, res, next) => {
    try {
        const user = await User.findById(req.user.id)
            .populate('followers', 'name avatar headline userId')
            .populate('following', 'name avatar headline userId');

        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        // Calculate total likes from all posts by user
        const posts = await Post.find({ author: req.user.id });
        const totalPostLikes = posts.reduce((acc, current) => acc + (current.likes?.length || 0), 0);

        // Convert to plain object to add virtuals/custom fields
        const userData = user.toObject();
        userData.totalPostLikes = totalPostLikes;
        userData.profileViews = user.profileViews || 0;

        res.status(200).json({
            success: true,
            user: userData
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};

const { OAuth2Client } = require('google-auth-library');
const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

// @desc    Google One Tap Login
// @route   POST /api/auth/google/onetap
// @access  Public
exports.oneTapLogin = async (req, res) => {
    try {
        const { credential } = req.body;

        const ticket = await client.verifyIdToken({
            idToken: credential,
            audience: process.env.GOOGLE_CLIENT_ID,
        });

        const payload = ticket.getPayload();
        const { sub, email, name, picture } = payload;
        let user = await User.findOne({ email });

        if (user) {
            if (!user.googleId) {
                user.googleId = sub;
                if (!user.avatar) user.avatar = picture;
                await user.save();
            }
        } else {
            user = await User.create({
                googleId: sub,
                name,
                email,
                avatar: picture,
            });
        }

        await sendTokenResponse(user, 200, res);
    } catch (err) {
        console.error(err);
        res.status(400).json({ success: false, error: 'Google authentication failed' });
    }
};

// @desc    Google OAuth Callback
// @route   GET /api/auth/google/callback
// @access  Public
exports.googleAuthCallback = (req, res) => {
    // Generate token
    const token = jwt.sign({ id: req.user._id }, process.env.JWT_SECRET, {
        expiresIn: '30d'
    });

    const isProduction = process.env.NODE_ENV === 'production' || process.env.RAILWAY_ENVIRONMENT || true;
    const options = {
        expires: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        httpOnly: true,
        secure: isProduction,
        sameSite: isProduction ? 'none' : 'lax'
    };

    res.cookie('token', token, options);
    res.redirect(`${process.env.FRONTEND_URL}/auth-success`);
};
