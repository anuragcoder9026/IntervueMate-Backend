const express = require('express');
const router = express.Router();
const {
    getResources,
    createFolder,
    uploadFile,
    searchResources,
    rateResource,
    deleteResource,
    renameResource,
    verifyResource
} = require('../controllers/resourceController');
const { protect } = require('../middleware/auth');
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage() });

router.use(protect);

router.get('/group/:groupId', getResources);
router.get('/search/:groupId', searchResources);
router.put('/:id/rate', rateResource);
router.delete('/:id', deleteResource);
router.put('/:id/rename', renameResource);
router.put('/:id/verify', verifyResource);
router.post('/folder', createFolder);
router.post('/upload', upload.single('file'), uploadFile);

module.exports = router;
