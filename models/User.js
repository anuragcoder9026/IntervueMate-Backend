const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: [true, 'Please add a name']
    },
    email: {
        type: String,
        required: [true, 'Please add an email'],
        unique: true,
        match: [
            /^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,3})+$/,
            'Please add a valid email'
        ]
    },
    password: {
        type: String,
        minlength: 6,
        select: false // Don't return password by default
    },
    userId: {
        type: String,
        unique: true,
        required: [true, 'Please add a userId']
    },
    googleId: {
        type: String,
        unique: true,
        sparse: true // Only unique if it exists
    },
    avatar: {
        type: String,
        default: 'https://cdn-icons-png.flaticon.com/512/149/149071.png'
    },
    banner: {
        type: String,
        default: null
    },
    resumeInfo: {
        type: String,
        default: null
    },
    resumeUrl: {
        type: String,
        default: null
    },
    headline: {
        type: String,
        default: 'Professional'
    },
    location: {
        type: String,
        default: ''
    },
    education: {
        type: String,
        default: ''
    },
    website: {
        type: String,
        default: ''
    },
    about: {
        type: String,
        default: ''
    },
    skills: {
        type: [String],
        default: []
    },
    experience: [
        {
            title: { type: String, required: true },
            company: { type: String, required: true },
            location: { type: String },
            jobType: {
                type: String,
                enum: ['Full-time', 'Part-time', 'Self-employed', 'Freelance', 'Internship', 'Trainee', 'Contract']
            },
            startDate: { type: Date, required: true },
            endDate: { type: Date },
            isCurrent: { type: Boolean, default: false },
            description: { type: String },
            companyLogo: { type: String }
        }
    ],
    role: {
        type: String,
        enum: ['student', 'professional', 'user'],
        default: 'user'
    },
    posts: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Post'
        }
    ],
    reposts: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Repost'
        }
    ],
    followers: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        }
    ],
    following: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        }
    ],
    joinedGroups: [
        {
            group: { type: mongoose.Schema.Types.ObjectId, ref: 'Group' },
            joinedAt: { type: Date, default: Date.now }
        }
    ],
    requestedGroups: [
        {
            group: { type: mongoose.Schema.Types.ObjectId, ref: 'Group' },
            requestedAt: { type: Date, default: Date.now }
        }
    ],
    conversations: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Conversation'
        }
    ],
    lastSeen: {
        type: Date,
        default: Date.now
    },
    isOnline: {
        type: Boolean,
        default: false
    },
    profileViews: {
        type: Number,
        default: 0
    },
    blockedUsers: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        }
    ],
    blockedBy: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        }
    ],
    interviews: [
        {
            interview: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Interview'
            },
            date: {
                type: Date,
                default: Date.now
            }
        }
    ],
    quizzes: [
        {
            quizAttempt: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'QuizAttempt'
            },
            date: {
                type: Date,
                default: Date.now
            }
        }
    ],
    achievements: [
        {
            title: { type: String, required: true },
            description: { type: String },
            badge: { type: String, default: 'trophy' }, // trophy, star, target, medal, etc.
            date: { type: Date, default: Date.now }
        }
    ],
    aiSnapshot: {
        type: Object,
        default: null
    },
    savedPosts: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Post'
        }
    ]
}, {
    timestamps: true
});

// Generate 6-char unique userId before validation
userSchema.pre('validate', async function () {
    if (!this.userId) {
        let isUnique = false;
        let generatedId = '';
        const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

        while (!isUnique) {
            generatedId = '';
            for (let i = 0; i < 6; i++) {
                generatedId += characters.charAt(Math.floor(Math.random() * characters.length));
            }

            // Check if ID already exists - Use this.constructor to avoid model registration issues
            const existingUser = await this.constructor.findOne({ userId: generatedId });
            if (!existingUser) {
                isUnique = true;
            }
        }
        this.userId = generatedId;
    }
});

// Encrypt password using bcrypt
userSchema.pre('save', async function () {
    if (!this.isModified('password') || !this.password) {
        return;
    }
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
});

// Match user entered password to hashed password in database
userSchema.methods.matchPassword = async function (enteredPassword) {
    return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);
