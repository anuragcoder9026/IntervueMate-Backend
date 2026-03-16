const jwt = require('jsonwebtoken');
const User = require('../models/User');

// Protect routes
exports.protect = async (req, res, next) => {
    let token;

    console.log('--- PROTECT MIDDLEWARE ---');
    console.log('Cookie Token:', req.cookies.token ? 'Present' : 'Missing');

    if (req.cookies.token) {
        token = req.cookies.token;
    }

    // Make sure token exists
    if (!token || token === 'none') {
        console.log('No token found');
        return res.status(401).json({ success: false, error: 'Not authorized to access this route' });
    }

    try {
        // Verify token
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        console.log('Decoded Token ID:', decoded.id);

        req.user = await User.findById(decoded.id);
        console.log('User found in DB:', req.user ? req.user.name : 'NULL');

        next();
    } catch (err) {
        console.error('Token verification failed:', err.message);
        return res.status(401).json({ success: false, error: 'Not authorized to access this route' });
    }
};

// Grant access to specific roles
exports.authorize = (...roles) => {
    return (req, res, next) => {
        if (!roles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                error: `User role ${req.user.role} is not authorized to access this route`
            });
        }
        next();
    };
};
