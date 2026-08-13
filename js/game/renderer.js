/**
 * Top-down “light 3D” renderer — same gameplay camera, extruded depth + lighting.
 */
import {
  TILE,
  MAP_W,
  MAP_H,
  FIELD_W,
  FIELD_H,
  TILE_TYPE,
  ENEMY_KIND,
  PLAYER_COLORS,
  BASE_POS,
  BRICK_HP,
} from "./constants.js";

const POWER_LABEL = {
  star: "★",
  helmet: "⛑",
  clock: "⏱",
  shovel: "⛏",
  grenade: "💣",
  life: "❤",
};

const POWER_COLOR = {
  star: "#ffd24a",
  helmet: "#6ad4ff",
  clock: "#c9a0ff",
  shovel: "#c4a574",
  grenade: "#ff6b4a",
  life: "#ff5a7a",
};

/** Pseudo-3D extrusion (px) — light from top-left */
const DEPTH = 6;
const LIGHT = { x: -0.45, y: -0.55 }; // shadow offset direction (away from light)

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.canvas.width = FIELD_W;
    this.canvas.height = FIELD_H;
    this.t = 0;
  }

  render(game) {
    const ctx = this.ctx;
    this.t = game.time || this.t + 0.016;
    const shake = game.shake || 0;

    ctx.save();
    if (shake > 0) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    this._drawGround(ctx);
    this._drawTiles(ctx, game.map, false);
    this._drawBase(ctx, game.map);
    this._drawPowerups(ctx, game.powerups || []);
    this._drawTanks(ctx, game);
    this._drawBullets(ctx, game.bullets || []);
    this._drawTiles(ctx, game.map, true);
    this._drawParticles(ctx, game.particles || []);
    this._drawEffects(ctx, game.effects || []);
    this._drawVignette(ctx);

    if (game.status === "stageclear") {
      this._banner(ctx, "STAGE CLEAR", "#3dff8a");
    } else if (game.status === "gameover") {
      this._banner(ctx, "BASE DESTROYED", "#ff4d4d");
    }

    ctx.restore();
  }

  _drawGround(ctx) {
    // Soft perspective gradient floor
    const g = ctx.createRadialGradient(
      FIELD_W * 0.4,
      FIELD_H * 0.3,
      40,
      FIELD_W * 0.5,
      FIELD_H * 0.55,
      FIELD_W * 0.75
    );
    g.addColorStop(0, "#1c2a22");
    g.addColorStop(0.55, "#121c17");
    g.addColorStop(1, "#0a100e");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, FIELD_W, FIELD_H);

    // Subtle grid with fake foreshortening lines
    ctx.save();
    ctx.strokeStyle = "rgba(90, 130, 105, 0.07)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= FIELD_W; x += TILE * 2) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, FIELD_H);
      ctx.stroke();
    }
    for (let y = 0; y <= FIELD_H; y += TILE * 2) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(FIELD_W, y + 0.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Draw extruded block: shadow + side faces + lit top */
  _drawBlock3D(ctx, x, y, w, h, topColor, sideColor, depth = DEPTH) {
    const ox = depth * 0.55;
    const oy = depth;

    // Drop shadow
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath();
    ctx.moveTo(x + 3, y + h);
    ctx.lineTo(x + w + 3, y + h);
    ctx.lineTo(x + w + ox + 3, y + h + oy);
    ctx.lineTo(x + ox + 3, y + h + oy);
    ctx.closePath();
    ctx.fill();

    // Right face (darker)
    ctx.fillStyle = shadeHex(sideColor, 0.55);
    ctx.beginPath();
    ctx.moveTo(x + w, y);
    ctx.lineTo(x + w + ox, y + oy);
    ctx.lineTo(x + w + ox, y + h + oy);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fill();

    // Bottom face (darkest)
    ctx.fillStyle = shadeHex(sideColor, 0.4);
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w + ox, y + h + oy);
    ctx.lineTo(x + ox, y + h + oy);
    ctx.closePath();
    ctx.fill();

    // Top face with lighting gradient (light from NW)
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, shadeHex(topColor, 1.2));
    g.addColorStop(0.45, topColor);
    g.addColorStop(1, shadeHex(topColor, 0.75));
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);

    // Top edge highlight
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 1, y + h - 1);
    ctx.lineTo(x + 1, y + 1);
    ctx.lineTo(x + w - 1, y + 1);
    ctx.stroke();

    // Bottom-right lip
    ctx.strokeStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.moveTo(x + 1, y + h - 1);
    ctx.lineTo(x + w - 1, y + h - 1);
    ctx.lineTo(x + w - 1, y + 1);
    ctx.stroke();
  }

  _drawTiles(ctx, map, treesOnly) {
    if (!map || !map.grid) return;
    // Draw back-to-front (top to bottom) so extrusion stacks correctly
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const t = map.grid[ty][tx];
        const x = tx * TILE;
        const y = ty * TILE;
        if (treesOnly) {
          if (t === TILE_TYPE.TREES) this._drawTrees(ctx, x, y);
          continue;
        }
        switch (t) {
          case TILE_TYPE.BRICK:
            this._drawBrick(ctx, x, y, map.brickHpAt?.(tx, ty));
            break;
          case TILE_TYPE.STEEL:
            this._drawSteel(ctx, x, y);
            break;
          case TILE_TYPE.WATER:
            this._drawWater(ctx, x, y, tx, ty);
            break;
          case TILE_TYPE.ICE:
            this._drawIce(ctx, x, y);
            break;
          default:
            break;
        }
      }
    }
  }

  _drawBrick(ctx, x, y, hp) {
    const s = TILE;
    const maxHp = BRICK_HP;
    const remaining = hp == null || hp <= 0 ? maxHp : Math.min(maxHp, hp);
    const q = s / 2;
    const quarters = [
      { ox: 0, oy: 0, bit: 0 },
      { ox: q, oy: 0, bit: 1 },
      { ox: 0, oy: q, bit: 2 },
      { ox: q, oy: q, bit: 3 },
    ];
    const destroyedCount = maxHp - remaining;

    for (const { ox, oy, bit } of quarters) {
      if (bit < destroyedCount) continue;
      this._drawBlock3D(
        ctx,
        x + ox + 0.5,
        y + oy + 0.5,
        q - 1,
        q - 1,
        "#a65a3a",
        "#5a2a18",
        DEPTH - 1
      );
      // Mortar nubs
      ctx.fillStyle = "rgba(255, 180, 120, 0.15)";
      ctx.fillRect(x + ox + 2, y + oy + 2, q - 6, 2);
    }
  }

  _drawSteel(ctx, x, y) {
    const s = TILE;
    this._drawBlock3D(ctx, x, y, s, s, "#b0bcc8", "#4a5560", DEPTH + 1);

    // Beveled plate detail on top
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 3, y + 3, s - 6, s - 6);
    ctx.fillStyle = "#3a424a";
    for (const [ox, oy] of [
      [6, 6],
      [s - 6, 6],
      [6, s - 6],
      [s - 6, s - 6],
    ]) {
      ctx.beginPath();
      ctx.arc(x + ox, y + oy, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.4)";
      ctx.beginPath();
      ctx.arc(x + ox - 0.6, y + oy - 0.6, 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#3a424a";
    }
  }

  _drawWater(ctx, x, y, tx, ty) {
    const s = TILE;
    const wave = Math.sin(this.t * 2.2 + tx * 0.7 + ty * 0.5) * 0.5 + 0.5;
    // Recessed pool (inverse extrusion)
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(x, y, s, s);
    const g = ctx.createLinearGradient(x, y, x, y + s);
    g.addColorStop(0, `rgba(${40 + wave * 30}, ${110 + wave * 40}, ${160 + wave * 30}, 0.95)`);
    g.addColorStop(1, "#062838");
    ctx.fillStyle = g;
    ctx.fillRect(x + 2, y + 2, s - 4, s - 4);
    // Inner shadow rim
    ctx.strokeStyle = "rgba(0,0,0,0.4)";
    ctx.strokeRect(x + 2.5, y + 2.5, s - 5, s - 5);
    ctx.strokeStyle = `rgba(180, 230, 255, ${0.2 + wave * 0.25})`;
    ctx.beginPath();
    const yy = y + 10 + Math.sin(this.t * 3 + tx) * 2;
    ctx.moveTo(x + 4, yy);
    ctx.quadraticCurveTo(x + s / 2, yy - 3, x + s - 4, yy);
    ctx.stroke();
  }

  _drawIce(ctx, x, y) {
    const s = TILE;
    this._drawBlock3D(ctx, x, y, s, s, "#d0e8f8", "#6a90a8", 3);
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.beginPath();
    ctx.moveTo(x + 5, y + s - 8);
    ctx.lineTo(x + s / 2, y + 6);
    ctx.lineTo(x + s - 5, y + s - 10);
    ctx.stroke();
  }

  _drawTrees(ctx, x, y) {
    const s = TILE;
    const cx = x + s / 2;
    const cy = y + s / 2;
    // Trunk shadow
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.ellipse(cx + 3, cy + 8, 10, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Layered canopy spheres for volume
    const layers = [
      [0, 2, 13, "rgba(20, 70, 35, 0.95)"],
      [-3, -2, 11, "rgba(40, 130, 60, 0.9)"],
      [4, -1, 10, "rgba(55, 150, 75, 0.85)"],
      [0, -5, 8, "rgba(90, 190, 100, 0.75)"],
    ];
    for (const [dx, dy, r, col] of layers) {
      const g = ctx.createRadialGradient(cx + dx - 2, cy + dy - 2, 1, cx + dx, cy + dy, r);
      g.addColorStop(0, col.replace(/[\d.]+\)$/, "1)").includes("rgba") ? col : col);
      // simpler:
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(cx + dx, cy + dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Specular
    ctx.fillStyle = "rgba(180, 255, 180, 0.25)";
    ctx.beginPath();
    ctx.arc(cx - 4, cy - 6, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawBase(ctx, map) {
    const { tx, ty } = BASE_POS;
    const x = tx * TILE;
    const y = ty * TILE;
    const alive = map.baseAlive;
    const cx = x + TILE;
    const cy = y + TILE;

    ctx.save();
    // 3D pedestal
    this._drawBlock3D(
      ctx,
      x + 2,
      y + 2,
      TILE * 2 - 4,
      TILE * 2 - 4,
      alive ? "#3a3020" : "#2a1515",
      alive ? "#1a1410" : "#120808",
      DEPTH + 2
    );

    if (alive) {
      const glow = ctx.createRadialGradient(cx, cy - 4, 2, cx, cy, 30);
      glow.addColorStop(0, "rgba(255, 210, 80, 0.55)");
      glow.addColorStop(1, "rgba(255, 200, 60, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, 30, 0, Math.PI * 2);
      ctx.fill();

      // Raised emblem with slight 3D offset
      ctx.translate(0, -2);
      ctx.fillStyle = "#c09020";
      ctx.beginPath();
      ctx.moveTo(cx + 2, cy - 14);
      ctx.lineTo(cx + 16, cy - 4);
      ctx.lineTo(cx + 12, cy + 16);
      ctx.lineTo(cx + 2, cy + 20);
      ctx.lineTo(cx - 8, cy + 16);
      ctx.lineTo(cx - 12, cy - 4);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#f0c040";
      ctx.beginPath();
      ctx.moveTo(cx, cy - 16);
      ctx.lineTo(cx + 14, cy - 6);
      ctx.lineTo(cx + 10, cy + 14);
      ctx.lineTo(cx, cy + 18);
      ctx.lineTo(cx - 10, cy + 14);
      ctx.lineTo(cx - 14, cy - 6);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#8a6010";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#fff6d0";
      this._star(ctx, cx, cy - 2, 5, 7, 3);
    } else {
      ctx.strokeStyle = "#ff4d4d";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + 12, y + 12);
      ctx.lineTo(x + TILE * 2 - 12, y + TILE * 2 - 12);
      ctx.moveTo(x + TILE * 2 - 12, y + 12);
      ctx.lineTo(x + 12, y + TILE * 2 - 12);
      ctx.stroke();
    }
    ctx.restore();
  }

  _star(ctx, cx, cy, spikes, outer, inner) {
    let rot = (Math.PI / 2) * 3;
    const step = Math.PI / spikes;
    ctx.beginPath();
    ctx.moveTo(cx, cy - outer);
    for (let i = 0; i < spikes; i++) {
      ctx.lineTo(cx + Math.cos(rot) * outer, cy + Math.sin(rot) * outer);
      rot += step;
      ctx.lineTo(cx + Math.cos(rot) * inner, cy + Math.sin(rot) * inner);
      rot += step;
    }
    ctx.closePath();
    ctx.fill();
  }

  _drawTanks(ctx, game) {
    // Sort by Y for depth
    const list = [
      ...(game.enemies || []).filter((e) => e.alive),
      ...(game.players || []).filter((p) => p.alive),
    ].sort((a, b) => a.y - b.y);
    for (const t of list) this._drawTank(ctx, t, t.type === "player", game);
  }

  _drawTank(ctx, tank, isPlayer, game) {
    const cx = tank.x + tank.w / 2;
    const cy = tank.y + tank.h / 2;
    const colors =
      tank.color ||
      (isPlayer ? PLAYER_COLORS[0] : { body: "#aaa", dark: "#555", light: "#ddd" });
    const lvl = isPlayer ? Math.min(3, tank.level || 0) : 0;

    let body = colors.body;
    if (!isPlayer && tank.isBonus && Math.sin((game.bonusFlash || this.t) * 10) > 0) {
      body = "#ff4a4a";
    }
    if (tank.frozen) body = "#8ab4d4";
    // 3★: gold-reinforced armor tint
    if (isPlayer && lvl >= 3) {
      body = blendHex(body, "#e8c040", 0.35);
    } else if (isPlayer && lvl >= 1) {
      body = blendHex(body, "#c8ffd0", 0.12 * lvl);
    }

    ctx.save();
    ctx.translate(cx, cy);

    // 3★ aura
    if (isPlayer && lvl >= 3) {
      const pulse = 0.25 + Math.sin(this.t * 5) * 0.1;
      const aura = ctx.createRadialGradient(0, 0, 8, 0, 0, tank.w * 0.55);
      aura.addColorStop(0, `rgba(255, 210, 80, ${pulse})`);
      aura.addColorStop(1, "rgba(255, 200, 60, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, tank.w * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ground shadow (grows with rank)
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.beginPath();
    ctx.ellipse(4, 10, tank.w * 0.42, tank.h * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();

    const rot = [-Math.PI / 2, 0, Math.PI / 2, Math.PI][tank.dir] || 0;
    ctx.rotate(rot);

    const hw = tank.w * 0.4;
    const hh = tank.h * 0.32;
    const d = 5 + lvl; // taller hull with rank
    const trackW = 9 + lvl;

    // Track side extrusion
    ctx.fillStyle = "#0d100e";
    ctx.beginPath();
    ctx.moveTo(-hw - 5, -hh);
    ctx.lineTo(-hw - 5 + 2, -hh + d);
    ctx.lineTo(-hw - 5 + 2, hh + d);
    ctx.lineTo(-hw - 5, hh);
    ctx.closePath();
    ctx.fill();

    // Tracks
    ctx.fillStyle = lvl >= 3 ? "#2a2418" : "#1a1e1c";
    roundRect(ctx, -hw - 5, -hh - 1, trackW, hh * 2 + 2, 2);
    ctx.fill();
    roundRect(ctx, hw - 4, -hh - 1, trackW, hh * 2 + 2, 2);
    ctx.fill();
    const scroll = tank.moving ? (this.t * 40) % 6 : 0;
    ctx.fillStyle = "#0a0c0b";
    for (let i = -hh; i < hh; i += 5) {
      ctx.fillRect(-hw - 3, i + scroll, 5, 2);
      ctx.fillRect(hw - 2, i + scroll, 5, 2);
    }

    // Hull side
    ctx.fillStyle = shadeHex(colors.dark || body, 0.55);
    ctx.beginPath();
    ctx.moveTo(-hw + 3, hh - 2);
    ctx.lineTo(hw - 3, hh - 2);
    ctx.lineTo(hw - 1, hh - 2 + d);
    ctx.lineTo(-hw + 5, hh - 2 + d);
    ctx.closePath();
    ctx.fill();

    // Hull top
    const hg = ctx.createLinearGradient(-hw, -hh, hw, hh);
    hg.addColorStop(0, colors.light || shadeHex(body, 1.25));
    hg.addColorStop(0.35, body);
    hg.addColorStop(1, colors.dark || shadeHex(body, 0.65));
    ctx.fillStyle = hg;
    roundRect(ctx, -hw + 3, -hh + 2, hw * 2 - 6, hh * 2 - 4, 5);
    ctx.fill();
    ctx.strokeStyle =
      lvl >= 3 ? "rgba(255, 220, 100, 0.65)" : "rgba(255,255,255,0.28)";
    ctx.lineWidth = lvl >= 3 ? 2.2 : 1.2;
    ctx.stroke();

    // Extra armor plating at 2★+
    if (isPlayer && lvl >= 2) {
      ctx.strokeStyle = "rgba(255, 230, 140, 0.45)";
      ctx.lineWidth = 2;
      roundRect(ctx, -hw + 6, -hh + 5, hw * 2 - 12, hh * 2 - 10, 3);
      ctx.stroke();
    }

    // Panel seams
    ctx.strokeStyle = "rgba(0,0,0,0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-hw + 10, -2);
    ctx.lineTo(hw - 10, -2);
    ctx.moveTo(-hw + 10, 6);
    ctx.lineTo(hw - 10, 6);
    ctx.stroke();

    // Turret
    const turretR = 12 + lvl * 1.5;
    ctx.fillStyle = shadeHex(colors.dark || body, 0.7);
    ctx.beginPath();
    ctx.arc(1, 2, turretR + 1, 0, Math.PI * 2);
    ctx.fill();
    const tg = ctx.createRadialGradient(-3, -4, 2, 0, 0, turretR + 1);
    tg.addColorStop(0, colors.light || shadeHex(body, 1.3));
    tg.addColorStop(0.6, body);
    tg.addColorStop(1, colors.dark || shadeHex(body, 0.55));
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.arc(0, -1, turretR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = lvl >= 3 ? "rgba(255, 210, 80, 0.7)" : "rgba(0,0,0,0.35)";
    ctx.lineWidth = lvl >= 3 ? 2 : 1;
    ctx.stroke();

    // Barrel — longer / thicker with rank; dual muzzles at 2★+
    const barrelLen = 20 + lvl * 6;
    const barrelH = 6 + lvl;
    const bg = ctx.createLinearGradient(8, -barrelH / 2, 8, barrelH / 2);
    bg.addColorStop(0, shadeHex(colors.light || body, 1.1));
    bg.addColorStop(0.5, lvl >= 3 ? "#c4a040" : colors.dark || body);
    bg.addColorStop(1, shadeHex(colors.dark || body, 0.5));
    ctx.fillStyle = bg;
    if (isPlayer && lvl >= 2) {
      // Twin barrels
      roundRect(ctx, 8, -barrelH - 1, barrelLen, barrelH - 1, 2);
      ctx.fill();
      roundRect(ctx, 8, 2, barrelLen, barrelH - 1, 2);
      ctx.fill();
      ctx.fillStyle = "#0a0a0a";
      ctx.fillRect(8 + barrelLen - 3, -barrelH + 0.5, 4, barrelH - 3);
      ctx.fillRect(8 + barrelLen - 3, 3, 4, barrelH - 3);
    } else {
      roundRect(ctx, 8, -barrelH / 2, barrelLen, barrelH, 2);
      ctx.fill();
      ctx.fillStyle = "#0a0a0a";
      ctx.fillRect(8 + barrelLen - 3, -barrelH / 2 + 1, 4, barrelH - 2);
    }

    // Rank stars on hull
    if (isPlayer && lvl > 0) {
      for (let i = 0; i < lvl; i++) {
        ctx.fillStyle = "#ffe566";
        ctx.strokeStyle = "#a08020";
        ctx.lineWidth = 1;
        const sx = -10 + i * 9;
        const sy = hh - 2;
        this._star(ctx, sx, sy, 5, 4.5, 2);
        ctx.stroke();
      }
    }
    if (!isPlayer && tank.kind === ENEMY_KIND.ARMOR && tank.hp) {
      ctx.fillStyle = "#fff";
      for (let i = 0; i < tank.hp; i++) {
        ctx.fillRect(-10 + i * 6, -hh - 7, 4, 3);
      }
    }

    ctx.restore();

    if ((tank.shield > 0 || tank.invuln > 0) && tank.alive) {
      const pulse = 0.45 + Math.sin(this.t * 12) * 0.2;
      ctx.save();
      ctx.strokeStyle =
        tank.shield > 0
          ? `rgba(100, 200, 255, ${pulse})`
          : `rgba(255, 255, 255, ${pulse * 0.7})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, tank.w * 0.55, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawBullets(ctx, bullets) {
    for (const b of bullets) {
      ctx.save();
      ctx.translate(b.x, b.y);
      const rot = [-Math.PI / 2, 0, Math.PI / 2, Math.PI][b.dir] || 0;
      ctx.rotate(rot);
      const lvl = b.level || 0;
      const isP = b.team === "player";
      const len = isP ? 10 + lvl * 3 : 10;
      const ht = isP ? 5 + lvl : 5;

      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(-len / 2 + 1, 1, len, ht - 1);

      const col = isP
        ? lvl >= 3
          ? "#fff0a0"
          : lvl >= 1
            ? "#e8ffe8"
            : "#d8f8e0"
        : "#ffd0c0";
      ctx.fillStyle = col;
      ctx.shadowColor = isP
        ? lvl >= 3
          ? "#ffc14a"
          : "#3dff8a"
        : "#ff6b4a";
      ctx.shadowBlur = isP ? 10 + lvl * 4 : 10;
      roundRect(ctx, -len / 2, -ht / 2, len, ht, 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = isP
        ? lvl >= 3
          ? "#ffb020"
          : "#3dff8a"
        : "#ff6b4a";
      ctx.fillRect(-len / 2 + 2, -ht / 2 + 1.5, len * 0.55, ht - 3);

      // 3★ trail spark
      if (isP && lvl >= 3) {
        ctx.fillStyle = "rgba(255, 200, 60, 0.5)";
        ctx.beginPath();
        ctx.moveTo(-len / 2, 0);
        ctx.lineTo(-len / 2 - 8, -3);
        ctx.lineTo(-len / 2 - 8, 3);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawPowerups(ctx, powerups) {
    for (const pu of powerups) {
      const blink = pu.life < 4 ? Math.sin(pu.blink * 12) > 0 : true;
      if (!blink) continue;
      const cx = pu.x + (pu.w || 48) / 2;
      const cy = pu.y + (pu.h || 48) / 2;
      const col = POWER_COLOR[pu.kind] || "#fff";
      const bob = Math.sin(this.t * 3 + pu.x) * 2;

      ctx.save();
      ctx.translate(0, bob);
      // Shadow
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      ctx.beginPath();
      ctx.ellipse(cx + 2, cy + 14, 14, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      this._drawBlock3D(ctx, cx - 16, cy - 16, 32, 32, "#121a16", "#0a100c", 5);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 15, cy - 15, 30, 30);
      ctx.fillStyle = col;
      ctx.font = "18px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(POWER_LABEL[pu.kind] || "?", cx, cy + 1);
      ctx.restore();
    }
  }

  _drawParticles(ctx, particles) {
    for (const p of particles) {
      const a = Math.max(0, p.life / (p.max || 0.7));
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, (p.size || 3) * a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _drawEffects(ctx, effects) {
    for (const e of effects) {
      if (e.type === "boom") {
        const a = e.life / 0.4;
        ctx.save();
        ctx.globalAlpha = a;
        const r = (1 - a) * 40 + 10;
        const g = ctx.createRadialGradient(e.x, e.y, 2, e.x, e.y, r);
        g.addColorStop(0, "rgba(255, 240, 180, 0.9)");
        g.addColorStop(0.4, "rgba(255, 120, 40, 0.6)");
        g.addColorStop(1, "rgba(40, 10, 0, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(e.x, e.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (e.type === "spawn") {
        const a = e.life / 0.5;
        ctx.save();
        ctx.strokeStyle = `rgba(200, 255, 220, ${a})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(e.x, e.y, (1 - a) * 30 + 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  _drawVignette(ctx) {
    const g = ctx.createRadialGradient(
      FIELD_W / 2,
      FIELD_H / 2,
      FIELD_W * 0.28,
      FIELD_W / 2,
      FIELD_H / 2,
      FIELD_W * 0.72
    );
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0.5)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, FIELD_W, FIELD_H);
    ctx.strokeStyle = "rgba(61, 255, 138, 0.12)";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, FIELD_W - 2, FIELD_H - 2);
  }

  _banner(ctx, text, color) {
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(0, FIELD_H / 2 - 40, FIELD_W, 80);
    ctx.fillStyle = color;
    ctx.font = "700 36px Orbitron, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = color;
    ctx.shadowBlur = 20;
    ctx.fillText(text, FIELD_W / 2, FIELD_H / 2);
    ctx.restore();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function shadeHex(hex, factor) {
  if (!hex || typeof hex !== "string") return hex || "#888";
  if (hex.startsWith("rgba") || hex.startsWith("rgb")) return hex;
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!m) return hex;
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clamp(parseInt(m[1], 16) * factor);
  const g = clamp(parseInt(m[2], 16) * factor);
  const b = clamp(parseInt(m[3], 16) * factor);
  return `rgb(${r},${g},${b})`;
}

function blendHex(a, b, t) {
  const pa = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(a);
  const pb = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(b);
  if (!pa || !pb) return a;
  const mix = (i) =>
    Math.round(parseInt(pa[i], 16) * (1 - t) + parseInt(pb[i], 16) * t);
  return `rgb(${mix(1)},${mix(2)},${mix(3)})`;
}
