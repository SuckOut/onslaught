/**
 * Keyboard bindings — P1 and P2 are fully separate, no shared keys.
 *
 * Player 1:  WASD move, Space or F fire, P pause
 * Player 2:  Arrow keys move, Enter or Shift fire
 */

const STORAGE_KEY = "onslaught-controls-v3";

/** Canonical layout — never share a code between P1 and P2 */
export const DEFAULT_BINDINGS = {
  p1: {
    up: "KeyW",
    down: "KeyS",
    left: "KeyA",
    right: "KeyD",
    fire: "Space",
    fireAlt: "KeyF",
    pause: "KeyP",
  },
  p2: {
    up: "ArrowUp",
    down: "ArrowDown",
    left: "ArrowLeft",
    right: "ArrowRight",
    fire: "Enter",
    fireAlt: "ShiftRight",
    // ShiftLeft also accepted at runtime for P2 fire
  },
};

const ACTION_LABELS = {
  up: "Move Up",
  down: "Move Down",
  left: "Move Left",
  right: "Move Right",
  fire: "Fire",
  fireAlt: "Fire (alt)",
  pause: "Pause",
};

export function codeLabel(code) {
  if (!code) return "—";
  const map = {
    Space: "Space",
    Enter: "Enter",
    Escape: "Esc",
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    ShiftLeft: "L-Shift",
    ShiftRight: "R-Shift",
    ControlLeft: "L-Ctrl",
    ControlRight: "R-Ctrl",
    AltLeft: "L-Alt",
    AltRight: "R-Alt",
    MetaLeft: "Cmd",
    MetaRight: "Cmd",
    KeyW: "W",
    KeyA: "A",
    KeyS: "S",
    KeyD: "D",
    KeyF: "F",
    KeyP: "P",
  };
  if (map[code]) return map[code];
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return "Num" + code.slice(6);
  return code;
}

function cloneDefaults() {
  return JSON.parse(JSON.stringify(DEFAULT_BINDINGS));
}

/** True if any P1 key equals any P2 key (broken remap). */
function hasOverlap(b) {
  const p1 = new Set(Object.values(b.p1).filter(Boolean));
  for (const code of Object.values(b.p2)) {
    if (code && p1.has(code)) return true;
  }
  return false;
}

function loadBindings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneDefaults();
    const parsed = JSON.parse(raw);
    const b = {
      p1: { ...DEFAULT_BINDINGS.p1, ...(parsed.p1 || {}) },
      p2: { ...DEFAULT_BINDINGS.p2, ...(parsed.p2 || {}) },
    };
    // Reject confused remaps that share keys between players
    if (hasOverlap(b)) return cloneDefaults();
    return b;
  } catch {
    return cloneDefaults();
  }
}

export class InputManager {
  constructor() {
    this.keys = Object.create(null);
    this.bindings = loadBindings();
    this._listening = null;

    this._onDown = (e) => {
      if (this._listening) {
        e.preventDefault();
        e.stopPropagation();
        if (e.code === "Escape") {
          const cb = this._listening.onDone;
          this._listening = null;
          if (cb) cb(null);
          return;
        }
        const { player, action, onDone } = this._listening;
        // Block binding a key already used by the other player
        if (!this._codeFreeFor(player, e.code)) {
          if (onDone) onDone(null);
          this._listening = null;
          return;
        }
        this.setBinding(player, action, e.code);
        this._listening = null;
        if (onDone) onDone(e.code);
        return;
      }

      if (this._isTypingTarget(e.target)) return;

      this.keys[e.code] = true;
      // Normalize: treat both Shifts as held for P2 fire
      if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
        this.keys.ShiftLeft = true;
        this.keys.ShiftRight = true;
      }
      if (this._shouldPrevent(e)) e.preventDefault();
    };

    this._onUp = (e) => {
      if (this._isTypingTarget(e.target)) return;
      this.keys[e.code] = false;
      if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
        // Only clear both if neither shift is still down
        if (!e.getModifierState || !e.getModifierState("Shift")) {
          this.keys.ShiftLeft = false;
          this.keys.ShiftRight = false;
        }
      }
    };

    window.addEventListener("keydown", this._onDown, { passive: false });
    window.addEventListener("keyup", this._onUp);
    // Clear keys on blur so stuck keys don't mix players
    window.addEventListener("blur", () => {
      this.keys = Object.create(null);
    });
  }

  _codeFreeFor(player, code) {
    const other = player === "p1" ? this.bindings.p2 : this.bindings.p1;
    return !Object.values(other).includes(code);
  }

  _isTypingTarget(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return true;
    if (el.isContentEditable) return true;
    return false;
  }

  _shouldPrevent(e) {
    const all = [
      ...Object.values(this.bindings.p1),
      ...Object.values(this.bindings.p2),
      "ShiftLeft",
      "ShiftRight",
    ];
    return all.includes(e.code) || e.code.startsWith("Arrow") || e.code === "Space";
  }

  dispose() {
    window.removeEventListener("keydown", this._onDown);
    window.removeEventListener("keyup", this._onUp);
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.bindings));
    } catch {
      /* ignore */
    }
  }

  resetDefaults() {
    this.bindings = cloneDefaults();
    this.save();
  }

  /** Force the canonical P1/P2 layout (call when starting local 2P). */
  applyLocal2Defaults() {
    this.bindings = cloneDefaults();
    this.save();
  }

  setBinding(player, action, code) {
    if (!this.bindings[player]) return;
    if (!this._codeFreeFor(player, code)) return;
    this.bindings[player][action] = code;
    this.save();
  }

  getBinding(player, action) {
    return this.bindings[player]?.[action] || "";
  }

  listenFor(player, action, onDone) {
    this._listening = { player, action, onDone };
  }

  isListening() {
    return !!this._listening;
  }

  cancelListen() {
    this._listening = null;
  }

  _pressed(code) {
    return !!(code && this.keys[code]);
  }

  _any(...codes) {
    return codes.filter(Boolean).some((c) => this._pressed(c));
  }

  /**
   * Input for one player slot only — keys never cross-pollinate.
   * slot 0 = P1 (WASD + Space/F)
   * slot 1 = P2 (Arrows + Enter/Shift)
   */
  getSlot(slot) {
    if (slot === 1) {
      const b = this.bindings.p2;
      return {
        up: this._pressed(b.up),
        down: this._pressed(b.down),
        left: this._pressed(b.left),
        right: this._pressed(b.right),
        // Enter or either Shift
        fire: this._any(b.fire, b.fireAlt, "ShiftLeft", "ShiftRight"),
      };
    }

    const b = this.bindings.p1;
    return {
      up: this._pressed(b.up),
      down: this._pressed(b.down),
      left: this._pressed(b.left),
      right: this._pressed(b.right),
      // Space or F
      fire: this._any(b.fire, b.fireAlt),
    };
  }

  getLocal() {
    return this.getSlot(0);
  }

  isPausePressed() {
    return this._pressed(this.bindings.p1.pause);
  }

  getPauseCode() {
    return this.bindings.p1.pause;
  }

  getActionLabels() {
    return ACTION_LABELS;
  }
}
