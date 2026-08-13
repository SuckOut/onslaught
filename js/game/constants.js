/** Battle City–faithful constants with modern high-res presentation */

export const TILE = 32; // half-tile; tank is 2×2 tiles
export const MAP_W = 26;
export const MAP_H = 26;
export const FIELD_W = MAP_W * TILE; // 832
export const FIELD_H = MAP_H * TILE; // 832

export const DIR = {
  UP: 0,
  RIGHT: 1,
  DOWN: 2,
  LEFT: 3,
};

export const DIR_VEC = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

export const TILE_TYPE = {
  EMPTY: 0,
  BRICK: 1,
  STEEL: 2,
  WATER: 3,
  TREES: 4,
  ICE: 5,
  BASE: 6,
  BASE_DEAD: 7,
};

/**
 * Brick durability: 4 hits chip away four quarters (classic Battle City feel).
 * 3★ firepower removes 2 quarters per hit.
 */
export const BRICK_HP = 4;

/** Bullet power needed to destroy steel (player must have 3★ full upgrade) */
export const STEEL_BREAK_POWER = 3;

export const ENEMIES_PER_STAGE = 24;
export const MAX_ENEMIES_ON_FIELD = 5;

/**
 * Per-stage difficulty (index 0 = first stage).
 * Slightly busier waves; early stages still introduce mechanics gently.
 */
export function stageConfig(stageIndex) {
  const s = Math.max(0, stageIndex | 0);
  if (s === 0) {
    return {
      enemies: 12,
      maxOnField: 3,
      spawnMin: 2.6,
      spawnMax: 3.8,
      basicOnly: true,
      enemySpeedMult: 0.75,
      enemyFireMult: 1.4,
      baseHuntChance: 0.15,
      fireChance: 0.025,
      bonusEvery: 4,
    };
  }
  if (s === 1) {
    return {
      enemies: 16,
      maxOnField: 4,
      spawnMin: 2.2,
      spawnMax: 3.4,
      basicOnly: true,
      enemySpeedMult: 0.88,
      enemyFireMult: 1.2,
      baseHuntChance: 0.22,
      fireChance: 0.03,
      bonusEvery: 4,
    };
  }
  if (s === 2) {
    return {
      enemies: 20,
      maxOnField: 4,
      spawnMin: 2.0,
      spawnMax: 3.0,
      basicOnly: false,
      enemySpeedMult: 0.95,
      enemyFireMult: 1.1,
      baseHuntChance: 0.32,
      fireChance: 0.035,
      bonusEvery: 4,
      allowFast: true,
    };
  }
  // Stage 4+
  return {
    enemies: ENEMIES_PER_STAGE + Math.min(6, s),
    maxOnField: MAX_ENEMIES_ON_FIELD,
    spawnMin: 1.8,
    spawnMax: 2.8,
    basicOnly: false,
    enemySpeedMult: 1,
    enemyFireMult: 1,
    baseHuntChance: 0.4,
    fireChance: 0.04,
    bonusEvery: 4,
    allowFast: true,
    allowPower: s >= 3,
    allowArmor: s >= 4,
  };
}
export const PLAYER_LIVES = 3;
export const RESPAWN_TIME = 1.5;
export const SPAWN_INVULN = 3.0;
export const POWERUP_DURATION = {
  helmet: 10,
  clock: 10,
  shovel: 20,
};
export const POWERUP_LIFETIME = 15;
/** Player bullet speed by star level 0–3 (1★ is a clear jump) */
export const BULLET_SPEED = {
  player: [300, 460, 500, 560],
  /** Clearly slower enemy shots for reaction time */
  enemy: 110,
};

/** Visual / collision scale of player tank by star level (1.0 = base) */
export const PLAYER_SCALE = [1.0, 1.12, 1.16, 1.22];

/** Player fire cooldown by star level (seconds) */
export const PLAYER_FIRE_COOLDOWN = [0.1, 0.085, 0.075, 0.065];
export const TANK_SPEED = {
  player: 145,
  enemy: [78, 120, 90, 100], // basic, fast, power, armor
};

/** Enemy kinds (Battle City) */
export const ENEMY_KIND = {
  BASIC: 0, // brown
  FAST: 1, // light / gray-fast
  POWER: 2, // green power
  ARMOR: 3, // heavy, 4 hits, flashes when bonus
};

export const PLAYER_COLORS = [
  { body: "#3dcf6a", dark: "#1a7a38", light: "#8dffb0", name: "Alpha" },
  { body: "#4aa3ff", dark: "#1a4a8a", light: "#a8d4ff", name: "Bravo" },
  { body: "#ffc14a", dark: "#8a6510", light: "#ffe3a0", name: "Charlie" },
  { body: "#e85cff", dark: "#6b1a7a", light: "#f5b0ff", name: "Delta" },
];

export const ENEMY_COLORS = [
  { body: "#c4a574", dark: "#6b5535", light: "#e8d4b0" }, // basic
  { body: "#b8c4d4", dark: "#4a5566", light: "#e8eef5" }, // fast
  { body: "#5cb86a", dark: "#2a6035", light: "#a8e8b4" }, // power
  { body: "#6a7a8a", dark: "#2a3440", light: "#a0b0c0" }, // armor
];

export const POWERUP_TYPES = ["star", "helmet", "clock", "shovel", "grenade", "life"];

/** Player spawn slots near base (tile coords, top-left of 2×2 tank) — outside the brick fort */
export const PLAYER_SPAWNS = [
  { tx: 2, ty: 16 },
  { tx: 22, ty: 16 },
  { tx: 1, ty: 14 },
  { tx: 23, ty: 14 },
];

/** Enemy spawn points (top row) */
export const ENEMY_SPAWNS = [
  { tx: 0, ty: 0 },
  { tx: 12, ty: 0 },
  { tx: 24, ty: 0 },
];

export const BASE_POS = { tx: 12, ty: 24 }; // 2×2 base footprint at bottom center
