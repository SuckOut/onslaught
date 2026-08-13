/**
 * Web Audio sound effects — fully synthesized, no external files.
 * Call unlock() from a click handler (Solo Campaign) before playing.
 */

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this.unlocked = false;
    this._engine = null;
    this._engineOn = false;
    this._lastBrick = 0;
    this._lastSteel = 0;
    this._lastShoot = 0;
    this._menu = null;
    this._menuOn = false;
  }

  _createContext() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) {
      this.enabled = false;
      console.warn("[audio] Web Audio API not available");
      return null;
    }
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    return this.ctx;
  }

  /**
   * Unlock audio from a user gesture.
   * @param {{ testBeep?: boolean }} [opts]  play short chime on first unlock (or when testBeep true)
   */
  async unlock(opts = {}) {
    if (!this.enabled) return false;
    const wantBeep = opts.testBeep === true || (!this.unlocked && opts.testBeep !== false);
    const ctx = this._createContext();
    if (!ctx) return false;

    const wasUnlocked = this.unlocked;

    try {
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
    } catch (e) {
      console.warn("[audio] resume failed", e);
    }

    // Some browsers need a silent buffer first
    try {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.master);
      src.start(0);
    } catch (_) {
      /* ignore */
    }

    this.unlocked = ctx.state === "running";
    if (!this.unlocked) {
      try {
        await ctx.resume();
        this.unlocked = ctx.state === "running";
      } catch (_) {
        /* ignore */
      }
    }

    // Test chime once when first unlocking (or if explicitly requested)
    if (wantBeep && !wasUnlocked) {
      this.playTestBeep();
    } else if (opts.testBeep === true) {
      this.playTestBeep();
    }
    return this.unlocked;
  }

  /** @deprecated use unlock() */
  resume() {
    this.unlock();
  }

  _ready() {
    if (!this.enabled) return null;
    const ctx = this._createContext();
    if (!ctx) return null;
    if (ctx.state === "suspended") {
      // Best-effort; unlock() should have been called already
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  /** Short ascending chime so the player knows audio is on */
  playTestBeep() {
    const ctx = this._ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [440, 554.37, 659.25];
    notes.forEach((freq, i) => {
      const t0 = now + i * 0.09;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.35, t0 + 0.02);
      g.gain.linearRampToValueAtTime(0.0001, t0 + 0.16);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + 0.18);
    });
  }

  setEngine(moving) {
    const ctx = this._ready();
    if (!ctx) return;
    if (moving && !this._engineOn) this._startEngine();
    else if (!moving && this._engineOn) this._stopEngine();
  }

  _startEngine() {
    const ctx = this._ready();
    if (!ctx || this._engineOn) return;
    this._engineOn = true;

    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.master);

    const o1 = ctx.createOscillator();
    o1.type = "sawtooth";
    o1.frequency.value = 52;
    const o2 = ctx.createOscillator();
    o2.type = "triangle";
    o2.frequency.value = 78;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 220;

    const g1 = ctx.createGain();
    g1.gain.value = 0.2;
    const g2 = ctx.createGain();
    g2.gain.value = 0.14;

    o1.connect(g1);
    o2.connect(g2);
    g1.connect(filter);
    g2.connect(filter);
    filter.connect(gain);

    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.7, now + 0.1);

    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 7;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 4;
    lfo.connect(lfoGain);
    lfoGain.connect(o1.frequency);

    o1.start(now);
    o2.start(now);
    lfo.start(now);

    this._engine = { o1, o2, lfo, gain };
  }

  _stopEngine() {
    if (!this._engineOn || !this._engine || !this.ctx) {
      this._engineOn = false;
      return;
    }
    const { o1, o2, lfo, gain } = this._engine;
    const now = this.ctx.currentTime;
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(gain.gain.value, 0.001), now);
      gain.gain.linearRampToValueAtTime(0, now + 0.1);
      o1.stop(now + 0.12);
      o2.stop(now + 0.12);
      lfo.stop(now + 0.12);
    } catch (_) {
      /* ignore */
    }
    this._engine = null;
    this._engineOn = false;
  }

  brickHit() {
    const ctx = this._ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastBrick < 0.035) return;
    this._lastBrick = now;

    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.linearRampToValueAtTime(50, now + 0.1);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5, now);
    g.gain.linearRampToValueAtTime(0.0001, now + 0.12);

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 500;

    // Soft noise thud
    this._noise(now, 0.07, 0.3, 500);

    osc.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  steelHit() {
    const ctx = this._ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastSteel < 0.04) return;
    this._lastSteel = now;

    [900, 1350, 1900].forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? "triangle" : "square";
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.linearRampToValueAtTime(f * 0.65, now + 0.2);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.22 / (i + 1), now);
      g.gain.linearRampToValueAtTime(0.0001, now + 0.22);

      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = f;
      bp.Q.value = 8;

      osc.connect(bp);
      bp.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.24);
    });
  }

  explosion(big = false) {
    const ctx = this._ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = big ? 0.6 : 0.38;

    this._noise(now, dur, big ? 0.75 : 0.55, big ? 1400 : 1000);

    const boom = ctx.createOscillator();
    boom.type = "sine";
    boom.frequency.setValueAtTime(big ? 95 : 120, now);
    boom.frequency.linearRampToValueAtTime(30, now + dur * 0.85);

    const bg = ctx.createGain();
    bg.gain.setValueAtTime(big ? 0.65 : 0.48, now);
    bg.gain.linearRampToValueAtTime(0.0001, now + dur);
    boom.connect(bg);
    bg.connect(this.master);
    boom.start(now);
    boom.stop(now + dur);
  }

  powerup() {
    const ctx = this._ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const t = now + i * 0.06;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.3, t + 0.02);
      g.gain.linearRampToValueAtTime(0.0001, t + 0.2);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.22);
    });
  }

  shoot() {
    const ctx = this._ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this._lastShoot < 0.05) return;
    this._lastShoot = now;

    const osc = ctx.createOscillator();
    osc.type = "square";
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.linearRampToValueAtTime(80, now + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.linearRampToValueAtTime(0.0001, now + 0.1);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  _noise(when, dur, volume, lowpassHz) {
    const ctx = this.ctx;
    if (!ctx) return;
    const n = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / n);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain();
    g.gain.setValueAtTime(volume, when);
    g.gain.linearRampToValueAtTime(0.0001, when + dur);
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(lowpassHz, when);
    f.frequency.linearRampToValueAtTime(80, when + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(when);
  }

  handleEvent(ev) {
    if (!ev || !ev.type) return;
    switch (ev.type) {
      case "hitBrick":
        this.brickHit();
        break;
      case "hitSteel":
        this.steelHit();
        break;
      case "explosion":
        this.explosion(!!ev.big);
        break;
      case "baseDestroyed":
        this.explosion(true);
        break;
      case "powerup":
        this.powerup();
        break;
      case "shoot":
        if (ev.team === "player") this.shoot();
        break;
      default:
        break;
    }
  }

  /**
   * Dark Military March — deep bass drums + low brass.
   * Heavy, serious, battle-ready. Subtle volume for the homepage.
   */
  startMenuMusic() {
    const ctx = this._ready();
    if (!ctx || this._menuOn) return;
    this._menuOn = true;

    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(this.master);

    // Low brass bed (sustained, dark)
    const brass = ctx.createOscillator();
    brass.type = "sawtooth";
    brass.frequency.value = 58; // ~A1
    const brassG = ctx.createGain();
    brassG.gain.value = 0.12;
    const brassFilter = ctx.createBiquadFilter();
    brassFilter.type = "lowpass";
    brassFilter.frequency.value = 420;
    brassFilter.Q.value = 1.2;
    brass.connect(brassFilter);
    brassFilter.connect(brassG);
    brassG.connect(bus);

    // Second brass harmony (fifth below feel)
    const brass2 = ctx.createOscillator();
    brass2.type = "triangle";
    brass2.frequency.value = 87; // ~F2
    const brass2G = ctx.createGain();
    brass2G.gain.value = 0.08;
    const brass2F = ctx.createBiquadFilter();
    brass2F.type = "lowpass";
    brass2F.frequency.value = 380;
    brass2.connect(brass2F);
    brass2F.connect(brass2G);
    brass2G.connect(bus);

    // Slow brass swell LFO
    const swell = ctx.createOscillator();
    swell.type = "sine";
    swell.frequency.value = 0.08;
    const swellG = ctx.createGain();
    swellG.gain.value = 0.04;
    swell.connect(swellG);
    swellG.connect(brassG.gain);

    const now = ctx.currentTime;
    bus.gain.setValueAtTime(0, now);
    bus.gain.linearRampToValueAtTime(0.18, now + 1.2);

    // March: ~80 BPM → step 0.375s (quarter notes)
    const stepSec = 0.375;
    let step = 0;

    // Brass phrase notes (low register)
    const brassPhrase = [58, 58, 65.4, 58, 49, 49, 58, 65.4];

    const tick = () => {
      if (!this._menuOn || !this.ctx) return;
      const t = this.ctx.currentTime;
      const beat = step % 8;

      // Deep bass drum on 1 and 5 (heavy)
      if (beat === 0 || beat === 4) {
        this._bassDrum(t, beat === 0 ? 0.55 : 0.42);
      }
      // Softer march hits on 3 and 7
      if (beat === 2 || beat === 6) {
        this._bassDrum(t, 0.22);
      }
      // Light military snare-ish noise on off-beats
      if (beat % 2 === 1) {
        this._noise(t, 0.06, 0.06, 1800);
      }

      // Low brass note changes
      const f = brassPhrase[beat];
      brass.frequency.setValueAtTime(f, t);
      brass2.frequency.setValueAtTime(f * 1.5, t);

      step++;
      this._menu.stepTimer = setTimeout(tick, stepSec * 1000);
    };

    brass.start(now);
    brass2.start(now);
    swell.start(now);

    this._menu = { bus, brass, brass2, swell, stepTimer: null };
    tick();
  }

  /** Deep bass drum thump for military march (routed through menu bus when active) */
  _bassDrum(when, volume = 0.35) {
    const ctx = this.ctx;
    if (!ctx) return;
    const dest = (this._menu && this._menu.bus) || this.master;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(90, when);
    osc.frequency.linearRampToValueAtTime(36, when + 0.2);

    const g = ctx.createGain();
    g.gain.setValueAtTime(volume, when);
    g.gain.linearRampToValueAtTime(0.0001, when + 0.32);

    osc.connect(g);
    g.connect(dest);
    osc.start(when);
    osc.stop(when + 0.35);

    // Soft body thud via noise into same bus
    const n = Math.max(1, Math.floor(ctx.sampleRate * 0.07));
    const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(volume * 0.3, when);
    ng.gain.linearRampToValueAtTime(0.0001, when + 0.08);
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 180;
    src.connect(f);
    f.connect(ng);
    ng.connect(dest);
    src.start(when);
  }

  stopMenuMusic() {
    if (!this._menuOn || !this._menu || !this.ctx) {
      this._menuOn = false;
      return;
    }
    const { bus, brass, brass2, swell, stepTimer } = this._menu;
    if (stepTimer) clearTimeout(stepTimer);
    const now = this.ctx.currentTime;
    try {
      bus.gain.cancelScheduledValues(now);
      bus.gain.setValueAtTime(Math.max(bus.gain.value, 0.001), now);
      bus.gain.linearRampToValueAtTime(0, now + 0.6);
      const stopAt = now + 0.65;
      if (brass) brass.stop(stopAt);
      if (brass2) brass2.stop(stopAt);
      if (swell) swell.stop(stopAt);
    } catch (_) {
      /* ignore */
    }
    this._menu = null;
    this._menuOn = false;
  }

  stopAll() {
    this._stopEngine();
    this.stopMenuMusic();
  }
}
