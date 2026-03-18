const Resource = require('../models/Resource');
const Group = require('../models/Group');
const supabase = require('../config/supabase');
const { createNotification } = require('./notificationController');
const { GoogleGenerativeAI } = require('@google/generative-ai');

// Initialize Google AI
const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY);

// Helper to generate embedding for text
const generateEmbedding = async (text) => {
    try {
        if (!process.env.GOOGLE_API_KEY || !text) return null;
        const model = genAI.getGenerativeModel({ model: "text-embedding-004" });
        const result = await model.embedContent(text);
        return result.embedding.values;
    } catch (err) {
        console.error('Embedding Error:', err);
        return null;
    }
};

// @desc    Get resources for a group
// @route   GET /api/resources/group/:groupId
// @access  Private
exports.getResources = async (req, res) => {
    try {
        const id = req.params.groupId;
        let group;

        // Resolve Group
        if (id.match(/^[0-9a-fA-F]{24}$/)) {
            group = await Group.findById(id);
        } else {
            const groupId = id.split('-').pop();
            group = await Group.findOne({ groupId: groupId });
        }

        if (!group) {
            return res.status(404).json({ success: false, error: 'Group not found' });
        }

        let resources = await Resource.find({ group: group._id })
            .populate('creator', 'name avatar userId')
            .sort({ type: 1, name: 1 });

        // Check if Root folder exists
        const rootFolderId = group.rootFolder;
        let rootExists = false;

        if (rootFolderId) {
            rootExists = resources.some(r => r._id.toString() === rootFolderId.toString());
        }

        if (!rootExists) {
            // Create missing Root folder
            const rootFolder = await Resource.create({
                name: 'Root',
                type: 'folder',
                group: group._id,
                creator: group.creator || req.user.id,
                visibility: 'public',
                children: []
            });

            // Add to resources list and update group reference
            const populatedRoot = await Resource.findById(rootFolder._id).populate('creator', 'name avatar');
            resources.push(populatedRoot);

            group.rootFolder = rootFolder._id;
            await group.save();
        }

        res.status(200).json({
            success: true,
            count: resources.length,
            data: resources
        });
    } catch (err) {
        console.error('getResources Error:', err);
        res.status(400).json({ success: false, error: err.message });
    }
};

// Helper to resolve group from ID or Slug
const resolveGroup = async (id) => {
    if (!id) return null;
    if (id.match(/^[0-9a-fA-F]{24}$/)) {
        return await Group.findById(id);
    } else {
        const groupId = id.split('-').pop();
        return await Group.findOne({ groupId: groupId });
    }
};

