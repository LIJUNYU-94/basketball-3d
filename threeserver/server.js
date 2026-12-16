const http = require('http');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = 3000;

// 创建 HTTP 服务器
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('3D Basketball 1VS1 WebSocket Server Running');
});

const wss = new WebSocketServer({ server });

// 初始 4 个对战房间数据结构
let rooms = [
  { id: 1, name: 'ROOM 1', status: 'waiting', countdownTimer: null, player1: null, player2: null, score: { player1: 0, player2: 0 }, ballOwner: 'player1' },
  { id: 2, name: 'ROOM 2', status: 'waiting', countdownTimer: null, player1: null, player2: null, score: { player1: 0, player2: 0 }, ballOwner: 'player1' },
  { id: 3, name: 'ROOM 3', status: 'waiting', countdownTimer: null, player1: null, player2: null, score: { player1: 0, player2: 0 }, ballOwner: 'player1' },
  { id: 4, name: 'ROOM 4', status: 'waiting', countdownTimer: null, player1: null, player2: null, score: { player1: 0, player2: 0 }, ballOwner: 'player1' }
];

// 获取安全的房间快照 (除去循环引用与 socket 对象)
function getRoomsSnapshot() {
  return rooms.map(r => ({
    id: r.id,
    name: r.name,
    status: r.status,
    score: r.score || { player1: 0, player2: 0 },
    ballOwner: r.ballOwner || 'player1',
    player1: r.player1 ? {
      socketId: r.player1.socketId,
      name: r.player1.name,
      selectedPlayerKey: r.player1.selectedPlayerKey,
      selectedPlayerName: r.player1.selectedPlayerName,
      ready: r.player1.ready
    } : null,
    player2: r.player2 ? {
      socketId: r.player2.socketId,
      name: r.player2.name,
      selectedPlayerKey: r.player2.selectedPlayerKey,
      selectedPlayerName: r.player2.selectedPlayerName,
      ready: r.player2.ready
    } : null
  }));
}

function getRoomSnapshot(roomId) {
  const r = rooms.find(item => item.id === roomId);
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    status: r.status,
    score: r.score || { player1: 0, player2: 0 },
    ballOwner: r.ballOwner || 'player1',
    player1: r.player1 ? {
      socketId: r.player1.socketId,
      name: r.player1.name,
      selectedPlayerKey: r.player1.selectedPlayerKey,
      selectedPlayerName: r.player1.selectedPlayerName,
      ready: r.player1.ready
    } : null,
    player2: r.player2 ? {
      socketId: r.player2.socketId,
      name: r.player2.name,
      selectedPlayerKey: r.player2.selectedPlayerKey,
      selectedPlayerName: r.player2.selectedPlayerName,
      ready: r.player2.ready
    } : null
  };
}

// 广播给所有客户端 (Lobby 列表更新)
function broadcastLobbyState() {
  const msg = JSON.stringify({
    type: 'LOBBY_STATE',
    rooms: getRoomsSnapshot()
  });
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  });
}

// 广播给指定房间内的玩家
function broadcastToRoom(roomId, data) {
  const room = rooms.find(r => r.id === roomId);
  if (!room) return;
  const msg = JSON.stringify(data);

  [room.player1, room.player2].forEach(p => {
    if (p && p.ws && p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(msg);
    }
  });
}

// 取消倒计时
function cancelRoomCountdown(room) {
  if (room.countdownTimer) {
    clearInterval(room.countdownTimer);
    room.countdownTimer = null;
  }
  if (room.status === 'ready') {
    room.status = 'waiting';
  }
  broadcastToRoom(room.id, { type: 'COUNTDOWN_CANCELLED' });
}

