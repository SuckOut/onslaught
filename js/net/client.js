/**
 * Multiplayer client — room join, input upload, state sync (host-authoritative).
 */
export class NetClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.playerId = null;
    this.slot = null;
    this.isHost = false;
    this.roomId = null;
    this.players = [];
    this.handlers = {};
  }

  on(event, fn) {
    this.handlers[event] = fn;
  }

  _emit(event, data) {
    if (this.handlers[event]) this.handlers[event](data);
  }

  connect(url) {
    return new Promise((resolve, reject) => {
      try {
        this.ws = new WebSocket(url);
      } catch (e) {
        reject(e);
        return;
      }
      const t = setTimeout(() => reject(new Error("Connection timeout")), 8000);
      this.ws.onopen = () => {
        clearTimeout(t);
        this.connected = true;
        this._emit("open");
        resolve();
      };
      this.ws.onerror = (e) => {
        clearTimeout(t);
        this._emit("error", e);
        reject(new Error("WebSocket error"));
      };
      this.ws.onclose = () => {
        this.connected = false;
        this._emit("close");
      };
      this.ws.onmessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        this._handle(msg);
      };
    });
  }

  _handle(msg) {
    switch (msg.type) {
      case "welcome":
        this.playerId = msg.playerId;
        this._emit("welcome", msg);
        break;
      case "room":
        this.roomId = msg.roomId;
        this.players = msg.players || [];
        this.slot = msg.slot;
        this.isHost = !!msg.isHost;
        this._emit("room", msg);
        break;
      case "players":
        this.players = msg.players || [];
        this._emit("players", msg);
        break;
      case "start":
        this._emit("start", msg);
        break;
      case "input":
        this._emit("input", msg);
        break;
      case "state":
        this._emit("state", msg.state);
        break;
      case "chat":
        this._emit("chat", msg);
        break;
      case "error":
        this._emit("error", msg);
        break;
      default:
        this._emit("message", msg);
    }
  }

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
    }
  }

  createRoom(name) {
    this.send({ type: "create", name: name || "Commander" });
  }

  joinRoom(roomId, name) {
    this.send({ type: "join", roomId: roomId.toUpperCase(), name: name || "Commander" });
  }

  startGame(opts) {
    this.send({ type: "start", ...opts });
  }

  sendInput(input) {
    this.send({ type: "input", input, slot: this.slot });
  }

  sendState(state) {
    this.send({ type: "state", state });
  }

  sendChat(text) {
    const t = String(text || "").trim();
    if (!t) return;
    this.send({ type: "chat", text: t.slice(0, 120) });
  }

  leave() {
    this.send({ type: "leave" });
    if (this.ws) this.ws.close();
    this.connected = false;
  }
}

export function defaultWsUrl() {
  const loc = window.location;
  const proto = loc.protocol === "https:" ? "wss:" : "ws:";
  // Dev: multiplayer relay on 9876 (HTTP static often 8877)
  if (loc.protocol === "file:" || !loc.host) {
    return "ws://127.0.0.1:9876";
  }
  if (loc.port === "8877" || loc.port === "8080" || loc.port === "5500") {
    return `${proto}//${loc.hostname}:9876`;
  }
  // Same host reverse-proxy style
  return `${proto}//${loc.host}/ws`;
}
