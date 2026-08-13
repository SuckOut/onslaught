import {
  TILE,
  DIR,
  DIR_VEC,
  ENEMY_KIND,
  TANK_SPEED,
  BULLET_SPEED,
  PLAYER_COLORS,
  ENEMY_COLORS,
  SPAWN_INVULN,
  PLAYER_SCALE,
} from "./constants.js";

let _id = 1;
export function nextId() {
  return _id++;
}
export function resetIds() {
  _id = 1;
}

export function createPlayerTank(slot, x, y) {
  const c = PLAYER_COLORS[slot % PLAYER_COLORS.length];
  return {
    id: nextId(),
    type: "player",
    slot,
    x,
    y,
    w: TILE * 2,
    h: TILE * 2,
    dir: DIR.UP,
    moving: false,
    speed: TANK_SPEED.player,
    alive: true,
    sliding: false,
    slideVX: 0,
    slideVY: 0,
    level: 0, // star upgrades 0-3
    bulletsMax: 1,
    bulletPower: 0,
    fireCooldown: 0,
    invuln: SPAWN_INVULN,
    shield: 0,
    lives: 3,
    respawnTimer: 0,
    color: c,
    name: c.name,
    frozen: false,
  };
}

export function createEnemyTank(kind, x, y, isBonus = false) {
  const colors = ENEMY_COLORS[kind] || ENEMY_COLORS[0];
  const hp = kind === ENEMY_KIND.ARMOR ? 4 : 1;
  return {
    id: nextId(),
    type: "enemy",
    kind,
    x,
    y,
    w: TILE * 2,
    h: TILE * 2,
    dir: DIR.DOWN,
    moving: true,
    speed: TANK_SPEED.enemy[kind] ?? TANK_SPEED.enemy[0],
    alive: true,
    sliding: false,
    slideVX: 0,
    slideVY: 0,
    level: kind === ENEMY_KIND.POWER ? 1 : 0,
    bulletsMax: 1,
    bulletPower: kind === ENEMY_KIND.POWER ? 1 : 0,
    fireCooldown: 0.35 + Math.random() * 0.5,
    invuln: 0.4,
    shield: 0,
    hp,
    maxHp: hp,
    isBonus,
    aiTimer: 0.3 + Math.random() * 0.6,
    aiDir: DIR.DOWN,
    color: colors,
    frozen: false,
  };
}

export function createBullet(owner, x, y, dir, offset = 0) {
  const isPlayer = owner.type === "player";
  const lvl = Math.min(3, owner.level || 0);
  const speed = isPlayer
    ? BULLET_SPEED.player[lvl]
    : BULLET_SPEED.enemy;
  const v = DIR_VEC[dir];
  // Lateral offset for dual-shot (perpendicular to aim)
  const px = -v.y * offset;
  const py = v.x * offset;
  // Only 3★ full upgrade can break steel. Enemies never break steel.
  const canBreakSteel = isPlayer && lvl >= 3;
  const power = canBreakSteel ? 3 : isPlayer ? Math.min(lvl, 2) : 0;
  // Bigger, brighter shells as you rank up
  const r = isPlayer ? 4 + lvl * 1.6 : 4;
  return {
    id: nextId(),
    ownerId: owner.id,
    ownerType: owner.type,
    team: isPlayer ? "player" : "enemy",
    x: x + px,
    y: y + py,
    dir,
    vx: v.x * speed,
    vy: v.y * speed,
    r,
    power,
    canBreakSteel,
    level: lvl,
    alive: true,
  };
}

export function createPowerup(kind, x, y) {
  return {
    id: nextId(),
    kind,
    x,
    y,
    w: TILE * 1.5,
    h: TILE * 1.5,
    life: 15,
    blink: 0,
    alive: true,
  };
}

export function createParticle(x, y, color, opts = {}) {
  const a = Math.random() * Math.PI * 2;
  const s = opts.speed ?? 40 + Math.random() * 120;
  return {
    x,
    y,
    vx: Math.cos(a) * s,
    vy: Math.sin(a) * s,
    life: opts.life ?? 0.3 + Math.random() * 0.5,
    max: opts.life ?? 0.7,
    size: opts.size ?? 2 + Math.random() * 4,
    color,
  };
}

/**
 * Star upgrades (each step is obvious):
 * 1★ Faster bullets + slightly bigger tank
 * 2★ Dual shot (two bullets at once)
 * 3★ Steel-breaking shells + max size / stronger look
 */
export function applyStarUpgrade(tank) {
  const prev = tank.level || 0;
  tank.level = Math.min(3, prev + 1);
  tank.bulletPower = tank.level;
  // 2★+: two shots in the air / dual fire
  tank.bulletsMax = tank.level >= 2 ? 2 : 1;
  applyPlayerScale(tank);
}

/** Resize player tank around its center for star size upgrades */
export function applyPlayerScale(tank) {
  if (tank.type !== "player") return;
  const lvl = Math.min(3, tank.level || 0);
  const scale = PLAYER_SCALE[lvl] ?? 1;
  const base = TILE * 2;
  const nw = base * scale;
  const nh = base * scale;
  const cx = tank.x + tank.w / 2;
  const cy = tank.y + tank.h / 2;
  tank.w = nw;
  tank.h = nh;
  tank.x = cx - nw / 2;
  tank.y = cy - nh / 2;
  tank.scale = scale;
}

export function muzzlePoint(tank) {
  const cx = tank.x + tank.w / 2;
  const cy = tank.y + tank.h / 2;
  const v = DIR_VEC[tank.dir];
  return {
    x: cx + v.x * (tank.w * 0.45),
    y: cy + v.y * (tank.h * 0.45),
  };
}
