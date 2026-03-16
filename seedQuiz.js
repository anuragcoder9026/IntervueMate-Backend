const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const User = require('./models/User');
const Quiz = require('./models/Quiz');

// Load env vars
dotenv.config({ path: path.resolve(__dirname, 'backend', '.env') });

const seedQuiz = async () => {
    try {
        await mongoose.connect(process.env.MONGO_URI, {
            useNewUrlParser: true,
            useUnifiedTopology: true
        });

        console.log('MongoDB Connected.');

        const adminUser = await User.findOne({ role: 'admin' }) || await User.findOne();
        if (!adminUser) {
            console.error('No users found in database. Please create a user first.');
            process.exit(1);
        }

        const quizData = {
            title: 'Sample React Assessment',
            description: 'A quick quiz to test your React knowledge.',
            topic: 'Frontend (React)',
            difficulty: 'EASY',
            duration: 10,
            icon: 'Globe',
            creator: adminUser._id,
            questions: [
                {
                    question: 'What hook should be used for side effects in React?',
                    options: [
                        { id: 'A', text: 'useState' },
                        { id: 'B', text: 'useEffect' },
                        { id: 'C', text: 'useContext' },
                        { id: 'D', text: 'useReducer' }
                    ],
                    correctId: 'B'
                },
                {
                    question: 'React uses a ____________ to optimize rendering performance.',
                    options: [
                        { id: 'A', text: 'Shadow DOM' },
                        { id: 'B', text: 'Virtual DOM' },
                        { id: 'C', text: 'Real DOM' },
                        { id: 'D', text: 'Document Object Model' }
                    ],
                    correctId: 'B'
                }
            ]
        };

        const quiz = await Quiz.create(quizData);
        console.log('Dummy Quiz seeded successfully!', quiz._id);
        process.exit();
    } catch (err) {
        console.error(err);
        process.exit(1);
    }
};

seedQuiz();
