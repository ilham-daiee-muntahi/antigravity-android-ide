import crypto from "node:crypto";
import { EventEmitter } from "node:events";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

export class WebSocketConnection extends EventEmitter {
  constructor(socket, head) {
    super();
    this.socket = socket;
    this.closed = false;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = 0;

    socket.on("data", (chunk) => this._onData(chunk));
    socket.on("close", () => this._handleClose(1006, ""));
    socket.on("error", (err) => {
      if (!this.closed) this.emit("error", err);
    });

    if (head && head.length > 0) {
      this._onData(head);
    }
  }

  send(data) {
    if (this.closed) return false;
    const payload = typeof data === "string" ? Buffer.from(data, "utf8") : data;
    const opcode = typeof data === "string" ? 0x1 : 0x2;
    this._writeFrame(opcode, payload);
    return true;
  }

  sendJson(obj) {
    return this.send(JSON.stringify(obj));
  }

  ping(payload = Buffer.alloc(0)) {
    if (this.closed) return;
    this._writeFrame(0x9, payload);
  }

  close(code = 1000, reason = "") {
    if (this.closed) return;
    const reasonBuf = Buffer.from(reason, "utf8");
    const payload = Buffer.alloc(2 + reasonBuf.length);
    payload.writeUInt16BE(code, 0);
    reasonBuf.copy(payload, 2);
    try {
      this._writeFrame(0x8, payload);
    } catch {}
    try {
      this.socket.end();
    } catch {}
    this._handleClose(code, reason);
  }

  _writeFrame(opcode, payload) {
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    this.socket.write(Buffer.concat([header, payload]));
  }

  _onData(chunk) {
    if (this.closed) return;
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        const bigLen = this.buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(32 * 1024 * 1024)) {
          this.close(1009, "Message too big");
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + payloadLen) return;

      let maskKey = null;
      if (masked) {
        maskKey = this.buffer.subarray(offset, offset + 4);
        offset += 4;
      }

      const payload = Buffer.from(this.buffer.subarray(offset, offset + payloadLen));
      this.buffer = this.buffer.subarray(offset + payloadLen);

      if (masked && maskKey) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      if (opcode === 0x8) {
        let code = 1005;
        let reason = "";
        if (payload.length >= 2) {
          code = payload.readUInt16BE(0);
          reason = payload.subarray(2).toString("utf8");
        }
        try {
          this._writeFrame(0x8, payload.length >= 2 ? payload.subarray(0, 2) : Buffer.alloc(0));
          this.socket.end();
        } catch {}
        this._handleClose(code, reason);
        return;
      }

      if (opcode === 0x9) {
        try {
          this._writeFrame(0xa, payload);
        } catch {}
        continue;
      }

      if (opcode === 0xa) {
        this.emit("pong", payload);
        continue;
      }

      if (opcode === 0x0) {
        this.fragments.push(payload);
        if (fin) {
          const full = Buffer.concat(this.fragments);
          const op = this.fragmentOpcode;
          this.fragments = [];
          this.fragmentOpcode = 0;
          this.emit("message", op === 0x1 ? full.toString("utf8") : full, op === 0x2);
        }
      } else if (opcode === 0x1 || opcode === 0x2) {
        if (fin) {
          this.emit("message", opcode === 0x1 ? payload.toString("utf8") : payload, opcode === 0x2);
        } else {
          this.fragmentOpcode = opcode;
          this.fragments = [payload];
        }
      }
    }
  }

  _handleClose(code, reason) {
    if (this.closed) return;
    this.closed = true;
    this.emit("close", code, reason);
  }
}

export function upgradeToWebSocket(req, socket, head) {
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.destroy();
    return null;
  }
  const accept = crypto
    .createHash("sha1")
    .update(key + WS_GUID)
    .digest("base64");

  const headers = [
    "HTTP/1.1 101 Switching Protocols",
    "Upgrade: websocket",
    "Connection: Upgrade",
    `Sec-WebSocket-Accept: ${accept}`,
    "\r\n",
  ];
  socket.write(headers.join("\r\n"));
  socket.setNoDelay(true);
  return new WebSocketConnection(socket, head);
}
