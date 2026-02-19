const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");

const app = express();
app.use(express.static("public"));
const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

app.use(cors({ origin: "*" }));

const canvasWidth = 35;
const canvasHeight = 20;
const middleWallX = Math.floor(canvasWidth / 2);
const passageYStart = Math.floor(canvasHeight / 2) - 2;
const passageYEnd = passageYStart + 5;

function isPositionOnWall(position) {
    return (
        position.x === middleWallX &&
        (position.y < passageYStart || position.y > passageYEnd)
    );
}

function isPositionOnOuterWall(position) {
    return (
        position.x === 0 ||
        position.x === canvasWidth - 1 ||
        position.y === 0 ||
        position.y === canvasHeight - 1
    );
}

function isPositionOnSnake(position, snake) {
    return snake.some(segment => segment.x === position.x && segment.y === position.y);
}

function randomPositionInArea(startX, endX) {
    let position;
    do {
        position = {
            x: Math.floor(Math.random() * (endX - startX) + startX),
            y: Math.floor(Math.random() * (canvasHeight - 2)) + 1,
        };
    } while (
        isPositionOnWall(position) ||
        isPositionOnOuterWall(position)
    );
    return position;
}

function generateValidFood(snake1, snake2, side) {
    let position;
    if (side === "left") {
        // skip x=1 (Player1's spawn), so use [2, middleWallX]
        do {
            position = randomPositionInArea(2, middleWallX);
        } while (
            isPositionOnSnake(position, snake1) ||
            isPositionOnSnake(position, snake2) ||
            isPositionOnOuterWall(position)
        );
    } else {
        // skip x=canvasWidth-2 (Player2's spawn), so use [middleWallX+1, canvasWidth-2]
        do {
            position = randomPositionInArea(middleWallX + 1, canvasWidth - 2);
        } while (
            isPositionOnSnake(position, snake1) ||
            isPositionOnSnake(position, snake2) ||
            isPositionOnOuterWall(position)
        );
    }
    return position;
}

// We no longer call generateSpecialFood automatically every 20s.
// Instead, we schedule it 20s after game start or after it is eaten.
function generateSpecialFood(snake1, snake2) {
    const minX = Math.max(1, middleWallX - 2);
    const maxX = Math.min(canvasWidth - 2, middleWallX + 2);
    const minY = Math.max(1, passageYStart);
    const maxY = Math.min(canvasHeight - 2, passageYEnd);

    let position;
    do {
        position = {
            x: Math.floor(Math.random() * (maxX - minX + 1)) + minX,
            y: Math.floor(Math.random() * (maxY - minY + 1)) + minY
        };
    } while (
        isPositionOnWall(position) ||
        isPositionOnOuterWall(position) ||
        isPositionOnSnake(position, snake1) ||
        isPositionOnSnake(position, snake2)
    );
    return position;
}

let specialFood = null; // Start with no specialFood
let specialFoodTimeout = null;

function scheduleSpecialFood() {
    // If there's an old timer, clear it
    if (specialFoodTimeout) {
        clearTimeout(specialFoodTimeout);
    }
    // After 20s, spawn specialFood
    specialFoodTimeout = setTimeout(() => {
        specialFood = generateSpecialFood(snake1, snake2);
    }, 20000);
}

// ========== SNAKE SETUP ==========

let snake1 = [{ x: 1, y: 1 }];
let direction1 = "DOWN";
let initialSnake1 = [{ x: 1, y: 1 }];
let length1 = 3;
let respawn1 = false;

let snake2 = [{ x: canvasWidth - 2, y: 1 }];
let direction2 = "DOWN";
let initialSnake2 = [{ x: canvasWidth - 2, y: 1 }];
let length2 = 3;
let respawn2 = false;

let food1 = generateValidFood(snake1, snake2, "left");
let food2 = generateValidFood(snake1, snake2, "right");

// We'll spawn specialFood 20s after server start
scheduleSpecialFood();

let egg = null;

// Scores
let score1 = 0;
let score2 = 0;

const port = process.env.PORT || 3000;

