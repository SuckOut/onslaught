/**
 * Battle City core simulation — solo & multiplayer host.
 * Objective: protect the base, destroy all enemy tanks, collect power-ups.
 */
import {
  TILE,
  MAP_W,
  MAP_H,
  DIR,
  DIR_VEC,
  TILE_TYPE,
  PLAYER_LIVES,
  RESPAWN_TIME,
  SPAWN_INVULN,
  POWERUP_DURATION,
  POWERUP_TYPES,
  PLAYER_SPAWNS,
  ENEMY_SPAWNS,
  ENEMY_KIND,
  BASE_POS,
  stageConfig,
  PLAYER_FIRE_COOLDOWN,
} from "./constants.js";
import { GameMap } from "./map.js";
import { stageMeta } from "./maps.js";
import {
  resetIds,
  createPlayerTank,
  createEnemyTank,
  createBullet,
  createPowerup,
  createParticle,
  applyStarUpgrade,
  applyPlayerScale,
  muzzlePoint,
} from "./entities.js";

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function randInt(a, b) {
  return (a + Math.random() * (b - a + 1)) | 0;
}

function pick(arr) {
  return arr[(Math.random() * arr.length) | 0];
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function tankRect(t) {
  return { x: t.x, y: t.y, w: t.w, h: t.h };
}

/** Snap position to tile grid for classic Battle City feel */
function snapAxis(pos, size, dirIsHorizontal) {
  // subtle grid assist when nearly aligned
  return pos;
}

export class BattleCityGame {
  constructor(options = {}) {
    this.preview = !!options.preview;
    this.playerCount = this.preview
      ? 0
      : clamp(options.playerCount ?? 1, 1, 4);
    this.stageIndex = options.stageIndex ?? 0;
    this.onEvent = options.onEvent || (() => {});
    this.reset(this.stageIndex);
  }

  reset(stageIndex = 0) {
    resetIds();
    this.stageIndex = stageIndex;
    this.cfg = stageConfig(stageIndex);
    this.map = new GameMap(stageIndex);
    this.meta = stageMeta(stageIndex);
    this.players = [];
    this.enemies = [];
    this.bullets = [];
    this.powerups = [];
    this.particles = [];
    this.effects = []; // timed visual: explosions, spawn flashes
    this.enemyQueue = this.preview ? [] : this._buildEnemyQueue();
    this.enemiesRemaining = this.enemyQueue.length;
    this.enemiesSpawned = 0;
    this.spawnCooldown = 0.6;
    this.spawnIndex = 0;
    this.clockTimer = 0;
    this.score = 0;
    this.time = 0;
    this.status = "playing"; // playing | stageclear | gameover | victory
    this.statusTimer = 0;
    this.shake = 0;
    this.bonusFlash = 0;
    this.inputs = {}; // slot -> { up, down, left, right, fire }

    for (let i = 0; i < this.playerCount; i++) {
      this._spawnPlayer(i, true);
    }

    // One enemy early so the stage is immediately playable (keep first stages calm)
    if (!this.preview) {
      this._forceSpawnEnemies(this.stageIndex === 0 ? 1 : 2);
    }
  }

  _buildEnemyQueue() {
    const cfg = this.cfg || stageConfig(this.stageIndex);
    const q = [];
    const n = cfg.enemies;
    for (let i = 0; i < n; i++) {
      let kind = ENEMY_KIND.BASIC;
      if (!cfg.basicOnly) {
        const r = Math.random();
        if (cfg.allowFast && r < 0.2) kind = ENEMY_KIND.FAST;
        if (cfg.allowPower && r < 0.12) kind = ENEMY_KIND.POWER;
        if (cfg.allowArmor && r < 0.08) kind = ENEMY_KIND.ARMOR;
      }
      const every = cfg.bonusEvery || 4;
      const isBonus = (i + 1) % every === 0;
      q.push({ kind, isBonus });
    }
    return q;
  }

  _findFreeTankTile(preferred) {
    const tryPos = (tx, ty) => {
      tx = clamp(tx, 0, MAP_W - 2);
      ty = clamp(ty, 0, MAP_H - 2);
      if (!this.map.canPlaceTank(tx, ty)) return null;
      if (this._tankAtTile(tx, ty)) return null;
      return { tx, ty };
    };

    let hit = tryPos(preferred.tx, preferred.ty);
    if (hit) return hit;

    // Spiral search outward for open ground
    for (let r = 1; r <= 14; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          hit = tryPos(preferred.tx + dx, preferred.ty + dy);
          if (hit) return hit;
        }
      }
    }
    // Last resort: known open lanes above the base
    for (const p of [
      { tx: 4, ty: 22 },
      { tx: 20, ty: 22 },
      { tx: 4, ty: 18 },
      { tx: 20, ty: 18 },
      { tx: 10, ty: 18 },
      { tx: 14, ty: 18 },
    ]) {
      hit = tryPos(p.tx, p.ty);
      if (hit) return hit;
    }
    return { tx: preferred.tx, ty: preferred.ty };
  }

  _spawnPlayer(slot, initial = false) {
    const sp = PLAYER_SPAWNS[slot % PLAYER_SPAWNS.length];
    const { tx, ty } = this._findFreeTankTile(sp);
    const tank = createPlayerTank(slot, tx * TILE, ty * TILE);
    tank.lives = initial ? PLAYER_LIVES : tank.lives;
    // preserve lives if respawning
    const existing = this.players.find((p) => p.slot === slot);
    if (existing) {
      tank.lives = existing.lives;
      tank.level = 0; // classic: lose upgrades on death
      tank.bulletsMax = 1;
      tank.bulletPower = 0;
      tank.score = existing.score || 0;
      applyPlayerScale(tank);
    }
    tank.invuln = SPAWN_INVULN;
    tank.alive = true;
    tank.respawnTimer = 0;
    this.players = this.players.filter((p) => p.slot !== slot);
    this.players.push(tank);
    this._burst(tank.x + TILE, tank.y + TILE, tank.color.light, 16);
    this.effects.push({
      type: "spawn",
      x: tank.x + TILE,
      y: tank.y + TILE,
      life: 0.5,
    });
    return tank;
  }

  _forceSpawnEnemies(count) {
    let n = 0;
    let guard = 0;
    while (n < count && this.enemyQueue.length > 0 && guard < 24) {
      guard++;
      const before = this.enemies.length;
      this.spawnCooldown = 0;
      this._trySpawnEnemy(1);
      if (this.enemies.length > before) n++;
      else this.spawnIndex++;
    }
    this.spawnCooldown = 1.5;
  }

  _tankAtTile(tx, ty, ignore = null) {
    const r = { x: tx * TILE, y: ty * TILE, w: TILE * 2, h: TILE * 2 };
    for (const t of this._allTanks()) {
      if (!t.alive || t === ignore) continue;
      if (rectsOverlap(r, tankRect(t))) return t;
    }
    return null;
  }

  _allTanks() {
    return [...this.players, ...this.enemies];
  }

  setInput(slot, input) {
    this.inputs[slot] = input;
  }

  setInputs(map) {
    this.inputs = map || {};
  }

  // ── Update ──────────────────────────────────────────────────────────
  update(dt) {
    if (this.status !== "playing") {
      this.statusTimer -= dt;
      if (this.status === "stageclear" && this.statusTimer <= 0) {
        this.reset(this.stageIndex + 1);
      }
      this._updateParticles(dt);
      return;
    }

    this.time += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 20);
    if (this.clockTimer > 0) this.clockTimer = Math.max(0, this.clockTimer - dt);
    this.map.update(dt);
    this.bonusFlash += dt;

    this._updatePlayers(dt);
    this._updateEnemies(dt);
    this._updateBullets(dt);
    this._updatePowerups(dt);
    this._updateParticles(dt);
    this._updateEffects(dt);
    this._trySpawnEnemy(dt);
    this._checkEndConditions();
  }

  _updatePlayers(dt) {
    for (const p of this.players) {
      if (!p.alive) {
        if (p.lives > 0 && p.respawnTimer > 0) {
          p.respawnTimer -= dt;
          if (p.respawnTimer <= 0) this._spawnPlayer(p.slot);
        }
        continue;
      }
      if (p.invuln > 0) p.invuln -= dt;
      if (p.shield > 0) p.shield -= dt;
      if (p.fireCooldown > 0) p.fireCooldown -= dt;

      const input = this.inputs[p.slot] || {};
      this._controlTank(p, input, dt);

      if (input.fire) this._tryFire(p);

      // power-up pickup
      for (const pu of this.powerups) {
        if (!pu.alive) continue;
        if (rectsOverlap(tankRect(p), { x: pu.x, y: pu.y, w: pu.w, h: pu.h })) {
          pu.alive = false;
          this._collectPowerup(p, pu.kind);
        }
      }
    }
  }

  _controlTank(tank, input, dt) {
    let dir = null;
    if (input.up) dir = DIR.UP;
    else if (input.down) dir = DIR.DOWN;
    else if (input.left) dir = DIR.LEFT;
    else if (input.right) dir = DIR.RIGHT;

    const onIce = this._tankOnIce(tank);

    if (dir !== null) {
      // Battle City-style grid assist: align perpendicular axis when turning
      if (tank.dir !== dir) {
        this._snapTankAxis(tank, dir);
      }
      tank.dir = dir;
      tank.moving = true;
      const v = DIR_VEC[dir];
      const speed = tank.speed;
      const nx = tank.x + v.x * speed * dt;
      const ny = tank.y + v.y * speed * dt;

      if (onIce) {
        tank.slideVX = v.x * speed;
        tank.slideVY = v.y * speed;
        tank.sliding = true;
      } else {
        tank.sliding = false;
        tank.slideVX = 0;
        tank.slideVY = 0;
      }

      this._moveTank(tank, nx, ny, dir);
    } else if (tank.sliding && onIce) {
      tank.moving = true;
      const nx = tank.x + tank.slideVX * dt;
      const ny = tank.y + tank.slideVY * dt;
      tank.slideVX *= 0.98;
      tank.slideVY *= 0.98;
      if (Math.hypot(tank.slideVX, tank.slideVY) < 15) {
        tank.sliding = false;
        tank.moving = false;
      } else {
        this._moveTank(tank, nx, ny, tank.dir);
      }
    } else {
      tank.moving = false;
      tank.sliding = false;
    }
  }

  /** Snap X or Y toward tile grid so tanks can slip into corridors */
  _snapTankAxis(tank, dir) {
    const step = TILE; // half-tile grid (tank is 2×2)
    if (dir === DIR.LEFT || dir === DIR.RIGHT) {
      const aligned = Math.round(tank.y / step) * step;
      if (Math.abs(tank.y - aligned) <= step * 0.45) {
        const test = { ...tank, y: aligned };
        if (this._canOccupy(test, tank)) tank.y = aligned;
      }
    } else {
      const aligned = Math.round(tank.x / step) * step;
      if (Math.abs(tank.x - aligned) <= step * 0.45) {
        const test = { ...tank, x: aligned };
        if (this._canOccupy(test, tank)) tank.x = aligned;
      }
    }
  }

  _tankOnIce(tank) {
    const tiles = this.map.tilesUnderRect(tank.x + 4, tank.y + 4, tank.w - 8, tank.h - 8);
    return tiles.some(({ tx, ty }) => this.map.isIce(tx, ty));
  }

  _moveTank(tank, nx, ny, dir = tank.dir) {
    // Axis-separated movement
    const tryX = { ...tank, x: nx, y: tank.y };
    if (this._canOccupy(tryX, tank)) {
      tank.x = nx;
    } else if (dir === DIR.LEFT || dir === DIR.RIGHT) {
      // Nudge perpendicular to slide into gaps
      for (const nudge of [-4, 4, -8, 8]) {
        const slid = { ...tank, x: nx, y: tank.y + nudge };
        if (this._canOccupy(slid, tank)) {
          tank.x = nx;
          tank.y += nudge;
          break;
        }
      }
    }

    const tryY = { ...tank, x: tank.x, y: ny };
    if (this._canOccupy(tryY, tank)) {
      tank.y = ny;
    } else if (dir === DIR.UP || dir === DIR.DOWN) {
      for (const nudge of [-4, 4, -8, 8]) {
        const slid = { ...tank, x: tank.x + nudge, y: ny };
        if (this._canOccupy(slid, tank)) {
          tank.y = ny;
          tank.x += nudge;
          break;
        }
      }
    }

    tank.x = clamp(tank.x, 0, MAP_W * TILE - tank.w);
    tank.y = clamp(tank.y, 0, MAP_H * TILE - tank.h);
  }

  _canOccupy(tank, self) {
    // Slightly inset hitbox so tanks don't snag on corners
    const pad = 3;
    const tiles = this.map.tilesUnderRect(
      tank.x + pad,
      tank.y + pad,
      tank.w - pad * 2,
      tank.h - pad * 2
    );
    for (const { tx, ty } of tiles) {
      if (this.map.isSolidForTank(tx, ty)) return false;
    }
    for (const o of this._allTanks()) {
      if (!o.alive || o === self) continue;
      if (rectsOverlap(tankRect(tank), tankRect(o))) return false;
    }
    return true;
  }

  _tryFire(tank) {
    if (tank.fireCooldown > 0 || !tank.alive) return;
    const maxB = tank.bulletsMax || 1;
    const owned = this.bullets.filter(
      (b) => b.alive && b.ownerId === tank.id
    ).length;
    if (owned >= maxB) return;

    const m = muzzlePoint(tank);
    // 2★+: fire two shells at once when both slots are free
    if (tank.type === "player" && tank.level >= 2 && owned === 0 && maxB >= 2) {
      this.bullets.push(createBullet(tank, m.x, m.y, tank.dir, -5));
      this.bullets.push(createBullet(tank, m.x, m.y, tank.dir, 5));
    } else {
      this.bullets.push(createBullet(tank, m.x, m.y, tank.dir, 0));
    }

    if (tank.type === "player") {
      const lvl = Math.min(3, tank.level || 0);
      tank.fireCooldown = PLAYER_FIRE_COOLDOWN[lvl] ?? 0.09;
    } else {
      const mult = (this.cfg && this.cfg.enemyFireMult) || 1;
      tank.fireCooldown = 0.7 * mult;
    }
    this.onEvent({ type: "shoot", team: tank.type });
  }

  _updateEnemies(dt) {
    const frozen = this.clockTimer > 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.invuln > 0) e.invuln -= dt;
      if (e.fireCooldown > 0) e.fireCooldown -= dt;
      e.frozen = frozen;
      if (frozen) continue;

      e.aiTimer -= dt;
      if (e.aiTimer <= 0) {
        e.aiTimer = 0.4 + Math.random() * 1.2;
        e.aiDir = this._pickEnemyDir(e);
      }

      const cfg = this.cfg || stageConfig(this.stageIndex);
      // Bias toward player or the base (gentler on early stages)
      if (Math.random() < 0.05) {
        const p = this._nearestAlivePlayer(e);
        const target =
          Math.random() < (cfg.baseHuntChance ?? 0.35) || !p
            ? { x: BASE_POS.tx * TILE, y: BASE_POS.ty * TILE }
            : p;
        const dx = target.x - e.x;
        const dy = target.y - e.y;
        if (Math.abs(dx) > Math.abs(dy)) e.aiDir = dx > 0 ? DIR.RIGHT : DIR.LEFT;
        else e.aiDir = dy > 0 ? DIR.DOWN : DIR.UP;
      }

      this._controlTank(
        e,
        {
          up: e.aiDir === DIR.UP,
          down: e.aiDir === DIR.DOWN,
          left: e.aiDir === DIR.LEFT,
          right: e.aiDir === DIR.RIGHT,
        },
        dt
      );

      // Fire when roughly aligned (rarer on easy stages)
      if (e.fireCooldown <= 0) {
        const p = this._nearestAlivePlayer(e);
        const target = p || {
          x: BASE_POS.tx * TILE,
          y: BASE_POS.ty * TILE,
        };
        const aligned =
          (e.dir === DIR.UP || e.dir === DIR.DOWN
            ? Math.abs(target.x - e.x) < TILE * 1.5
            : Math.abs(target.y - e.y) < TILE * 1.5) &&
          ((e.dir === DIR.UP && target.y < e.y) ||
            (e.dir === DIR.DOWN && target.y > e.y) ||
            (e.dir === DIR.LEFT && target.x < e.x) ||
            (e.dir === DIR.RIGHT && target.x > e.x));
        if (aligned || Math.random() < (cfg.fireChance ?? 0.04)) this._tryFire(e);
      }
    }
    // remove dead after death anim delay handled via alive flag cleanup
    this.enemies = this.enemies.filter((e) => e.alive || e._corpseTimer > 0);
    for (const e of this.enemies) {
      if (!e.alive && e._corpseTimer !== undefined) e._corpseTimer -= dt;
    }
    this.enemies = this.enemies.filter((e) => e.alive || (e._corpseTimer ?? 0) > 0);
  }

  _pickEnemyDir(e) {
    // prefer free direction
    const dirs = [DIR.UP, DIR.RIGHT, DIR.DOWN, DIR.LEFT];
    const shuffled = dirs.sort(() => Math.random() - 0.5);
    for (const d of shuffled) {
      const v = DIR_VEC[d];
      const test = {
        ...e,
        x: e.x + v.x * 8,
        y: e.y + v.y * 8,
      };
      if (this._canOccupy(test, e)) return d;
    }
    return pick(dirs);
  }

  _nearestAlivePlayer(from) {
    let best = null;
    let bd = Infinity;
    for (const p of this.players) {
      if (!p.alive) continue;
      const d = Math.hypot(p.x - from.x, p.y - from.y);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  _trySpawnEnemy(dt) {
    this.spawnCooldown -= dt;
    const cfg = this.cfg || stageConfig(this.stageIndex);
    const onField = this.enemies.filter((e) => e.alive).length;
    if (
      this.spawnCooldown > 0 ||
      onField >= (cfg.maxOnField ?? 4) ||
      this.enemyQueue.length === 0
    ) {
      return;
    }

    const sp = ENEMY_SPAWNS[this.spawnIndex % ENEMY_SPAWNS.length];
    this.spawnIndex++;
    if (this._tankAtTile(sp.tx, sp.ty) || !this.map.canPlaceTank(sp.tx, sp.ty)) {
      this.spawnCooldown = 0.4;
      return;
    }

    const def = this.enemyQueue.shift();
    const enemy = createEnemyTank(def.kind, sp.tx * TILE, sp.ty * TILE, def.isBonus);
    const sm = cfg.enemySpeedMult ?? 1;
    enemy.speed *= sm;
    enemy.fireCooldown *= cfg.enemyFireMult ?? 1;
    this.enemies.push(enemy);
    this.enemiesSpawned++;
    const lo = cfg.spawnMin ?? 2;
    const hi = cfg.spawnMax ?? 3.5;
    this.spawnCooldown = lo + Math.random() * Math.max(0.1, hi - lo);
    this.effects.push({
      type: "spawn",
      x: enemy.x + TILE,
      y: enemy.y + TILE,
      life: 0.45,
    });
  }

  _updateBullets(dt) {
    for (const b of this.bullets) {
      if (!b.alive) continue;

      // Sub-step so bullets never tunnel through walls
      const dist = Math.hypot(b.vx * dt, b.vy * dt);
      const steps = Math.max(1, Math.ceil(dist / 6));
      const sdt = dt / steps;
      for (let s = 0; s < steps && b.alive; s++) {
        b.x += b.vx * sdt;
        b.y += b.vy * sdt;

        if (b.x < 0 || b.y < 0 || b.x > MAP_W * TILE || b.y > MAP_H * TILE) {
          b.alive = false;
          break;
        }

        const tx = Math.floor(b.x / TILE);
        const ty = Math.floor(b.y / TILE);
        if (this.map.blocksBullet(tx, ty)) {
          this._bulletHitMap(b, tx, ty);
          break;
        }

        const targets = b.team === "player" ? this.enemies : this.players;
        for (const t of targets) {
          if (!t.alive) continue;
          if (
            b.x > t.x &&
            b.x < t.x + t.w &&
            b.y > t.y &&
            b.y < t.y + t.h
          ) {
            this._bulletHitTank(b, t);
            break;
          }
        }
      }

      // bullet vs bullet cancel
      if (!b.alive) continue;
      for (const o of this.bullets) {
        if (!o.alive || o === b || o.team === b.team) continue;
        if (Math.hypot(o.x - b.x, o.y - b.y) < 8) {
          b.alive = false;
          o.alive = false;
          this._burst(b.x, b.y, "#fff", 6);
          break;
        }
      }
    }
    this.bullets = this.bullets.filter((b) => b.alive);
  }

  /** Instant mission failure when the eagle takes a direct hit */
  _failBaseDestroyed() {
    if (this.status === "gameover") return;
    this.map.destroyBase();
    this.status = "gameover";
    this.statusTimer = 999;
    this.shake = 14;
    this._explode(BASE_POS.tx * TILE + TILE, BASE_POS.ty * TILE + TILE, 48, {
      skipSound: true,
    });
    this.onEvent({ type: "baseDestroyed" });
    this.onEvent({ type: "gameover", reason: "base" });
  }

  /**
   * Wall / base impact rules:
   * - Brick: stops bullet, chips quarters (destructible)
   * - Steel: stops bullet; only 3★ can destroy
   * - Base/eagle: ONLY destroyed on a direct hit (no wall splash)
   */
  _bulletHitMap(b, tx, ty) {
    b.alive = false;
    const primary = this.map.get(tx, ty);
    const power = b.canBreakSteel ? 3 : b.power || 0;

    // Direct hit on the eagle — mission fails immediately
    if (primary === TILE_TYPE.BASE) {
      const res = this.map.damageTile(tx, ty, power, { allowBase: true });
      if (res.baseDestroyed) this._failBaseDestroyed();
      return;
    }
    if (primary === TILE_TYPE.BASE_DEAD) {
      this._burst(b.x, b.y, "#666", 4);
      return;
    }

    // Also treat bullet center inside base world rect as a direct hit
    // (covers edge cases on the 2×2 eagle footprint)
    if (this.map.baseAlive) {
      const br = this.map.baseWorldRect();
      if (
        b.x >= br.x &&
        b.x < br.x + br.w &&
        b.y >= br.y &&
        b.y < br.y + br.h
      ) {
        this.map.damageTile(
          Math.floor(b.x / TILE),
          Math.floor(b.y / TILE),
          power,
          { allowBase: true }
        );
        this._failBaseDestroyed();
        return;
      }
    }

    // Primary + lateral spray for brick/steel walls only (never the base)
    const hits = [{ tx, ty }];
    if (b.dir === DIR.UP || b.dir === DIR.DOWN) {
      hits.push({ tx: tx - 1, ty }, { tx: tx + 1, ty });
    } else {
      hits.push({ tx, ty: ty - 1 }, { tx, ty: ty + 1 });
    }

    for (const h of hits) {
      const cell = this.map.get(h.tx, h.ty);
      if (cell === TILE_TYPE.BASE || cell === TILE_TYPE.BASE_DEAD) continue;
      if (cell !== TILE_TYPE.BRICK && cell !== TILE_TYPE.STEEL) continue;

      // Lateral steel only if this bullet can break steel
      if (
        (h.tx !== tx || h.ty !== ty) &&
        cell === TILE_TYPE.STEEL &&
        !b.canBreakSteel
      ) {
        continue;
      }

      const res = this.map.damageTile(h.tx, h.ty, power, { allowBase: false });
      if (res.hit) {
        if (res.kind === "brick") this.onEvent({ type: "hitBrick" });
        if (res.kind === "steel") this.onEvent({ type: "hitSteel" });
        const color =
          res.kind === "steel"
            ? b.canBreakSteel && res.destroyed
              ? "#cde"
              : "#8a9"
            : res.destroyed
              ? "#c87"
              : "#b87540";
        this._burst(
          h.tx * TILE + TILE / 2,
          h.ty * TILE + TILE / 2,
          color,
          res.destroyed ? 14 : 7
        );
      }
    }
  }

  _bulletHitTank(b, t) {
    b.alive = false;
    if (t.invuln > 0 || t.shield > 0) {
      this._burst(b.x, b.y, "#8cf", 8);
      return;
    }

    if (t.type === "enemy") {
      t.hp = (t.hp || 1) - 1;
      if (t.hp > 0) {
        this._burst(b.x, b.y, t.color.light, 8);
        this.shake = 2;
        return;
      }
      t.alive = false;
      t._corpseTimer = 0.01;
      this.enemiesRemaining = Math.max(
        0,
        this.enemyQueue.length + this.enemies.filter((e) => e.alive).length
      );
      this.score += [100, 200, 300, 400][t.kind] || 100;
      this._explode(t.x + TILE, t.y + TILE, 24);
      this.shake = 5;
      this.onEvent({ type: "enemyKill", kind: t.kind });

      if (t.isBonus) {
        this._spawnPowerup();
      }
    } else {
      // player death
      t.alive = false;
      t.lives -= 1;
      this._explode(t.x + TILE, t.y + TILE, 28);
      this.shake = 8;
      this.onEvent({ type: "playerDeath", slot: t.slot });
      if (t.lives > 0) {
        t.respawnTimer = RESPAWN_TIME;
      }
    }
  }

  _spawnPowerup() {
    // random empty-ish location
    for (let i = 0; i < 30; i++) {
      const tx = randInt(1, MAP_W - 3);
      const ty = randInt(1, MAP_H - 3);
      if (this.map.get(tx, ty) !== TILE_TYPE.EMPTY) continue;
      if (this.map.get(tx + 1, ty) !== TILE_TYPE.EMPTY) continue;
      const kind = pick(POWERUP_TYPES);
      // clear existing powerups (classic: only one)
      this.powerups = [];
      this.powerups.push(
        createPowerup(kind, tx * TILE, ty * TILE)
      );
      this.onEvent({ type: "powerupSpawn", kind });
      return;
    }
  }

  _collectPowerup(player, kind) {
    this.score += 500;
    this.onEvent({ type: "powerup", kind, slot: player.slot });
    this._burst(player.x + TILE, player.y + TILE, "#ff0", 20);

    switch (kind) {
      case "star":
        applyStarUpgrade(player);
        // Extra burst so the upgrade feels punchy
        this._burst(player.x + player.w / 2, player.y + player.h / 2, "#ffe566", 28);
        this.onEvent({ type: "starUpgrade", level: player.level, slot: player.slot });
        break;
      case "helmet":
        player.shield = POWERUP_DURATION.helmet;
        break;
      case "clock":
        this.clockTimer = POWERUP_DURATION.clock;
        break;
      case "shovel":
        this.map.applyShovel(POWERUP_DURATION.shovel);
        break;
      case "grenade":
        for (const e of this.enemies) {
          if (!e.alive) continue;
          e.alive = false;
          e._corpseTimer = 0.01;
          this.score += 100;
          this._explode(e.x + TILE, e.y + TILE, 18);
        }
        this.shake = 8;
        break;
      case "life":
        player.lives += 1;
        break;
      default:
        break;
    }
  }

  _updatePowerups(dt) {
    for (const pu of this.powerups) {
      if (!pu.alive) continue;
      pu.life -= dt;
      pu.blink += dt;
      if (pu.life <= 0) pu.alive = false;
    }
    this.powerups = this.powerups.filter((p) => p.alive);
  }

  _updateParticles(dt) {
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  _updateEffects(dt) {
    for (const e of this.effects) e.life -= dt;
    this.effects = this.effects.filter((e) => e.life > 0);
  }

  _burst(x, y, color, n = 12) {
    for (let i = 0; i < n; i++) {
      this.particles.push(createParticle(x, y, color));
    }
  }

  _explode(x, y, n = 24, opts = {}) {
    this._burst(x, y, "#ff8a3a", n);
    this._burst(x, y, "#ffe566", (n / 2) | 0);
    this.effects.push({ type: "boom", x, y, life: 0.4 });
    // baseDestroyed handler plays its own big boom — skip duplicate
    if (!opts.skipSound) {
      this.onEvent({ type: "explosion", x, y, big: !!opts.big });
    }
  }

  _checkEndConditions() {
    if (this.preview) return;

    if (!this.map.baseAlive) {
      this.status = "gameover";
      this.statusTimer = 999;
      this.onEvent({ type: "gameover", reason: "base" });
      return;
    }

    const anyPlayerAlive = this.players.some(
      (p) => p.alive || p.lives > 0
    );
    if (!anyPlayerAlive) {
      this.status = "gameover";
      this.statusTimer = 999;
      this.onEvent({ type: "gameover", reason: "lives" });
      return;
    }

    const enemiesLeft =
      this.enemyQueue.length + this.enemies.filter((e) => e.alive).length;
    this.enemiesRemaining = enemiesLeft;

    if (enemiesLeft === 0) {
      this.status = "stageclear";
      this.statusTimer = 2.5;
      this.score += 1000;
      this.onEvent({ type: "stageclear", stage: this.stageIndex + 1 });
    }
  }

  // ── Serialization for multiplayer ───────────────────────────────────
  getSnapshot() {
    return {
      stageIndex: this.stageIndex,
      meta: this.meta,
      status: this.status,
      statusTimer: this.statusTimer,
      score: this.score,
      time: this.time,
      clockTimer: this.clockTimer,
      enemiesRemaining: this.enemiesRemaining,
      enemiesQueued: this.enemyQueue.length,
      shake: this.shake,
      bonusFlash: this.bonusFlash,
      map: {
        grid: this.map.grid,
        baseAlive: this.map.baseAlive,
        shovelTimer: this.map.shovelTimer,
        brickHp: Array.from(this.map.brickHp.entries()),
      },
      players: this.players.map((p) => ({
        id: p.id,
        slot: p.slot,
        x: p.x,
        y: p.y,
        w: p.w,
        h: p.h,
        dir: p.dir,
        moving: p.moving,
        alive: p.alive,
        level: p.level,
        bulletsMax: p.bulletsMax,
        lives: p.lives,
        invuln: p.invuln,
        shield: p.shield,
        respawnTimer: p.respawnTimer,
        name: p.name,
      })),
      enemies: this.enemies
        .filter((e) => e.alive)
        .map((e) => ({
          id: e.id,
          kind: e.kind,
          x: e.x,
          y: e.y,
          dir: e.dir,
          moving: e.moving,
          alive: e.alive,
          hp: e.hp,
          maxHp: e.maxHp,
          isBonus: e.isBonus,
          frozen: e.frozen,
        })),
      bullets: this.bullets.map((b) => ({
        id: b.id,
        x: b.x,
        y: b.y,
        dir: b.dir,
        team: b.team,
        r: b.r,
        level: b.level || 0,
        canBreakSteel: !!b.canBreakSteel,
      })),
      powerups: this.powerups.map((p) => ({
        id: p.id,
        kind: p.kind,
        x: p.x,
        y: p.y,
        life: p.life,
        blink: p.blink,
      })),
      particles: this.particles.slice(0, 80).map((p) => ({
        x: p.x,
        y: p.y,
        life: p.life,
        max: p.max,
        size: p.size,
        color: p.color,
      })),
      effects: this.effects.map((e) => ({
        type: e.type,
        x: e.x,
        y: e.y,
        life: e.life,
      })),
    };
  }

  /** Client-side: apply host snapshot for rendering */
  applySnapshot(snap) {
    if (!snap) return;
    this.stageIndex = snap.stageIndex;
    this.meta = snap.meta;
    this.status = snap.status;
    this.statusTimer = snap.statusTimer;
    this.score = snap.score;
    this.time = snap.time;
    this.clockTimer = snap.clockTimer;
    this.enemiesRemaining = snap.enemiesRemaining;
    this.shake = snap.shake;
    this.bonusFlash = snap.bonusFlash;
    if (snap.map) {
      this.map.grid = snap.map.grid;
      this.map.baseAlive = snap.map.baseAlive;
      this.map.shovelTimer = snap.map.shovelTimer;
      if (snap.map.brickHp) {
        this.map.brickHp = new Map(snap.map.brickHp);
      }
    }
    this.players = (snap.players || []).map((p) => {
      const tank = {
        ...createPlayerTank(p.slot, p.x, p.y),
        ...p,
        color: createPlayerTank(p.slot, 0, 0).color,
      };
      applyPlayerScale(tank);
      if (p.w) tank.w = p.w;
      if (p.h) tank.h = p.h;
      return tank;
    });
    this.enemies = (snap.enemies || []).map((e) => ({
      ...createEnemyTank(e.kind, e.x, e.y, e.isBonus),
      ...e,
      color: createEnemyTank(e.kind, 0, 0).color,
      w: TILE * 2,
      h: TILE * 2,
    }));
    this.bullets = (snap.bullets || []).map((b) => ({ ...b, alive: true }));
    this.powerups = (snap.powerups || []).map((p) => ({ ...p, alive: true, w: TILE * 1.5, h: TILE * 1.5 }));
    this.particles = snap.particles || [];
    this.effects = snap.effects || [];
  }
}
