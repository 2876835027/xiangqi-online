const WebSocket = require('ws');

const PORT = process.env.PORT || 8080;
const wss = new WebSocket.Server({ port: PORT });

const rooms = new Map();
const clients = new Map();

function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = '';
  for (let i = 0; i < 6; i++) {
    id += chars[Math.floor(Math.random() * chars.length)];
  }
  return id;
}

wss.on('connection', (ws) => {
  console.log('新连接');

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString());
      handleMessage(ws, msg);
    } catch (e) {
      ws.send(JSON.stringify({ type: 'error', payload: { message: '消息格式错误' } }));
    }
  });

  ws.on('close', () => {
    handleDisconnect(ws);
  });

  ws.on('error', () => {
    handleDisconnect(ws);
  });
});

function handleMessage(ws, msg) {
  const { type, payload = {} } = msg;

  switch (type) {
    case 'create_room': {
      const roomId = generateRoomId();
      rooms.set(roomId, {
        red: ws,
        black: null,
        moves: [],
        createdAt: Date.now()
      });
      clients.set(ws, { roomId, color: 'red' });
      ws.send(JSON.stringify({ type: 'room_created', payload: { roomId, color: 'red' } }));
      console.log(`房间创建: ${roomId}`);
      break;
    }

    case 'join_room': {
      const { roomId } = payload;
      if (!roomId || typeof roomId !== 'string') {
        ws.send(JSON.stringify({ type: 'error', payload: { message: '请输入房间号' } }));
        return;
      }
      const code = roomId.toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) {
        ws.send(JSON.stringify({ type: 'error', payload: { message: '房间不存在' } }));
        return;
      }
      if (room.black) {
        ws.send(JSON.stringify({ type: 'error', payload: { message: '房间已满' } }));
        return;
      }
      room.black = ws;
      clients.set(ws, { roomId: code, color: 'black' });
      room.red.send(JSON.stringify({ type: 'game_start', payload: {} }));
      ws.send(JSON.stringify({ type: 'game_start', payload: {} }));
      console.log(`玩家加入房间: ${code}`);
      break;
    }

    case 'move': {
      const client = clients.get(ws);
      if (!client) return;
      const room = rooms.get(client.roomId);
      if (!room) return;
      const moveCount = room.moves.length;
      if (client.color === 'red' && moveCount % 2 !== 0) return;
      if (client.color === 'black' && moveCount % 2 !== 1) return;
      room.moves.push(payload);
      const opponent = client.color === 'red' ? room.black : room.red;
      if (opponent && opponent.readyState === WebSocket.OPEN) {
        opponent.send(JSON.stringify({ type: 'opponent_move', payload }));
      }
      break;
    }

    case 'undo_request':
    case 'undo_response':
    case 'resign': {
      const client = clients.get(ws);
      if (!client) return;
      const room = rooms.get(client.roomId);
      if (!room) return;
      const opponent = client.color === 'red' ? room.black : room.red;
      if (opponent && opponent.readyState === WebSocket.OPEN) {
        const forwardType = type === 'resign' ? 'opponent_resign' : type;
        opponent.send(JSON.stringify({ type: forwardType, payload }));
      }
      break;
    }

    case 'ping': {
      ws.send(JSON.stringify({ type: 'pong', payload: {} }));
      break;
    }
  }
}

function handleDisconnect(ws) {
  const client = clients.get(ws);
  if (!client) return;
  const room = rooms.get(client.roomId);
  if (!room) return;

  const opponent = client.color === 'red' ? room.black : room.red;
  if (opponent && opponent.readyState === WebSocket.OPEN) {
    opponent.send(JSON.stringify({ type: 'opponent_disconnected', payload: {} }));
  }

  // Keep room alive for 60s for reconnection
  setTimeout(() => {
    if (room.red === ws && room.black && room.black.readyState === WebSocket.OPEN) {
      room.black.send(JSON.stringify({ type: 'opponent_disconnected', payload: { timeout: true } }));
    } else if (room.black === ws && room.red && room.red.readyState === WebSocket.OPEN) {
      room.red.send(JSON.stringify({ type: 'opponent_disconnected', payload: { timeout: true } }));
    }
    clients.delete(ws);
  }, 60000);
}

// Cleanup stale rooms every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [id, room] of rooms) {
    if (now - room.createdAt > 30 * 60 * 1000) {
      rooms.delete(id);
    }
  }
}, 5 * 60 * 1000);

console.log(`象棋联机服务器已启动，端口: ${PORT}`);