// 检查是否具备启动倒计时条件
function checkAndStartCountdown(room) {
  if (!room.player1 || !room.player2) return;
  if (!room.player1.selectedPlayerKey || !room.player2.selectedPlayerKey) return;
  if (!room.player1.ready || !room.player2.ready) return;

  if (room.status === 'playing') return;

  room.status = 'ready';
  broadcastLobbyState();
  broadcastToRoom(room.id, { type: 'ROOM_STATE', room: getRoomSnapshot(room.id) });
  broadcastToRoom(room.id, { type: 'GAME_STARTING' });

  let count = 3;
  broadcastToRoom(room.id, { type: 'COUNTDOWN_TICK', count });

  if (room.countdownTimer) clearInterval(room.countdownTimer);

  room.countdownTimer = setInterval(() => {
    count--;
    if (count > 0) {
      broadcastToRoom(room.id, { type: 'COUNTDOWN_TICK', count });
    } else {
      clearInterval(room.countdownTimer);
      room.countdownTimer = null;
      room.status = 'playing';
      room.score = { player1: 0, player2: 0 };
      room.ballOwner = 'player1';
      room.ballAuthority = 'player1';

      console.log(`[1VS1 GAME START] Room ${room.id} started!`);
      broadcastToRoom(room.id, { type: 'GAME_START', ballOwner: 'player1', ballAuthority: 'player1' });
      broadcastLobbyState();
      broadcastToRoom(room.id, { type: 'ROOM_STATE', room: getRoomSnapshot(room.id) });
    }
  }, 1000);
}

