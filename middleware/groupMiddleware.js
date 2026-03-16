const Group = require('../models/Group');

// Middleware to check if user is admin of the group
exports.isGroupAdmin = async (req, res, next) => {
    try {
        const id = req.params.id;
        let group;

        // Try searching by MongoDB ID or groupId suffix if necessary (matching controller logic)
        if (id.match(/^[0-9a-fA-F]{24}$/)) {
            group = await Group.findById(id);
        } else {
            const groupId = id.split('-').pop();
            group = await Group.findOne({ groupId });
        }

        if (!group) {
            return res.status(404).json({ success: false, error: 'Group not found' });
        }

        // Check if user is in admins array
        const isAdmin = group.admins.some(adminId => adminId.toString() === req.user.id.toString());

        if (!isAdmin) {
            return res.status(403).json({ success: false, error: 'User is not authorized as an admin of this group' });
        }

        // Attach group to request object
        req.group = group;
        next();
    } catch (err) {
        console.error('isGroupAdmin Middleware Error:', err);
        return res.status(500).json({ success: false, error: 'Server error in admin authorization' });
    }
};
