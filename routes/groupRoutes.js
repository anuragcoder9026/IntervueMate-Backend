const express = require('express');
const { createGroup, getGroups, getGroup, updateGroup, joinGroup, createGroupPost, getGroupPosts, getGroupMembers, getRecentGroupMembers, getGroupJoinRequests, getFeaturedGroup, approveJoinRequest, rejectJoinRequest, removeMember } = require('../controllers/groupController');
const { getGroupDiscussions, createGroupDiscussion, getGroupDiscussionMessages, uploadDiscussionMedia, deleteGroupMessages, togglePinMessage, getPinnedMessages } = require('../controllers/discussionController');
const { protect } = require('../middleware/auth');
const { upload } = require('../config/cloudinary');
const { isGroupAdmin } = require('../middleware/groupMiddleware');

const router = express.Router();

router.get('/', getGroups);
router.get('/featured', getFeaturedGroup);
router.get('/:id/posts', getGroupPosts);

router.use(protect);

router.get('/:id/discussions', getGroupDiscussions);
router.post('/:id/discussions', createGroupDiscussion);
router.get('/:id/discussions/:discussionId/messages', getGroupDiscussionMessages);
router.get('/:id/discussions/:discussionId/pinned', getPinnedMessages);
router.post('/:id/discussions/:discussionId/upload', upload.array('files', 10), uploadDiscussionMedia);
router.put('/:id/discussions/:discussionId/messages/:messageId/pin', togglePinMessage);
router.delete('/:id/discussions/:discussionId/messages', deleteGroupMessages);

router.get('/:id', getGroup);
router.put('/:id', updateGroup);
router.post('/', createGroup);
router.put('/:id/join', joinGroup);
router.post('/:id/posts', upload.array('files', 10), createGroupPost);
router.get('/:id/members/recent', getRecentGroupMembers);
router.get('/:id/members', getGroupMembers);
router.get('/:id/requests', isGroupAdmin, getGroupJoinRequests);
router.put('/:id/requests/:userId/approve', isGroupAdmin, approveJoinRequest);
router.delete('/:id/requests/:userId/reject', isGroupAdmin, rejectJoinRequest);
router.delete('/:id/members/:userId', isGroupAdmin, removeMember);

module.exports = router;
