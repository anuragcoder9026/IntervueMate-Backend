const express = require('express');
const passport = require('passport');
const {
    register,
    login,
    logout,
    getMe,
    oneTapLogin,
    googleAuthCallback
} = require('../controllers/authController');
const { protect } = require('../middleware/auth');

const router = express.Router();

router.post('/register', register);
router.post('/login', login);
router.get('/logout', logout);
router.get('/me', protect, getMe);

// Google OAuth routes
router.get('/google', passport.authenticate('google', { scope: ['profile', 'email'] }));

router.get('/google/callback',
    passport.authenticate('google', { failureRedirect: '/login' }),
    googleAuthCallback
);

// Route for frontend to get the user info after google redirect
router.post('/google/onetap', oneTapLogin);

module.exports = router;
