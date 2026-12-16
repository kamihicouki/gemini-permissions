// Chrome Native Messaging 32-bit Little-Endian stdio framing encoder & decoder.
// Handles split stream chunks and enforces safe frame bounds.

import { Buffer } from "node:buffer";

export const MAX_INCOMING_FRAME_BYTES = 32 * 1024 * 1024; // 32 MiB (screenshots from extension)
export const MAX_OUTGOING_FRAME_BYTES = 950 * 1024; // Safe margin under Chrome's 1 MiB host->ext limit

export class FrameDecoder {
  constructor(maxBytes = MAX_INCOMING_FRAME_BYTES) {
    this.maxBytes = maxBytes;
    this.buffer = Buffer.alloc(0);
  }

  push(chunk) {
    if (!chunk || chunk.length === 0) return [];
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    this.buffer = this.buffer.length === 0 ? buf : Buffer.concat([this.buffer, buf]);
    const messages = [];

    while (this.buffer.length >= 4) {
      const byteLength = this.buffer.readUInt32LE(0);
      if (byteLength > this.maxBytes) {
        this.buffer = Buffer.alloc(0);
        throw new Error(`Native Messaging frame too large: ${byteLength} bytes`);
      }
      if (this.buffer.length < 4 + byteLength) {
        break;
      }
      const jsonSlice = this.buffer.subarray(4, 4 + byteLength).toString("utf8");
      this.buffer = this.buffer.subarray(4 + byteLength);
      if (byteLength === 0) continue;
      messages.push(JSON.parse(jsonSlice));
    }
    return messages;
  }
}

export function encodeNativeFrame(message) {
  const json = JSON.stringify(message);
  const body = Buffer.from(json, "utf8");
  if (body.length > 1024 * 1024) {
    throw new Error(`Outgoing Native Messaging frame exceeds Chrome 1 MiB limit (${body.length} bytes)`);
  }
  const header = Buffer.allocUnsafe(4);
  header.writeUInt32LE(body.length, 0);
  return Buffer.concat([header, body]);
}
