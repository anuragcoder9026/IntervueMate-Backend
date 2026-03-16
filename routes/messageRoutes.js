const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const {
    getConversations,
    getMessages,
    getOrCreateConversation,
    getFollowingUsers,
    searchUsers,
    uploadMedia,
    deleteConversation
} = require('../controllers/messageController');

const { upload } = require('../config/cloudinary');

// All routes are protected
router.use(protect);

router.get('/conversations', getConversations);
router.post('/conversations', getOrCreateConversation);
router.delete('/conversations/:id', deleteConversation);
router.post('/upload', upload.array('files', 10), uploadMedia);
router.get('/following', getFollowingUsers);
router.get('/search-users', searchUsers);
router.get('/:conversationId', getMessages);

module.exports = router;
