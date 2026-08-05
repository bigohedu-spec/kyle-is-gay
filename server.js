const express = require('express');
const cors = require('cors');
const supabase = require('./supabase-config');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

const PORT = 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

// --- Socket.io 線上對戰邏輯 ---
const rooms = {}; // 格式: { roomID: { players: { socketID: { name, x, y, isIt, lives } } } }

io.on('connection', (socket) => {
    console.log(`🌐 新玩家連線: ${socket.id}`);

    socket.on('join-room', ({ roomID, name }) => {
        socket.join(roomID);
        if (!rooms[roomID]) {
            rooms[roomID] = { players: {} };
        }
        
        // 分配角色 (第一個進來的是 P1, 第二個是 P2)
        const playerCount = Object.keys(rooms[roomID].players).length;
        const role = playerCount === 0 ? 'p1' : 'p2';
        
        rooms[roomID].players[socket.id] = {
            id: socket.id,
            name: name,
            role: role,
            x: role === 'p1' ? 100 : 1000,
            y: 400,
            isIt: role === 'p1', // P1 先當鬼
            lives: 3
        };

        console.log(`🏠 玩家 ${name} 加入房間 ${roomID}，角色: ${role}`);
        
        // 告訴玩家他分配到的角色
        socket.emit('init-player', { role, players: rooms[roomID].players });
        
        // 廣播給房間內其他人有新玩家加入
        socket.to(roomID).emit('player-joined', rooms[roomID].players[socket.id]);
    });

    socket.on('update-pos', ({ roomID, x, y }) => {
        if (rooms[roomID] && rooms[roomID].players[socket.id]) {
            rooms[roomID].players[socket.id].x = x;
            rooms[roomID].players[socket.id].y = y;
            // 廣播位置更新 (排除自己)
            socket.to(roomID).emit('sync-pos', { id: socket.id, x, y });
        }
    });

    socket.on('tag-event', ({ roomID, winnerNum, reason }) => {
        // 廣播回合結束
        io.to(roomID).emit('round-ended', { winnerNum, reason });
    });

    socket.on('disconnect', () => {
        console.log(`❌ 玩家中斷連線: ${socket.id}`);
        // 清理房間資料
        for (const roomID in rooms) {
            if (rooms[roomID].players[socket.id]) {
                delete rooms[roomID].players[socket.id];
                socket.to(roomID).emit('player-left', socket.id);
                if (Object.keys(rooms[roomID].players).length === 0) {
                    delete rooms[roomID];
                }
            }
        }
    });
});

// API: 取得使用者資料 (從 Supabase)
app.get('/api/user/:name', async (req, res) => {
    const name = req.params.name;
    console.log(`🔍 正在查詢使用者: ${name}`);
    try {
        const { data, error } = await supabase
            .from('users')
            .select('unlocked_skills')
            .eq('username', name)
            .maybeSingle(); // 使用 maybeSingle 避免找不到資料時出錯

        if (error) {
            console.error("❌ 查詢錯誤:", error.message);
            // 發生錯誤時（如連線失敗），回傳空技能組讓玩家能繼續進入
            return res.json({ unlockedSkills: [], message: "Supabase 連線失敗，使用本地模式" });
        }
        
        const unlocked = data ? data.unlocked_skills : [];
        console.log(`✅ 查詢成功, 技能: ${JSON.stringify(unlocked)}`);
        res.json({ unlockedSkills: unlocked });
    } catch (err) {
        console.error("💥 伺服器連線異常:", err.message);
        // 即使 fetch 失敗（例如 DNS 沒過），也回傳空資料讓前端能跳轉
        res.json({ unlockedSkills: [], error: "連線失敗" });
    }
});