// @desc    Create a folder
// @route   POST /api/resources/folder
// @access  Private
exports.createFolder = async (req, res) => {
    try {
        const { name, parent, group, visibility } = req.body;
        const groupData = await resolveGroup(group);

        if (!groupData) {
            return res.status(404).json({ success: false, error: 'Group not found' });
        }

        // Check if parent folder is private and if user is allowed
        if (parent) {
            const parentFolder = await Resource.findById(parent);

            if (parentFolder.visibility === 'private') {
                const isAdmin = groupData.admins.includes(req.user.id);
                const isCreator = parentFolder.creator.toString() === req.user.id;

                if (!isAdmin && !isCreator) {
                    return res.status(403).json({ success: false, error: 'Not authorized to create in this private folder' });
                }
            }
        }

        const folder = await Resource.create({
            name,
            type: 'folder',
            group: groupData._id,
            visibility,
            creator: req.user.id,
            parent: parent || null,
            children: []
        });

        // Update parent's children array
        if (parent) {
            await Resource.findByIdAndUpdate(parent, {
                $push: { children: folder._id }
            });
        }

        res.status(201).json({
            success: true,
            data: { ...folder.toObject(), parent }
        });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};

// @desc    Upload a file
// @route   POST /api/resources/upload
// @access  Private
exports.uploadFile = async (req, res) => {
    try {
        const { parent, group, title, description, tags, visibility, fileName, size, fileType } = req.body;

        if (!req.file) {
            return res.status(400).json({ success: false, error: 'Please upload a file' });
        }

        const file = req.file;
        const groupData = await resolveGroup(group);

        if (!groupData) {
            return res.status(404).json({ success: false, error: 'Group not found' });
        }

        // Permission check if parent is private
        if (parent) {
            const parentFolder = await Resource.findById(parent);
            if (parentFolder.visibility === 'private') {
                const isAdmin = groupData.admins.includes(req.user.id);
                const isCreator = parentFolder.creator.toString() === req.user.id;

                if (!isAdmin && !isCreator) {
                    return res.status(403).json({ success: false, error: 'Not authorized to upload to this private folder' });
                }
            }
        }

        // Upload to Supabase
        const supabaseFileName = `${Date.now()}-${file.originalname.replace(/\s+/g, '_')}`;
        const { data, error } = await supabase.storage
            .from(process.env.SUPABASE_BUCKET || 'interview_mate')
            .upload(`resources/${supabaseFileName}`, file.buffer, {
                contentType: file.mimetype,
                upsert: false
            });

        if (error) throw error;

        const { data: { publicUrl } } = supabase.storage
            .from(process.env.SUPABASE_BUCKET || 'interview_mate')
            .getPublicUrl(`resources/${supabaseFileName}`);

        // Determine resource name: Use title if provided, otherwise original filename.
        // If title is provided, try to preserve the original extension.
        const originalName = file.originalname || fileName;
        const ext = originalName.includes('.') ? originalName.split('.').pop().toLowerCase() : '';

        let finalName = title || fileName || file.originalname;
        if (title && ext) {
            if (!title.toLowerCase().endsWith(`.${ext}`)) {
                finalName = `${title}.${ext}`;
            }
        }

        // Generate text for embedding: title + description + tags
        const textForEmbedding = `${title || ''} ${description || ''} ${tags || ''}`.trim();
        const embeddingVectors = await generateEmbedding(textForEmbedding);

        const resource = await Resource.create({
            name: finalName,
            type: 'file',
            group: groupData._id,
            creator: req.user.id,
            parent: parent || null,
            visibility,
            fileUrl: publicUrl,
            fileType: ext || fileType || file.mimetype,
            size,
            title,
            description,
            tags: tags ? tags.split(',').map(tag => tag.trim()) : [],
            embeddings: embeddingVectors
        });

        // Update parent's children array
        if (parent) {
            await Resource.findByIdAndUpdate(parent, {
                $push: { children: resource._id }
            });
        }

        // Notify group creator (if not the uploader)
        if (groupData.creator.toString() !== req.user.id) {
            await createNotification({
                recipient: groupData.creator,
                sender: req.user.id,
                category: 'groups',
                type: 'group_resource',
                relatedId: resource._id,
                relatedType: 'Resource',
                groupId: groupData.groupId,
                message: `${req.user.name} uploaded a new resource to ${groupData.name}`
            });
        }

        res.status(201).json({
            success: true,
            data: { ...resource.toObject(), parent }
        });
    } catch (err) {
        console.error('Upload Error:', err);
        res.status(400).json({ success: false, error: err.message });
    }
};

// @desc    Rate a resource (toggle)
// @route   PUT /api/resources/:id/rate
// @access  Private
exports.rateResource = async (req, res) => {
    try {
        const resource = await Resource.findById(req.params.id);

        if (!resource) {
            return res.status(404).json({ success: false, error: 'Resource not found' });
        }

        // Check if already rated
        const isRated = resource.ratings.includes(req.user.id);

        if (isRated) {
            // Remove rating
            resource.ratings = resource.ratings.filter(rid => rid.toString() !== req.user.id.toString());
        } else {
            // Add rating
            resource.ratings.push(req.user.id);
        }

        resource.rateCount = resource.ratings.length;
        await resource.save();

        res.status(200).json({
            success: true,
            data: resource
        });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};

// @desc    Delete a resource
// @route   DELETE /api/resources/:id
// @access  Private
exports.deleteResource = async (req, res) => {
    try {
        const resource = await Resource.findById(req.params.id);

        if (!resource) {
            return res.status(404).json({ success: false, error: 'Resource not found' });
        }

        const group = await Group.findById(resource.group);
        const isAdmin = group.admins.includes(req.user.id);
        const isCreator = resource.creator.toString() === req.user.id;

        if (!isAdmin && !isCreator) {
            return res.status(403).json({ success: false, error: 'Not authorized to delete this resource' });
        }

        // If it's a folder, we might want to recursively delete, 
        // but for now let's just delete the resource itself.
        // We also need to remove it from parent's children array
        if (resource.parent) {
            await Resource.findByIdAndUpdate(resource.parent, {
                $pull: { children: resource._id }
            });
        }

        await Resource.findByIdAndDelete(req.params.id);

        res.status(200).json({
            success: true,
            data: {}
        });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};

// @desc    Rename a resource
// @route   PUT /api/resources/:id/rename
// @access  Private
exports.renameResource = async (req, res) => {
    try {
        const { name } = req.body;
        const resource = await Resource.findById(req.params.id);

        if (!resource) {
            return res.status(404).json({ success: false, error: 'Resource not found' });
        }

        const group = await Group.findById(resource.group);
        const isAdmin = group.admins.includes(req.user.id);
        const isCreator = resource.creator.toString() === req.user.id;

        if (!isAdmin && !isCreator) {
            return res.status(403).json({ success: false, error: 'Not authorized to rename this resource' });
        }

        resource.name = name;
        if (resource.type === 'file') {
            resource.title = name; // Update title as well if it's a file
        }

        await resource.save();

        res.status(200).json({
            success: true,
            data: resource
        });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};

// @desc    Toggle verify a resource
// @route   PUT /api/resources/:id/verify
// @access  Private (Admins only)
exports.verifyResource = async (req, res) => {
    try {
        const resource = await Resource.findById(req.params.id);

        if (!resource) {
            return res.status(404).json({ success: false, error: 'Resource not found' });
        }

        const group = await Group.findById(resource.group);

        // Handle both plain string IDs and populated objects
        const isAdmin = group.admins.some(a => (a?._id || a).toString() === req.user.id);
        const isGroupCreator = (group.creator?._id || group.creator)?.toString() === req.user.id;

        if (!isAdmin && !isGroupCreator) {
            return res.status(403).json({ success: false, error: 'Not authorized to verify this resource' });
        }

        resource.isVerified = !resource.isVerified;
        await resource.save();

        res.status(200).json({
            success: true,
            data: resource
        });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};

// @desc    Search resources using Vector Search
// @route   GET /api/resources/search/:groupId
// @access  Private
exports.searchResources = async (req, res) => {
    try {
        const { q } = req.query;
        const groupId = req.params.groupId;

        if (!q) {
            return res.status(400).json({ success: false, error: 'Please provide a search query' });
        }

        const groupData = await resolveGroup(groupId);
        if (!groupData) {
            return res.status(404).json({ success: false, error: 'Group not found' });
        }

        // 1. Generate embedding for the query
        const queryVector = await generateEmbedding(q);
        if (!queryVector) {
            // Fallback to text search if embedding fails
            const fallbackResults = await Resource.find({
                group: groupData._id,
                $or: [
                    { title: { $regex: q, $options: 'i' } },
                    { description: { $regex: q, $options: 'i' } },
                    { tags: { $in: [new RegExp(q, 'i')] } }
                ]
            }).populate('creator', 'name avatar');

            return res.status(200).json({ success: true, count: fallbackResults.length, data: fallbackResults });
        }

        // 2. Perform Vector Search (assuming Index exists on Atlas)
        const results = await Resource.aggregate([
            {
                "$vectorSearch": {
                    "index": "vector_index",
                    "path": "embeddings",
                    "queryVector": queryVector,
                    "numCandidates": 100,
                    "limit": 20,
                    "filter": { "group": { "$eq": groupData._id } }
                }
            },
            {
                "$set": {
                    "score": { "$meta": "vectorSearchScore" }
                }
            },
            {
                "$lookup": {
                    "from": "users",
                    "localField": "creator",
                    "foreignField": "_id",
                    "as": "creator"
                }
            },
            {
                "$unwind": "$creator"
            },
            {
                "$project": {
                    "creator.password": 0,
                    "creator.email": 0
                }
            }
        ]);

        res.status(200).json({
            success: true,
            count: results.length,
            data: results
        });

    } catch (err) {
        console.error('Search Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
};
