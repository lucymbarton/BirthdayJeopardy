document.addEventListener('DOMContentLoaded', function() {
    const socket = io();
    
    const board = document.getElementById('board');
    const modalOverlay = document.getElementById('modalOverlay');
    const questionText = document.getElementById('questionText');
    const answerText = document.getElementById('answerText');
    const revealBtn = document.getElementById('revealBtn');
    const closeBtn = document.getElementById('closeBtn');
    const playersList = document.getElementById('playersList');
    const joinUrl = document.getElementById('joinUrl');
    const resetScoresBtn = document.getElementById('resetScoresBtn');
    const buzzerStatus = document.getElementById('buzzerStatus');
    const playerBuzzed = document.getElementById('playerBuzzed');
    const buzzedName = document.getElementById('buzzedName');
    const correctBtn = document.getElementById('correctBtn');
    const incorrectBtn = document.getElementById('incorrectBtn');

    let currentBuzzedSocketId = null;
    let currentQuestionData = null;

    // QR Code functionality
    const qrToggleBtn = document.getElementById('qrToggleBtn');
    const qrOverlay = document.getElementById('qrOverlay');
    const qrCloseBtn = document.getElementById('qrCloseBtn');
    const qrImage = document.getElementById('qrImage');
    const qrUrl = document.getElementById('qrUrl');

    // Function to set the play URL in all places
    function setPlayUrl(playUrl) {
        joinUrl.textContent = playUrl;
        const fullPlayUrl = `http://${playUrl}`;
        qrImage.src = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(fullPlayUrl)}`;
        qrUrl.textContent = playUrl;
    }

    // Set a fallback immediately (in case server-info is slow)
    setPlayUrl('192.168.0.147:3000/play');

    // Get the correct join URL from the server (will override with correct IP)
    socket.on('server-info', (info) => {
        setPlayUrl(info.playUrl);
    });

    qrToggleBtn.addEventListener('click', () => {
        qrOverlay.classList.add('active');
    });

    qrCloseBtn.addEventListener('click', () => {
        qrOverlay.classList.remove('active');
    });

    qrOverlay.addEventListener('click', (e) => {
        if (e.target === qrOverlay) {
            qrOverlay.classList.remove('active');
        }
    });

    // Request current state
    socket.emit('get-state');

    // Generate question cells
    const pointValues = [100, 200, 300, 400, 500];
    
    for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 6; col++) {
            const cell = document.createElement('div');
            cell.className = 'question-cell';
            cell.textContent = `$${pointValues[row]}`;
            cell.dataset.col = col;
            cell.dataset.row = row;
            
            cell.addEventListener('click', function() {
                if (!this.classList.contains('used')) {
                    openQuestion(col, row);
                }
            });
            
            board.appendChild(cell);
        }
    }

    function openQuestion(col, row) {
        const question = gameData.questions[col][row];
        currentQuestionData = {
            col,
            row,
            category: gameData.categories[col],
            points: question.points,
            question: question.question,
            answer: question.answer
        };
        
        questionText.textContent = question.question;
        answerText.textContent = question.answer;
        answerText.classList.remove('visible');
        revealBtn.classList.remove('hidden');
        
        // Reset buzzer UI
        buzzerStatus.style.display = 'block';
        playerBuzzed.style.display = 'none';
        currentBuzzedSocketId = null;
        
        modalOverlay.classList.add('active');
        
        // Store current cell reference
        modalOverlay.dataset.col = col;
        modalOverlay.dataset.row = row;
        
        // Play reveal sound
        playRevealSound();
        
        // Notify players that a question is active
        socket.emit('question-selected', {
            category: gameData.categories[col],
            points: question.points
        });
    }

    // Handle player buzz
    socket.on('player-buzzed', (data) => {
        currentBuzzedSocketId = data.socketId;
        buzzerStatus.style.display = 'none';
        playerBuzzed.style.display = 'block';
        buzzedName.textContent = `🔔 ${data.name} buzzed in!`;
        playBuzzerSound();
    });

    // Correct answer
    correctBtn.addEventListener('click', function() {
        if (currentBuzzedSocketId) {
            playCorrectSound();
            socket.emit('answer-correct', currentBuzzedSocketId);
            markCellUsed();
            closeModal();
        }
    });

    // Incorrect answer
    incorrectBtn.addEventListener('click', function() {
        if (currentBuzzedSocketId) {
            playWrongSound();
            socket.emit('answer-incorrect', currentBuzzedSocketId);
            currentBuzzedSocketId = null;
            // Don't close - wait for next buzz or host to close
            buzzerStatus.style.display = 'block';
            playerBuzzed.style.display = 'none';
        }
    });

    revealBtn.addEventListener('click', function() {
        answerText.classList.add('visible');
        revealBtn.classList.add('hidden');
    });

    closeBtn.addEventListener('click', function() {
        // Only mark the cell as used if the answer was revealed
        const wasAnswerRevealed = answerText.classList.contains('visible');
        
        if (wasAnswerRevealed) {
            markCellUsed();
        }
        
        socket.emit('question-closed');
        closeModal();
    });

    function markCellUsed() {
        const col = modalOverlay.dataset.col;
        const row = modalOverlay.dataset.row;
        const cells = document.querySelectorAll('.question-cell');
        cells[parseInt(row) * 6 + parseInt(col)].classList.add('used');
    }

    function closeModal() {
        modalOverlay.classList.remove('active');
        currentQuestionData = null;
        currentBuzzedSocketId = null;
    }

    // Close modal when clicking outside
    modalOverlay.addEventListener('click', function(e) {
        if (e.target === modalOverlay) {
            closeBtn.click();
        }
    });

    // Keyboard support
    document.addEventListener('keydown', function(e) {
        if (modalOverlay.classList.contains('active')) {
            if (e.key === ' ' || e.key === 'Enter') {
                if (!revealBtn.classList.contains('hidden')) {
                    revealBtn.click();
                }
            } else if (e.key === 'Escape') {
                closeBtn.click();
            } else if (e.key === 'y' || e.key === 'Y') {
                if (currentBuzzedSocketId) {
                    correctBtn.click();
                }
            } else if (e.key === 'n' || e.key === 'N') {
                if (currentBuzzedSocketId) {
                    incorrectBtn.click();
                }
            }
        }
    });

    // Update players list
    socket.on('players-update', (players) => {
        if (players.length === 0) {
            playersList.innerHTML = '<div class="no-players">Waiting for players to join...</div>';
        } else {
            playersList.innerHTML = players.map((player, index) => `
                <div class="player-card ${index === 0 && player.score > 0 ? 'leading' : ''}">
                    <div class="player-rank">${index + 1}</div>
                    <div class="player-info">
                        <div class="player-card-name">${escapeHtml(player.name)}</div>
                        <div class="player-card-score">$${player.score}</div>
                    </div>
                </div>
            `).join('');
        }
    });

    // Reset scores
    resetScoresBtn.addEventListener('click', function() {
        if (confirm('Reset all player scores to $0?')) {
            socket.emit('reset-scores');
        }
    });

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
});
