import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAcceptKey, decodeFrame, encodeFrame } from '../src/ws.js';

function maskClientFrame(opcode, payload, fin = true) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  const mask = Buffer.from([0x37, 0xfa, 0x21, 0x3d]);
  const masked = Buffer.alloc(buf.length);
  for (let i = 0; i < buf.length; i += 1) {
    masked[i] = buf[i] ^ mask[i & 3];
  }
  const firstByte = (fin ? 0x80 : 0x00) | opcode;
  let header;
  if (buf.length < 126) {
    header = Buffer.from([firstByte, 0x80 | buf.length]);
  } else {
    header = Buffer.alloc(4);
    header[0] = firstByte;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(buf.length, 2);
  }
  return Buffer.concat([header, mask, masked]);
}

test('computeAcceptKey matches RFC 6455 official test vector', () => {
  const accept = computeAcceptKey('dGhlIHNhbXBsZSBub25jZQ==');
  assert.equal(accept, 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
});

test('encodeFrame and decodeFrame roundtrip short and 16-bit payloads', () => {
  const short = 'hello twilio';
  const encodedShort = encodeFrame(0x1, Buffer.from(short, 'utf8'));
  const decodedShort = decodeFrame(encodedShort);
  assert.equal(decodedShort.frame.opcode, 0x1);
  assert.equal(decodedShort.frame.payload.toString('utf8'), short);
  assert.equal(decodedShort.bytesConsumed, encodedShort.length);

  const long = 'A'.repeat(400);
  const encodedLong = encodeFrame(0x1, Buffer.from(long, 'utf8'));
  const decodedLong = decodeFrame(encodedLong);
  assert.equal(decodedLong.frame.payload.toString('utf8'), long);
  assert.equal(decodedLong.bytesConsumed, encodedLong.length);
});

test('decodeFrame unmasks client frames and handles incomplete buffers', () => {
  const frame = maskClientFrame(0x1, '{"type":"ping"}');
  assert.equal(decodeFrame(frame.subarray(0, 5)), null);
  const decoded = decodeFrame(frame);
  assert.equal(decoded.frame.masked, true);
  assert.equal(decoded.frame.payload.toString('utf8'), '{"type":"ping"}');
});
