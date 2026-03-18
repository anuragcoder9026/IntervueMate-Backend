const mongoose = require('mongoose');
require('dotenv').config();
const Notification = require('./models/Notification');
const Group = require('./models/Group');
const User = require('./models/User');

async function checkNotifications() {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to DB');

    const recentNotifications = await Notification.find({ 
        category: 'groups' 
    })
    .sort({ createdAt: -1 })
    .limit(10);

    console.log('Recent Group Notifications Count:', recentNotifications.length);
    recentNotifications.forEach(n => {
        console.log(`[${n.createdAt}] To: ${n.recipient} from: ${n.sender} - Type: ${n.type} - Message: ${n.message}`);
    });

    const groups = await Group.find({}).limit(5);
    console.log('\nRecent Groups:');
    groups.forEach(g => {
        console.log(`Name: ${g.name}, Slug: ${g.groupId}, Creator: ${g.creator}`);
    });

    await mongoose.disconnect();
}

checkNotifications().catch(console.error);
