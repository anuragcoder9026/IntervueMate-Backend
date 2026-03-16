const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const User = require('./models/User');
const Quiz = require('./models/Quiz');
const RecommendQuiz = require('./models/RecommendQuiz');
const { getQuizzesToCreate } = require('./data/quizdata');
// Load env vars
dotenv.config({ path: path.resolve(__dirname, '.env') });

const seedQuizzes = async () => {
    try {
        await mongoose.connect(process.env.MONGODB_URI);
        console.log('MongoDB Connected.');

        // 1. Get an admin user
        const adminUser = await User.findOne({ email: 'iitpatelanurag2003@gmail.com' }) || await User.findOne();
        if (!adminUser) {
            console.error('No users found in database. Please create a user first.');
            process.exit(1);
        }

        const quizzesToCreate = getQuizzesToCreate(adminUser._id);

        // 2. Clear existing recommendations
        await RecommendQuiz.deleteMany();
        console.log('Cleared existing Recommended Quizzes');


        // 4. Create the quizzes if they don't exist by title
        const createdQuizzes = [];
        for (const quizData of quizzesToCreate) {
            let quiz = await Quiz.findOne({ title: quizData.title });
            if (!quiz) {
                quiz = await Quiz.create(quizData);
                console.log(`Created Quiz: ${quiz.title}`);
            }
            createdQuizzes.push(quiz);
        }

        // 5. Add them to Recommended Quizzes sequentially
        for (let i = 0; i < createdQuizzes.length; i++) {
            await RecommendQuiz.create({
                quiz: createdQuizzes[i]._id,
                order: i + 1
            });
            console.log(`Added ${createdQuizzes[i].title} to Recommended Quizzes`);
        }

        console.log('Seed completed successfully!');
        process.exit();
    } catch (err) {
        console.error('Seed script failed:', err);
        process.exit(1);
    }
};

seedQuizzes();