wss.on('connection', (ws) => {
  const socketId = Math.random().toString(36).substring(2, 9);
  ws.socketId = socketId;
  let currentRoomId = null;

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);

      switch (data.type) {
        case 'JOIN_LOBBY': {
          ws.send(JSON.stringify({
            type: 'LOBBY_STATE',
            rooms: getRoomsSnapshot()
          }));
          break;
        }

        case 'JOIN_ROOM': {
          const roomId = parseInt(data.roomId);
          const room = rooms.find(r => r.id === roomId);

          if (!room) {
            ws.send(JSON.stringify({ type: 'ERROR', message: '部屋が存在しません' }));
            return;
          }

          if (room.status === 'playing') {
            ws.send(JSON.stringify({ type: 'ERROR', message: 'この部屋は現在試合中（MATCH IN PROGRESS）です' }));
            return;
          }

          let slot = null;
          if (!room.player1) slot = 'player1';
          else if (!room.player2) slot = 'player2';

          if (!slot) {
            ws.send(JSON.stringify({ type: 'ERROR', message: '部屋が満员です (2/2)' }));
            return;
          }

          const playerObj = {
            socketId: ws.socketId,
            name: data.playerName || (slot === 'player1' ? 'Player A' : 'Player B'),
            selectedPlayerKey: null,
            selectedPlayerName: null,
            ready: false,
            ws: ws
          };

          room[slot] = playerObj;
          currentRoomId = roomId;

          ws.send(JSON.stringify({
            type: 'ROOM_JOINED',
            roomId: roomId,
            slot: slot,
            room: getRoomSnapshot(roomId)
          }));

          broadcastToRoom(roomId, {
            type: 'ROOM_STATE',
            room: getRoomSnapshot(roomId)
          });
          broadcastLobbyState();
          break;
        }

        case 'LEAVE_ROOM': {
          if (!currentRoomId) return;
          const room = rooms.find(r => r.id === currentRoomId);
          if (room) {
            cancelRoomCountdown(room);
            if (room.player1 && room.player1.socketId === ws.socketId) room.player1 = null;
            if (room.player2 && room.player2.socketId === ws.socketId) room.player2 = null;

            if (!room.player1 && !room.player2) {
              room.status = 'waiting';
            }

            broadcastToRoom(room.id, { type: 'ROOM_STATE', room: getRoomSnapshot(room.id) });
            broadcastLobbyState();
          }
          currentRoomId = null;
          ws.send(JSON.stringify({ type: 'ROOM_LEFT' }));
          break;
        }

        case 'SELECT_PLAYER': {
          if (!currentRoomId) return;
          const room = rooms.find(r => r.id === currentRoomId);
          if (!room) return;

          let player = null;
          if (room.player1 && room.player1.socketId === ws.socketId) player = room.player1;
          if (room.player2 && room.player2.socketId === ws.socketId) player = room.player2;

          if (player) {
            // 如果已 Ready 则不允许换球星
            if (player.ready) {
              ws.send(JSON.stringify({ type: 'ERROR', message: 'Ready 状態では球星を変更できません。Ready を解除してください。' }));
              return;
            }
            player.selectedPlayerKey = data.selectedPlayerKey;
            player.selectedPlayerName = data.selectedPlayerName;

            broadcastToRoom(room.id, { type: 'ROOM_STATE', room: getRoomSnapshot(room.id) });
          }
          break;
        }

        case 'SET_READY': {
          if (!currentRoomId) return;
          const room = rooms.find(r => r.id === currentRoomId);
          if (!room) return;

          let player = null;
          if (room.player1 && room.player1.socketId === ws.socketId) player = room.player1;
          if (room.player2 && room.player2.socketId === ws.socketId) player = room.player2;

          if (player) {
            if (!player.selectedPlayerKey && data.ready) {
              ws.send(JSON.stringify({ type: 'ERROR', message: '選手を選択してから Ready してください。' }));
              return;
            }

            player.ready = !!data.ready;

            if (!player.ready) {
              cancelRoomCountdown(room);
            }

            broadcastToRoom(room.id, { type: 'ROOM_STATE', room: getRoomSnapshot(room.id) });

            if (player.ready) {
              checkAndStartCountdown(room);
            }
          }
          break;
        }

        // ── 1VS1 实况双人联机同步协议 ──
        case 'PLAYER_STATE': {
          if (!currentRoomId) return;
          const room = rooms.find(r => r.id === currentRoomId);
          if (!room) return;
          const slot = (room.player1 && room.player1.socketId === ws.socketId) ? 'player1' : 'player2';
          const opponent = (slot === 'player1') ? room.player2 : room.player1;
          if (opponent && opponent.ws && opponent.ws.readyState === WebSocket.OPEN) {
            opponent.ws.send(JSON.stringify({
              type: 'PLAYER_STATE',
              fromSlot: slot,
              position: data.position,
              rotationY: data.rotationY
            }));
          }
          break;
        }

        case 'PLAYER_ACTION': {
          if (!currentRoomId) return;
          const room = rooms.find(r => r.id === currentRoomId);
          if (!room) return;
          const slot = (room.player1 && room.player1.socketId === ws.socketId) ? 'player1' : 'player2';
          const opponent = (slot === 'player1') ? room.player2 : room.player1;
          if (opponent && opponent.ws && opponent.ws.readyState === WebSocket.OPEN) {
            opponent.ws.send(JSON.stringify({
              type: 'PLAYER_ACTION',
              fromSlot: slot,
              action: data.action
            }));
          }
          break;
        }

        case 'BALL_STATE': {
          if (!currentRoomId) return;
          const room = rooms.find(r => r.id === currentRoomId);
          if (!room) return;
          const slot = (room.player1 && room.player1.socketId === ws.socketId) ? 'player1' : 'player2';
          const opponent = (slot === 'player1') ? room.player2 : room.player1;
          if (opponent && opponent.ws && opponent.ws.readyState === WebSocket.OPEN) {
            opponent.ws.send(JSON.stringify({
              type: 'BALL_STATE',
              fromSlot: slot,
              ball: data.ball
            }));
          }
          break;
        }

        case 'SHOT_CHARGE_START': {
          if (!currentRoomId) return;
          const room = rooms.find(r => r.id === currentRoomId);
          if (!room) return;
          const slot = (room.player1 && room.player1.socketId === ws.socketId) ? 'player1' : 'player2';
          const opponent = (slot === 'player1') ? room.player2 : room.player1;
          if (opponent && opponent.ws && opponent.ws.readyState === WebSocket.OPEN) {
            opponent.ws.send(JSON.stringify({
              type: 'SHOT_CHARGE_START',
              fromSlot: slot
            }));
          }
          break;
        }

        case 'SHOT_RELEASE': {
          if (!currentRoomId) return;
          const room = rooms.find(r => r.id === currentRoomId);
          if (!room) return;
          const slot = (room.player1 && room.player1.socketId === ws.socketId) ? 'player1' : 'player2';
          
          // 出手离手: 持球人置为 none，但广播 Authority 保持为 shooter (投篮者保持发包权直至被捡球)
          room.ballOwner = 'none';
          room.ballAuthority = slot;

          broadcastToRoom(room.id, {
            type: 'BALL_OWNER_CHANGED',
            ballOwner: 'none',
            ballAuthority: slot
          });

          const opponent = (slot === 'player1') ? room.player2 : room.player1;
          if (opponent && opponent.ws && opponent.ws.readyState === WebSocket.OPEN) {
            opponent.ws.send(JSON.stringify({
              type: 'SHOT_RELEASE',
              fromSlot: slot,
              shotData: data.shotData
            }));
          }
          break;
        }

        case 'PICKUP_BALL': {
          if (!currentRoomId) return;
          const room = rooms.find(r => r.id === currentRoomId);
          if (!room) return;
          const slot = (room.player1 && room.player1.socketId === ws.socketId) ? 'player1' : 'player2';

          // 只有球权为 none 自由状态时才允许抢球
          if (room.ballOwner === 'none' || !room.ballOwner) {
            room.ballOwner = slot;
            room.ballAuthority = slot;
            console.log(`[BALL PICKUP] Room ${room.id} Ball claimed by ${slot}`);
            broadcastToRoom(room.id, {
              type: 'BALL_OWNER_CHANGED',
              ballOwner: slot,
              ballAuthority: slot,
              pickerSlot: slot
            });
          }
          break;
        }

        case 'SHOT_MADE': {
          if (!currentRoomId) return;
          const room = rooms.find(r => r.id === currentRoomId);
          if (!room) return;
          const slot = (room.player1 && room.player1.socketId === ws.socketId) ? 'player1' : 'player2';
          if (!room.score) room.score = { player1: 0, player2: 0 };

          const points = parseInt(data.points) || 2;
          room.score[slot] += points;

          console.log(`[SHOT MADE] Room ${room.id} ${slot} scored ${points} pts! Total Score: P1 ${room.score.player1} - P2 ${room.score.player2}`);

          // 广播最新比分给房间内双方
          broadcastToRoom(room.id, {
            type: 'SCORE_UPDATE',
            score: room.score,
            scorerSlot: slot,
            pointsScored: points
          });

          // 21 分胜利检查 (First to 21)
          if (room.score[slot] >= 21) {
            const winnerPlayer = room[slot];
            console.log(`[GAME OVER] Room ${room.id} Winner: ${winnerPlayer.name} (${slot}) with ${room.score[slot]} pts!`);

            broadcastToRoom(room.id, {
              type: 'GAME_OVER',
              winnerSlot: slot,
              winnerName: winnerPlayer.name || (slot === 'player1' ? 'Player 1' : 'Player 2'),
              finalScore: room.score
            });

            room.status = 'waiting';
            if (room.player1) room.player1.ready = false;
            if (room.player2) room.player2.ready = false;
            broadcastLobbyState();
            broadcastToRoom(room.id, { type: 'ROOM_STATE', room: getRoomSnapshot(room.id) });
          }
          break;
        }

        default:
          break;
      }
    } catch (err) {
      console.error('Socket message parse error:', err);
    }
  });

  ws.on('close', () => {
    if (currentRoomId) {
      const room = rooms.find(r => r.id === currentRoomId);
      if (room) {
        cancelRoomCountdown(room);
        if (room.player1 && room.player1.socketId === ws.socketId) room.player1 = null;
        if (room.player2 && room.player2.socketId === ws.socketId) room.player2 = null;

        if (!room.player1 && !room.player2) {
          room.status = 'waiting';
        }

        broadcastToRoom(room.id, { type: 'ROOM_STATE', room: getRoomSnapshot(room.id) });
        broadcastLobbyState();
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`===========================================`);
  console.log(`🏀 3D Basketball WebSocket Server Started`);
  console.log(`📡 Listening on ws://localhost:${PORT}`);
  console.log(`===========================================`);
});