io.on("connection", (socket) => {
    console.log("A player connected");

    socket.on("joinGame", (data) => {
        console.log(`${data.player} joined`);
    });

    socket.on("move", ({ player, direction }) => {
        if (player === "player1" && isValidMove(direction1, direction)) {
            direction1 = direction;
            respawn1 = false;
        } else if (player === "player2" && isValidMove(direction2, direction)) {
            direction2 = direction;
            respawn2 = false;
        }
    });

    socket.on("disconnect", () => {
        console.log("A player disconnected");
    });
});

// Move snakes at interval
setInterval(() => {
    if (respawn1) {
        direction1 = "DOWN";
        respawn1 = false;
    }
    if (respawn2) {
        direction2 = "DOWN";
        respawn2 = false;
    }

    moveSnake("player1");
    moveSnake("player2");

    const gameState = {
        snake1,
        snake2,
        direction1,
        direction2,
        food1,
        food2,
        specialFood,
        egg,
        score1,
        score2,
        middleWallX
    };
    io.emit("gameState", gameState);
}, 100);

function isValidMove(currentDirection, newDirection) {
    if (currentDirection === "UP" && newDirection === "DOWN") return false;
    if (currentDirection === "DOWN" && newDirection === "UP") return false;
    if (currentDirection === "LEFT" && newDirection === "RIGHT") return false;
    if (currentDirection === "RIGHT" && newDirection === "LEFT") return false;
    return true;
}

function handleRespawn(player) {
    if (player === "player1") {
        score1 = Math.max(0, score1 - 1);
        snake1 = [...initialSnake1];
        respawn1 = true;
    } else {
        score2 = Math.max(0, score2 - 1);
        snake2 = [...initialSnake2];
        respawn2 = true;
    }
}

function moveSnake(player) {
    let snake = player === "player1" ? snake1 : snake2;
    let direction = player === "player1" ? direction1 : direction2;
    let opponentSnake = player === "player1" ? snake2 : snake1;
    let length = player === "player1" ? length1 : length2;

    let head = { ...snake[0] };
    if (direction === "UP") head.y--;
    if (direction === "DOWN") head.y++;
    if (direction === "LEFT") head.x--;
    if (direction === "RIGHT") head.x++;

    // Collision with walls
    if (isPositionOnWall(head) || isPositionOnOuterWall(head)) {
        handleRespawn(player);
        return;
    }

    // Collision with itself
    if (snake.slice(1).some(segment => segment.x === head.x && segment.y === head.y)) {
        handleRespawn(player);
        return;
    }

    // Collision with opponent's body
    if (isPositionOnSnake(head, opponentSnake)) {
        handleRespawn(player);
        return;
    }

    // Head-on collision
    if (head.x === opponentSnake[0].x && head.y === opponentSnake[0].y) {
        handleRespawn("player1");
        handleRespawn("player2");
        return;
    }

    // Food logic
    if (player === "player1" && head.x === food1.x && head.y === food1.y) {
        score1++;
        length1++; // Always +1
        food1 = generateValidFood(snake1, snake2, "left");
    } else if (player === "player2" && head.x === food2.x && head.y === food2.y) {
        score2++;
        length2++; // Always +1
        food2 = generateValidFood(snake1, snake2, "right");
    } else if (head.x === food2.x && head.y === food2.y && player === "player1") {
        // Player 1 ate Player 2's food
        score1 = Math.max(0, score1 - 4);
        length1 += 2;
        food2 = generateValidFood(snake1, snake2, "right");
    } else if (head.x === food1.x && head.y === food1.y && player === "player2") {
        // Player 2 ate Player 1's food
        score2 = Math.max(0, score2 - 4);
        length2 += 2;
        food1 = generateValidFood(snake1, snake2, "left");
    } else if (specialFood && head.x === specialFood.x && head.y === specialFood.y) {
        // If eaten, remove it, schedule next in 20s
        if (player === "player1") {
            score1 += 3;
            length1++;
        } else {
            score2 += 3;
            length2++;
        }
        specialFood = null;
        scheduleSpecialFood();
    }

    // Move the snake
    snake.unshift(head);

    // Trim snake to its correct length
    while (snake.length > length) {
        snake.pop();
    }
}

server.listen(port, () => {
    console.log("Server running on port " + port);
});

