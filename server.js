const express = require("express");
const app = express();
const http = require("http");
const server = http.createServer(app);
const { Server } = require("socket.io");
const yts = require("yt-search");

// This setup tells the server to accept cross-origin requests from Netlify
const io = new Server(server, {
    cors: {
        origin: "*", 
        methods: ["GET", "POST"],
        transports: ["websocket", "polling"]
    }
});

app.get("/", (req, res) => {
    res.send("AudioX Sync Engine Live");
});

const rooms = {};

io.on("connection", (socket) => {
    socket.on("join_room", ({ name, roomCode }) => {
        socket.join(roomCode);
        socket.data.name = name;
        socket.data.room = roomCode;

        if (!rooms[roomCode]) {
            rooms[roomCode] = {
                currentSong: { videoId: "", title: "Waiting for DJ...", addedBy: "System" },
                queue: [], isPlaying: false, serverStartTime: 0
            };
        }
        const room = rooms[roomCode];
        socket.emit("sync_state", {
            currentSong: room.currentSong, queue: room.queue, isPlaying: room.isPlaying,
            time: room.isPlaying ? (Date.now() - room.serverStartTime) / 1000 : 0
        });
        io.to(roomCode).emit("chat_message", { user: "System", text: `${name} joined!` });
    });

    socket.on("search_youtube", async (query) => {
        try {
            const r = await yts(query);
            socket.emit("search_results", r.videos.slice(0, 5));
        } catch (e) { console.log(e); }
    });

    socket.on("request_song", (data) => {
        const roomCode = socket.data.room;
        if (!roomCode || !rooms[roomCode]) return;
        const room = rooms[roomCode];
        if (!room.isPlaying && room.queue.length === 0) {
            playSong(roomCode, data);
        } else {
            room.queue.push(data);
            io.to(roomCode).emit("update_queue", room.queue);
        }
    });

    socket.on("play_control", (time) => {
        const room = rooms[socket.data.room];
        if (!room) return;
        room.isPlaying = true;
        room.serverStartTime = Date.now() - time * 1000;
        io.to(socket.data.room).emit("control_sync", { action: "play", time: time });
    });

    socket.on("pause_control", () => {
        const room = rooms[socket.data.room];
        if (!room) return;
        room.isPlaying = false;
        io.to(socket.data.room).emit("control_sync", { action: "pause" });
    });

    socket.on("seek_to", (time) => {
        const room = rooms[socket.data.room];
        if (!room) return;
        room.serverStartTime = Date.now() - time * 1000;
        io.to(socket.data.room).emit("control_sync", { action: "seek", time: time });
    });

    socket.on("skip_song", () => { startNextSong(socket.data.room); });
    socket.on("song_ended", () => { startNextSong(socket.data.room); });

    socket.on("send_chat", (msg) => {
        if (socket.data.room) io.to(socket.data.room).emit("chat_message", msg);
    });

    function playSong(roomCode, song) {
        const room = rooms[roomCode];
        room.currentSong = song;
        room.isPlaying = true;
        room.serverStartTime = Date.now();
        io.to(roomCode).emit("play_new_song", song);
        io.to(roomCode).emit("update_queue", room.queue);
    }

    function startNextSong(roomCode) {
        const room = rooms[roomCode];
        if (!room) return;
        if (room.queue.length > 0) {
            playSong(roomCode, room.queue.shift());
        }
    }
});

// Force the code to prioritize the container's environment port
const PORT = process.env.PORT || 8080;

server.listen(PORT, "0.0.0.0", () => {
    console.log(`Smart Auto-DJ Server Running on port ${PORT}`);
});
