const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const os = require('os');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve static files
app.use(express.static(__dirname));

// Game state
const gameState = {
    players: new Map(), // socketId -> { name, score }
    currentQuestion: null,
    buzzOrder: [],
    buzzingEnabled: false,
    questionRevealed: false
};

// Hardcoded IP for Lucy's WiFi network (VPN was causing detection issues)
const LOCAL_IP = '192.168.0.147';

function getLocalIP() {
    return LOCAL_IP;
}

// Routes
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/play', (req, res) => {
    res.sendFile(path.join(__dirname, 'player.html'));
});

// Socket.io connection handling
io.on('connection', (socket) => {
    console.log('New connection:', socket.id);
    
    // Send the correct join URL to the host
    socket.emit('server-info', {
        ip: getLocalIP(),
        port: PORT,
        playUrl: `${getLocalIP()}:${PORT}/play`
    });

    // Player joins the game
    socket.on('player-join', (name) => {
        const playerName = name.trim().substring(0, 20) || 'Player';
        gameState.players.set(socket.id, { 
            name: playerName, 
            score: 0 
        });
        console.log(`${playerName} joined the game`);
        
        // Notify everyone
        io.emit('players-update', getPlayersArray());
        socket.emit('join-success', { name: playerName });
    });

    // Host selects a question
    socket.on('question-selected', (data) => {
        gameState.currentQuestion = data;
        gameState.buzzOrder = [];
        gameState.buzzingEnabled = true;
        gameState.questionRevealed = true;
        
        // Notify all players they can buzz
        io.emit('buzzer-ready', { 
            category: data.category,
            points: data.points 
        });
    });

    // Player buzzes in
    socket.on('buzz', () => {
        const player = gameState.players.get(socket.id);
        if (!player || !gameState.buzzingEnabled) return;
        
        // Check if player already buzzed
        if (gameState.buzzOrder.find(b => b.socketId === socket.id)) return;
        
        const buzzTime = Date.now();
        gameState.buzzOrder.push({
            socketId: socket.id,
            name: player.name,
            time: buzzTime
        });

        // If first buzzer, disable buzzing and notify host
        if (gameState.buzzOrder.length === 1) {
            gameState.buzzingEnabled = false;
            io.emit('player-buzzed', { 
                name: player.name,
                socketId: socket.id 
            });
        }

        // Confirm buzz to the player
        socket.emit('buzz-confirmed', { 
            position: gameState.buzzOrder.length 
        });
    });

    // Host marks answer as correct
    socket.on('answer-correct', (socketId) => {
        const player = gameState.players.get(socketId);
        if (player && gameState.currentQuestion) {
            player.score += gameState.currentQuestion.points;
            io.emit('players-update', getPlayersArray());
            io.emit('answer-result', { 
                correct: true, 
                playerName: player.name,
                points: gameState.currentQuestion.points
            });
        }
        resetQuestion();
    });

    // Host marks answer as incorrect
    socket.on('answer-incorrect', (socketId) => {
        const player = gameState.players.get(socketId);
        if (player && gameState.currentQuestion) {
            const penalty = Math.floor(gameState.currentQuestion.points / 2);
            player.score -= penalty;
            io.emit('players-update', getPlayersArray());
            io.emit('answer-result', { 
                correct: false, 
                playerName: player.name,
                points: -penalty
            });
            
            // Allow next person in buzz order to answer, or re-enable buzzing
            if (gameState.buzzOrder.length > 1) {
                gameState.buzzOrder.shift();
                const nextPlayer = gameState.buzzOrder[0];
                io.emit('player-buzzed', { 
                    name: nextPlayer.name,
                    socketId: nextPlayer.socketId 
                });
            } else {
                // Re-enable buzzing for everyone (clear the buzz order first!)
                gameState.buzzOrder = [];
                gameState.buzzingEnabled = true;
                io.emit('buzzer-ready', { 
                    category: gameState.currentQuestion.category,
                    points: gameState.currentQuestion.points 
                });
            }
        }
    });

    // Host skips/closes question without scoring
    socket.on('question-closed', () => {
        resetQuestion();
        io.emit('question-ended');
    });

    // Host requests current state (for reconnection)
    socket.on('get-state', () => {
        socket.emit('players-update', getPlayersArray());
    });

    // Host resets all scores
    socket.on('reset-scores', () => {
        gameState.players.forEach(player => {
            player.score = 0;
        });
        io.emit('players-update', getPlayersArray());
    });

    // Disconnect handling
    socket.on('disconnect', () => {
        const player = gameState.players.get(socket.id);
        if (player) {
            console.log(`${player.name} disconnected`);
            gameState.players.delete(socket.id);
            io.emit('players-update', getPlayersArray());
        }
    });
});

function getPlayersArray() {
    return Array.from(gameState.players.entries()).map(([socketId, player]) => ({
        socketId,
        name: player.name,
        score: player.score
    })).sort((a, b) => b.score - a.score);
}

function resetQuestion() {
    gameState.currentQuestion = null;
    gameState.buzzOrder = [];
    gameState.buzzingEnabled = false;
    gameState.questionRevealed = false;
}

const PORT = 3000;
const localIP = getLocalIP();

server.listen(PORT, () => {
    console.log('\n🎂 ================================== 🎂');
    console.log('   LUCY\'S BIRTHDAY JEOPARDY SERVER');
    console.log('🎂 ================================== 🎂\n');
    console.log(`Host game board: http://localhost:${PORT}`);
    console.log(`\n📱 Players join at:`);
    console.log(`   http://${localIP}:${PORT}/play`);
    console.log(`\n   (Make sure everyone is on the same WiFi!)\n`);
});

