import {
  TILE,
  MAP_W,
  MAP_H,
  TILE_TYPE,
  BASE_POS,
  BRICK_HP,
  STEEL_BREAK_POWER,
} from "./constants.js";
import { cloneStageGrid } from "./maps.js";

export class GameMap {
  constructor(stageIndex = 0) {
    this.stageIndex = stageIndex;
    this.grid = cloneStageGrid(stageIndex);
    /** brick HP overlay: key "x,y" -> remaining quarters (1–4) */
    this.brickHp = new Map();
    this.baseAlive = true;
    this.shovelTimer = 0;
    this._savedBaseWalls = null;
    this._initBrickHp();
  }

  _initBrickHp() {
    this.brickHp.clear();
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        if (this.grid[y][x] === TILE_TYPE.BRICK) {
          this.brickHp.set(`${x},${y}`, BRICK_HP);
        }
      }
    }
  }

  /** Remaining brick HP; full BRICK_HP if intact; 0 if empty/missing */
  brickHpAt(tx, ty) {
    if (this.get(tx, ty) !== TILE_TYPE.BRICK) return 0;
    const v = this.brickHp.get(`${tx},${ty}`);
    return v == null ? BRICK_HP : v;
  }

  get(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return TILE_TYPE.STEEL;
    return this.grid[ty][tx];
  }

  set(tx, ty, type) {
    if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return;
    this.grid[ty][tx] = type;
    if (type === TILE_TYPE.BRICK) this.brickHp.set(`${tx},${ty}`, BRICK_HP);
    else this.brickHp.delete(`${tx},${ty}`);
  }

  tankWorldRect(tx, ty) {
    return { x: tx * TILE, y: ty * TILE, w: TILE * 2, h: TILE * 2 };
  }

  /** World rect of the eagle / HQ (2×2 tiles) */
  baseWorldRect() {
    const { tx, ty } = BASE_POS;
    return { x: tx * TILE, y: ty * TILE, w: TILE * 2, h: TILE * 2 };
  }

  tilesUnderRect(x, y, w, h) {
    const x0 = Math.floor(x / TILE);
    const y0 = Math.floor(y / TILE);
    const x1 = Math.floor((x + w - 0.001) / TILE);
    const y1 = Math.floor((y + h - 0.001) / TILE);
    const out = [];
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        out.push({ tx, ty });
      }
    }
    return out;
  }

  isSolidForTank(tx, ty) {
    const t = this.get(tx, ty);
    return (
      t === TILE_TYPE.BRICK ||
      t === TILE_TYPE.STEEL ||
      t === TILE_TYPE.WATER ||
      t === TILE_TYPE.BASE ||
      t === TILE_TYPE.BASE_DEAD
    );
  }

  isIce(tx, ty) {
    return this.get(tx, ty) === TILE_TYPE.ICE;
  }

  blocksBullet(tx, ty) {
    const t = this.get(tx, ty);
    return (
      t === TILE_TYPE.BRICK ||
      t === TILE_TYPE.STEEL ||
      t === TILE_TYPE.BASE ||
      t === TILE_TYPE.BASE_DEAD
    );
  }

  /**
   * Damage one map cell from a bullet.
   * - Brick: stops bullet; chips quarters until gone
   * - Steel: stops bullet; only destroyed at 3★ (power >= STEEL_BREAK_POWER)
   * - Base: only when allowBase (direct hit only — never splash)
   */
  damageTile(tx, ty, power = 0, opts = {}) {
    const allowBase = opts.allowBase === true; // default: NEVER destroy base via generic calls
    const t = this.get(tx, ty);

    if (t === TILE_TYPE.BRICK) {
      const key = `${tx},${ty}`;
      let hp = this.brickHp.get(key) ?? BRICK_HP;
      // 3★ removes two quarters; otherwise one quarter per hit
      const dmg = power >= STEEL_BREAK_POWER ? 2 : 1;
      hp -= dmg;
      if (hp <= 0) {
        this.set(tx, ty, TILE_TYPE.EMPTY);
        return { hit: true, destroyed: true, kind: "brick", hp: 0 };
      }
      this.brickHp.set(key, hp);
      return { hit: true, destroyed: false, kind: "brick", hp };
    }

    if (t === TILE_TYPE.STEEL) {
      if (power >= STEEL_BREAK_POWER) {
        this.set(tx, ty, TILE_TYPE.EMPTY);
        return { hit: true, destroyed: true, kind: "steel" };
      }
      return { hit: true, destroyed: false, kind: "steel" };
    }

    if (t === TILE_TYPE.BASE) {
      if (!allowBase) return { hit: false };
      this._destroyBase();
      return { hit: true, destroyed: true, kind: "base", baseDestroyed: true };
    }

    if (t === TILE_TYPE.BASE_DEAD) {
      return { hit: true, destroyed: false, kind: "base" };
    }

    return { hit: false };
  }

  _destroyBase() {
    this.baseAlive = false;
    const { tx, ty } = BASE_POS;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        this.grid[ty + dy][tx + dx] = TILE_TYPE.BASE_DEAD;
      }
    }
  }

  /** Public: force eagle destruction (mission fail path) */
  destroyBase() {
    if (!this.baseAlive) return;
    this._destroyBase();
  }

  /** Shovel power-up: wrap base in steel (then revert to brick) */
  applyShovel(duration) {
    this.shovelTimer = duration;
    const { tx, ty } = BASE_POS;
    const ring = [];
    for (let y = ty - 1; y <= ty + 2; y++) {
      for (let x = tx - 1; x <= tx + 2; x++) {
        if (x >= tx && x <= tx + 1 && y >= ty && y <= ty + 1) continue;
        if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
        ring.push({ x, y, prev: this.get(x, y) });
        this.set(x, y, TILE_TYPE.STEEL);
      }
    }
    this._savedBaseWalls = ring;
  }

  update(dt) {
    if (this.shovelTimer > 0) {
      this.shovelTimer -= dt;
      if (this.shovelTimer <= 0) {
        this.shovelTimer = 0;
        if (this._savedBaseWalls) {
          for (const cell of this._savedBaseWalls) {
            if (this.get(cell.x, cell.y) === TILE_TYPE.STEEL) {
              this.set(cell.x, cell.y, TILE_TYPE.BRICK);
            }
          }
          this._savedBaseWalls = null;
        }
      }
    }
  }

  canPlaceTank(tx, ty) {
    if (tx < 0 || ty < 0 || tx > MAP_W - 2 || ty > MAP_H - 2) return false;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        if (this.isSolidForTank(tx + dx, ty + dy)) return false;
      }
    }
    return true;
  }
}
