const express = require("express");
const app = express();
const http = require("http");
const server = http.createServer(app);
const { Server } = require("socket.io");
const io = new Server(server, {
    cors: {
        origin: "*", 
        methods: ["GET", "POST"],
        transports: ["websocket", "polling"]
    }
});
const yts = require("yt-search");

app.get("/", (req, res) => {
    res.sendFile(__dirname + "/index.html");
});

// --- DATA STRUCTURE ---
const rooms = {};

// --- SMART AUTO-DJ CONFIG ---
// Instead of fixed songs, we use search terms to find FRESH music every time.
const AUTO_DJ_MOODS = [
    "Global Top 50 Songs",
    "Best Pop Songs 2024",
    "Trending Music India",
    "Party Hits Remix",
    "LoFi Hip Hop Chill",
    "Best Punjabi Songs",
    "Weeknd Popular Songs",
    "Top Rap Hits Clean",
    "Feel Good Music",
    "Rock Classics",
];

io.on("connection", (socket) => {
    // 1. JOIN ROOM
    socket.on("join_room", ({ name, roomCode }) => {
        socket.join(roomCode);
        socket.data.name = name;
        socket.data.room = roomCode;

        if (!rooms[roomCode]) {
            rooms[roomCode] = {
                currentSong: {
                    videoId: "",
                    title: "Waiting for DJ...",
                    addedBy: "System",
                },
                queue: [],
                isPlaying: false,
                serverStartTime: 0,
            };
            console.log(`Created Room: ${roomCode}`);
        }

        const room = rooms[roomCode];

        socket.emit("sync_state", {
            currentSong: room.currentSong,
            queue: room.queue,
            isPlaying: room.isPlaying,
            time: room.isPlaying
                ? (Date.now() - room.serverStartTime) / 1000
                : 0,
        });

        io.to(roomCode).emit("chat_message", {
            user: "System",
            text: `${name} joined!`,
        });
    });

    // 2. SEARCH
    socket.on("search_youtube", async (query) => {
        try {
            const r = await yts(query);
            socket.emit("search_results", r.videos.slice(0, 5));
        } catch (e) {
            console.log(e);
        }
    });

    // 3. REQUEST SONG
    socket.on("request_song", (data) => {
        const roomCode = socket.data.room;
        if (!roomCode || !rooms[roomCode]) return;
        const room = rooms[roomCode];

        // If System/Auto-DJ is playing, override immediately
        if (
            !room.isPlaying &&
            room.queue.length === 0 &&
            (room.currentSong.addedBy === "System" ||
                room.currentSong.addedBy === "Auto-DJ")
        ) {
            playSong(roomCode, data);
        } else if (!room.isPlaying && room.queue.length === 0) {
            playSong(roomCode, data);
        } else {
            room.queue.push(data);
            io.to(roomCode).emit("update_queue", room.queue);
            io.to(roomCode).emit("chat_message", {
                user: "System",
                text: `${data.user} added "${data.title}"`,
            });
        }
    });

    // 4. CONTROLS
    socket.on("play_control", (time) => {
        const room = getRoom(socket);
        if (!room) return;
        room.isPlaying = true;
        room.serverStartTime = Date.now() - time * 1000;
        io.to(socket.data.room).emit("control_sync", {
            action: "play",
            time: time,
        });
    });

    socket.on("pause_control", () => {
        const room = getRoom(socket);
        if (!room) return;
        room.isPlaying = false;
        io.to(socket.data.room).emit("control_sync", { action: "pause" });
    });

    socket.on("seek_to", (time) => {
        const room = getRoom(socket);
        if (!room) return;
        room.serverStartTime = Date.now() - time * 1000;
        io.to(socket.data.room).emit("control_sync", {
            action: "seek",
            time: time,
        });
    });

    socket.on("skip_song", () => {
        const roomCode = socket.data.room;
        io.to(roomCode).emit("chat_message", {
            user: "System",
            text: `${socket.data.name} skipped.`,
        });
        startNextSong(roomCode);
    });

    socket.on("song_ended", () => {
        startNextSong(socket.data.room);
    });

    socket.on("send_chat", (msg) => {
        if (socket.data.room) io.to(socket.data.room).emit("chat_message", msg);
    });

    // 5. PREV SONG (Restart)
    socket.on("prev_song", () => {
        const room = getRoom(socket);
        if (!room) return;
        room.serverStartTime = Date.now();
        io.to(socket.data.room).emit("control_sync", {
            action: "seek",
            time: 0,
        });
    });

    // --- HELPERS ---
    function getRoom(socket) {
        return rooms[socket.data.room];
    }

    async function startNextSong(roomCode) {
        const room = rooms[roomCode];
        if (!room) return;

        if (room.queue.length > 0) {
            // Play next user request
            playSong(roomCode, room.queue.shift());
        } else {
            // --- SMART AUTO-DJ ---
            // 1. Pick a random mood
            const mood =
                AUTO_DJ_MOODS[Math.floor(Math.random() * AUTO_DJ_MOODS.length)];
            console.log(`Auto-DJ searching for: ${mood}`);

            try {
                // 2. Search YouTube LIVE
                const r = await yts(mood);
                // 3. Pick a random song from top 10 results (so it's not always the same #1 result)
                const randomTrack = r.videos[Math.floor(Math.random() * 10)]; // Top 10

                if (randomTrack) {
                    playSong(roomCode, {
                        videoId: randomTrack.videoId,
                        title: randomTrack.title,
                        thumbnail: randomTrack.thumbnail,
                        addedBy: "Auto-DJ",
                        user: "Auto-DJ",
                    });
                }
            } catch (e) {
                console.log("Auto-DJ failed, retrying...");
            }
        }
    }

    function playSong(roomCode, song) {
        const room = rooms[roomCode];
        room.currentSong = song;
        room.isPlaying = true;
        room.serverStartTime = Date.now();

        io.to(roomCode).emit("play_new_song", song);
        io.to(roomCode).emit("update_queue", room.queue);
    }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Smart Auto-DJ Server Running on port ${PORT}`);
});