// API: 更新使用者資料 (解鎖技能到 Supabase)
app.post('/api/user/:name/unlock', async (req, res) => {
    const { skillId } = req.body;
    const name = req.params.name;
    console.log(`🔓 嘗試解鎖技能 [${skillId}] 給使用者 [${name}]`);

    try {
        // 先查出舊資料
        let { data, error: fetchError } = await supabase
            .from('users')
            .select('unlocked_skills')
            .eq('username', name)
            .maybeSingle();

        if (fetchError) {
            console.error("❌ 抓取資料錯誤 (Supabase 可能斷線):", fetchError.message);
            return res.json({ success: false, error: "連線失敗，技能將僅儲存在本地" });
        }

        let skills = data ? data.unlocked_skills : [];
        
        if (!skills.includes(skillId)) {
            skills.push(skillId);
            
            // 寫入/更新資料庫 (使用 upsert)
            const { error: upsertError } = await supabase
                .from('users')
                .upsert({ username: name, unlocked_skills: skills });

            if (upsertError) {
                console.error("❌ 儲存失敗:", upsertError.message);
                return res.json({ success: false, error: upsertError.message });
            }
            console.log(`✨ 解鎖成功! 目前所有技能: ${JSON.stringify(skills)}`);
            res.json({ success: true, unlockedSkills: skills });
        } else {
            console.log(`ℹ️ 技能 [${skillId}] 已經解鎖過了`);
            res.json({ success: true, unlockedSkills: skills });
        }
    } catch (err) {
        console.error("💥 伺服器異常:", err.message);
        res.json({ success: false, error: "伺服器連線異常" });
    }
});

// API: 取得使用者成就 (從 Supabase achievements 表)
app.get('/api/user/:name/achievements', async (req, res) => {
    const name = req.params.name;
    try {
        const { data, error } = await supabase
            .from('achievements')
            .select('achievement_id, unlocked_at')
            .eq('username', name);

        if (error) {
            console.error("❌ 查詢成就錯誤:", error.message);
            return res.json({ achievements: [] }); // 失敗回傳空陣列
        }
        
        res.json({ achievements: data || [] });
    } catch (err) {
        console.error("💥 伺服器連線異常:", err.message);
        res.json({ achievements: [] });
    }
});

// API: 解鎖成就
app.post('/api/user/:name/unlock-achievement', async (req, res) => {
    const { achievementId } = req.body;
    const name = req.params.name;
    const now = new Date().toISOString();

    console.log(`🏆 嘗試為 ${name} 解鎖成就: ${achievementId}`);

    try {
        const { data: existing, error: fetchError } = await supabase
            .from('achievements')
            .select('id')
            .eq('username', name)
            .eq('achievement_id', achievementId)
            .maybeSingle();

        if (fetchError) {
            console.error("❌ 檢查成就時出錯 (連線問題):", fetchError.message);
            return res.json({ success: false, error: "連線失敗" });
        }

        if (existing) {
            return res.json({ success: true, message: '已經解鎖過了' });
        }

        const { error: insertError } = await supabase
            .from('achievements')
            .insert({ 
                username: name, 
                achievement_id: achievementId, 
                unlocked_at: now 
            });

        if (insertError) {
            console.error("❌ 成就儲存失敗:", insertError.message);
            return res.json({ success: false, error: insertError.message });
        }

        console.log(`✨ 成就 ${achievementId} 解鎖成功！`);
        res.json({ success: true, unlocked_at: now });
    } catch (err) {
        console.error("💥 伺服器連線異常:", err.message);
        res.json({ success: false, error: "連線異常" });
    }
});

// API: 提交分數到排行榜 (累加模式：遊玩時間)
app.post('/api/scores', async (req, res) => {
    const { name, score } = req.body; // 這裡的 score 實際上是本次增加的分數 (increment)
    if (!name) return res.status(400).json({ error: "缺少玩家名稱" });

    try {
        // 先抓取該玩家目前的總分
        let { data: currentData, error: fetchError } = await supabase
            .from('scores')
            .select('score')
            .eq('name', name)
            .maybeSingle();

        if (fetchError) throw fetchError;

        const oldScore = currentData ? currentData.score : 0;
        const newScore = oldScore + (score || 0);

        // 使用 upsert 更新總分
        const { error } = await supabase
            .from('scores')
            .upsert({ name, score: newScore }, { onConflict: 'name' });

        if (error) throw error;
        res.json({ success: true, totalScore: newScore });
    } catch (err) {
        console.error("❌ 分數儲存失敗:", err.message);
        res.status(500).json({ error: err.message });
    }
});

// API: 取得前 10 名排行榜
app.get('/api/scores/top', async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('scores')
            .select('name, score')
            .order('score', { ascending: false })
            .limit(10);

        if (error) throw error;
        res.json({ leaderboard: data });
    } catch (err) {
        console.error("❌ 抓取排行榜失敗:", err.message);
        res.status(500).json({ error: err.message });
    }
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 線上對戰伺服器運作中：http://localhost:${PORT}`);
    console.log(`🔗 你也可以試試這個網址：http://127.0.0.1:${PORT}`);
});
