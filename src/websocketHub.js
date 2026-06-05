const { createHash } = require('crypto');
const { WS_GUID } = require('./config');

function createWebSocketFrame(payload) {
  const data = Buffer.from(JSON.stringify(payload));
  const length = data.length;
  let header;

  if (length < 126) {
    header = Buffer.alloc(2);
    header[1] = length;
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }

  header[0] = 0x81;
  return Buffer.concat([header, data]);
}

function sendWebSocketMessage(socket, payload, clients) {
  if (socket.destroyed) {
    clients.delete(socket);
    return;
  }

  socket.write(createWebSocketFrame(payload), (error) => {
    if (error) {
      clients.delete(socket);
      socket.destroy();
    }
  });
}

function handleWebSocketData(socket, buffer, clients) {
  if (!buffer.length) {
    return;
  }

  const opcode = buffer[0] & 0x0f;

  if (opcode === 0x8) {
    clients.delete(socket);
    socket.write(Buffer.from([0x88, 0x00]), () => socket.end());
    return;
  }

  if (opcode === 0x9) {
    socket.write(Buffer.from([0x8a, 0x00]));
  }
}

function createWebSocketHub(getRecords) {
  const clients = new Set();

  function broadcast(payload) {
    for (const socket of clients) {
      sendWebSocketMessage(socket, payload, clients);
    }
  }

  function handleUpgrade(req, socket) {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (url.pathname !== '/mockserver/ws') {
      socket.destroy();
      return;
    }

    const key = req.headers['sec-websocket-key'];

    if (!key) {
      socket.destroy();
      return;
    }

    const accept = createHash('sha1').update(`${key}${WS_GUID}`).digest('base64');

    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '',
        '',
      ].join('\r\n')
    );

    clients.add(socket);
    socket.on('data', (buffer) => handleWebSocketData(socket, buffer, clients));
    socket.on('close', () => clients.delete(socket));
    socket.on('error', () => clients.delete(socket));
    sendWebSocketMessage(socket, { type: 'init', records: getRecords() }, clients);
  }

  return {
    broadcast,
    handleUpgrade,
  };
}

module.exports = {
  createWebSocketHub,
};
