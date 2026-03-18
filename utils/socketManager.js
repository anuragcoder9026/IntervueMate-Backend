let io;

module.exports = {
    init: (serverInstance) => {
        const { Server } = require('socket.io');
        io = new Server(serverInstance, {
            cors: {
                origin: [
                    process.env.FRONTEND_URL, 
                    'https://intervue-mate-frontend.vercel.app', 
                    'http://localhost:5173', 
                    'http://localhost:5174'
                ].filter(Boolean),
                credentials: true
            }
        });
        return io;
    },
    getIO: () => {
        if (!io) {
            throw new Error('Socket.io not initialized!');
        }
        return io;
    }
};
