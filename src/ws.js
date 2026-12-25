import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD_BYTES = 1024 * 1024; // 1 MiB safety limit

export function computeAcceptKey(secWebSocketKey) {
  return crypto
    .createHash('sha1')
    .update(secWebSocketKey + WS_GUID)
    .digest('base64');
}

/**
 * Encode an unmasked server-to-client RFC 6455 frame.
 */
export function encodeFrame(opcode, payloadBuffer = Buffer.alloc(0)) {
  const payload = Buffer.isBuffer(payloadBuffer) ? payloadBuffer : Buffer.from(payloadBuffer);
  const length = payload.length;
  let header;

  if (length < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = length;
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }

  return Buffer.concat([header, payload]);
}

/**
 * Parse a single RFC 6455 frame from the start of `buffer`.
 * Returns `{ frame, bytesConsumed }` or `null` when more bytes are needed.
 */
export function decodeFrame(buffer) {
  if (buffer.length < 2) return null;

  const firstByte = buffer[0];
  const secondByte = buffer[1];
  const fin = (firstByte & 0x80) !== 0;
  const opcode = firstByte & 0x0f;
  const masked = (secondByte & 0x80) !== 0;
  let payloadLength = secondByte & 0x7f;
  let offset = 2;

  if (payloadLength === 126) {
    if (buffer.length < 4) return null;
    payloadLength = buffer.readUInt16BE(2);
    offset = 4;
  } else if (payloadLength === 127) {
    if (buffer.length < 10) return null;
    const bigLen = buffer.readBigUInt64BE(2);
    if (bigLen > BigInt(MAX_PAYLOAD_BYTES)) {
      throw new Error('WebSocket payload exceeds maximum allowed size');
    }
    payloadLength = Number(bigLen);
    offset = 10;
  }

  if (payloadLength > MAX_PAYLOAD_BYTES) {
    throw new Error('WebSocket payload exceeds maximum allowed size');
  }

  const maskBytes = masked ? 4 : 0;
  const totalLength = offset + maskBytes + payloadLength;
  if (buffer.length < totalLength) return null;

  let payload = buffer.subarray(offset + maskBytes, totalLength);
  if (masked) {
    const mask = buffer.subarray(offset, offset + 4);
    const unmasked = Buffer.allocUnsafe(payloadLength);
    for (let i = 0; i < payloadLength; i += 1) {
      unmasked[i] = payload[i] ^ mask[i & 3];
    }
    payload = unmasked;
  } else {
    payload = Buffer.from(payload);
  }

  return {
    frame: { fin, opcode, masked, payload },
    bytesConsumed: totalLength,
  };
}

/**
 * Lightweight spec-compliant RFC 6455 server connection wrapper.
 */
export class WebSocketConnection extends EventEmitter {
  constructor(socket, head = Buffer.alloc(0)) {
    super();
    this.socket = socket;
    this.buffer = head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = null;
    this.closed = false;

    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('end', () => this._finish(1006, 'Connection ended'));
    socket.on('close', () => this._finish(1006, 'Socket closed'));
    socket.on('error', (err) => {
      if (!this.closed) {
        this.emit('error', err);
      }
      this._finish(1006, err.message);
    });

    if (this.buffer.length > 0) {
      queueMicrotask(() => this._processBuffer());
    }
  }

  _onData(chunk) {
    if (this.closed) return;
    this.buffer = Buffer.concat([this.buffer, chunk]);
    this._processBuffer();
  }

  _processBuffer() {
    while (!this.closed && this.buffer.length > 0) {
      let decoded;
      try {
        decoded = decodeFrame(this.buffer);
      } catch (err) {
        this.close(1009, err.message);
        return;
      }
      if (!decoded) return;

      this.buffer = this.buffer.subarray(decoded.bytesConsumed);
      this._handleFrame(decoded.frame);
    }
  }

  _handleFrame({ fin, opcode, payload }) {
    if (opcode === 0x8) {
      let code = 1000;
      let reason = '';
      if (payload.length >= 2) {
        code = payload.readUInt16BE(0);
        reason = payload.subarray(2).toString('utf8');
      }
      if (!this.closed) {
        try {
          const closePayload = Buffer.alloc(2);
          closePayload.writeUInt16BE(code, 0);
          this.socket.write(encodeFrame(0x8, closePayload));
        } catch {
          // ignore write error during close
        }
        this.socket.end();
      }
      this._finish(code, reason);
      return;
    }

    if (opcode === 0x9) {
      // Ping -> Pong
      this._safeWrite(encodeFrame(0xA, payload));
      return;
    }

    if (opcode === 0xA) {
      this.emit('pong', payload);
      return;
    }

    if (opcode === 0x1 || opcode === 0x2) {
      if (fin) {
        this._emitMessage(opcode, payload);
      } else {
        this.fragmentOpcode = opcode;
        this.fragments = [payload];
      }
      return;
    }

    if (opcode === 0x0 && this.fragmentOpcode !== null) {
      this.fragments.push(payload);
      if (fin) {
        const combined = Buffer.concat(this.fragments);
        const origOpcode = this.fragmentOpcode;
        this.fragments = [];
        this.fragmentOpcode = null;
        this._emitMessage(origOpcode, combined);
      }
    }
  }

  _emitMessage(opcode, payload) {
    if (opcode === 0x1) {
      this.emit('message', payload.toString('utf8'), false);
    } else {
      this.emit('message', payload, true);
    }
  }

  _safeWrite(frame) {
    if (this.closed || this.socket.destroyed) return false;
    try {
      this.socket.write(frame);
      return true;
    } catch {
      return false;
    }
  }

  sendText(text) {
    return this._safeWrite(encodeFrame(0x1, Buffer.from(String(text), 'utf8')));
  }

  sendJson(obj) {
    return this.sendText(JSON.stringify(obj));
  }

  ping(payload = Buffer.alloc(0)) {
    return this._safeWrite(encodeFrame(0x9, payload));
  }

  close(code = 1000, reason = '') {
    if (this.closed) return;
    const reasonBuf = Buffer.from(reason, 'utf8').subarray(0, 123);
    const payload = Buffer.alloc(2 + reasonBuf.length);
    payload.writeUInt16BE(code, 0);
    reasonBuf.copy(payload, 2);
    this._safeWrite(encodeFrame(0x8, payload));
    this.socket.end();
    this._finish(code, reason);
  }

  _finish(code, reason) {
    if (this.closed) return;
    this.closed = true;
    this.emit('close', code, reason);
  }
}

export function acceptWebSocketUpgrade(req, socket, head) {
  const upgrade = (req.headers.upgrade || '').toLowerCase();
  const key = req.headers['sec-websocket-key'];
  if (upgrade !== 'websocket' || !key) {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return null;
  }

  const acceptKey = computeAcceptKey(key);
  const headers = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${acceptKey}`,
    '',
    '',
  ];
  socket.write(headers.join('\r\n'));
  socket.setNoDelay(true);
  return new WebSocketConnection(socket, head);
}
