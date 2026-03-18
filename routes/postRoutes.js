const express = require('express');
const {
    getPosts,
    getPost,
    getPostComments,
    createPost,
    updatePost,
    deletePost,
    likePost,
    addComment,
    likeComment,
    addReply,
    repostPost,
    deleteRepost,
    getPostLikes,
    sharePost,
    toggleSavePost,
    getSavedPosts
} = require('../controllers/postController');

const router = express.Router();

const { protect } = require('../middleware/auth');

const { upload } = require('../config/cloudinary');

// All relevant routes are protected
router.use(protect);

router
    .route('/')
    .get(getPosts)
    .post(upload.array('files', 10), createPost);

router.route('/saved').get(getSavedPosts);

router
    .route('/:id')
    .get(getPost)
    .put(updatePost)
    .delete(deletePost);

router.route('/:id/comments').get(getPostComments);

router.route('/:id/like').put(likePost);
router.route('/:id/likes').get(getPostLikes);
router.route('/:id/comment').post(addComment);
router.route('/:id/repost').post(repostPost);
router.route('/:id/share').put(sharePost);

// Comment specific actions
router.route('/comment/:commentId/like').put(likeComment);
router.route('/comment/:commentId/reply').post(addReply);

// Save/Saved specific
router.route('/:id/save').put(toggleSavePost);

// Repost specific
router.route('/repost/:id').delete(deleteRepost);

module.exports = router;
