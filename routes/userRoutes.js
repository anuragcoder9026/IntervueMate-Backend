const express = require('express');
const { followUser, unfollowUser, getUserProfile, updateUserProfile, getUserByHandle, uploadResume, getJoinedGroups, blockUser, unblockUser, getActivity, getPostsByUser, getAISnapshot, getSuggestedUsers } = require('../controllers/userController');
const { protect } = require('../middleware/auth');
const { upload } = require('../config/cloudinary');

const router = express.Router();

router.get('/handle/:handle', getUserByHandle);
router.get('/:id', getUserProfile);
router.get('/:id/posts', getPostsByUser);

router.use(protect);

router.get('/profile/groups', getJoinedGroups);
router.get('/profile/suggested', getSuggestedUsers);
router.get('/profile/activity', getActivity);
router.post('/profile/ai-snapshot', getAISnapshot);
router.put('/profile', updateUserProfile);
router.put('/resume', upload.single('resume'), uploadResume);
router.put('/:id/follow', followUser);
router.put('/:id/unfollow', unfollowUser);
router.put('/:id/block', blockUser);
router.put('/:id/unblock', unblockUser);

module.exports = router;

