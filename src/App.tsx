import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ARROW_RAIN_CD_BASE,
  ARROW_RAIN_DUR0,
  ARROW_RAIN_DUR_PER_LV,
  ARROW_RAIN_MIN_S,
  ARROW_RAIN_RAD0,
  ARROW_RAIN_RAD_PER_LV,
  ARROW_RAIN_TICK_MUL,
  BASE_ATTACK_MAX,
  BOUNCE_DECAY,
  BOUNCE_MAX,
  CLASSES,
  DEMON_ARROW_BONUS_CAP_MUL,
  DEMON_ARROW_CHASE_MAX,
  DEMON_ARROW_DMG_MUL,
  DEMON_ARROW_PCT,
  DEMON_ARROW_PCT_PER_LV,
  DEMON_ARROW_SHOTS,
  EXTRA_HIT_CAP,
  SWORD_ARRAY_BOUNCE_MAX,
  SWORD_ARRAY_DMG_MUL,
  SWORD_ARRAY_SPLIT_COUNT,
  DRAGON_SPEED_MUL,
  ULT_COLUMN_MUL,
  layerMul,
  applyTalent,
  baseAttackCost,
  baseAttackMultiplier,
  chapterInfo,
  drawTalents,
  freshBuild,
  killsForLevel,
  PETS,
  PET_IDS,
  PET_MAX_LV,
  petCoinReward,
  petCoinsForClearedChapters,
  petInvestmentTotal,
  petHpMul,
  petLevelRefund,
  petPower,
  petStage,
  petUpgradeCost,
  segmentHp,
  type BattleBuild,
  type ClassId,
  type ClassInfo,
  type PetId,
  type TalentCard,
  type TalentRarity,
} from "./game";
// Art/audio live in src/assets/*.ts as base64 data URLs, one file per
// asset, loaded with dynamic import() below so the bundler splits each
// into its own chunk (every repo file stays under 800KB for GitHub push).
// The 1.9MB battle BGM is split across battle-bgm-1..4.ts base64
// fragments and reassembled into one data URL when all chunks arrive.

// ------------------------------------------------------------------- save
interface SaveData {
  /** Talent stars: only buy 基礎天賦. Pets never spend these. */
  stars: number;
  /** 肉球幣： pet-only currency, earned separately from talent stars. */
  petCoins: number;
  /** One-time currency-split migration notice (dismissed -> null). */
  petMigration?: { refundStars: number; grantedCoins: number } | null;
  baseAttackLv: number;
  clearedChapter: number;
  selectedClass: ClassId;
  muted: boolean;
  /** Pet levels by id (0 = locked); 天竺鼠LULU is free and always >= 1. */
  pets: Record<PetId, number>;
  equippedPet: PetId | null;
  updatedAt: number;
}
const EMPTY_PETS: Record<PetId, number> = {
  guineaPig: 1, fireDragon: 0, thunderBird: 0, flowerFairy: 0,
  gargoyle: 0, robot: 0, owl: 0, rockGiant: 0,
};
function normalizePets(raw: unknown): Record<PetId, number> {
  const out = { ...EMPTY_PETS };
  if (raw && typeof raw === "object") {
    for (const id of PET_IDS) {
      const v = (raw as Record<string, unknown>)[id];
      if (typeof v === "number" && Number.isFinite(v)) {
        out[id] = Math.min(PET_MAX_LV, Math.max(0, Math.floor(v)));
      }
    }
  }
  // Free starter pet: old saves (no guineaPig key, or 0) get LULU Lv.1.
  out.guineaPig = Math.max(1, out.guineaPig);
  return out;
}
function normalizeEquipped(raw: unknown, pets: Record<PetId, number>): PetId | null {
  return typeof raw === "string" && PET_IDS.includes(raw as PetId)
    && pets[raw as PetId] > 0
    ? (raw as PetId)
    : null;
}
const SAVE_KEY = "zu-ma-zhi-ye-ban-save-v1";
const DEFAULT_SAVE: SaveData = {
  stars: 0,
  petCoins: 0,
  baseAttackLv: 0,
  clearedChapter: 0,
  selectedClass: "archer",
  muted: false,
  pets: { ...EMPTY_PETS },
  equippedPet: "guineaPig", // free starter pet takes the field by default
  updatedAt: 0,
};
/** Normalise any stored save. Pre-split saves have no petCoins: they
 *  paid for pet unlocks/upgrades in talent stars, so refund that whole
 *  amount back to talent stars and back-pay 肉球幣 for every chapter
 *  already cleared. Pets keep their unlock and level either way. */
function normalizeSave(parsed: Partial<SaveData>): SaveData {
  const pets = normalizePets(parsed.pets);
  const clearedChapter = Math.max(0, Math.floor(parsed.clearedChapter ?? 0));
  let stars = Math.max(0, Math.floor(parsed.stars ?? 0));
  let petCoins = 0;
  let petMigration = parsed.petMigration ?? null;
  if (typeof parsed.petCoins === "number" && Number.isFinite(parsed.petCoins)) {
    petCoins = Math.max(0, Math.floor(parsed.petCoins));
  } else {
    const refundStars = petInvestmentTotal(pets);
    const grantedCoins = petCoinsForClearedChapters(clearedChapter);
    stars += refundStars;
    petCoins = grantedCoins;
    petMigration = refundStars > 0 || grantedCoins > 0
      ? { refundStars, grantedCoins }
      : null;
  }
  return {
    stars,
    petCoins,
    petMigration,
    baseAttackLv: Math.min(BASE_ATTACK_MAX, Math.max(0, Math.floor(parsed.baseAttackLv ?? 0))),
    clearedChapter,
    selectedClass:
      parsed.selectedClass === "gunner" || parsed.selectedClass === "swordsman"
        || parsed.selectedClass === "mage"
        ? parsed.selectedClass
        : "archer",
    muted: parsed.muted === true,
    pets,
    equippedPet: normalizeEquipped(parsed.equippedPet, pets),
    updatedAt: Math.max(0, Math.floor(parsed.updatedAt ?? 0)),
  };
}
function loadLocalSave(): SaveData {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return DEFAULT_SAVE;
    return normalizeSave(JSON.parse(raw) as Partial<SaveData>);
  } catch {
    return DEFAULT_SAVE;
  }
}

// ---------------------------------------------------------------- sprites
const SHEETS: Record<ClassId, { cellW: number; cellH: number; frames: number; originX: number }> = {
  archer: { cellW: 216, cellH: 248, frames: 21, originX: 0.5 },
  gunner: { cellW: 225, cellH: 219, frames: 18, originX: 69 / 225 },
  swordsman: { cellW: 252, cellH: 240, frames: 18, originX: 0.42 },
  // Mage: 18 side-view frames cut from the user's sheet (6x3 grid,
  // component-isolated so staff/effects never bleed into neighbours).
  mage: { cellW: 264, cellH: 242, frames: 18, originX: 0.44 },
};
/** Front-facing portraits for the class-select screen, cut from the
 *  user's four-class sheet (text + ground shadow removed, equal height).
 *  Filled in as their chunks arrive; notify React so the home screen
 *  (class portraits + pet avatars) re-renders with the art. */
const PORTRAITS: Partial<Record<ClassId, string>> = {};
let portraitVersion = 0;
const portraitListeners = new Set<() => void>();
function subscribePortraits(listener: () => void): () => void {
  portraitListeners.add(listener);
  return () => {
    portraitListeners.delete(listener);
  };
}
function notifyArtArrived() {
  portraitVersion += 1;
  portraitListeners.forEach((listener) => listener());
}
let gunnerShotUrl = "";
let gatlingLoopUrl = "";
let battleBgmUrl = "";
let swordsmanSlashUrl = "";
let petsUrl = "";
let petsUltUrl = "";
let fireDragonUltUrl = "";
let rockGiantUrl = "";
let guineaPigUrl = "";
// Images start empty and fill in as their chunks arrive; every draw site
// already guards on complete/naturalWidth, so a late chunk just pops in.
function loadAsset(chunk: Promise<{ default: string }>, apply: (url: string) => void) {
  void chunk.then((m) => apply(m.default)).catch(() => undefined);
}
function loadSheet(id: ClassId, chunk: Promise<{ default: string }>) {
  loadAsset(chunk, (url) => {
    sheetImgs[id].src = url;
  });
}
function loadPortrait(id: ClassId, chunk: Promise<{ default: string }>) {
  loadAsset(chunk, (url) => {
    PORTRAITS[id] = url;
    notifyArtArrived();
  });
}
const sheetImgs: Record<ClassId, HTMLImageElement> = {
  archer: new Image(),
  gunner: new Image(),
  swordsman: new Image(),
  mage: new Image(),
};
// Literal specifiers only: the bundler needs them static to split chunks.
loadSheet("archer", import("./assets/archer"));
loadSheet("gunner", import("./assets/gunner"));
loadSheet("swordsman", import("./assets/swordsman"));
loadSheet("mage", import("./assets/mage"));
loadPortrait("archer", import("./assets/portrait-archer"));
loadPortrait("gunner", import("./assets/portrait-gunner"));
loadPortrait("swordsman", import("./assets/portrait-swordsman"));
loadPortrait("mage", import("./assets/portrait-mage"));
loadAsset(import("./assets/gunner-shot"), (url) => {
  gunnerShotUrl = url;
});
loadAsset(import("./assets/gatling-loop"), (url) => {
  gatlingLoopUrl = url;
});
loadAsset(import("./assets/swordsman-slash"), (url) => {
  swordsmanSlashUrl = url;
});
// Battle BGM (1.9MB MP3): four base64 fragment chunks, joined in order
// into a single data URL. Until they arrive syncBgmAudio just waits.
void Promise.all([
  import("./assets/battle-bgm-1"),
  import("./assets/battle-bgm-2"),
  import("./assets/battle-bgm-3"),
  import("./assets/battle-bgm-4"),
])
  .then((parts) => {
    battleBgmUrl = "data:audio/mpeg;base64," + parts.map((p) => p.default).join("");
  })
  .catch(() => undefined);
const arrowImg = new Image();
loadAsset(import("./assets/arrow"), (url) => {
  arrowImg.src = url;
});
// 獵魔箭： the user's 12-frame sheet (4x3), cut into 216x384 cells in
// one row, white keyed to alpha. Frames 1-4 arrows appear one by one
// over the summoning circle, 5-6 they dive into vortex portals
// （異空間）, 7-9 they reappear beside the locked target and strike
// together, 10 explosion, 11-12 smoke/embers. demon-arrow.png is the
// single arrow cropped from frame 1, flown as the converging shots.
const demonArrowFramesImg = new Image();
loadAsset(import("./assets/demon-arrow-frames"), (url) => {
  demonArrowFramesImg.src = url;
});
const demonArrowImg = new Image();
loadAsset(import("./assets/demon-arrow"), (url) => {
  demonArrowImg.src = url;
});
const DEMON_CELL_W = 216;
const DEMON_CELL_H = 384;
const DEMON_SUMMON_T = 0.85; // frames 1-4: arrows appear in sequence
const DEMON_PORTAL_T = 0.5; // frames 5-6: into the vortex
const DEMON_STRIKE_T = 1.0; // frames 7-12 at the target
const dragonImg = new Image();
loadAsset(import("./assets/dragons"), (url) => {
  dragonImg.src = url;
});
// 箭雨 / 萬劍訣 entities cut as single weapons from the user's sheet
// (one qi arrow, one sword, plus each skill's ground array circle),
// white background keyed to alpha. The zone spawns many individual
// falling weapons at random spots — never one big picture wobbling.
// Atlas 148x120, two 60px rows (arrow row 0, sword row 1): weapon cell
// x 0..32 bottom-anchored, array-circle cell x 32..148.
const skillRainImg = new Image();
loadAsset(import("./assets/skill-rain"), (url) => {
  skillRainImg.src = url;
});
// Archer 暴風箭 / swordsman 天劍 ultimates cut frame-by-frame from the
// user's 8-frame sheet (Frame 01 charge -> Frame 08 dissipate), text,
// dotted borders and white background removed. Atlas 1584x264: row 0 =
// archer, row 1 = swordsman, eight 198x132 cells in sheet order. Played
// in order while travelling vertically upward from the hero; damage
// lands when the pierce frame (Frame 06) appears, not at cast time.
const ultFramesImg = new Image();
loadAsset(import("./assets/ult-frames"), (url) => {
  ultFramesImg.src = url;
});
const ULT_CELL_W = 198;
const ULT_CELL_H = 132;
const ULT_FRAME_T = 0.09; // seconds per frame, 8 frames = 0.72s
const ULT_PIERCE_FRAME = 5; // Frame 06 貫穿天際 / 劍光貫穿: damage lands
// Gunner skill sheets cut frame-by-frame from the user's art, white
// background keyed to alpha (border flood-fill, so white-hot cores stay
// opaque), each frame component-isolated so neighbours never bleed in:
// - grenade-frames.png: 13 frames 156x172, hand pulls pin -> throw ->
//   arc (4) -> landed -> flash -> explosion -> mushroom -> smoke -> wisp.
//   Blast damage lands on the flash frame, not at cast/landing.
// - gatling-frames.png: the user's 8-frame sheet (4x2), cut into
//   216x558 cells in sheet order, border flood-fill white keying +
//   near-white alpha ramp, enclosed hose/leg background gaps keyed,
//   palette-quantised. Frame 1 idle/smoke, frame 2 spin-up, frames
//   3-8 firing with muzzle flash (looped while it shoots). The
//   bullets themselves are programmatic tracers spawned at the
//   muzzle — the sheet only carries the turret and its flash.
// - robot-frames.png: 12 frames 148x118, idle -> charge -> machine-gun
//   fire (Frames 03-07, looped in sync with the shots) -> cooldown
//   smoke -> idle.
const grenadeFramesImg = new Image();
loadAsset(import("./assets/grenade-frames"), (url) => {
  grenadeFramesImg.src = url;
});
const gatlingFramesImg = new Image();
loadAsset(import("./assets/gatling-frames"), (url) => {
  gatlingFramesImg.src = url;
});
const robotFramesImg = new Image();
loadAsset(import("./assets/robot-frames"), (url) => {
  robotFramesImg.src = url;
});
const GRENADE_CELL_W = 156;
const GRENADE_CELL_H = 172;
const GRENADE_HAND_T = 0.26; // pull pin + throw before it leaves the hand
const GRENADE_HIT_T = 0.82; // flash frame: blast damage lands here
const GRENADE_END_T = 1.5;
const GATLING_CELL_W = 216;
const GATLING_CELL_H = 558;
const GATLING_SPINUP_T = 0.35; // frames 1-2 before the first bullet
const GATLING_FRAME_T = 0.07; // firing frames 3-8 loop, synced to shots
const GATLING_SHOT_T = 0.08; // one bullet every 0.08s while firing
const GATLING_BASE_Y = 614; // turret feet, in the bottom lane
const GATLING_DISP_H = 152;
const GATLING_MUZZLE_Y = GATLING_BASE_Y - GATLING_DISP_H + 39; // barrel tip
const ROBOT_CELL_W = 148;
const ROBOT_CELL_H = 118;
// Flying robots (gunner ult): TWO drones, each volley fires THREE
// shots at the same cadence — a basic shell from the left barrel, a
// basic shell from the right barrel and a laser down the middle —
// so one volley is 6 projectiles (4 shells + 2 lasers). The laser
// deals 3x a shell and pierces without limit (steel included).
const ROBOT_VOLLEY_T = 0.16; // seconds between volleys (unchanged)
const ROBOT_SHELL_DMG_MUL = 0.42; // per shell, x basic damage
const ROBOT_LASER_DMG_MUL = 3; // laser damage, x one shell
const ROBOT_BARREL_OFFSET = 16; // left/right shell barrels, px off centre

// Pet atlas cut from the user's 6x6 sheet (columns in PET_IDS order:
// 小火龍/雷鳥/花精靈/石像鬼/小機器人/貓頭鷹), white background keyed to
// alpha (enclosed near-white also keyed, so wing/lightning/glow cores
// read as translucent light on the dark field). Rows: 0 = front view
// for menus, 1 = back-view battle idle, 2 = side wind-up, 3/4 = attack
// frames, 5 = settle. Every frame shares the 208x126 cell and a
// bottom-aligned baseline, so menu and battle sizes stay consistent
// and the body does not jump between frames.
const petsImg = new Image();
loadAsset(import("./assets/pets"), (url) => {
  petsUrl = url;
  petsImg.src = url;
  notifyArtArrived();
});
const PET_CELL_W = 208;
const PET_CELL_H = 126;
const PET_COL: Record<PetId, number> = {
  guineaPig: -1, // separate atlas below
  fireDragon: 0, thunderBird: 1, flowerFairy: 2,
  gargoyle: 3, robot: 4, owl: 5,
  rockGiant: -1, // separate atlas below
};
// 五寵究極體／超究極體 atlas cut from the user's sheet
// (8286_3_4roz.png: columns 雷鳥/花精靈/石像鬼/小機器人/貓頭鷹；
// top 3 rows = Lv.18 究極體 front/back/side, bottom 3 rows = Lv.30
// 超究極體 front/back/side; normal form keeps pets.png above).
// 224x126 cells, white background flood-keyed with a pale-glow alpha
// ramp so auras read as translucent light on the dark field, frames
// bottom-aligned like pets.png. Menu shows the front row, battle
// idles on the back row and casts with the single side frame.
const petsUltImg = new Image();
loadAsset(import("./assets/pets-ult"), (url) => {
  petsUltUrl = url;
  petsUltImg.src = url;
  notifyArtArrived();
});
const PET_ULT_CELL_W = 224;
const PET_ULT_CELL_H = 126;
const PET_ULT_COL: Partial<Record<PetId, number>> = {
  thunderBird: 0, flowerFairy: 1, gargoyle: 2, robot: 3, owl: 4,
};
// 岩石巨人 from the user's 6-frame vertical sheet （正面選單 / 背面待機 /
// 舉石 / 投石 / 投石衝擊 / 收招）, cut into one row of 314x188 cells with
// the body centre anchored at x=104 so the throw frames' flying rock
// has room to the right and the body never jumps between frames.
const rockGiantImg = new Image();
loadAsset(import("./assets/rock-giant"), (url) => {
  rockGiantUrl = url;
  rockGiantImg.src = url;
  notifyArtArrived();
});
const ROCK_CELL_W = 314;
const ROCK_CELL_H = 188;
const ROCK_ANCHOR_X = 104;
// 天竺鼠LULU from the user's sheet （正面 / 開心揮手 / 吃瓜子 x4 /
// 向右跑 x4 / 向左跑 x4), cut into a 4x4 atlas of 248x184 cells in that
// order (frame index = row * 4 + col), white background flood-keyed so
// the white fur stays opaque, frames bottom-aligned. She is the one
// exception to the fixed station: aura-only, she runs left/right along
// the bottom strip between the skill buttons and stops to eat seeds.
const guineaPigImg = new Image();
loadAsset(import("./assets/guinea-pig"), (url) => {
  guineaPigUrl = url;
  guineaPigImg.src = url;
  notifyArtArrived();
});
const GUINEA_CELL_W = 248;
const GUINEA_CELL_H = 184;
const GUINEA_Y = 604; // centre of the bottom run lane (below hero feet)
const GUINEA_MIN_X = 132; // between the bottom-left / bottom-right
const GUINEA_MAX_X = 288; // skill buttons, so she never hides behind one
// Pets never follow the hero: fixed station at the bottom-right (LULU
// excepted — she runs the bottom lane), inside
// the last S-bend between the y=416 and y=504 road rows. The skill
// buttons sit 80px up from the bottom edge (raised clear of the hero
// drag lane at the user's request), so the ult button's top edge may
// overlap the pet station's lower fringe. Hero movement never changes the pet's
// size or position — no shrink/shift yield, always fully opaque; the
// hero may overlap it and the pet stays exactly as it was.
const PET_STATION_X = 338;
const PET_STATION_Y = 460;
// 小火龍究極體 (Lv.18+; Lv.30 超究極體 same art, drawn bigger with a
// stronger flame aura): the right column of the user's evolution sheet
// （正面選單 / 背面待機 / 側面蓄力 / 噴火 x2 / 收招）, cut into one column
// of 300x170 cells in the same row order as pets.png so menu and battle
// swap atlases by level with no other code path. White background
// flood-keyed + near-white alpha ramp (wing gaps go transparent
// instead of grey blobs; the fireball core reads as a vortex eye).
const fireDragonUltImg = new Image();
loadAsset(import("./assets/fire-dragon-ult"), (url) => {
  fireDragonUltUrl = url;
  fireDragonUltImg.src = url;
  notifyArtArrived();
});
const FIRE_ULT_CELL_W = 300;
const FIRE_ULT_CELL_H = 170;
// 火焰激光柱： the user's 12-frame pillar sheet (4x3: eruption x3 ->
// full pillar x6 -> collapse/smoke x3), cut into 180x320 cells. The
// top edge is not flood-seeded so the pale pillar core that opens at
// the top of full-height frames is not eaten.
const fireLaserImg = new Image();
loadAsset(import("./assets/fire-laser"), (url) => {
  fireLaserImg.src = url;
});
const LASER_CELL_W = 180;
const LASER_CELL_H = 320;
// 女法師隕石術： the user's 12-frame sheet (4x3: 法陣預警 -> 隕石落下
// x3 -> 撞擊 -> 爆炸閃光 -> 蘑菇雲 x2 -> 煙塵 x2 -> 隕石坑 x2), cut
// into 180x320 cells in sheet order, border flood-fill white keying +
// near-white alpha ramp, palette-quantised. One big meteor, one blast:
// the warning frames play over the densest spot, then the single
// explosion frame deals the whole damage at once (no sustained rain).
const meteorFramesImg = new Image();
loadAsset(import("./assets/meteor-frames"), (url) => {
  meteorFramesImg.src = url;
});
const METEOR_CELL_W = 180;
const METEOR_CELL_H = 320;
const METEOR_HIT_T = 0.6; // impact frame (Frame 05 撞擊): damage lands here
const METEOR_END_T = 2.05; // crater wisp faded out
/** Frame index by meteor age: warning circle, meteor growing as it
 *  falls (1-3), impact (4, damage), flash/mushroom/smoke/crater. */
function meteorFrame(age: number): number {
  if (age < 0.15) return 0;
  if (age < 0.3) return 1;
  if (age < 0.45) return 2;
  if (age < METEOR_HIT_T) return 3;
  if (age < 0.74) return 4;
  if (age < 0.88) return 5;
  if (age < 1.04) return 6;
  if (age < 1.2) return 7;
  if (age < 1.38) return 8;
  if (age < 1.56) return 9;
  if (age < 1.78) return 10;
  return 11;
}
// 女法師大招星辰殞落： the user's 12-frame sheet (4x3: 法陣預警 x3 ->
// 多色星辰轟炸 x6 -> 煙塵隕石坑 x3), cut into 240x240 cells in sheet
// order, border flood-fill white keying + gentle pale-band alpha ramp
// (enclosed white cores stay opaque, palette-quantised). Frames 1-3
// telegraph the zone, frames 4-9 loop while it bombards with multi-hit
// ticks (each tick its own damage floater), frames 10-12 crater out.
// The base zone is 300x300 on the 420x640 field — about 1/3 of the
// screen — centred on the densest spot; CD 36s (ult-CD talent -20%/lv).
const starfallFramesImg = new Image();
loadAsset(import("./assets/starfall-frames"), (url) => {
  starfallFramesImg.src = url;
});
const STARFALL_CELL = 240;
const STARFALL_WARN_T = 0.45; // frames 1-3: magic-circle warning
const STARFALL_FRAME_T = 0.12; // frames 4-9 loop while bombarding
const STARFALL_TICK_T = 0.24; // one damage tick every 2 loop frames
const STARFALL_BASE_TICKS = 8; // +1 tick per ult-width talent level
const STARFALL_TICK_MUL = 2.1; // per tick; 8 ticks = 16.8x attack total
const STARFALL_END_T = 0.45; // frames 10-12: smoke / crater fade
/** Frame index by starfall age: warning 0-2, bombardment loop 3-8
 *  (frames 4-9), crater 9-11. */
function starfallFrame(age: number, ticks: number): number {
  if (age < STARFALL_WARN_T) return Math.min(2, Math.floor(age / 0.15));
  const bombardEnd = STARFALL_WARN_T + ticks * STARFALL_TICK_T;
  if (age < bombardEnd) {
    return 3 + (Math.floor((age - STARFALL_WARN_T) / STARFALL_FRAME_T) % 6);
  }
  return Math.min(11, 9 + Math.floor((age - bombardEnd) / 0.15));
}

// Dragon atlas cut from the user's gridded five-colour dragon sheet
// (jade / ice / flame / thunder / gold), one 176px cell per sprite,
// aspect preserved. Columns: head-left, head-right, head-up, head-down,
// horizontal body, vertical body, tail, corner. Body tiles have their
// ends alpha-feathered in the atlas so overlapping tiles blend into one
// continuous body with no hard seams.
const DRAGON_CELL = 176;
const DRAGON_MAIN = ["#2fae86", "#3f9fd8", "#d84e26", "#7c4dd8", "#d99a26"];
const DRAGON_DARK = ["#1d7a5c", "#2b74a8", "#a83a1c", "#5b34a8", "#a8741a"];
function dragonColorIdx(seg: Segment): number {
  // Each dragon is a single colour (its own head/body/tail); steel/demon
  // segments keep their dragon's colour, tinted + icon instead.
  return seg.color;
}

// ------------------------------------------------------------------- path
/** Talent-card rarity colours — colour only, no tier text on cards.
 *  Dark gold = rarest （大招取得／質變／多重／技能傷害疊層）, blue =
 *  skill acquisition/upgrades + synergies, green = plain stats. */
const RARITY_STYLE: Record<TalentRarity, { card: string; chip: string; title: string }> = {
  gold: {
    card: "border-[#a97e1c] bg-gradient-to-br from-[#4a3608] via-[#2e2307] to-[var(--surface)] shadow-[0_0_18px_rgba(201,150,39,0.45)]",
    chip: "bg-[#6b5210] text-[#ffe9a8]",
    title: "text-amber-200",
  },
  blue: {
    card: "border-blue-500/80 bg-gradient-to-br from-blue-700/35 to-[var(--surface)] shadow-[0_0_12px_rgba(59,130,246,0.35)]",
    chip: "bg-blue-900 text-blue-200",
    title: "text-blue-100",
  },
  green: {
    card: "border-emerald-600/70 bg-gradient-to-br from-emerald-700/25 to-[var(--surface)] shadow-[0_0_8px_rgba(16,185,129,0.25)]",
    chip: "bg-emerald-900 text-emerald-200",
    title: "text-emerald-50",
  },
};

const W = 420;
const H = 640;
const HERO_Y = 566;
// S-path control points. The last stretch runs straight and level into
// the defence gate so the dragon's head never arrives crooked.
const PATH_PTS: Array<[number, number]> = [
  [-40, 64], [360, 64], [372, 76], [372, 140], [360, 152], [60, 152],
  [48, 164], [48, 228], [60, 240], [360, 240], [372, 252], [372, 316],
  [360, 328], [60, 328], [48, 340], [48, 404], [60, 416], [360, 416],
  [372, 428], [372, 492], [360, 504], [138, 504],
];
// Resample with rounded corners (quadratic arcs) into a dense polyline
// so position and heading change smoothly through every turn — the
// dragon body bends instead of kinking at chamfer points.
const PATH_DENSE: Array<[number, number]> = [];
{
  const R = 30;
  const first = PATH_PTS[0] ?? [0, 0];
  PATH_DENSE.push(first);
  for (let i = 1; i < PATH_PTS.length - 1; i += 1) {
    const prev = PATH_PTS[i - 1] ?? first;
    const pt = PATH_PTS[i] ?? prev;
    const next = PATH_PTS[i + 1] ?? pt;
    const dIn = Math.hypot(pt[0] - prev[0], pt[1] - prev[1]);
    const dOut = Math.hypot(next[0] - pt[0], next[1] - pt[1]);
    const r = Math.min(R, dIn / 2, dOut / 2);
    const ax = pt[0] - ((pt[0] - prev[0]) / dIn) * r;
    const ay = pt[1] - ((pt[1] - prev[1]) / dIn) * r;
    const bx = pt[0] + ((next[0] - pt[0]) / dOut) * r;
    const by = pt[1] + ((next[1] - pt[1]) / dOut) * r;
    PATH_DENSE.push([ax, ay]);
    const steps = 10;
    for (let k = 1; k < steps; k += 1) {
      const t = k / steps;
      const u = 1 - t;
      PATH_DENSE.push([
        u * u * ax + 2 * u * t * pt[0] + t * t * bx,
        u * u * ay + 2 * u * t * pt[1] + t * t * by,
      ]);
    }
    PATH_DENSE.push([bx, by]);
  }
  PATH_DENSE.push(PATH_PTS[PATH_PTS.length - 1] ?? first);
}
interface PathSeg { x1: number; y1: number; x2: number; y2: number; len: number; start: number }
const PATH_SEGS: PathSeg[] = [];
let PATH_LEN = 0;
for (let i = 0; i < PATH_DENSE.length - 1; i += 1) {
  const a = PATH_DENSE[i] ?? [0, 0];
  const b = PATH_DENSE[i + 1] ?? a;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 0.01) continue;
  PATH_SEGS.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], len, start: PATH_LEN });
  PATH_LEN += len;
}
function pathPoint(s: number): { x: number; y: number } {
  const clamped = Math.max(0, Math.min(PATH_LEN, s));
  for (const seg of PATH_SEGS) {
    if (clamped <= seg.start + seg.len || seg === PATH_SEGS[PATH_SEGS.length - 1]) {
      const t = seg.len === 0 ? 0 : (clamped - seg.start) / seg.len;
      return { x: seg.x1 + (seg.x2 - seg.x1) * t, y: seg.y1 + (seg.y2 - seg.y1) * t };
    }
  }
  return { x: 138, y: 504 };
}
function pathPos(s: number): { x: number; y: number; angle: number } {
  const p = pathPoint(s);
  // Heading from a short lookahead window: smooth through turns.
  const ahead = pathPoint(s + 9);
  const behind = pathPoint(s - 9);
  return { x: p.x, y: p.y, angle: Math.atan2(ahead.y - behind.y, ahead.x - behind.x) };
}

/** Front-priority zone (2027-01-01, user's circled screenshot): the
 *  fourth horizontal lane (y=328, the lower-half S the dragon head
 *  had just entered) and everything ahead of it toward the defence
 *  line. While any enemy is in this zone, EVERY auto-locking skill
 *  and pet targets this zone first instead of the denser cluster
 *  behind — the leaked head was only being scratched by basic
 *  attack while skills kept blasting the back rows. While enemies
 *  are still in the upper lanes, targeting stays densest-first as
 *  before. Derived from the path geometry (first point of the turn
 *  into the y=328 lane, s ~= 1269 of PATH_LEN ~= 2295) so a path
 *  tweak cannot silently move the line. */
const FRONT_PRIORITY_S = (() => {
  for (const seg of PATH_SEGS) {
    if (seg.x1 > 300 && seg.y1 >= 316) return seg.start;
  }
  return PATH_LEN * 0.55;
})();
/** AoE centres in the front zone may sit at most this far (path
 *  units, ~2 segments) behind the frontmost enemy, so the blast
 *  always covers the head instead of centring on a denser cluster
 *  further back inside the zone and letting the head leak. */
const FRONT_CENTRE_BACK = 66;

// ----------------------------------------------------------------- engine
type SegKind = "normal" | "steel" | "demon" | "swift" | "chest" | "splitter" | "priest" | "elite" | "curse";
interface Segment {
  id: number;
  index: number;
  /** Which dragon this segment belongs to; dragons enter one after
   *  another, each single-coloured with its own head and tail. */
  dragon: number;
  color: number;
  s: number;
  hp: number;
  maxHp: number;
  kind: SegKind;
  bonus: number; // +/- ball value, 0 = none
  alive: boolean;
  slowUntil: number;
  flash: number;
  demonTimer: number;
  /** Priest-granted shield absorbing damage before HP. */
  shield: number;
  markedUntil: number;
  stunUntil: number;
  /** Chest segment must be burst before this time or it turns normal. */
  chestUntil: number;
  /** Curse segment: burst it in time for a global slow, or it hastens all dragons. */
  curseUntil: number;
}
// ------------------------------------------------------- damage meter
/** Where a point of damage came from, for the end-of-run table.
 *  Multi / pierce / bounce / sword-qi splash all count as basic;
 *  sustained zones, chains, robots and the burst window count toward
 *  the skill that dealt them; synergy procs get their own rows. */
type DamageSource =
  | "basic" | "skill2" | "skill3" | "extra" | "ult" | "critBoom" | "killChain" | "pet";
interface DamageStat { damage: number; casts: number; kills: number }
type DamageStats = Record<DamageSource, DamageStat>;
function freshDamageStats(): DamageStats {
  const row = (): DamageStat => ({ damage: 0, casts: 0, kills: 0 });
  return {
    basic: row(), skill2: row(), skill3: row(), extra: row(),
    ult: row(), critBoom: row(), killChain: row(), pet: row(),
  };
}

interface Projectile {
  x: number; y: number; vx: number; vy: number;
  /** Damage-meter attribution (robot bullets count as the ult). */
  source?: DamageSource;
  /** Pet projectile: own hit radius + draw, never sword-qi splash. */
  petShot?: boolean;
  /** Skill projectile （格林機關槍 bullets): damage goes through the
   *  skill multiplier / set bonus and steel takes it in full. */
  skill?: boolean;
  /** 格林機關槍 tracer bullet: own draw + hit radius. */
  gatling?: boolean;
  /** 獵魔箭 homing arrow: steers straight at its locked segment and
   *  collides with that segment only — it flies past (ignores) every
   *  segment in front, steel included. Retargets if the lock dies to
   *  other damage; if the volley itself kills the lock, the round
   *  refreshes into a chase volley instead (see demonVolley). */
  demonArrow?: boolean;
  targetId?: number;
  /** Which 獵魔箭 round this arrow belongs to, so a kill is credited
   *  to the right round for the chase refresh. */
  demonVolley?: number;
  /** 獵魔箭 bonus: fraction of the target's max HP dealt as true
   *  damage on hit (half that fraction splashes to each neighbour's
   *  own max HP). Only this bonus splashes — the arrow body itself
   *  stays single-target. Frozen at cast. */
  demonPct?: number;
  /** Per-arrow cap on that % bonus (DEMON_ARROW_BONUS_CAP_MUL x
   *  attack at cast; neighbours cap at half), so % damage alone
   *  cannot melt a thick demon/elite. Frozen at cast. */
  demonCap?: number;
  /** Index within the simultaneous strike, for staggering floaters. */
  demonIdx?: number;
  hitRadius?: number;
  /** Gunner robot bullets: on impact, segments within this radius of
   *  the target take the same damage (small AoE, single-hit damage
   *  unchanged) — the ult was all tickle spread over 12s. */
  splashRadius?: number;
  /** Flying-robot laser: own draw, infinite pierce — passes through
   *  every segment on its line, steel included (never stopped). */
  laser?: boolean;
  pierce: number; bounce: number; hit: Set<number>; dead: boolean;
  dmgMul: number;
  /** Bounces already taken; the next hit decays by BOUNCE_DECAY. */
  bounced: number;
  /** Shared bounce+pierce extra-hit budget (EXTRA_HIT_CAP): multi,
   *  bounce and pierce together can never multiply without limit. */
  extraLeft: number;
}
interface Grenade {
  x: number; y: number; tx: number; ty: number; radius: number;
  start: number; hitDone: boolean;
}
/** Mage 隕石術： one big meteor telegraphed on the densest spot
 *  (front-zone override in densestPoint); the
 *  whole damage lands in a single blast on the impact frame. */
interface Meteor {
  x: number; y: number; radius: number;
  start: number; hitDone: boolean;
}
interface Floater { x: number; y: number; text: string; color: string; until: number; big: boolean }
interface Particle { x: number; y: number; vx: number; vy: number; until: number; color: string; r: number }
/** One falling arrow/sword inside a 箭雨 / 萬劍訣 zone. */
interface RainDrop {
  groundX: number; groundY: number; y: number; vy: number;
  scale: number; tilt: number; landedAt: number; // 0 = still falling
}
interface Zone {
  kind: ClassId; x: number; y: number; radius: number;
  slow?: boolean;
  /** Sustained skill2 zone (the swordsman's skill3 is a roaming sword array, not a zone). */
  source: DamageSource;
  start: number; until: number; tickAt: number;
  drops: RainDrop[]; dropAt: number;
}
interface Fireball { x: number; y: number; state: "warn" | "fall"; at: number; counted?: boolean }
/** A detached +- orb dropping from its destroyed carrier segment:
 *  catch green for +attack, dodge red to avoid -attack. Shooting the
 *  carrier only makes the orb fall — nothing is gained or lost until
 *  the hero actually touches it (or it hits the ground and is gone). */
interface FallingOrb { x: number; y: number; vy: number; value: number }
/** Gunner 格林機關槍： a turret planted at the densest column
 *  (front-zone column override at cast),
 *  spinning up (frames 1-2) then firing programmatic tracer bullets
 *  straight up a 3-5-segment-wide lane for its whole duration —
 *  every bullet flies, hits and floats its own number. */
interface Gatling {
  x: number;
  start: number;
  fireUntil: number;
  nextShot: number;
  halfWidth: number;
  dmgMul: number;
}
/** Archer/swordsman ultimate in flight: 8-frame sheet animation rising
 *  vertically from the cast position; column damage is applied once,
 *  when the pierce frame (Frame 06) shows. */
interface UltAnim {
  cls: "archer" | "swordsman"; x: number; width: number; dmg: number;
  start: number; hitDone: boolean;
}
/** Mage 星辰殞落： a ~1/3-screen bombardment zone on the densest
 *  spot (front-zone override in densestPoint).
 *  Frames 1-3 warn, frames 4-9 loop while ticks land (each tick hits
 *  every segment in the ellipse and floats its own number), then the
 *  crater frames play out. dmg is per tick, frozen at cast time. */
interface Starfall {
  x: number; y: number; width: number; dmg: number;
  ticks: number; ticksDone: number; start: number;
}
/** Mage 閃電鏈 visual: jagged polyline hero -> chained segments. */
interface ChainFx { pts: Array<{ x: number; y: number }>; until: number; color?: string }
/** Expanding ring visual for pet area attacks. */
interface PetFx { x: number; y: number; r: number; color: string; until: number }

/** One 御劍劍陣 formation. split=false is the mother array flying at
 *  the first enemy; on contact it is replaced by
 *  SWORD_ARRAY_SPLIT_COUNT split=true sub-arrays, each roaming fast
 *  and dissipating after its own SWORD_ARRAY_BOUNCE_MAX-th rebound. */
interface SwordArray {
  id: number;
  x: number; y: number; vx: number; vy: number; angle: number;
  /** Completed wall rebounds (sub-arrays only; a corner contact is
   *  one rebound event, not two). */
  wallHits: number;
  split: boolean;
  /** Cast time, for the mother array's no-enemy safety timeout. */
  bornAt: number;
  /** Set when a sub-array completes its last rebound: it flies a
   *  short grace distance so the rebound is seen, then dissipates
   *  at this time. 0 = not dissipating. */
  dissipateAt: number;
}

interface Engine {
  cls: ClassId;
  chapter: number;
  baseAttackLv: number;
  build: BattleBuild;
  segments: Segment[];
  projectiles: Projectile[];
  floaters: Floater[];
  particles: Particle[];
  zones: Zone[];
  fireballs: Fireball[];
  fallingOrbs: FallingOrb[];
  ultAnim: UltAnim | null;
  starfall: Starfall | null;
  heroX: number;
  heroTargetX: number;
  time: number;
  fireTimer: number;
  fireAnim: number;
  kills: number;
  total: number;
  battleLv: number;
  killsIntoLv: number;
  pendingLevels: number;
  runBonus: number;
  demonPenalty: number;
  stunUntil: number;
  skill2ReadyAt: number;
  ultReadyAt: number;
  extraReadyAt: number;
  gatling: Gatling | null;
  /** 獵魔箭演出 in progress: arrows are summoned one by one at the
   *  hero, dive into the vortex, then reappear beside the locked
   *  target and strike all at once. dmgMul/pct/cap frozen at cast;
   *  x/y anchor the strike frames on the target. chain counts chase
   *  rounds (0 = the cast off cooldown, 1..DEMON_ARROW_CHASE_MAX =
   *  refresh after a kill); killed marks that this round's arrows
   *  killed their lock, which refreshes the skill into another full
   *  round instead of starting the cooldown — unless the chase cap
   *  is already reached, in which case the cooldown starts anyway. */
  demonArrow: {
    phase: "summon" | "portal" | "strike";
    start: number; shots: number; dmgMul: number; pct: number; cap: number;
    targetId: number; x: number; y: number;
    volleyId: number; chain: number; killed: boolean;
  } | null;
  /** Chase round waiting for a target: 0 = none, otherwise the chain
   *  index of the refreshed round to cast as soon as a segment is on
   *  the field (the kill refreshed it, so no cooldown is running). */
  demonChasePending: number;
  demonVolleySeq: number;
  chainFx: ChainFx[];
  grenades: Grenade[];
  meteors: Meteor[];
  robotsUntil: number;
  robotsStart: number;
  robotFireAt: number;
  /** Robot volley counter (lasers fire every volley now; the counter
   *  only throttles the laser sound). Reset per cast. */
  robotShotCount: number;
  speedMul: number;
  demonStage: boolean;
  phaseIdx: number;
  phaseName: string;
  phaseDesc: string;
  phaseKillsStart: number;
  banner: string;
  bannerUntil: number;
  combo: number;
  comboUntil: number;
  bestCombo: number;
  shieldCharges: number;
  rageUntil: number;
  catchBuffUntil: number;
  bonusStars: number;
  skill3ReadyAt: number;
  nextId: number;
  burstUntil: number;
  /** 御劍劍陣 formations in flight: at most one mother array seeking
   *  the first enemy per cast, then its three split sub-arrays
   *  roaming the field. Never orbits the hero. */
  swordArrays: SwordArray[];
  /** Per-(array, sword, segment) next-hit time, key =
   *  (arrayId*16 + swordIndex)*1e6 + seg.id: each sword of each
   *  sub-array that touches a segment damages it separately. */
  swordArrayHitAt: Map<number, number>;
  /** Volley counter for per-class qualitative talents. */
  volleyCount: number;
  /** Curse expiry: all dragons hastened until this time. */
  curseHasteUntil: number;
  refundUsed: number;
  refundResetAt: number;
  over: "win" | "lose" | null;
  /** Equipped pet (one per run, chosen on the pet page) + its timers. */
  pet: { id: PetId; lv: number } | null;
  petTimer: number;
  petAuxTimer: number;
  /** Cast facing: attack art faces right, -1 flips it toward the dragon. */
  petFace: 1 | -1;
  /** Rock giant's thrown boulder in flight; damage lands on impact. */
  petRock: { fromX: number; fromY: number; x: number; y: number; at: number; mul: number; radius: number; slowDur: number } | null;
  petFx: PetFx[];
  /** Basic-move counter toward the Lv.18+ advanced skill: 小火龍
   *  sprays before 火焰激光 (replaces the action after every 4),
   *  貓頭鷹 dives before 月夜增益， 小機器人 refunds before 超頻校準，
   *  岩石巨人 throws before 大地守護. */
  petSkillCount: number;
  /** Timer-based 進階輔助技能 (花精靈繁花祝福 / 石像鬼石化凝視,
   *  Lv.18+): countdown to the next cast. petUltUntil is the active
   *  buff expiry shared by 繁花祝福 (aura factor) and 貓頭鷹月夜增益
   *  (attack/crit window, triggered after every 4 dives). */
  petUltTimer: number;
  petUltUntil: number;
  /** 小火龍火焰激光 pillar: stands 3s at (x, y), ticking once per
   *  second (cast / +1s / +2s) down its column; mul growth-scaled. */
  petLaser: { x: number; y: number; start: number; ticksDone: number; mul: number; halfW: number } | null;
  /** Battle cast animation window (rows 2-5 of the pet atlas). */
  petAnimStart: number;
  petAnimUntil: number;
  /** 天竺鼠LULU only: bottom-lane run target + run/eat/happy state. */
  petX: number;
  petTargetX: number;
  petMode: "run" | "eat" | "happy";
  petModeTimer: number;
  /** Per-move cumulative damage / casts / kills for the result table. */
  dmgStats: DamageStats;
  /** Dragons whose retreat already hit the s=580 floor during the
   *  current break: retreat stays off until the break reconnects, so
   *  the head cannot oscillate around the floor and pin in place
   *  while middle kills keep the gap open. */
  retreatDisarmed: Set<number>;
  shake: number;
  /** Per-source SFX throttle timestamps — independent channels so
   *  sounds overlap instead of starving each other (the gatling
   *  barrage used to reset the shared timer and silence the basic
   *  attack). Basic attack / robots / pet each own one; the gatling
   *  roar is its own looped channel and touches none of these. */
  lastShotSound: number;
  lastRobotSound: number;
  lastPetSound: number;
}

/** Growth-feel numbers: 950 -> "950", 5700 -> "5.7K", 1.2e6 -> "1.2M". */
function fmtNum(n: number): string {
  const v = Math.round(n);
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1000) return `${(v / 1000).toFixed(1)}K`;
  return String(v);
}
const SEG_SPACING = 33;
const SEG_R = 16;
/** Extra path distance between one dragon's tail and the next dragon's
 *  head, so separate dragons never touch or merge. */
const DRAGON_GAP = 68;

function createEngine(
  cls: ClassId, chapter: number, baseAttackLv: number, demonStage = false,
  pet: { id: PetId; lv: number } | null = null,
): Engine {
  const info = chapterInfo(chapter);
  const total = info.segments;
  // Per-segment HP fluctuates around the rising base curve: a mix of
  // soft segments (well under the curve, often under 100 early on),
  // normal ones and tanky ones, re-rolled every run. The factors are
  // then normalised so the chain's TOTAL HP matches the deterministic
  // curve exactly — same chapter, same overall difficulty and run
  // length, just a different distribution each time. Steel/demon get
  // only a mild wobble so their kind multiplier never stacks into a
  // freak wall, and tanky segments never sit back-to-back.
  const kinds: SegKind[] = [];
  const baseHps: number[] = [];
  for (let i = 0; i < total; i += 1) {
    const t = i / total;
    let kind: SegKind = "normal";
    if (t > 0.62 && i % 37 === 20) kind = "demon";
    else if (t > 0.32 && i % 19 === 9) kind = "steel";
    // Demon special stage (opt-in only, never in formal chapters):
    // about 1 in 4 segments is a demon, evenly spread so fireball
    // pressure is constant but normal segments still clear fast.
    // (All-demon at 2.2x HP was simply unbeatable in this version.)
    if (demonStage && kind !== "steel" && i % 4 === 2) kind = "demon";
    kinds.push(kind);
    // Equipped pet level raises every segment's HP on top of the
    // current curve (petHpMul: Lv.18 -> x3.6, Lv.30 -> x6).
    let hp = segmentHp(chapter, i, total, pet?.lv ?? 0);
    if (kind === "steel") hp = Math.round(hp * 0.55);
    // Special-stage demons are only 1.5x HP (formal-chapter demons
    // stay 2.2x): total chain HP ~+12% over the same chapter.
    if (kind === "demon") hp = Math.round(hp * (demonStage ? 1.5 : 2.2));
    baseHps.push(hp);
  }
  const factors: number[] = [];
  let prevTanky = false;
  for (let i = 0; i < total; i += 1) {
    let factor: number;
    if (kinds[i] !== "normal") {
      factor = 0.85 + Math.random() * 0.3;
      prevTanky = false;
    } else {
      const roll = Math.random();
      if (roll < 0.22) {
        factor = 0.22 + Math.random() * 0.33; // soft: 0.22–0.55x
        prevTanky = false;
      } else if (roll < 0.8 || prevTanky || i < 8) { // no tanky wall at the opening
        factor = 0.8 + Math.random() * 0.45; // normal: 0.8–1.25x
        prevTanky = false;
      } else {
        factor = 1.45 + Math.random() * 0.6; // tanky: 1.45–2.05x
        prevTanky = true;
      }
    }
    factors.push(factor);
  }
  const baseTotal = baseHps.reduce((sum, hp) => sum + hp, 0);
  const rawTotal = baseHps.reduce((sum, hp, i) => sum + hp * (factors[i] ?? 1), 0);
  const norm = rawTotal > 0 ? baseTotal / rawTotal : 1;
  // Split the chain into separate single-colour dragons that enter one
  // after another, each with its own head, body and flame tail; colours
  // cycle through the five and never join into the next dragon. A clear
  // gap separates one dragon's tail from the next dragon's head.
  const dragonOf: number[] = [];
  const colorOf: number[] = [];
  {
    let dragon = 0;
    let leftInDragon = 0;
    for (let i = 0; i < total; i += 1) {
      if (leftInDragon === 0) {
        // 28–40 segments per dragon; a short remainder joins this dragon
        // instead of becoming a stub.
        leftInDragon = 28 + Math.floor(Math.random() * 13);
        if (total - i - leftInDragon < 14) leftInDragon = total - i;
        if (i > 0) dragon += 1;
      }
      dragonOf.push(dragon);
      colorOf.push(dragon % 5);
      leftInDragon -= 1;
    }
  }
  const segments: Segment[] = [];
  let sCursor = 830; // compact pacing: head starts deeper (was 780) for immediate pressure
  for (let i = 0; i < total; i += 1) {
    const kind = kinds[i] ?? "normal";
    const hp = Math.max(1, Math.round((baseHps[i] ?? 1) * (factors[i] ?? 1) * norm));
    let bonus = 0;
    if (kind === "normal" && i > 4) {
      // Compact pacing: +- orbs denser (was every 18/26) so catch/dodge
      // is a constant rhythm; runBonus cap unchanged.
      if (i % 13 === 6) bonus = 1 + (i % 2);
      else if (i % 20 === 15) bonus = -1;
    }
    if (i > 0) {
      sCursor -= SEG_SPACING + (dragonOf[i] !== dragonOf[i - 1] ? DRAGON_GAP : 0);
    }
    segments.push({
      id: i, index: i, dragon: dragonOf[i] ?? 0, color: colorOf[i] ?? 0,
      s: sCursor, hp, maxHp: hp, kind, bonus,
      alive: true, slowUntil: 0, flash: 0, demonTimer: demonStage ? 4 + (i % 9) * 0.8 : 3 + (i % 5),
      shield: 0, markedUntil: 0, stunUntil: 0, chestUntil: 0, curseUntil: 0,
    });
  }
  return {
    cls, chapter, baseAttackLv,
    build: {
      ...freshBuild(),
      critChance: (baseAttackLv >= 5 ? 0.05 : 0)
        + (pet?.id === "owl" ? petPower("owl", pet.lv).critPct / 100 : 0),
      magnet: baseAttackLv >= 20,
    },
    segments,
    projectiles: [], floaters: [], particles: [], zones: [], fireballs: [], fallingOrbs: [],
    ultAnim: null, starfall: null, heroX: W / 2, heroTargetX: W / 2, time: 0, fireTimer: 0.4,
    fireAnim: 0, kills: 0, total, battleLv: 1, killsIntoLv: 0, pendingLevels: 0,
    runBonus: 0, demonPenalty: 0, stunUntil: 0, skill2ReadyAt: 0, ultReadyAt: 0,
    extraReadyAt: 0, gatling: null, demonArrow: null, demonChasePending: 0, demonVolleySeq: 0, chainFx: [], grenades: [], meteors: [], robotsUntil: 0, robotsStart: 0, robotFireAt: 0, robotShotCount: 0,
    speedMul: 1, demonStage, phaseIdx: -1, phaseName: "", phaseDesc: "",
    phaseKillsStart: 0, banner: "", bannerUntil: 0, combo: 0, comboUntil: 0,
    bestCombo: 0,
    shieldCharges: (baseAttackLv >= 10 ? 1 : 0)
      + (pet?.id === "gargoyle" || pet?.id === "rockGiant" ? 1 : 0),
    rageUntil: 0,
    catchBuffUntil: 0, bonusStars: 0, skill3ReadyAt: 0, nextId: total,
    burstUntil: 0, swordArrays: [], swordArrayHitAt: new Map(),
    volleyCount: 0, curseHasteUntil: 0, refundUsed: 0, refundResetAt: 0,
    over: null, dmgStats: freshDamageStats(), shake: 0,
    lastShotSound: 0, lastRobotSound: 0, lastPetSound: 0,
    retreatDisarmed: new Set(),
    pet, petTimer: 1.2, petAuxTimer: 5, petFace: -1, petRock: null,
    petFx: [], petSkillCount: 0, petUltTimer: 10, petUltUntil: 0, petLaser: null,
    petAnimStart: 0, petAnimUntil: 0,
    petX: 148, petTargetX: GUINEA_MAX_X, petMode: "run", petModeTimer: 0,
  };
}

function petPos(e: Engine): { x: number; y: number } {
  // LULU runs the bottom lane; every other pet keeps the fixed
  // bottom-right station with a gentle idle bob. Neither follows.
  if (e.pet?.id === "guineaPig") return { x: e.petX, y: GUINEA_Y };
  return { x: PET_STATION_X, y: PET_STATION_Y + Math.sin(e.time * 3.2) * 3 };
}
/** LULU's little life: run to a spot on the bottom lane, often stop to
 *  eat sunflower seeds (front view), sometimes wave happily, then run
 *  back the other way. Aura only — she never attacks. */
function updateGuinea(e: Engine, dt: number): void {
  const nextTarget = () => (e.petX < W / 2
    ? 248 + Math.random() * (GUINEA_MAX_X - 248)
    : GUINEA_MIN_X + Math.random() * (172 - GUINEA_MIN_X));
  if (e.petMode === "run") {
    const dx = e.petTargetX - e.petX;
    const step = 58 * dt;
    if (Math.abs(dx) <= step) {
      e.petX = e.petTargetX;
      if (Math.random() < 0.68) {
        e.petMode = "eat";
        e.petModeTimer = 2.3 + Math.random() * 1.1;
      } else {
        e.petTargetX = nextTarget();
      }
    } else {
      e.petFace = dx > 0 ? 1 : -1;
      e.petX += e.petFace * step;
    }
    return;
  }
  e.petModeTimer -= dt;
  if (e.petModeTimer > 0) return;
  if (e.petMode === "eat" && Math.random() < 0.45) {
    e.petMode = "happy";
    e.petModeTimer = 0.75;
  } else {
    e.petMode = "run";
    e.petTargetX = nextTarget();
  }
}
/** Start the pet's cast animation (side wind-up -> attack -> settle). */
function petCastAnim(e: Engine, dur: number): void {
  e.petAnimStart = e.time;
  e.petAnimUntil = e.time + dur;
}
/** 花精靈進階輔助技能繁花祝福 (Lv.18+): while active her aura
 *  percentages are multiplied by ultMul. 1 for every other pet /
 *  outside the window. */
function petAuraFactor(e: Engine): number {
  if (e.pet?.id !== "flowerFairy" || e.time >= e.petUltUntil) return 1;
  return petPower("flowerFairy", e.pet.lv).ultMul || 1;
}
/** 貓頭鷹進階輔助技能月夜增益 (Lv.18+): attack +% / crit +% while the
 *  window opened by every 4th dive is active. Zero otherwise. */
function owlBuff(e: Engine): { atkPct: number; critPct: number } {
  if (e.pet?.id !== "owl" || e.time >= e.petUltUntil) return { atkPct: 0, critPct: 0 };
  const pw = petPower("owl", e.pet.lv);
  return { atkPct: pw.ultMul, critPct: pw.ultCount };
}
function currentAttack(e: Engine): number {
  const cls = CLASSES[e.cls];
  const raw = cls.attack * baseAttackMultiplier(e.baseAttackLv) + e.runBonus * 1.75; // +- orb bonus scaled with HP
  let mul = e.build.attackMul * (e.time < e.rageUntil ? 1.2 : 1);
  // 花精靈／天竺鼠LULU 光環： attack up for the whole run.
  if (e.pet?.id === "flowerFairy" || e.pet?.id === "guineaPig") {
    mul *= 1 + (petPower(e.pet.id, e.pet.lv).atkPct * petAuraFactor(e)) / 100;
  }
  // 貓頭鷹月夜增益 window: attack up while it lasts.
  mul *= 1 + owlBuff(e).atkPct / 100;
  // 連攜・連殺狂潮 / 背水一戰： streak and danger both raise damage.
  if (e.build.comboSurge && e.combo >= 15) mul *= 1.15;
  if (e.build.lastStand) {
    const head = e.segments.find((seg) => seg.alive);
    if (head && head.s > PATH_LEN * 0.7) mul *= 1.35;
  }
  return Math.max(3, raw) * mul;
}
/** Total stacked skill levels: acquiring + every enhancement layer.
 *  Late-game HP is thick enough that basic attack only sets up;
 *  stacked skills and the set thresholds carry the clear. */
function skillLevels(e: Engine): number {
  const b = e.build;
  return (b.hasSkill2 ? 1 : 0) + b.skill2DmgLv + b.skill2AreaLv + b.skill2CdLv
    + (b.hasUlt ? 1 : 0) + b.ultDmgLv + b.ultWidthLv + b.ultCdLv
    + (b.hasSkill3 ? 1 : 0) + b.skill3Lv
    + (b.hasExtra ? 1 : 0) + b.extraDmgLv + b.extraUpLv;
}
function skillSetMul(e: Engine): number {
  const lv = skillLevels(e);
  let mul = 1 + lv * 0.1;
  if (lv >= 3) mul += 0.25; // 集結3: skill damage up
  if (e.time < e.burstUntil) mul *= 1.6; // 集結12 burst window
  return mul;
}
/** Pet damage growth: pets hit for a multiple of current attack, but
 *  skills also gain 1.75x + set multiplier + per-layer stacking and
 *  basic gains multi-shot / fire rate, so a flat multiple falls behind
 *  and tickles late-game tails. This factor tracks that in-run build
 *  growth (skill layers, projectiles, fire rate) plus chapter, keeping
 *  attack pets around a tenth-plus of total damage and balanced pets
 *  a bit under that, early through late. */
function petGrowthMul(e: Engine): number {
  const build = (1 + 0.08 * skillLevels(e))
    * (1 + 0.14 * Math.max(0, e.build.projectiles - 1))
    * Math.sqrt(Math.max(1, e.build.fireRateMul));
  const chapter = 1 + 0.05 * Math.max(0, e.chapter - 1);
  return Math.min(6, build * chapter);
}
function maybeBurstWindow(e: Engine) {
  if (skillLevels(e) >= 12 && e.time >= e.burstUntil) {
    e.burstUntil = e.time + 5;
    addFloater(e, W / 2, 170, "集結爆發！技能傷害 +60%（5 秒）", "#fde047", true);
    if (!mutedGlobal) beep(660, 0.3, "sawtooth", 0.08, 1320);
  }
}

/** Swordsman basic projectile: the first 飛劍強化 already turns the
 *  flying sword into a wide horizontal sword-qi crescent; each further
 *  enhancement widens the crescent and raises the side damage, and the
 *  third evolves it into the biggest crescent. */
// Trimmed from [1, 1.2, 1.45, 1.9] / splash [0, .35, .5, .6]: swordsman
// DPS ran 1.25–2x the other classes and pinned the dragon at spawn even
// on the thickened HP curve. Rules unchanged (wide crescent, always 3
// segments, multi splits); only the numbers came down.
const SWORD_DMG = [1, 1.05, 1.2, 1.45]; // swordsman tuned down to archer/gunner level
const SWORD_RADIUS = [8, 26, 34, 42];
/** Crescent half-width in px by enhancement level (drawn width = 2x):
 *  Lv1 ~88px, Lv2 ~112px, Lv3 ~140px across — always spanning at
 *  least three 33px-spaced segments. */
const SWORD_QI_HALF_WIDTH = [0, 44, 56, 70];
/** Every sword-qi (Lv1+) strikes three segments in total: the main
 *  target at full damage plus the two nearest other segments at the
 *  level's side multiplier — even at a dragon's head/tail end or
 *  across a break in the chain. Multi-shot splits into that many
 *  separate crescents, each sweeping its own three segments. */
const SWORD_QI_SPLASH_TARGETS = 2;
const SWORD_QI_SPLASH_MUL = [0, 0.15, 0.22, 0.3];
const SWORD_QI_SPLASH_MAX_DIST = 170;
function basicRadius(e: Engine): number {
  if (e.cls === "swordsman") return SWORD_RADIUS[e.build.swordLv] ?? 8;
  return CLASSES[e.cls].projectileRadius;
}
function basicDamage(e: Engine): number {
  const mul = e.cls === "swordsman" ? (SWORD_DMG[e.build.swordLv] ?? 1) : 1;
  return currentAttack(e) * mul;
}

// ------------------------------------------------------------------ audio
let audioCtx: AudioContext | null = null;
function getAudioCtx(): AudioContext {
  audioCtx ??= new AudioContext();
  if (audioCtx.state === "suspended") void audioCtx.resume();
  return audioCtx;
}
function beep(freq: number, dur: number, type: OscillatorType, gain: number, slideTo?: number) {
  try {
    getAudioCtx();
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, audioCtx.currentTime + dur);
    g.gain.setValueAtTime(gain, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    osc.connect(g).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur);
  } catch {
    // Audio is decoration; never break the game for it.
  }
}
const shotAudio: Partial<Record<ClassId, HTMLAudioElement>> = {};
function playShot(cls: ClassId, muted: boolean) {
  if (muted) return;
  if (cls === "archer") {
    beep(880, 0.09, "triangle", 0.05, 320);
    return;
  }
  if (cls === "mage") {
    beep(1180, 0.12, "sine", 0.05, 520);
    return;
  }
  const shotUrl = cls === "gunner" ? gunnerShotUrl : swordsmanSlashUrl;
  if (!shotUrl) {
    // Audio chunk still loading: synth blip instead of silence.
    beep(cls === "gunner" ? 220 : 520, 0.08, "square", 0.04, 90);
    return;
  }
  try {
    let base = shotAudio[cls];
    if (!base) {
      base = new Audio(shotUrl);
      base.volume = 0.5;
      shotAudio[cls] = base;
    }
    const node = base.cloneNode() as HTMLAudioElement;
    node.volume = 0.45;
    void node.play().catch(() => undefined);
  } catch {
    beep(cls === "gunner" ? 220 : 520, 0.08, "square", 0.04, 90);
  }
}

// 格林機關槍連發音效：真實 M134 格林機槍錄音（不是程式合成）。
// Source: "Minigun Burst Audio" by rob762x51 on Freesound — Garwood
// M134G demo recorded 4 feet from the gun, CC0 (free, no login; the
// public HQ preview file was used):
// https://freesound.org/people/rob762x51/sounds/165042/
// gatling-loop.wav is a 3.6s sustained-fire slice of that recording,
// crossfaded into a seamless loop and peak-normalised to -2.5 dBFS;
// playback gain below keeps the continuous roar under the gunshots.
let gatlingBuffer: AudioBuffer | null = null;
let gatlingBufferLoading = false;
let gatlingNodes: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
function preloadGatlingAudio() {
  if (gatlingBuffer || gatlingBufferLoading || !gatlingLoopUrl) return;
  gatlingBufferLoading = true;
  try {
    const ctx = getAudioCtx();
    fetch(gatlingLoopUrl)
      .then((r) => r.arrayBuffer())
      .then((b) => ctx.decodeAudioData(b))
      .then((buf) => { gatlingBuffer = buf; })
      .catch(() => { gatlingBufferLoading = false; });
  } catch {
    gatlingBufferLoading = false;
  }
}
function stopGatlingAudio(spindown: boolean) {
  if (!gatlingNodes || !audioCtx) { gatlingNodes = null; return; }
  const { src, gain } = gatlingNodes;
  gatlingNodes = null;
  const t = audioCtx.currentTime;
  try {
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(Math.max(gain.gain.value, 0.0001), t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + (spindown ? 0.28 : 0.06));
    if (spindown) src.playbackRate.exponentialRampToValueAtTime(0.55, t + 0.28);
    src.stop(t + (spindown ? 0.32 : 0.08));
  } catch {
    // Audio is decoration; never break the game for it.
  }
}
/** Keep the recorded minigun roar exactly on the firing window:
 *  starts with the first bullet (after spin-up), loops seamlessly
 *  for upgraded durations, spins down when firing ends, and cuts
 *  out while paused / picking talents / muted / battle over. */
function syncGatlingAudio(e: Engine | null, blocked: boolean, muted: boolean) {
  const g = e?.gatling ?? null;
  if (g && !muted) preloadGatlingAudio();
  const firing = !!e && !!g && !e.over && !blocked && !muted
    && e.time >= g.start + GATLING_SPINUP_T && e.time < g.fireUntil;
  if (!firing) {
    if (gatlingNodes) {
      stopGatlingAudio(!!e && !!g && !blocked && !muted && e.time >= g.fireUntil);
    }
    return;
  }
  const rate = e.speedMul === 2 ? 1.3 : 1;
  if (gatlingNodes) {
    if (audioCtx && Math.abs(gatlingNodes.src.playbackRate.value - rate) > 0.01) {
      gatlingNodes.src.playbackRate.setTargetAtTime(rate, audioCtx.currentTime, 0.05);
    }
    return;
  }
  if (!gatlingBuffer) return; // still decoding; next frame starts it
  try {
    const ctx = getAudioCtx();
    const src = ctx.createBufferSource();
    src.buffer = gatlingBuffer;
    src.loop = true;
    src.playbackRate.value = rate;
    const gain = ctx.createGain();
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.24, t + 0.07);
    src.connect(gain).connect(ctx.destination);
    src.start();
    gatlingNodes = { src, gain };
  } catch {
    // Audio is decoration; never break the game for it.
  }
}

// 戰鬥背景音樂：真實錄製的管弦樂曲（不是程式合成）。
// "Epic Boss Battle" by Juhani Junkala (SubspaceAudio), CC0,
// free with no login from OpenGameArt:
// https://opengameart.org/content/boss-battle-music
// The source WAV is a seamlessly looping 2:03 track; battle-bgm.mp3
// is that recording transcoded to 128k MP3 and turned down ~9 dB
// (to about -16 LUFS) so battle SFX stay on top of it. It plays on
// its own channel and never ducks or replaces any sound effect.
let bgmAudio: HTMLAudioElement | null = null;
let bgmVolume = 0;
/** Keep the battle BGM on the fight: starts when a battle runs,
 *  drops to a background level while paused / picking talents,
 *  and stops (rewound) on mute, battle end or leaving to home.
 *  Volume eases toward the target each frame instead of jumping. */
function syncBgmAudio(active: boolean, blocked: boolean, muted: boolean) {
  const target = !active || muted ? 0 : blocked ? 0.16 : 0.42;
  try {
    if (target > 0 && !bgmAudio && battleBgmUrl) {
      bgmAudio = new Audio(battleBgmUrl);
      bgmAudio.loop = true;
      bgmAudio.preload = "auto";
      bgmAudio.volume = 0;
    }
    if (!bgmAudio) return;
    bgmVolume += (target - bgmVolume) * 0.06;
    if (Math.abs(target - bgmVolume) < 0.005) bgmVolume = target;
    bgmAudio.volume = Math.max(0, Math.min(1, bgmVolume));
    if (target > 0) {
      if (bgmAudio.paused) void bgmAudio.play().catch(() => undefined);
    } else if (bgmVolume <= 0.001 && !bgmAudio.paused) {
      bgmAudio.pause();
      bgmAudio.currentTime = 0;
    }
  } catch {
    // Audio is decoration; never break the game for it.
  }
}
/** Hard stop for leaving the battle screen (the frame loop that
 *  eases the volume no longer runs there). */
function stopBgmAudio() {
  bgmVolume = 0;
  if (!bgmAudio) return;
  try {
    bgmAudio.pause();
    bgmAudio.currentTime = 0;
    bgmAudio.volume = 0;
  } catch {
    // Audio is decoration; never break the game for it.
  }
}

// ------------------------------------------------------------- battle step
function addFloater(e: Engine, x: number, y: number, text: string, color: string, big = false) {
  if (e.floaters.length > 42) e.floaters.shift();
  e.floaters.push({ x, y, text, color, until: e.time + (big ? 1.15 : 0.75), big });
}
function burst(e: Engine, x: number, y: number, color: string, n: number) {
  for (let i = 0; i < n; i += 1) {
    const a = Math.random() * Math.PI * 2;
    const sp = 40 + Math.random() * 130;
    e.particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30,
      until: e.time + 0.45 + Math.random() * 0.3, color, r: 2 + Math.random() * 3,
    });
  }
}


// ------------------------------------------------------------ phase events
// A run is cut into ~30s phases (compact pacing, was ~50s); each phase changes what the dragon
// does to you, so you must change target / position / skill timing
// instead of holding one spot for five minutes.
const PHASES = [
  { id: "swift", name: "疾風龍群", desc: "龍速大幅提升、疾風段血量較低：站位要跟上，別被推到防線" },
  { id: "steel", name: "鋼鐵護衛", desc: "鋼鐵段擋普通攻擊：留技能打它，或換打旁邊的段" },
  { id: "demon", name: "惡魔炮擊", desc: "惡魔段頻繁射火球：看紅線閃躲，被打中攻擊遞減" },
  { id: "chest", name: "寶箱龍", desc: "限時打爆金色寶箱段：獎勵三選一＋天賦星星，逾時逃走" },
  { id: "splitter", name: "分裂龍", desc: "紫色分裂段打爆變兩小段加速：留範圍技能清小段" },
  { id: "priest", name: "護盾祭司", desc: "祭司段給鄰段護盾：先集火祭司，否則鄰段打不動" },
  { id: "elite", name: "精英龍王", desc: "👑 精英龍王段血量 6 倍：打爆得三選一＋★5，留大招集火" },
  { id: "curse", name: "詛咒龍段", desc: "☠ 詛咒段限時打爆：全場龍減速 3.5 秒；放著不管，詛咒爆發全龍加速" },
] as const;

let mutedGlobal = false;

function triggerPhase(e: Engine, idx: number) {
  const phase = PHASES[(idx + e.chapter - 1) % PHASES.length] ?? PHASES[0];
  // Phase reward: clearing the previous phase with enough kills earns
  // an extra talent choice.
  if (e.phaseIdx >= 0 && e.kills - e.phaseKillsStart >= 20 && !e.over) {
    e.pendingLevels += 1;
    addFloater(e, W / 2, 150, "階段獎勵：三選一！", "#fde047", true);
  }
  e.phaseIdx = idx;
  if (idx === 4) {
    // Bounce enters the talent pool from phase 5 (late-game only).
    addFloater(e, W / 2, 196, "後期天賦「彈跳」解鎖！三選一有機會出現（上限 3 次・傷害衰減）", "#fde047", true);
  }
  e.phaseName = phase.name;
  e.phaseDesc = phase.desc;
  e.phaseKillsStart = e.kills;
  e.banner = `階段 ${idx + 1}・${phase.name}`;
  e.bannerUntil = e.time + 2.6;
  if (!mutedGlobal) beep(440, 0.2, "triangle", 0.07, 880);
  // Convert upcoming normal segments (not yet deep into the path).
  const upcoming = e.segments.filter(
    (seg) => seg.alive && seg.kind === "normal" && seg.s < 420 && seg.bonus === 0,
  );
  const convert = (count: number, spacing: number, kind: SegKind, hpMul: number) => {
    let done = 0;
    for (let i = 0; i < upcoming.length && done < count; i += spacing) {
      const seg = upcoming[i];
      if (!seg || seg.kind !== "normal") continue;
      seg.kind = kind;
      seg.hp = Math.max(1, Math.round(seg.hp * hpMul));
      seg.maxHp = Math.max(seg.maxHp, seg.hp);
      if (kind === "demon") seg.demonTimer = 1 + done * 0.7;
      if (kind === "chest") seg.chestUntil = e.time + 45;
      if (kind === "curse") seg.curseUntil = e.time + 30;
      done += 1;
    }
    return done;
  };
  switch (phase.id) {
    case "swift": convert(12, 2, "swift", 0.65); break;
    case "steel": convert(6, 4, "steel", 0.55); break;
    case "demon": convert(4, 6, "demon", 1.6); break;
    case "chest": convert(1, 1, "chest", 1.3); break;
    case "splitter": convert(6, 4, "splitter", 0.9); break;
    case "priest": convert(3, 8, "priest", 1.1); break;
    case "elite": convert(1, 1, "elite", 6); break;
    case "curse": convert(3, 7, "curse", 1.15); break;
  }
}

function damageSegment(
  e: Engine, seg: Segment, rawDmg: number,
  opts: {
    skill?: boolean; noChain?: boolean; source?: DamageSource;
    /** Floater anchor override (sword-array hits float at the sword
     *  that landed them, so simultaneous per-sword hits stay readable). */
    hitPos?: { x: number; y: number };
    /** True damage （獵魔箭 % max-HP bonus): the number lands exactly
     *  as given — no skill multiplier, steel reduction, mark amp or
     *  crit — so the stated % of max HP is really that % (subject
     *  to the per-arrow attack-multiple cap applied by the caller).
     *  Priest shield still absorbs first. Credited wholly to its
     *  source row. */
    raw?: boolean;
    floaterColor?: string;
  } = {},
) {
  if (!seg.alive) return;
  const source = opts.source ?? "basic";
  let dmg = rawDmg;
  if (opts.skill) {
    dmg *= 1.75 * skillSetMul(e); // 集結 / burst window stay with the skill
    if (skillLevels(e) >= 6) seg.slowUntil = Math.max(seg.slowUntil, e.time + 0.8);
  }
  if (seg.kind === "steel" && !opts.skill && !opts.raw) dmg *= source === "pet" ? 0.6 : 0.25; // pets bite steel better than basic shots
  const marked = e.time < seg.markedUntil;
  if (marked && !opts.raw) dmg *= 1.5; // 獵手標記
  const crit = !opts.skill && !opts.raw && Math.random() < e.build.critChance + owlBuff(e).critPct / 100; // +月夜增益 crit window
  if (crit) dmg *= 2;
  const pos = pathPos(seg.s);
  // Damage meter: count effective damage only (shield absorbed + HP
  // actually removed, overkill excluded), so the rows sum to the
  // run's total damage. The hunter-mark amplification (the extra
  // third of a marked hit) is credited to the mark skill itself;
  // the rest stays with whatever landed the hit.
  const recordDamage = (effective: number) => {
    if (effective <= 0) return;
    let rest = effective;
    if (marked && !opts.raw && source !== "skill3") {
      e.dmgStats.skill3.damage += effective / 3;
      rest = (effective * 2) / 3;
    }
    // 花精靈／天竺鼠LULU attack aura: the amplified share of every hit
    // is credited to the pet row (its fire-rate share is not, so the
    // row understates it slightly rather than double-counting).
    if (!opts.raw && (e.pet?.id === "flowerFairy" || e.pet?.id === "guineaPig") && source !== "pet") {
      const auraMul = 1 + (petPower(e.pet.id, e.pet.lv).atkPct * petAuraFactor(e)) / 100;
      const share = rest * (1 - 1 / auraMul);
      e.dmgStats.pet.damage += share;
      rest -= share;
    }
    e.dmgStats[source].damage += rest;
  };
  // Priest shield absorbs first: neighbours are hard to kill until the
  // priest segment itself is burst.
  if (seg.shield > 0) {
    const absorbed = Math.min(seg.shield, dmg);
    seg.shield -= absorbed;
    dmg -= absorbed;
    addFloater(e, pos.x, pos.y - 30, `護盾-${fmtNum(absorbed)}`, "#c4b5fd");
    if (dmg <= 0) {
      recordDamage(absorbed);
      seg.flash = e.time + 0.09;
      return;
    }
    recordDamage(absorbed + Math.min(dmg, seg.hp));
  } else {
    recordDamage(Math.min(dmg, seg.hp));
  }
  seg.hp -= dmg;
  seg.flash = e.time + 0.09;
  addFloater(
    e,
    (opts.hitPos?.x ?? pos.x) + (Math.random() * 16 - 8),
    (opts.hitPos?.y ?? pos.y) - 18,
    crit ? `${fmtNum(dmg)}!` : fmtNum(dmg),
    opts.floaterColor ?? (crit ? "#fde047" : source === "pet" && e.pet ? PETS[e.pet.id].color : seg.kind === "steel" && !opts.skill ? "#cbd5e1" : "#ffffff"),
    crit,
  );
  // 連攜・技能返還: skill hits refund other cooldowns (capped per window).
  if (opts.skill && e.build.skillRefund) {
    if (e.time >= e.refundResetAt) { e.refundUsed = 0; e.refundResetAt = e.time + 2; }
    if (e.refundUsed < 1.5) {
      e.refundUsed += 0.12;
      e.skill2ReadyAt = Math.max(e.time, e.skill2ReadyAt - 0.12);
      e.ultReadyAt = Math.max(e.time, e.ultReadyAt - 0.12);
      e.skill3ReadyAt = Math.max(e.time, e.skill3ReadyAt - 0.12);
    }
  }
  // 連攜・暴擊爆炸
  if (crit && e.build.critBoom && !opts.noChain) {
    e.dmgStats.critBoom.casts += 1;
    burst(e, pos.x, pos.y, "#fde047", 10);
    for (const other of e.segments) {
      if (other === seg || !other.alive) continue;
      if (Math.abs(other.index - seg.index) === 1 && other.dragon === seg.dragon) {
        damageSegment(e, other, currentAttack(e) * 0.23, { skill: true, noChain: true, source: "critBoom" });
      }
    }
  }
  if (seg.hp > 0) return;
  seg.alive = false;
  if (opts.skill && skillLevels(e) >= 9) {
    e.skill2ReadyAt = Math.max(e.time, e.skill2ReadyAt - 0.5);
    e.ultReadyAt = Math.max(e.time, e.ultReadyAt - 0.5);
    e.skill3ReadyAt = Math.max(e.time, e.skill3ReadyAt - 0.5);
  }
  e.kills += 1;
  e.dmgStats[source].kills += 1;
  e.killsIntoLv += 1;
  // 連殺
  e.combo = e.time < e.comboUntil ? e.combo + 1 : 1;
  e.comboUntil = e.time + 3;
  e.bestCombo = Math.max(e.bestCombo, e.combo);
  if (e.combo > 0 && e.combo % 15 === 0) {
    addFloater(e, W / 2, 120, `${e.combo} 連殺！`, "#fb923c", true);
    if (!mutedGlobal) beep(990, 0.16, "triangle", 0.07, 1480);
  }
  while (e.killsIntoLv >= killsForLevel(e.battleLv - 1)) {
    e.killsIntoLv -= killsForLevel(e.battleLv - 1);
    e.battleLv += 1;
    e.pendingLevels += 1;
  }
  const special = seg.kind !== "normal";
  burst(
    e, pos.x, pos.y,
    seg.kind === "demon" ? "#ef4444" : seg.kind === "steel" ? "#94a3b8"
      : seg.kind === "chest" ? "#fbbf24" : seg.kind === "splitter" ? "#c084fc"
      : seg.kind === "priest" ? "#a78bfa" : seg.kind === "swift" ? "#22d3ee"
      : seg.kind === "elite" ? "#f59e0b" : seg.kind === "curse" ? "#84cc16"
      : (DRAGON_MAIN[dragonColorIdx(seg)] ?? "#4ade80"),
    special ? 30 : 12,
  );
  if (special && !mutedGlobal) beep(seg.kind === "chest" ? 1320 : 520, 0.18, "triangle", 0.08, seg.kind === "chest" ? 1980 : 260);
  if (seg.kind === "chest") {
    e.bonusStars += 3 + (e.pet?.id === "owl" ? 1 : 0);
    e.pendingLevels += 1;
    addFloater(e, pos.x, pos.y - 44, "寶箱龍！三選一＋★3", "#fbbf24", true);
    e.shake = Math.max(e.shake, 0.2);
  }
  if (seg.kind === "elite") {
    e.bonusStars += 5 + (e.pet?.id === "owl" ? 1 : 0);
    e.pendingLevels += 1;
    addFloater(e, pos.x, pos.y - 44, "精英龍王倒下！三選一＋★5", "#fbbf24", true);
    e.shake = Math.max(e.shake, 0.3);
  }
  if (seg.kind === "curse") {
    for (const other of e.segments) {
      if (other.alive && other.s > 0) other.slowUntil = Math.max(other.slowUntil, e.time + 3.5);
    }
    addFloater(e, pos.x, pos.y - 44, "詛咒解除！全場龍減速", "#a3e635", true);
  }
  if (seg.kind === "priest") {
    for (const other of e.segments) {
      if (other.alive && Math.abs(other.index - seg.index) <= 3 && other.dragon === seg.dragon) {
        other.shield = 0;
      }
    }
    addFloater(e, pos.x, pos.y - 44, "祭司倒下，護盾解除！", "#c4b5fd", true);
  }
  if (seg.kind === "splitter") {
    // Bursts into two small fast segments right behind where it died.
    const at = e.segments.indexOf(seg);
    const hp = Math.max(1, Math.round(seg.maxHp * 0.35));
    const babies: Segment[] = [0, 1].map((k) => ({
      id: e.nextId++, index: seg.index + 0.3 + k * 0.3, dragon: seg.dragon,
      color: seg.color, s: seg.s - 20 - k * SEG_SPACING, hp, maxHp: hp,
      kind: "swift" as SegKind, bonus: 0, alive: true, slowUntil: 0,
      flash: e.time + 0.15, demonTimer: 3, shield: 0, markedUntil: 0,
      stunUntil: 0, chestUntil: 0, curseUntil: 0,
    }));
    e.segments.splice(at + 1, 0, ...babies);
    e.total += 2;
    addFloater(e, pos.x, pos.y - 44, "分裂成兩小段！", "#c084fc", true);
  }
  // 獵手標記: marked death explodes into neighbours.
  if (e.time < seg.markedUntil && !opts.noChain) {
    burst(e, pos.x, pos.y, "#34d399", 22);
    for (const other of [...e.segments]) {
      if (other === seg || !other.alive || other.dragon !== seg.dragon) continue;
      if (Math.abs(other.index - seg.index) <= 2) {
        damageSegment(e, other, currentAttack(e) * 0.6, { skill: true, noChain: true, source: "skill3" });
      }
    }
  }
  // 連攜・擊殺閃電
  if (e.build.chainLightning && !opts.noChain && Math.random() < 0.3) {
    const targets = e.segments
      .filter((o) => o.alive && o.s > 0 && o.s < PATH_LEN)
      .map((o) => ({ o, d: Math.hypot(pathPos(o.s).x - pos.x, pathPos(o.s).y - pos.y) }))
      .filter((t) => t.d < 210)
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
    if (targets.length > 0) e.dmgStats.killChain.casts += 1;
    for (const t of targets) {
      burst(e, pathPos(t.o.s).x, pathPos(t.o.s).y, "#fde047", 6);
      damageSegment(e, t.o, currentAttack(e) * 0.34, { skill: true, noChain: true, source: "killChain" });
    }
    if (targets.length > 0) addFloater(e, pos.x, pos.y - 40, "連鎖閃電！", "#fde047");
  }
  if (seg.bonus !== 0) {
    e.fallingOrbs.push({ x: pos.x, y: pos.y, vy: 30, value: seg.bonus });
  }
  if (e.kills >= e.total) e.over = "win";
}

/** Segments already inside the front-priority zone (see
 *  FRONT_PRIORITY_S). Empty while the dragon is still in the upper
 *  lanes — auto-locking then keeps its old densest-first rules. */
function frontZoneSegs(e: Engine): Segment[] {
  return e.segments.filter(
    (seg) => seg.alive && seg.s >= FRONT_PRIORITY_S && seg.s < PATH_LEN,
  );
}

/** The segment furthest along the path (closest to the defence
 *  line), by s rather than array order — splitter children are
 *  appended out of order, so array order is not always front-first. */
function frontmostSeg(segs: Segment[]): Segment | null {
  let best: Segment | null = null;
  for (const seg of segs) {
    if (!best || seg.s > best.s) best = seg;
  }
  return best;
}

/** Densest centre segment among `centres`, counting neighbours in
 *  `alive` within `window` path units. Ties keep the earliest
 *  centre in array order (front-first for the main chain). */
function densestCentre(
  centres: Segment[], alive: Segment[], window = 190,
): Segment | null {
  let best: Segment | null = null;
  let bestCount = -1;
  for (const seg of centres) {
    let count = 0;
    for (const other of alive) {
      if (Math.abs(other.s - seg.s) < window) count += 1;
    }
    if (count > bestCount) {
      bestCount = count;
      best = seg;
    }
  }
  return best;
}

/** Next chain-lightning jump target within 175px of `pos`:
 *  front-zone segments first while any are in range (so the chain
 *  does not jump back up into the dense upper lanes), otherwise
 *  the nearest unhit segment as before. Shared by the mage's
 *  閃電鏈 and the thunder bird pet. */
function chainNext(
  e: Engine, pos: { x: number; y: number }, hitIds: Set<number>,
): Segment | null {
  let next: Segment | null = null;
  let nd = 175;
  let nextFront: Segment | null = null;
  let ndFront = 175;
  for (const seg of e.segments) {
    if (!seg.alive || seg.s <= 0 || seg.s >= PATH_LEN || hitIds.has(seg.id)) continue;
    const sp = pathPos(seg.s);
    const d = Math.hypot(sp.x - pos.x, sp.y - pos.y);
    if (d < nd) { nd = d; next = seg; }
    if (seg.s >= FRONT_PRIORITY_S && d < ndFront) { ndFront = d; nextFront = seg; }
  }
  return nextFront ?? next;
}

/** Densest spot on the path. With minS > 0 the centre must be a
 *  segment already that deep into the field (arrow rain uses this
 *  so it stops camping the spawn entrance and pinning the dragon
 *  there; same s > 320 rule pet targeting already used). Falls back
 *  to the whole field when nothing is that deep yet. Density still
 *  counts every on-field neighbour, so a deep centre next to the
 *  entrance cluster can still splash it.
 *  Front-priority override: once any enemy reaches the circled
 *  lower-half lane (FRONT_PRIORITY_S), the centre must sit within
 *  FRONT_CENTRE_BACK behind the frontmost enemy — every AoE skill
 *  using this (箭雨/萬劍訣/手榴彈/隕石術/星辰殞落/閃光彈/
 *  冰霜新星/御劍劍陣母陣） then blasts the front line, head
 *  included, instead of the denser back rows. */
function densestPoint(e: Engine, minS = 0): { x: number; y: number } | null {
  const alive = e.segments.filter((s) => s.alive && s.s > 0 && s.s < PATH_LEN);
  if (alive.length === 0) return null;
  const front = frontZoneSegs(e);
  let centres: Segment[];
  if (front.length > 0) {
    const frontmostS = frontmostSeg(front)?.s ?? FRONT_PRIORITY_S;
    centres = front.filter((s) => s.s >= frontmostS - FRONT_CENTRE_BACK);
  } else {
    const deep = alive.filter((s) => s.s > minS);
    centres = deep.length > 0 ? deep : alive;
  }
  const best = densestCentre(centres, alive);
  return best ? pathPos(best.s) : null;
}

function castSkill2(e: Engine, muted: boolean) {
  const cls = CLASSES[e.cls];
  if (e.cls === "gunner") {
    // 手榴彈: manual cast, one grenade at the densest spot,
    // single high-damage blast (not a sustained zone).
    const pt = densestPoint(e);
    if (!pt) return;
    e.grenades.push({
      x: e.heroX, y: HERO_Y - 70, tx: pt.x, ty: pt.y,
      radius: 80 * Math.pow(1.25, e.build.skill2AreaLv),
      start: e.time, hitDone: false,
    });
    e.skill2ReadyAt = e.time + cls.skill2.cooldown * Math.pow(0.82, e.build.skill2CdLv);
    e.dmgStats.skill2.casts += 1;
    addFloater(e, pt.x, pt.y - 52, cls.skill2.name, cls.color, true);
    if (!muted) beep(300, 0.15, "triangle", 0.05, 140);
    return;
  }
  if (e.cls === "mage") {
    // 隕石術: manual cast, magic-circle telegraph on the densest spot,
    // then ONE big meteor falls and the whole damage lands in a single
    // area blast on the impact frame (no sustained multi-meteor rain).
    // Radius matches the old zone (88 + 15/area lv); the area talent
    // also adds +22% damage per level, replacing the old zone's extra
    // duration ticks so a full build never totals less than before.
    const pt = densestPoint(e);
    if (!pt) return;
    e.meteors.push({
      x: pt.x, y: pt.y,
      radius: 88 + e.build.skill2AreaLv * 15,
      start: e.time, hitDone: false,
    });
    e.skill2ReadyAt = e.time + cls.skill2.cooldown * Math.pow(0.82, e.build.skill2CdLv);
    e.dmgStats.skill2.casts += 1;
    addFloater(e, pt.x, pt.y - 52, cls.skill2.name, cls.color, true);
    if (!muted) beep(880, 0.5, "sawtooth", 0.05, 110); // falling whistle
    return;
  }
  // Archer 箭雨 (nerfed, see ARROW_RAIN_* in game.ts): smaller /
  // shorter zone, longer cooldown with gentler CD layers, ONE zone
  // at a time (recast replaces the old zone instead of overlapping
  // ticks stacking), and targeting prefers the densest cluster
  // already deep in the field so it no longer camps the entrance.
  // Swordsman 萬劍訣 keeps its original zone numbers.
  const isRain = e.cls === "archer";
  const pt = densestPoint(e, isRain ? ARROW_RAIN_MIN_S : 0);
  if (!pt) return;
  const areaLv = e.build.skill2AreaLv;
  if (isRain) e.zones = e.zones.filter((z) => z.source !== "skill2");
  e.zones.push({
    kind: e.cls, x: pt.x, y: pt.y, source: "skill2",
    radius: isRain ? ARROW_RAIN_RAD0 + areaLv * ARROW_RAIN_RAD_PER_LV : 88 + areaLv * 15,
    start: e.time,
    until: e.time + (isRain ? ARROW_RAIN_DUR0 + areaLv * ARROW_RAIN_DUR_PER_LV : 3 + areaLv * 0.7),
    tickAt: e.time,
    drops: [],
    // Backdated so the first step spawns an opening volley at staggered
    // heights instead of the zone starting empty.
    dropAt: e.time - 0.3,
  });
  e.skill2ReadyAt = e.time + cls.skill2.cooldown
    * Math.pow(isRain ? ARROW_RAIN_CD_BASE : 0.82, e.build.skill2CdLv);
  e.dmgStats.skill2.casts += 1;
  addFloater(e, pt.x, pt.y - 52, cls.skill2.name, cls.color, true);
  if (!muted) beep(660, 0.22, "sawtooth", 0.06, 90);
}

function castUlt(e: Engine, muted: boolean): boolean {
  if (!e.build.hasUlt || e.time < e.ultReadyAt || e.over) return false;
  maybeBurstWindow(e);
  const cls = CLASSES[e.cls];
  if (e.cls === "gunner") {
    // 大招: summon two flying robots that machine-gun for a while.
    e.robotsStart = e.time;
    e.robotsUntil = e.time + 12 * Math.pow(1.35, e.build.ultWidthLv);
    // Idle + charge frames (0.26s) play before the first machine-gun
    // volley, so bullets only leave once the firing frames show.
    e.robotFireAt = e.time + 0.26;
    e.robotShotCount = 0;
    e.ultReadyAt = e.time + cls.ult.cooldown * Math.pow(0.8, e.build.ultCdLv);
    e.dmgStats.ult.casts += 1;
    addFloater(e, e.heroX, HERO_Y - 140, cls.ult.name, "#fde047", true);
    if (!muted) beep(520, 0.3, "square", 0.06, 880);
    return true;
  }
  if (e.cls === "mage") {
    // 星辰殞落: bombard the densest spot with a ~1/3-screen zone
    // (300x300 base). Frames 1-3 warn, frames 4-9 loop through
    // 8 multi-hit ticks of 2.1x attack (16.8x total — up from the old
    // single 6.5x column; CD 36s under compact pacing). The
    // ult-width talent adds +1 tick and +8% range per level instead
    // of +35% width, so the zone never swallows the whole field in
    // one pick; ult-damage stacks x1.7/layer and ult-CD -20%/layer
    // as for every class.
    const width = Math.min(W, 300 * Math.pow(1.08, e.build.ultWidthLv));
    const pt = densestPoint(e) ?? { x: e.heroX, y: 300 };
    const half = width / 2;
    e.starfall = {
      x: Math.max(half, Math.min(W - half, pt.x)),
      y: Math.max(half, Math.min(H - 60 - half, pt.y)),
      width,
      dmg: currentAttack(e) * STARFALL_TICK_MUL * layerMul("ult", e.build.ultDmgLv),
      ticks: STARFALL_BASE_TICKS + e.build.ultWidthLv,
      ticksDone: 0,
      start: e.time,
    };
    e.ultReadyAt = e.time + cls.ult.cooldown * Math.pow(0.8, e.build.ultCdLv);
    e.dmgStats.ult.casts += 1;
    addFloater(e, e.heroX, HERO_Y - 120, cls.ult.name, "#fde047", true);
    if (!muted) beep(1046, 0.55, "sawtooth", 0.05, 156); // falling stars whistle
    return true;
  }
  const baseWidth = e.cls === "swordsman" ? 132 : 122;
  const width = baseWidth * Math.pow(1.35, e.build.ultWidthLv);
  const baseMul = e.cls === "swordsman" ? ULT_COLUMN_MUL.swordsman : ULT_COLUMN_MUL.archer;
  const dmg = currentAttack(e) * baseMul * layerMul("ult", e.build.ultDmgLv);
  // Launch the 8-frame sheet animation from the cast position; it
  // charges at the hero's feet, then travels vertically upward. The
  // column damage lands in stepEngine when the pierce frame (Frame 06
  // 貫穿天際 / 劍光貫穿) appears, so what you see is when it hits.
  e.ultAnim = { cls: e.cls, x: e.heroX, width, dmg, start: e.time, hitDone: false };
  e.ultReadyAt = e.time + cls.ult.cooldown * Math.pow(0.8, e.build.ultCdLv);
  e.dmgStats.ult.casts += 1;
  addFloater(e, e.heroX, HERO_Y - 120, cls.ult.name, "#fde047", true);
  if (!muted) beep(e.cls === "swordsman" ? 392 : 330, 0.45, "sawtooth", 0.07, 1568);
  return true;
}


/** Manual skill buttons: timing is the player's decision now. */
function tryCastSkill2(e: Engine, muted: boolean): boolean {
  if (!e.build.hasSkill2 || e.time < e.skill2ReadyAt || e.over) return false;
  maybeBurstWindow(e);
  castSkill2(e, muted);
  return true;
}

function tryCastSkill3(e: Engine, muted: boolean): boolean {
  if (!e.build.hasSkill3 || e.time < e.skill3ReadyAt || e.over) return false;
  maybeBurstWindow(e);
  const cls = CLASSES[e.cls];
  const lv = e.build.skill3Lv;
  const power = layerMul("skill3", lv);
  e.skill3ReadyAt = e.time + cls.skill3.cooldown * Math.pow(0.85, lv);
  addFloater(e, e.heroX, HERO_Y - 130, cls.skill3.name, cls.color, true);
  if (e.cls === "archer") {
    // 獵手標記: front six segments take +50% and explode on death.
    // Sorted by s (frontmost first) rather than array order, which
    // splitter children appended at the end would break.
    const front = e.segments
      .filter((seg) => seg.alive && seg.s > 0 && seg.s < PATH_LEN)
      .sort((a, b) => b.s - a.s)
      .slice(0, 6);
    if (front.length === 0) { e.skill3ReadyAt = e.time; return false; }
    for (const seg of front) seg.markedUntil = e.time + 6 + lv * 1.5;
    e.dmgStats.skill3.casts += 1;
    if (!muted) beep(1175, 0.18, "triangle", 0.07, 1568);
    return true;
  }
  if (e.cls === "swordsman") {
    // 御劍劍陣: one mother array flies fast at the densest cluster
    // (front line once the front zone is occupied — densestPoint);
    // touching the first enemy splits it into three sub-arrays that
    // race around the field, each dissipating after its own sixth
    // rebound (stepEngine). It never circles the hero. With no enemy
    // on the field the cast is refused and the cooldown refunded,
    // like the other manual skills.
    const aim = densestPoint(e);
    if (!aim) {
      e.skill3ReadyAt = e.time;
      addFloater(e, e.heroX, HERO_Y - 150, "場上沒有敵人，劍陣未釋放", "#7dd3fc", true);
      return false;
    }
    e.dmgStats.skill3.casts += 1;
    const { radius, speed } = swordArrayParams(e, false);
    const startX = Math.min(W - radius - 8, Math.max(radius + 8, e.heroX));
    const startY = HERO_Y - 130;
    const ang = Math.atan2(aim.y - startY, aim.x - startX);
    e.swordArrays.push({
      id: e.nextId++,
      x: startX,
      y: startY,
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      angle: 0,
      wallHits: 0,
      split: false,
      bornAt: e.time,
      dissipateAt: 0,
    });
    burst(e, startX, startY, "#7dd3fc", 22);
    if (!muted) beep(1047, 0.25, "sawtooth", 0.06, 1568);
    return true;
  }
  const pt = densestPoint(e);
  if (!pt) { e.skill3ReadyAt = e.time; return false; }
  if (e.cls === "gunner") {
    // 閃光彈: stuns a whole cluster still — buy time / break the chain.
    const radius = 95 + lv * 20;
    e.dmgStats.skill3.casts += 1;
    burst(e, pt.x, pt.y, "#ffffff", 36);
    e.shake = Math.max(e.shake, 0.18);
    if (!muted) beep(1568, 0.25, "sine", 0.09, 2093);
    for (const seg of [...e.segments]) {
      if (!seg.alive || seg.s <= 0) continue;
      const pos = pathPos(seg.s);
      if (Math.hypot(pos.x - pt.x, pos.y - pt.y) <= radius + SEG_R) {
        seg.stunUntil = e.time + 2.5 + lv * 0.5;
        damageSegment(e, seg, currentAttack(e) * 1.6 * power, { skill: true, source: "skill3" }); // flashbang damage buffed (stun unchanged)
      }
    }
    return true;
  }
  if (e.cls === "mage") {
    // 冰霜新星: cluster damage + 50% slow for 3s — buys time / blocks
    // the push while the meteor telegraphs and chain lightning works.
    const radius = 105 + lv * 16;
    e.dmgStats.skill3.casts += 1;
    burst(e, pt.x, pt.y, "#a5f3fc", 36);
    burst(e, pt.x, pt.y, "#e0f2fe", 18);
    e.shake = Math.max(e.shake, 0.14);
    if (!muted) beep(1568, 0.3, "sine", 0.08, 523);
    for (const seg of [...e.segments]) {
      if (!seg.alive || seg.s <= 0) continue;
      const pos = pathPos(seg.s);
      if (Math.hypot(pos.x - pt.x, pos.y - pt.y) <= radius + SEG_R) {
        seg.slowUntil = Math.max(seg.slowUntil, e.time + 3 + lv * 0.6);
        damageSegment(e, seg, currentAttack(e) * 1.8 * power, { skill: true, source: "skill3" }); // frost nova buffed (slow unchanged)
      }
    }
    return true;
  }
  return true;
}

/** 御劍劍陣 parameters by enhancement level. The mother array
 *  (split=false) is bigger and faster so it reaches the first enemy
 *  quickly; each split sub-array carries 3->5 swords and races
 *  diagonally (480+ px/s, up from the old single array's 275).
 *  Split count and the per-sub-array rebound limit
 *  (SWORD_ARRAY_SPLIT_COUNT / SWORD_ARRAY_BOUNCE_MAX in game.ts)
 *  never change with level. Shared by cast, step and draw. */
function swordArrayParams(
  e: Engine, split: boolean,
): { count: number; radius: number; spin: number; speed: number } {
  const lv = e.build.skill3Lv;
  if (!split) {
    return {
      count: Math.min(6, 3 + Math.ceil(lv * 0.75)),
      radius: 44 + lv * 4,
      spin: 4.4 + lv * 0.4,
      speed: 560 + lv * 30,
    };
  }
  return {
    count: 3 + Math.floor(lv / 2),
    radius: 40 + lv * 3,
    spin: 5.2 + lv * 0.5,
    speed: 480 + lv * 36,
  };
}

/** Split a mother array that just touched its first enemy into
 *  SWORD_ARRAY_SPLIT_COUNT sub-arrays at the contact point. The
 *  three headings fan out around the mother's travel direction,
 *  then each is bent back toward the monster field (never straight
 *  down into the hero lane or out through the nearest side wall)
 *  and kept clearly diagonal so it keeps crossing dragon rows. */
function splitSwordArray(e: Engine, mother: SwordArray, muted: boolean): SwordArray[] {
  const { radius, speed } = swordArrayParams(e, true);
  const baseAng = Math.atan2(mother.vy, mother.vx);
  const subs: SwordArray[] = [];
  for (let k = 0; k < SWORD_ARRAY_SPLIT_COUNT; k += 1) {
    const offset = (k - (SWORD_ARRAY_SPLIT_COUNT - 1) / 2) * 0.85
      + (Math.random() - 0.5) * 0.18;
    let vx = Math.cos(baseAng + offset) * speed;
    let vy = Math.sin(baseAng + offset) * speed;
    // Fan back into the field: split low -> head up into the rows,
    // split high -> head down, split near a side -> head inward.
    if (mother.y > 400 && vy > 0) vy = -vy;
    if (mother.y < 170 && vy < 0) vy = -vy;
    if (mother.x < 95 && vx < 0) vx = -vx;
    if (mother.x > W - 95 && vx > 0) vx = -vx;
    const floor = speed * 0.38;
    if (Math.abs(vx) < floor) vx = Math.sign(vx || (k === 0 ? -1 : 1)) * floor;
    if (Math.abs(vy) < floor) vy = Math.sign(vy || -1) * floor;
    const mag = Math.hypot(vx, vy) || 1;
    subs.push({
      id: e.nextId++,
      x: Math.min(W - radius - 8, Math.max(radius + 8, mother.x)),
      y: Math.min(H - radius - 8, Math.max(radius + 8, mother.y)),
      vx: (vx / mag) * speed,
      vy: (vy / mag) * speed,
      angle: mother.angle + (k / SWORD_ARRAY_SPLIT_COUNT) * Math.PI * 2,
      wallHits: 0,
      split: true,
      bornAt: e.time,
      dissipateAt: 0,
    });
  }
  burst(e, mother.x, mother.y, "#7dd3fc", 34);
  burst(e, mother.x, mother.y, "#e0f2fe", 20);
  e.shake = Math.max(e.shake, 0.12);
  addFloater(
    e, mother.x, mother.y - radius - 18,
    `劍陣擴散 x${SWORD_ARRAY_SPLIT_COUNT}！`, "#7dd3fc", true,
  );
  if (!muted) beep(1568, 0.28, "sawtooth", 0.06, 2349);
  return subs;
}

/** 獵魔箭 lock-on: demons first (the toughest demon on the field),
 *  otherwise the highest-HP segment overall. Effective HP counts the
 *  priest shield; ties go to the segment furthest along the path.
 *  Front-priority override: while any enemy is in the front zone
 *  (FRONT_PRIORITY_S) the pool is restricted to that zone first —
 *  demon/highest-HP priority then applies inside the zone, so the
 *  arrows stop sniping a thick demon in the back rows while the
 *  head leaks through the lower lanes. Applies to the cast lock,
 *  the strike-time re-lock and in-flight retargets alike, since all
 *  three go through here. */
function pickDemonArrowTarget(e: Engine): Segment | null {
  const front = frontZoneSegs(e);
  const pool = front.length > 0
    ? front
    : e.segments.filter((seg) => seg.alive && seg.s > 0 && seg.s < PATH_LEN);
  let bestDemon: Segment | null = null;
  let bestAny: Segment | null = null;
  for (const seg of pool) {
    const eff = seg.hp + seg.shield;
    if (!bestAny || eff > bestAny.hp + bestAny.shield
      || (eff === bestAny.hp + bestAny.shield && seg.s > bestAny.s)) {
      bestAny = seg;
    }
    if (seg.kind === "demon" && (!bestDemon || eff > bestDemon.hp + bestDemon.shield
      || (eff === bestDemon.hp + bestDemon.shield && seg.s > bestDemon.s))) {
      bestDemon = seg;
    }
  }
  return bestDemon ?? bestAny;
}
const DEMON_ARROW_SPEED = 740;

/** 獵魔箭 % max-HP splash: each immediate neighbour of the struck
 *  segment loses half the arrow's fraction of its OWN max HP (1.5%
 *  per arrow at base, 9% over a full 6-arrow round), capped at
 *  half the arrow's bonus cap. Only this bonus splashes — the arrow
 *  body stays single-target. Also used to discharge the
 *  not-yet-landed arrows' splash when the round kills its lock
 *  early, so the neighbours always take the full round's splash
 *  even though the chase refresh replaces the leftover arrows. */
function demonNeighborSplash(e: Engine, target: Segment, pct: number, idx: number, cap: number) {
  for (const other of [...e.segments]) {
    if (other === target || !other.alive || other.dragon !== target.dragon) continue;
    if (Math.abs(other.index - target.index) !== 1) continue;
    const op = pathPos(other.s);
    burst(e, op.x, op.y, "#fb923c", 5);
    damageSegment(e, other, Math.min(other.maxHp * pct * 0.5, cap * 0.5), {
      raw: true, noChain: true, source: "extra", floaterColor: "#fdba74",
      hitPos: { x: op.x, y: op.y - 30 - idx * 11 },
    });
  }
}

function stepEngine(e: Engine, dtRaw: number, muted: boolean) {
  if (e.over) return;
  const dt = Math.max(0, Math.min(0.05, dtRaw)) * e.speedMul;
  e.time += dt;
  mutedGlobal = muted;
  // ~30s phases: each one changes the enemy behaviour.
  const phaseIdx = Math.floor(e.time / 30);
  if (phaseIdx !== e.phaseIdx) triggerPhase(e, phaseIdx);
  if (e.time >= e.comboUntil) e.combo = 0;
  // Priest shields top up over time; chest segments escape if ignored.
  for (let i = 0; i < e.segments.length; i += 1) {
    const seg = e.segments[i];
    if (!seg || !seg.alive) continue;
    if (seg.kind === "chest" && seg.chestUntil > 0 && e.time > seg.chestUntil && seg.s > 0) {
      seg.kind = "normal";
      const pos = pathPos(seg.s);
      addFloater(e, pos.x, pos.y - 40, "寶箱龍逃走了…", "#fbbf24", true);
    }
    if (seg.kind === "curse" && seg.curseUntil > 0 && e.time > seg.curseUntil && seg.s > 0) {
      seg.kind = "normal";
      e.curseHasteUntil = e.time + 8;
      const pos = pathPos(seg.s);
      addFloater(e, pos.x, pos.y - 40, "詛咒爆發！全龍加速 8 秒", "#a3e635", true);
      if (!muted) beep(196, 0.3, "sawtooth", 0.08, 98);
    }
    if (seg.kind !== "priest" || seg.s <= 0 || seg.s >= PATH_LEN) continue;
    for (let j = Math.max(0, i - 3); j <= Math.min(e.segments.length - 1, i + 3); j += 1) {
      const other = e.segments[j];
      if (!other || other === seg || !other.alive || other.dragon !== seg.dragon) continue;
      other.shield = Math.min(other.maxHp * 0.3, other.shield + other.maxHp * 0.08 * dt);
    }
  }
  const cls = CLASSES[e.cls];
  const info = chapterInfo(e.chapter);

  // Hero follows drag target smoothly.
  e.heroX += (e.heroTargetX - e.heroX) * Math.min(1, dt * 18);

  // --- dragon movement with retreat, per dragon: killing a middle
  // segment of a dragon makes the part ahead of the break slide back
  // toward the part behind instead of reconnecting. Separate dragons
  // queue behind each other and never merge: a following dragon keeps
  // DRAGON_GAP behind the tail ahead of it, even while that dragon's
  // front part is retreating.
  const alive = e.segments.filter((s) => s.alive);
  const retreatBefore = new Map<number, number>(); // dragon -> index
  const dragonHeadS = new Map<number, number>();
  for (const seg of alive) {
    if (!dragonHeadS.has(seg.dragon)) dragonHeadS.set(seg.dragon, seg.s);
  }
  for (let i = 0; i < alive.length - 1; i += 1) {
    const ahead = alive[i];
    const behind = alive[i + 1];
    if (!ahead || !behind || ahead.dragon !== behind.dragon) continue;
    if (retreatBefore.has(ahead.dragon)) continue;
    const gap = ahead.s - behind.s;
    if (gap > SEG_SPACING + 26 && ahead.s > 0) {
      retreatBefore.set(ahead.dragon, ahead.index);
    }
  }
  // Higher level = faster dragons: chapter base speed (chapterInfo)
  // plus +1.65 per battle level past Lv.2 (compact pacing; was +0.9
  // from Lv.1). Back-loaded so a weak opening survives, but late
  // feed-in keeps pace with the faster levelling / shorter cooldowns
  // instead of the dragon being eaten back and pinned at spawn.
  const dragonSpeed = (info.speed + 1.65 * Math.max(0, e.battleLv - 2)) * DRAGON_SPEED_MUL
    * (e.pet?.id === "gargoyle" ? 1 - petPower("gargoyle", e.pet.lv).slowPct / 100 : 1)
    * (e.phaseName === "疾風龍群" ? 1.28 : 1)
    * (e.time < e.curseHasteUntil ? 1.25 : 1)
    * (e.demonStage ? 1.03 : 1);
  // Retreat floor latch: retreat stops at head s=580 so a dragon
  // always threatens past the first turn — but toggling retreat at
  // that exact point pinned the head there whenever middle kills
  // (bounce / multi / chain) kept the break open: advance past 580,
  // retreat straight back, forever. Once the floor is hit during a
  // break, retreat stays disarmed for that dragon until the break
  // reconnects; the rear part hurries to close the gap meanwhile.
  for (const d of [...e.retreatDisarmed]) {
    if (!retreatBefore.has(d)) e.retreatDisarmed.delete(d);
  }
  for (const d of retreatBefore.keys()) {
    if ((dragonHeadS.get(d) ?? 0) <= 580) e.retreatDisarmed.add(d);
  }
  for (const seg of alive) {
    const slowed = e.time < seg.stunUntil ? 0 : e.time < seg.slowUntil ? 0.5 : 1;
    const retreatIdx = retreatBefore.get(seg.dragon);
    if (
      retreatIdx !== undefined &&
      seg.index <= retreatIdx &&
      (dragonHeadS.get(seg.dragon) ?? 0) > 580 &&
      !e.retreatDisarmed.has(seg.dragon)
    ) {
      if (e.time >= seg.stunUntil) seg.s -= 62 * dt;
    } else if (
      retreatIdx !== undefined &&
      seg.index > retreatIdx &&
      e.retreatDisarmed.has(seg.dragon)
    ) {
      // Rear part catches up so the dragon reconnects (and retreat
      // re-arms for the next break) instead of trailing forever.
      seg.s += (dragonSpeed + 46) * slowed * dt;
    } else {
      seg.s += dragonSpeed * slowed * dt;
    }
  }
  // No overlap and no merging: within a dragon a segment never passes
  // the one ahead; across dragons the following head keeps its gap
  // behind the tail ahead.
  for (let i = 1; i < alive.length; i += 1) {
    const ahead = alive[i - 1];
    const seg = alive[i];
    if (!ahead || !seg) continue;
    const minGap = ahead.dragon === seg.dragon
      ? SEG_SPACING * 0.92
      : SEG_SPACING + DRAGON_GAP;
    if (seg.s > ahead.s - minGap) {
      seg.s = ahead.s - minGap;
    }
  }
  const head = alive[0];
  if (head && head.s >= PATH_LEN - 6) {
    e.over = "lose";
    return;
  }

  // --- demon fireballs
  for (const seg of alive) {
    if (seg.kind !== "demon" || seg.s <= 0 || seg.s >= PATH_LEN) continue;
    seg.demonTimer -= dt;
    if (seg.demonTimer <= 0) {
      seg.demonTimer = (e.phaseName === "惡魔炮擊" ? 2.6 : e.demonStage ? 5.2 : 4.2) + Math.random() * 1.8;
      const pos = pathPos(seg.s);
      if (pos.y < HERO_Y - 110) {
        e.fireballs.push({ x: pos.x, y: pos.y + 16, state: "warn", at: e.time + 0.75 });
      }
    }
  }
  for (const fb of e.fireballs) {
    if (fb.state === "warn" && e.time >= fb.at) fb.state = "fall";
    else if (fb.state === "fall") {
      fb.y += 270 * dt;
      if (Math.abs(fb.x - e.heroX) < 27 && Math.abs(fb.y - (HERO_Y - 34)) < 34) {
        fb.y = H + 99;
        fb.counted = true;
        if (e.shieldCharges > 0) {
          e.shieldCharges -= 1;
          addFloater(e, e.heroX, HERO_Y - 96, "護盾擋下火球！", "#7dd3fc", true);
          burst(e, e.heroX, HERO_Y - 50, "#7dd3fc", 18);
          continue;
        }
        e.demonPenalty += 1;
        e.runBonus -= e.demonPenalty;
        e.stunUntil = e.time + 0.8;
        e.shake = Math.max(e.shake, 0.3);
        addFloater(e, e.heroX, HERO_Y - 96, `被火球打中！攻擊 -${e.demonPenalty}`, "#f87171", true);
        if (!muted) beep(140, 0.25, "square", 0.08, 60);
      }
    }
  }
  for (const fb of e.fireballs) {
    if (!fb.counted && fb.state === "fall" && fb.y > HERO_Y + 26) {
      fb.counted = true;
      if (e.build.dodgeShield) {
        e.shieldCharges = Math.min(2, e.shieldCharges + 1);
        e.rageUntil = e.time + 4;
        addFloater(e, e.heroX, HERO_Y - 96, "閃避成功！護盾＋怒氣", "#7dd3fc", true);
      }
    }
  }
  e.fireballs = e.fireballs.filter((fb) => fb.y < H + 40);

  // --- falling +- orbs: catch green, dodge red (same feel as the
  // original 祖瑪試煉: gravity drop, green drifts toward the hero when
  // close so a well-aimed kill is not lost to a few pixels)
  const keptOrbs: FallingOrb[] = [];
  for (const orb of e.fallingOrbs) {
    orb.vy += 780 * dt;
    orb.y += orb.vy * dt;
    if (orb.value > 0 && orb.y > HERO_Y - 190) {
      const dx = e.heroX - orb.x;
      const gargoyleMagnet = e.pet?.id === "gargoyle";
      const magnetR = e.build.magnet || gargoyleMagnet ? 230 : 96;
      if (Math.abs(dx) < magnetR) {
        orb.x += Math.sign(dx) * Math.min(Math.abs(dx), (e.build.magnet || gargoyleMagnet ? 330 : 170) * dt);
      }
    }
    const caught = orb.y >= HERO_Y - 64 && Math.abs(orb.x - e.heroX) <= 58;
    if (caught) {
      if (orb.value < 0 && e.shieldCharges > 0) {
        e.shieldCharges -= 1;
        addFloater(e, e.heroX, HERO_Y - 96, "護盾擋下紅球！", "#7dd3fc", true);
        burst(e, orb.x, orb.y, "#7dd3fc", 18);
        continue;
      }
      e.runBonus = Math.min(24, e.runBonus + orb.value);
      if (orb.value > 0 && e.build.magnet) e.catchBuffUntil = e.time + 4;
      if (orb.value > 0 && e.build.orbFrenzy) {
        e.skill2ReadyAt = Math.max(e.time, e.skill2ReadyAt - 1.2);
        e.ultReadyAt = Math.max(e.time, e.ultReadyAt - 1.2);
        e.skill3ReadyAt = Math.max(e.time, e.skill3ReadyAt - 1.2);
        addFloater(e, e.heroX, HERO_Y - 122, "接球狂熱！技能冷卻 -1.2s", "#4ade80", true);
      }
      addFloater(
        e, e.heroX, HERO_Y - 96,
        orb.value > 0 ? `攻擊 +${orb.value}` : `攻擊 ${orb.value}`,
        orb.value > 0 ? "#7CFC00" : "#ff6b6b", true,
      );
      burst(e, orb.x, orb.y, orb.value > 0 ? "#4ade80" : "#ef4444", 18);
      if (!muted) {
        if (orb.value > 0) beep(660, 0.14, "triangle", 0.07, 990);
        else beep(220, 0.2, "square", 0.07, 110);
      }
      try {
        navigator.vibrate?.(orb.value > 0 ? 25 : [50, 40, 50]);
      } catch {
        // Vibration is decoration.
      }
      continue;
    }
    if (orb.y > H - 16) {
      addFloater(
        e, orb.x, H - 44,
        orb.value > 0 ? `錯過 +${orb.value}` : `躲開 ${orb.value}`,
        orb.value > 0 ? "#ffd23e" : "#b6ff5e",
      );
      if (orb.value < 0 && e.build.dodgeShield) {
        e.shieldCharges = Math.min(2, e.shieldCharges + 1);
        e.rageUntil = e.time + 4;
        addFloater(e, e.heroX, HERO_Y - 96, "閃避成功！護盾＋怒氣", "#7dd3fc", true);
      }
      continue;
    }
    keptOrbs.push(orb);
  }
  e.fallingOrbs = keptOrbs;

  // --- firing
  e.fireAnim = Math.max(0, e.fireAnim - dt * 3.2);
  if (e.time >= e.stunUntil) {
    e.fireTimer -= dt;
    if (e.fireTimer <= 0) {
      const rate = cls.fireRate * e.build.fireRateMul
        * (e.pet?.id === "flowerFairy" || e.pet?.id === "guineaPig"
          ? 1 + (petPower(e.pet.id, e.pet.lv).ratePct * petAuraFactor(e)) / 100 : 1)
        * (e.time < e.catchBuffUntil ? 1.4 : 1)
        * (e.build.comboSurge && e.combo >= 15 ? 1.25 : 1);
      e.fireTimer = 1 / rate;
      e.fireAnim = 1;
      e.dmgStats.basic.casts += 1; // one volley, however many projectiles
      e.volleyCount += 1;
      const n = e.build.projectiles;
      // Multi-shot splits sword-qi into separate crescents too; a wider
      // fan keeps the wide crescents visibly apart instead of stacked.
      const spread = e.cls === "swordsman" ? (e.build.swordLv >= 1 ? 0.24 : 0.16) : 0.12;
      for (let i = 0; i < n; i += 1) {
        const angle = -Math.PI / 2 + (i - (n - 1) / 2) * spread;
        e.projectiles.push({
          x: e.heroX, y: HERO_Y - 58,
          vx: Math.cos(angle) * cls.projectileSpeed,
          vy: Math.sin(angle) * cls.projectileSpeed,
          pierce: e.build.pierce, bounce: e.build.bounce,
          hit: new Set(), dead: false, bounced: 0,
          extraLeft: Math.min(EXTRA_HIT_CAP, e.build.bounce + e.build.pierce),
          dmgMul: [1, 0.92, 0.85, 0.78][i] ?? 0.78, // multi-shot diminishing
        });
      }
      // Per-class qualitative talents: periodic extra side shots.
      if (e.build.classTalent && e.cls === "archer" && e.volleyCount % 6 === 0) {
        for (const dir of [-1, 1]) {
          const angle = -Math.PI / 2 + dir * 0.18;
          e.projectiles.push({
            x: e.heroX, y: HERO_Y - 58,
            vx: Math.cos(angle) * cls.projectileSpeed,
            vy: Math.sin(angle) * cls.projectileSpeed,
            pierce: e.build.pierce, bounce: e.build.bounce,
            hit: new Set(), dead: false, bounced: 0,
            extraLeft: Math.min(EXTRA_HIT_CAP, e.build.bounce + e.build.pierce),
            dmgMul: 0.8,
          });
        }
        addFloater(e, e.heroX, HERO_Y - 122, "獵風連珠！", "#34d399", true);
      }
      if (e.build.classTalent && e.cls === "gunner" && e.volleyCount % 5 === 0) {
        for (const dir of [-1, 1]) {
          const angle = -Math.PI / 2 + dir * 0.05;
          e.projectiles.push({
            x: e.heroX + dir * 10, y: HERO_Y - 58,
            vx: Math.cos(angle) * cls.projectileSpeed,
            vy: Math.sin(angle) * cls.projectileSpeed,
            pierce: e.build.pierce, bounce: e.build.bounce,
            hit: new Set(), dead: false, bounced: 0,
            extraLeft: Math.min(EXTRA_HIT_CAP, e.build.bounce + e.build.pierce),
            dmgMul: 0.7,
          });
        }
        addFloater(e, e.heroX, HERO_Y - 122, "彈藥鏈！", "#f59e0b", true);
      }
      if (e.time - e.lastShotSound > 0.14) {
        e.lastShotSound = e.time;
        playShot(e.cls, muted);
      }
    }
  }

  // --- projectiles
  const atk = currentAttack(e);
  for (const p of e.projectiles) {
    if (p.dead) continue;
    if (p.demonArrow) {
      // Homing: steer toward the locked segment (re-lock with the
      // same demon-first rule if it died mid-flight); no target left
      // on the field means the arrow fizzles instead of wandering.
      let lock = e.segments.find(
        (seg) => seg.id === p.targetId && seg.alive && seg.s > 0 && seg.s < PATH_LEN,
      ) ?? null;
      if (!lock) {
        // The lock died to other damage (a kill by this volley marks
        // the leftover arrows dead for the chase refresh instead):
        // re-lock with the same demon-first / highest-HP rule, and
        // the new lock becomes the round's kill target.
        lock = pickDemonArrowTarget(e);
        if (!lock) { p.dead = true; continue; }
        p.targetId = lock.id;
        if (e.demonArrow && e.demonArrow.volleyId === p.demonVolley) {
          e.demonArrow.targetId = lock.id;
        }
      }
      const lp = pathPos(lock.s);
      const desired = Math.atan2(lp.y - p.y, lp.x - p.x);
      const current = Math.atan2(p.vy, p.vx);
      let turn = desired - current;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      const maxTurn = 10 * dt;
      const ang = current + Math.max(-maxTurn, Math.min(maxTurn, turn));
      p.vx = Math.cos(ang) * DEMON_ARROW_SPEED;
      p.vy = Math.sin(ang) * DEMON_ARROW_SPEED;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    // Homing arrows get a wider leash: their arc can swing past the
    // usual bounds while turning onto the lock.
    const m = p.demonArrow ? 90 : 30;
    if (p.x < -m || p.x > W + m || p.y < -m - 10 || p.y > H + 20) {
      p.dead = true;
      continue;
    }
    let target: Segment | null = null;
    let bestDist = Infinity;
    for (const seg of e.segments) {
      if (!seg.alive || seg.s <= -SEG_R || seg.s >= PATH_LEN || p.hit.has(seg.id)) continue;
      // 獵魔箭 ignores front-row blocking: only its locked segment
      // can be hit, everything in between is flown straight past.
      if (p.demonArrow && seg.id !== p.targetId) continue;
      const pos = pathPos(seg.s);
      const d = Math.hypot(pos.x - p.x, pos.y - p.y);
      if (d < SEG_R + (p.hitRadius ?? (p.petShot ? 9 : basicRadius(e))) && d < bestDist) {
        bestDist = d;
        target = seg;
      }
    }
    if (!target) continue;
    p.hit.add(target.id);
    const wasSteel = target.kind === "steel";
    // Bounce hits decay (70% / 50% / 35%): late-game bounce fills the
    // screen with numbers and clears small segments, but never melts
    // a thick segment the way full-damage homing did.
    const decay = p.bounced === 0 ? 1 : (BOUNCE_DECAY[p.bounced - 1] ?? 0.35);
    // 獵魔箭 deals +50% to the demon it was made to hunt.
    const hitDmg = basicDamage(e) * p.dmgMul * decay
      * (p.demonArrow && target.kind === "demon" ? 1.5 : 1);
    // Multi / pierce / bounce / sword-qi splash: all basic attack.
    // Robot bullets carry source "ult" so they land on the ult row;
    // gatling bullets are skill damage on the extra-skill row.
    if (p.gatling) burst(e, p.x, p.y, "#fbbf24", 4);
    if (p.demonArrow) {
      burst(e, p.x, p.y, target.kind === "demon" ? "#ef4444" : "#fbbf24", 8);
      // % max-HP bonus lands first (so the splash always happens
      // even when the arrow body would finish the target), as its
      // own orange floater above the body's white number. Only this
      // bonus splashes: each immediate neighbour loses half the
      // fraction of its OWN max HP (1.5% per arrow, 9% over the
      // full 6-arrow strike; the target takes 3% per arrow, 18%
      // total, plus every arrow's full body damage), each arrow's
      // bonus capped at DEMON_ARROW_BONUS_CAP_MUL x attack
      // (neighbours at half the cap). The arrow body below stays
      // strictly single-target.
      const pct = p.demonPct ?? DEMON_ARROW_PCT;
      const cap = p.demonCap ?? DEMON_ARROW_BONUS_CAP_MUL * currentAttack(e);
      const idx = p.demonIdx ?? 0;
      const tp = pathPos(target.s);
      // All arrows land together: stagger each arrow's pair of
      // floaters by its index so the six body numbers and six %
      // numbers stay readable instead of stacking into one blob.
      damageSegment(e, target, Math.min(target.maxHp * pct, cap), {
        raw: true, source: "extra", floaterColor: "#fb923c",
        hitPos: { x: tp.x + (idx - 2.5) * 16, y: tp.y - 34 - idx * 12 },
      });
      demonNeighborSplash(e, target, pct, idx, cap);
      damageSegment(e, target, hitDmg, {
        skill: p.skill, source: p.source ?? "basic",
        hitPos: { x: tp.x + (idx - 2.5) * 16, y: tp.y + 8 - idx * 12 },
      });
      // Chase refresh: this round's arrows killed their lock, so the
      // skill refreshes into another full round (same shot count,
      // same demon-first / highest-HP lock) once the strike演出
      // ends, up to DEMON_ARROW_CHASE_MAX chase rounds; a round
      // that fails to kill, or a kill on the last chase round,
      // starts the cooldown instead. The not-yet-landed arrows are
      // consumed by the refresh (the chase round replaces them at
      // full count), but their % splash still discharges onto the
      // dead lock's neighbours so the splash total never shrinks.
      if (!target.alive && e.demonArrow && e.demonArrow.volleyId === p.demonVolley && !e.demonArrow.killed) {
        e.demonArrow.killed = true;
        for (const rest of e.projectiles) {
          if (rest === p || rest.dead || !rest.demonArrow || rest.demonVolley !== p.demonVolley) continue;
          rest.dead = true;
          burst(e, rest.x, rest.y, "#c4b5fd", 6);
          demonNeighborSplash(e, target, rest.demonPct ?? pct, rest.demonIdx ?? 0, rest.demonCap ?? cap);
        }
        addFloater(
          e, tp.x, tp.y - 72,
          e.demonArrow.chain < DEMON_ARROW_CHASE_MAX
            ? "獵魔箭擊殺！追擊刷新"
            : "獵魔箭擊殺！追擊已達上限",
          "#f87171", true,
        );
        if (!muted) beep(1568, 0.18, "triangle", 0.07, 2349);
      }
    } else {
      damageSegment(e, target, hitDmg, { skill: p.skill, source: p.source ?? "basic" });
    }
    if (p.splashRadius) {
      // Robot bullet splash: neighbours within the small radius take
      // the same damage as the direct hit (no chain reactions).
      const tp = pathPos(target.s);
      burst(e, tp.x, tp.y, "#fbbf24", 8);
      for (const other of [...e.segments]) {
        if (other === target || !other.alive || other.s <= -SEG_R || other.s >= PATH_LEN) continue;
        if (p.hit.has(other.id)) continue;
        const pos = pathPos(other.s);
        if (Math.hypot(pos.x - tp.x, pos.y - tp.y) <= p.splashRadius) {
          p.hit.add(other.id);
          damageSegment(e, other, hitDmg, { noChain: true, source: p.source ?? "basic" });
        }
      }
    }
    if (e.cls === "mage" && e.build.classTalent && !p.source && !wasSteel) {
      // 元素共鳴: the magic orb resonates into the nearest other segment.
      const tp = pathPos(target.s);
      let next: Segment | null = null;
      let nd = 170;
      for (const seg of e.segments) {
        if (!seg.alive || seg.s <= 0 || seg.s >= PATH_LEN || p.hit.has(seg.id)) continue;
        const pos = pathPos(seg.s);
        const d = Math.hypot(pos.x - tp.x, pos.y - tp.y);
        if (d < nd) { nd = d; next = seg; }
      }
      if (next) {
        const np = pathPos(next.s);
        e.chainFx.push({ pts: [tp, np], until: e.time + 0.18 });
        damageSegment(e, next, hitDmg * 0.4, { noChain: true, source: "basic" });
      }
    }
    if (e.cls === "swordsman" && e.build.swordLv >= 1 && !p.petShot) {
      // Sword-qi sweep (from the first enhancement): the wide crescent
      // also cuts the two nearest other segments, so one shot always
      // lands on three segments. Each multi-shot crescent does this
      // independently.
      const tp = pathPos(target.s);
      const others = e.segments
        .filter((seg) => seg.alive && seg.s > -SEG_R && seg.s < PATH_LEN && !p.hit.has(seg.id))
        .map((seg) => {
          const pos = pathPos(seg.s);
          return { seg, d: Math.hypot(pos.x - tp.x, pos.y - tp.y) };
        })
        .filter((o) => o.d <= SWORD_QI_SPLASH_MAX_DIST)
        .sort((a, b) => a.d - b.d)
        .slice(0, e.build.classTalent ? 4 : SWORD_QI_SPLASH_TARGETS);
      for (const o of others) {
        p.hit.add(o.seg.id);
        damageSegment(e, o.seg, hitDmg * (SWORD_QI_SPLASH_MUL[e.build.swordLv] ?? 0.2), { source: "basic" });
      }
      burst(e, tp.x, tp.y, "#f87171", 6);
    }
    if (wasSteel && !p.laser) {
      // Steel stops every projectile outright (gatling bullets too,
      // though they deal full skill damage to it first) — except the
      // flying-robot laser, which pierces without limit, steel
      // included (it still takes the steel damage reduction, so it
      // stays exactly 3x a shell there too).
      p.dead = true;
      if (!p.skill) {
        const pos = pathPos(target.s);
        addFloater(e, pos.x, pos.y - 34, "鋼鐵・減傷", "#cbd5e1");
      }
      continue;
    }
    // Bounce and pierce share one extra-hit budget per projectile
    // (EXTRA_HIT_CAP), so bounce 3 + pierce 3 still means at most
    // 4 hits per projectile — multi + bounce + pierce cannot stack
    // multiplicatively. Steel already stopped the projectile above.
    if (p.extraLeft > 0 && p.bounce > 0) {
      let next: Segment | null = null;
      let nd = 190;
      for (const seg of e.segments) {
        if (!seg.alive || seg.s <= 0 || p.hit.has(seg.id)) continue;
        const pos = pathPos(seg.s);
        const d = Math.hypot(pos.x - p.x, pos.y - p.y);
        if (d < nd) {
          nd = d;
          next = seg;
        }
      }
      if (next) {
        const pos = pathPos(next.s);
        const ang = Math.atan2(pos.y - p.y, pos.x - p.x);
        p.vx = Math.cos(ang) * cls.projectileSpeed;
        p.vy = Math.sin(ang) * cls.projectileSpeed;
        p.bounce -= 1;
        p.bounced += 1;
        p.extraLeft -= 1;
        continue;
      }
    }
    if (p.extraLeft > 0 && p.pierce > 0) {
      p.pierce -= 1;
      p.extraLeft -= 1;
      continue;
    }
    p.dead = true;
  }
  e.projectiles = e.projectiles.filter((p) => !p.dead);

  // --- archer 獵魔箭 (auto-cast extra skill), user's 12-frame
  //演出: 6 arrows are summoned one by one over the circle at the
  // hero (frames 1-4), dive together into the vortex portals
  // (frames 5-6, 異空間), then reappear beside the locked target —
  // demons first, otherwise the highest-HP segment — and strike it
  // all at once (frames 7-12). The converging arrows ignore front-row
  // blocking and only hit their lock. Each arrow also deals true
  // damage of 3% of the target's max HP (6 arrows = 18% total),
  // capped per arrow at DEMON_ARROW_BONUS_CAP_MUL x attack, and
  // each neighbour loses 1.5% of its own max HP per arrow (9%
  // total, capped at half); only that bonus splashes. Chase
  // refresh: a round that kills its lock refreshes into another
  // full round (same shot count, same demon-first / highest-HP
  // priority), at most DEMON_ARROW_CHASE_MAX chase rounds; the
  // cooldown starts when a round ends without the kill or the
  // chase cap is reached, so extraReadyAt is set at round
  // resolution below, never at cast. Enhancements: damage
  // x1.5/layer and +0.6% bonus/layer; +1 arrow (chase rounds
  // included) and cooldown -8% per up layer.
  if (e.cls === "archer" && e.build.hasExtra && !e.demonArrow
    && (e.time >= e.extraReadyAt || e.demonChasePending > 0)) {
    const first = pickDemonArrowTarget(e);
    if (first) {
      const fp = pathPos(first.s);
      const chain = e.demonChasePending;
      e.demonChasePending = 0;
      e.demonVolleySeq += 1;
      e.demonArrow = {
        phase: "summon",
        start: e.time,
        shots: DEMON_ARROW_SHOTS + e.build.extraUpLv,
        dmgMul: DEMON_ARROW_DMG_MUL * layerMul("extra", e.build.extraDmgLv),
        pct: DEMON_ARROW_PCT + DEMON_ARROW_PCT_PER_LV * e.build.extraDmgLv,
        cap: DEMON_ARROW_BONUS_CAP_MUL * currentAttack(e),
        targetId: first.id,
        x: fp.x, y: fp.y,
        volleyId: e.demonVolleySeq,
        chain,
        killed: false,
      };
      e.dmgStats.extra.casts += 1;
      const lockText = first.kind === "demon" ? "鎖定惡魔！" : "鎖定！";
      addFloater(
        e, fp.x, fp.y - 56,
        chain > 0 ? `獵魔箭追擊 ${chain}/${DEMON_ARROW_CHASE_MAX}・${lockText}` : `獵魔箭・${lockText}`,
        "#f87171", true,
      );
      if (!muted) beep(1318, 0.16, "triangle", 0.06, 1975);
    }
    // No segment on the field: hold the cast (and any refreshed
    // chase) until one enters — no cooldown is burned waiting.
  }
  if (e.demonArrow) {
    const v = e.demonArrow;
    const t = e.time - v.start;
    if (v.phase === "summon" && t >= DEMON_SUMMON_T) {
      v.phase = "portal";
      v.start = e.time;
      if (!muted) beep(880, 0.3, "sine", 0.06, 220);
    } else if (v.phase === "portal" && t >= DEMON_PORTAL_T) {
      // Re-lock at strike time: the original target may have died
      // while the arrows were in the vortex.
      const lock = pickDemonArrowTarget(e);
      if (!lock) {
        // Everything died while the arrows were in the vortex: the
        // round never struck, so it neither chains nor starts the
        // cooldown — a chase round stays pending for the next
        // segment to enter, a normal cast simply retries.
        if (v.chain > 0) e.demonChasePending = v.chain;
        e.demonArrow = null;
      } else {
        v.phase = "strike";
        v.start = e.time;
        v.targetId = lock.id;
        const lp = pathPos(lock.s);
        v.x = lp.x; v.y = lp.y;
        // All arrows reappear around the target and converge at the
        // same moment — same radius, same speed, simultaneous hit.
        for (let i = 0; i < v.shots; i += 1) {
          const spread = v.shots > 1 ? i / (v.shots - 1) : 0.5;
          const ang = Math.PI * (1.08 + spread * 0.84); // fan over the top
          const sx = lp.x + Math.cos(ang) * 108;
          const sy = lp.y + Math.sin(ang) * 108;
          const dir = Math.atan2(lp.y - sy, lp.x - sx);
          e.projectiles.push({
            x: sx, y: sy,
            vx: Math.cos(dir) * DEMON_ARROW_SPEED,
            vy: Math.sin(dir) * DEMON_ARROW_SPEED,
            pierce: 0, bounce: 0, hit: new Set(), dead: false, bounced: 0,
            extraLeft: 0,
            source: "extra",
            skill: true,
            demonArrow: true,
            targetId: lock.id,
            demonVolley: v.volleyId,
            demonPct: v.pct,
            demonCap: v.cap,
            demonIdx: i,
            hitRadius: 12,
            dmgMul: v.dmgMul,
          });
          burst(e, sx, sy, "#c4b5fd", 5);
        }
        e.shake = Math.max(e.shake, 0.12);
        if (!muted) beep(1760, 0.12, "triangle", 0.06, 880);
      }
    } else if (v.phase === "strike") {
      const lock = e.segments.find((seg) => seg.id === v.targetId && seg.alive);
      if (lock) { const lp = pathPos(lock.s); v.x = lp.x; v.y = lp.y; }
      // Round resolution waits for the strike演出 to finish AND
      // every arrow of the round to land or fizzle (arrows re-locked
      // after other damage killed the original target can fly past
      // the演出). Killed the lock and chase rounds remain: refresh
      // into a chase round of the same shot count, cast on the next
      // step against the next demon-first / highest-HP target — or
      // held pending if the field is momentarily empty. No kill, or
      // the kill landed on the last chase round
      // (DEMON_ARROW_CHASE_MAX): only now does the cooldown start,
      // so the skill can never chain for a whole run.
      const arrowsOut = e.projectiles.some(
        (p) => p.demonArrow && !p.dead && p.demonVolley === v.volleyId,
      );
      if (t >= DEMON_STRIKE_T && !arrowsOut) {
        if (v.killed && v.chain < DEMON_ARROW_CHASE_MAX) {
          e.demonChasePending = v.chain + 1;
          e.extraReadyAt = e.time;
        } else {
          if (v.killed) {
            addFloater(e, v.x, v.y - 72, "追擊上限・獵魔箭冷卻", "#fca5a5", true);
          }
          e.demonChasePending = 0;
          e.extraReadyAt = e.time + (cls.extraSkill?.cooldown ?? 16) * Math.pow(0.92, e.build.extraUpLv);
        }
        e.demonArrow = null;
      }
    }
  }

  // --- mage chain lightning (auto-cast extra skill): strikes the
  // frontmost segment then jumps to the nearest unhit segment
  // within 175px (front-zone segments first while any are in
  // range — chainNext), up to 6 segments, damage decaying 12%
  // per jump.
  if (e.cls === "mage" && e.build.hasExtra && e.time >= e.extraReadyAt) {
    const front = frontmostSeg(
      e.segments.filter((seg) => seg.alive && seg.s > 0 && seg.s < PATH_LEN),
    );
    if (front) {
      e.extraReadyAt = e.time + (cls.extraSkill?.cooldown ?? 7) * Math.pow(0.8, e.build.extraUpLv);
      e.dmgStats.extra.casts += 1;
      const pts: Array<{ x: number; y: number }> = [{ x: e.heroX, y: HERO_Y - 84 }];
      const hitIds = new Set<number>();
      let cur: Segment | null = front;
      for (let jump = 0; jump < 6 && cur; jump += 1) {
        const pos = pathPos(cur.s);
        pts.push({ x: pos.x, y: pos.y });
        hitIds.add(cur.id);
        burst(e, pos.x, pos.y, "#c4b5fd", 5);
        damageSegment(
          e, cur,
          atk * 3.4 * layerMul("extra", e.build.extraDmgLv) * Math.pow(0.88, jump),
          { skill: true, source: "extra" },
        );
        cur = chainNext(e, pos, hitIds);
      }
      e.chainFx.push({ pts, until: e.time + 0.28 });
      const fp = pathPos(front.s);
      addFloater(e, fp.x, fp.y - 52, "閃電鏈", "#c4b5fd", true);
      if (!muted) beep(2093, 0.14, "square", 0.04, 880);
    }
  }

  // --- gunner 格林機關槍 (auto-cast extra skill): plants a turret
  // at the densest straight column and, after a short spin-up,
  // fires programmatic tracer bullets up a lane about 3-5 segments
  // wide for several seconds. Every bullet flies on its own, can
  // pierce one extra segment, and floats its own damage number —
  // no instant column hit. Enhancements: damage x1.5/layer;
  // duration +0.6s, width +22px and cooldown -8% per up layer.
  // Front-priority override: while any enemy is in the front zone
  // the column must cover the frontmost enemy (candidate columns
  // only from front-zone segments near its x) and the turret fires
  // immediately instead of holding for a denser back column.
  if (e.cls === "gunner" && e.build.hasExtra && e.time >= e.extraReadyAt && !e.gatling) {
    const halfWidth = 58 + e.build.extraUpLv * 11;
    const onField = e.segments.filter((seg) => seg.alive && seg.s > 0 && seg.s < PATH_LEN);
    const front = frontZoneSegs(e);
    const frontmost = frontmostSeg(front);
    const candidates = frontmost
      ? front.filter(
        (seg) => Math.abs(pathPos(seg.s).x - pathPos(frontmost.s).x) <= halfWidth,
      )
      : onField;
    let bestX: number | null = null;
    let bestScore = -1;
    let bestCount = 0;
    for (const seg of candidates) {
      const cx = Math.max(76, Math.min(W - 76, pathPos(seg.s).x));
      let count = 0;
      let frontness = 0;
      for (const other of onField) {
        const pos = pathPos(other.s);
        if (Math.abs(pos.x - cx) <= halfWidth + SEG_R && pos.y < HERO_Y) {
          count += 1;
          frontness += other.s / PATH_LEN;
        }
      }
      const score = count + frontness * 0.35;
      if (score > bestScore) {
        bestScore = score;
        bestX = cx;
        bestCount = count;
      }
    }
    // Hold fire until the lane is worth it (or almost nothing is
    // left), instead of burning the cooldown on a lone segment.
    // Front zone active: never hold — the head is already in the
    // lower lanes and needs the barrage now.
    if (bestX !== null && (front.length > 0 || bestCount >= 3 || onField.length <= 6)) {
      const duration = 3.6 + e.build.extraUpLv * 0.6;
      e.gatling = {
        x: bestX,
        start: e.time,
        fireUntil: e.time + GATLING_SPINUP_T + duration,
        nextShot: e.time + GATLING_SPINUP_T,
        halfWidth,
        dmgMul: 0.7 * layerMul("extra", e.build.extraDmgLv),
      };
      e.extraReadyAt = e.time + (cls.extraSkill?.cooldown ?? 12) * Math.pow(0.92, e.build.extraUpLv);
      e.dmgStats.extra.casts += 1;
      addFloater(e, bestX, GATLING_MUZZLE_Y - 64, "格林機關槍", "#fbbf24", true);
      burst(e, bestX, GATLING_BASE_Y - 6, "#d6c9a8", 14);
      if (!muted) preloadGatlingAudio(); // real M134 recording starts with the first bullet
    }
  }
  if (e.gatling) {
    const g = e.gatling;
    while (e.time >= g.nextShot && g.nextShot <= g.fireUntil) {
      g.nextShot += GATLING_SHOT_T;
      // Fan from the muzzle so the barrage reaches its full
      // 3-5-segment width by the dragon rows, straight up the lane.
      const spread = Math.atan2(g.halfWidth, 400);
      const angle = -Math.PI / 2 + (Math.random() * 2 - 1) * spread;
      e.projectiles.push({
        x: g.x + (Math.random() * 10 - 5),
        y: GATLING_MUZZLE_Y - 6,
        vx: Math.cos(angle) * 840,
        vy: Math.sin(angle) * 840,
        pierce: 1, bounce: 0, hit: new Set(), dead: false, bounced: 0,
        extraLeft: 1,
        source: "extra",
        skill: true,
        gatling: true,
        hitRadius: 7,
        dmgMul: g.dmgMul,
      });
      // Shell casing kicked out sideways + a lick of muzzle sparks.
      const side = Math.random() < 0.5 ? -1 : 1;
      e.particles.push({
        x: g.x + side * 14, y: GATLING_BASE_Y - 74,
        vx: side * (55 + Math.random() * 70), vy: -30 - Math.random() * 50,
        until: e.time + 0.55, color: "#e7b958", r: 2.2,
      });
      burst(e, g.x, GATLING_MUZZLE_Y - 10, "#fbbf24", 2);
      e.shake = Math.max(e.shake, 0.05);
      // The recorded roar (syncGatlingAudio) is the gatling's own
      // channel; it must not touch the basic attack's throttle —
      // pistol shots keep sounding underneath the barrage.
    }
    // Cooldown smoke frames play out, then the turret is gone.
    if (e.time >= g.fireUntil + 0.45) e.gatling = null;
  }

  // --- flying robots (gunner ult): TWO drones, same cadence as
  // before (one volley every ROBOT_VOLLEY_T). Each robot fires
  // THREE shots per volley: a basic shell from its left barrel, a
  // basic shell from its right barrel and a laser down the middle
  // — 6 projectiles per volley across both robots. The laser deals
  // ROBOT_LASER_DMG_MUL (3x) a shell's damage and pierces without
  // limit, steel included. All of it counts on the ult row.
  if (e.time < e.robotsUntil - 0.52 && e.time >= e.robotFireAt) {
    e.robotFireAt = e.time + ROBOT_VOLLEY_T;
    e.robotShotCount += 1;
    // Front-priority: while any enemy is in the front zone both
    // robots shoot the frontmost segment; otherwise each robot
    // takes the segment nearest itself, as before.
    const frontTarget = frontmostSeg(frontZoneSegs(e));
    for (const dir of [-1, 1]) {
      const rx = e.heroX + dir * 54;
      const ry = HERO_Y - 96 + Math.sin(e.time * 6 + dir) * 5;
      let nearest: Segment | null = frontTarget;
      if (!nearest) {
        let nd = Infinity;
        for (const seg of e.segments) {
          if (!seg.alive || seg.s <= 0 || seg.s >= PATH_LEN) continue;
          const pos = pathPos(seg.s);
          const d = Math.hypot(pos.x - rx, pos.y - ry);
          if (d < nd) { nd = d; nearest = seg; }
        }
      }
      if (nearest) {
        const pos = pathPos(nearest.s);
        const ang = Math.atan2(pos.y - ry, pos.x - rx);
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        // Muzzle the firing frames show; the three barrels sit
        // across it — left shell, centre laser, right shell — all
        // flying parallel at the target so none of them whiffs.
        const mx = rx + dir * 34;
        const my = ry + 4;
        const shellMul = ROBOT_SHELL_DMG_MUL * layerMul("ult", e.build.ultDmgLv);
        for (const side of [-1, 1]) {
          e.projectiles.push({
            x: mx - sin * ROBOT_BARREL_OFFSET * side,
            y: my + cos * ROBOT_BARREL_OFFSET * side,
            vx: cos * 640, vy: sin * 640,
            pierce: 0, bounce: 0, hit: new Set(), dead: false, bounced: 0, extraLeft: 0,
            source: "ult",
            splashRadius: 38,
            dmgMul: shellMul, // robot shells scaled with HP raise
          });
        }
        e.projectiles.push({
          x: mx, y: my,
          vx: cos * 1150, vy: sin * 1150,
          // Infinite pierce: the budget never runs out and steel
          // does not stop it (see the wasSteel exemption above).
          pierce: Infinity, bounce: 0, hit: new Set(), dead: false, bounced: 0,
          extraLeft: Infinity,
          source: "ult",
          laser: true,
          hitRadius: 10,
          // 3x one shell, scaling with the same ult damage layers.
          dmgMul: shellMul * ROBOT_LASER_DMG_MUL,
        });
        burst(e, mx, my, "#22d3ee", 6);
      }
    }
    // Lasers fire every volley; sound only every other one so the
    // high zap does not turn into a constant screech.
    if (e.robotShotCount % 2 === 0 && !muted) beep(1568, 0.12, "sawtooth", 0.03, 2093);
    if (!muted && e.time - e.lastRobotSound > 0.2) {
      e.lastRobotSound = e.time;
      beep(240, 0.05, "square", 0.03, 120);
    }
  }

  // --- grenades: hand pulls the pin and throws, the grenade arcs
  // over, lands, then the flash frame detonates — blast damage lands
  // exactly when the explosion flash shows, and the mushroom/smoke
  // frames play out after it.
  for (const g of e.grenades) {
    if (!g.hitDone && e.time >= g.start + GRENADE_HIT_T) {
      g.hitDone = true;
      burst(e, g.tx, g.ty, "#f59e0b", 30);
      e.shake = Math.max(e.shake, 0.22);
      if (!muted) beep(90, 0.3, "sawtooth", 0.1, 40);
      const dmg = atk * 5.2 * layerMul("skill2", e.build.skill2DmgLv); // buffed: grenade cast total lagged the sustained zones
      for (const seg of e.segments) {
        if (!seg.alive || seg.s <= 0) continue;
        const pos = pathPos(seg.s);
        if (Math.hypot(pos.x - g.tx, pos.y - g.ty) <= g.radius + SEG_R) {
          damageSegment(e, seg, dmg, { skill: true, source: "skill2" });
        }
      }
    }
  }
  e.grenades = e.grenades.filter((g) => e.time < g.start + GRENADE_END_T);

  // --- mage meteor: telegraph frames fall over the densest spot, then
  // the impact frame detonates ONE area blast. Single-hit coefficient
  // 6.0x attack (old sustained zone totalled 0.45 x 12 ticks = 5.4x on
  // a segment that stayed the whole 3s), damage talent stacks x1.65
  // per layer as before, and each area layer adds +22% damage on top
  // of the wider radius — that replaces the old zone's +0.7s duration
  // per area layer, so every enhancement level totals at least the
  // old full-duration damage, delivered in one hit.
  for (const m of e.meteors) {
    if (!m.hitDone && e.time >= m.start + METEOR_HIT_T) {
      m.hitDone = true;
      burst(e, m.x, m.y, "#fb923c", 42);
      burst(e, m.x, m.y, "#fde68a", 24);
      e.shake = Math.max(e.shake, 0.3);
      if (!muted) beep(70, 0.45, "sawtooth", 0.12, 32);
      const dmg = atk * 6.0
        * layerMul("skill2", e.build.skill2DmgLv)
        * (1 + 0.22 * e.build.skill2AreaLv);
      for (const seg of [...e.segments]) {
        if (!seg.alive || seg.s <= 0) continue;
        const pos = pathPos(seg.s);
        if (Math.hypot(pos.x - m.x, pos.y - m.y) <= m.radius + SEG_R) {
          damageSegment(e, seg, dmg, { skill: true, source: "skill2" });
        }
      }
    }
  }
  e.meteors = e.meteors.filter((m) => e.time < m.start + METEOR_END_T);

  // Skill 2 / skill 3 / ult are manual buttons now (timing matters);
  // only the extra skills （獵魔箭 / 格林機關槍 / 閃電鏈） stay automatic.
  for (const zone of e.zones) {
    if (e.time < zone.until && e.time >= zone.tickAt) {
      zone.tickAt = e.time + 0.25;
      // Sustained zone ticks every 0.25s. Archer 箭雨 tick 0.52 ->
      // ARROW_RAIN_TICK_MUL with diminishing damage layers
      // (+55/47/39/31/23%) after a rain-stacked build dealt 81% of
      // a ch.10 clear and pinned the dragon at the entrance;
      // swordsman 萬劍訣 keeps 0.42 with +65/55/45/35/25% layers.
      // See ARROW_RAIN_* / DMG_LAYERS in game.ts.
      const mul = zone.slow ? 0.3 : zone.kind === "archer" ? ARROW_RAIN_TICK_MUL : 0.42;
      const skillMul = layerMul(
        zone.kind === "archer" ? "rain" : "skill2",
        e.build.skill2DmgLv,
      );
      for (const seg of [...e.segments]) {
        if (!seg.alive || seg.s <= 0) continue;
        const pos = pathPos(seg.s);
        if (Math.hypot(pos.x - zone.x, pos.y - zone.y) <= zone.radius + SEG_R) {
          if (zone.slow) seg.slowUntil = Math.max(seg.slowUntil, e.time + 0.6);
          damageSegment(e, seg, atk * mul * skillMul * (zone.slow ? layerMul("skill3", e.build.skill3Lv) : 1), { skill: true, source: zone.source });
        }
      }
    }
    // Rain of individual weapons: a new arrow/sword drops at a random
    // spot inside the array every ~0.05s, falls fast, sticks in the
    // ground for a moment, then fades. Purely the visual for the tick
    // damage above — balance unchanged.
    while (e.time >= zone.dropAt && zone.dropAt < zone.until - 0.15) {
      zone.dropAt += 0.05;
      const ang = Math.random() * Math.PI * 2;
      const rr = Math.sqrt(Math.random()) * zone.radius * 0.92;
      const groundX = zone.x + Math.cos(ang) * rr;
      const groundY = zone.y + Math.sin(ang) * rr * 0.82;
      zone.drops.push({
        groundX, groundY,
        y: groundY - 150 - Math.random() * 80,
        vy: 580 + Math.random() * 260,
        scale: 0.78 + Math.random() * 0.4,
        tilt: (Math.random() - 0.5) * (zone.kind === "archer" ? 0.1 : 0.22),
        landedAt: 0,
      });
    }
    for (const drop of zone.drops) {
      if (drop.landedAt > 0) continue;
      drop.vy += 950 * dt;
      drop.y += drop.vy * dt;
      if (drop.y >= drop.groundY) {
        drop.y = drop.groundY;
        drop.landedAt = e.time;
        burst(e, drop.groundX, drop.groundY, zone.kind === "archer" ? "#7dd3fc" : "#a5f3fc", 3);
      }
    }
    zone.drops = zone.drops.filter((d) => d.landedAt === 0 || e.time < d.landedAt + 0.55);
  }
  // Keep the zone alive until its last weapons have landed and faded.
  e.zones = e.zones.filter((z) => e.time < z.until || z.drops.length > 0);

  // --- 御劍劍陣: the mother array races at the first enemy (steering
  // toward the nearest on-field segment so a moving dragon cannot
  // simply sidestep it); on contact its touching swords slash, then
  // it splits into three sub-arrays that roam fast and diagonally,
  // bouncing irregularly off the walls, each dissipating after its
  // own SWORD_ARRAY_BOUNCE_MAX-th rebound. Movement is sub-stepped
  // so a fast array can neither tunnel through a wall nor skip over
  // a segment between frames.
  if (e.swordArrays.length > 0) {
    const power = layerMul("skill3", e.build.skill3Lv);
    const slash = (arr: SwordArray, i: number, seg: Segment, sx: number, sy: number) => {
      e.swordArrayHitAt.set((arr.id * 16 + i) * 1000000 + seg.id, e.time + 0.45);
      burst(e, sx, sy, "#7dd3fc", 7);
      damageSegment(e, seg, atk * SWORD_ARRAY_DMG_MUL * power, {
        skill: true, source: "skill3", hitPos: { x: sx, y: sy },
      });
    };
    const survivors: SwordArray[] = [];
    for (const arr of e.swordArrays) {
      const { count, radius, spin, speed } = swordArrayParams(e, arr.split);
      const minX = radius + 8;
      const maxX = W - radius - 8;
      const minY = radius + 8;
      const maxY = H - radius - 8;
      const subSteps = Math.max(1, Math.ceil((speed * dt) / 12));
      const sdt = dt / subSteps;
      let alive = true;
      let spawned: SwordArray[] = [];
      if (arr.dissipateAt > 0 && e.time >= arr.dissipateAt) {
        // The grace flight after the final rebound is over.
        burst(e, arr.x, arr.y, "#7dd3fc", 26);
        burst(e, arr.x, arr.y, "#e0f2fe", 14);
        addFloater(e, arr.x, arr.y - radius - 14, "劍陣消散", "#7dd3fc", true);
        if (!muted) beep(880, 0.2, "sawtooth", 0.045, 220);
        alive = false;
      }
      for (let step = 0; step < subSteps && alive; step += 1) {
        if (!arr.split) {
          // Mother array: steer toward the nearest enemy still on
          // the field (the first enemy it will touch) — or, while
          // any enemy is in the front zone, straight at the
          // frontmost segment, so it splits on the front line
          // instead of the denser back rows. If the field emptied
          // under it, it keeps its heading and the safety timeout
          // below dissipates it instead of roaming forever.
          let target: Segment | null = frontmostSeg(frontZoneSegs(e));
          if (!target) {
            let targetDist = Infinity;
            for (const seg of e.segments) {
              if (!seg.alive || seg.s <= 0 || seg.s >= PATH_LEN) continue;
              const pos = pathPos(seg.s);
              const d = Math.hypot(pos.x - arr.x, pos.y - arr.y);
              if (d < targetDist) { targetDist = d; target = seg; }
            }
          }
          if (target) {
            const pos = pathPos(target.s);
            const want = Math.atan2(pos.y - arr.y, pos.x - arr.x);
            const have = Math.atan2(arr.vy, arr.vx);
            let turn = want - have;
            while (turn > Math.PI) turn -= Math.PI * 2;
            while (turn < -Math.PI) turn += Math.PI * 2;
            const maxTurn = 3.4 * sdt;
            const ang = have + Math.max(-maxTurn, Math.min(maxTurn, turn));
            arr.vx = Math.cos(ang) * speed;
            arr.vy = Math.sin(ang) * speed;
          }
        }
        arr.angle += spin * sdt;
        arr.x += arr.vx * sdt;
        arr.y += arr.vy * sdt;
        let hitLeft = false;
        let hitRight = false;
        let hitTop = false;
        let hitBottom = false;
        if (arr.x < minX) { arr.x = minX; arr.vx = Math.abs(arr.vx); hitLeft = true; }
        else if (arr.x > maxX) { arr.x = maxX; arr.vx = -Math.abs(arr.vx); hitRight = true; }
        if (arr.y < minY) { arr.y = minY; arr.vy = Math.abs(arr.vy); hitTop = true; }
        else if (arr.y > maxY) { arr.y = maxY; arr.vy = -Math.abs(arr.vy); hitBottom = true; }
        if (hitLeft || hitRight || hitTop || hitBottom) {
          if (arr.split && arr.dissipateAt === 0) {
            // Each sub-array counts its own rebounds — one per wall
            // contact event, so a corner is a single rebound, never
            // two. Completing the SWORD_ARRAY_BOUNCE_MAX-th rebound
            // starts a short grace flight (so that last rebound is
            // actually seen) and then it dissipates: six full
            // rebounds, not five and gone on the sixth wall.
            arr.wallHits += 1;
            if (arr.wallHits >= SWORD_ARRAY_BOUNCE_MAX) {
              arr.dissipateAt = e.time + 0.35;
            }
          }
          // Irregular rebound: reflect, then veer by a random angle
          // so the path never settles into a predictable loop,
          // keeping both components clearly diagonal and pointed
          // back inside. (The mother array just bounces and keeps
          // seeking; only sub-arrays count wall contacts.)
          const veer = (0.18 + Math.random() * 0.26) * (Math.random() < 0.5 ? -1 : 1);
          const cos = Math.cos(veer);
          const sin = Math.sin(veer);
          const vx = arr.vx * cos - arr.vy * sin;
          const vy = arr.vx * sin + arr.vy * cos;
          arr.vx = vx;
          arr.vy = vy;
          if (hitLeft) arr.vx = Math.abs(arr.vx);
          if (hitRight) arr.vx = -Math.abs(arr.vx);
          if (hitTop) arr.vy = Math.abs(arr.vy);
          if (hitBottom) arr.vy = -Math.abs(arr.vy);
          const floor = speed * 0.38;
          if (Math.abs(arr.vx) < floor) arr.vx = Math.sign(arr.vx || 1) * floor;
          if (Math.abs(arr.vy) < floor) arr.vy = Math.sign(arr.vy || 1) * floor;
          const mag = Math.hypot(arr.vx, arr.vy) || 1;
          arr.vx = (arr.vx / mag) * speed;
          arr.vy = (arr.vy / mag) * speed;
          burst(e, arr.x, arr.y, "#7dd3fc", 10);
          if (arr.split) {
            addFloater(
              e, arr.x, arr.y - radius - 14,
              `劍陣反彈 ${arr.wallHits}/${SWORD_ARRAY_BOUNCE_MAX}`, "#7dd3fc",
            );
          }
          if (!muted) beep(1320, 0.1, "triangle", 0.04, 1760);
        }
        if (!arr.split) {
          // First-enemy contact: a sword touching a segment, or the
          // formation centre reaching it (swords ride the ring, so a
          // segment dead-centre is between blades). Touching swords
          // each slash their segment first — per-sword damage and
          // floaters, never one shared hit — then the mother splits.
          let firstSeg: Segment | null = null;
          let firstSword = 0;
          let firstSx = arr.x;
          let firstSy = arr.y;
          let slashed = 0;
          for (let i = 0; i < count; i += 1) {
            const a = arr.angle + (i / count) * Math.PI * 2;
            const sx = arr.x + Math.cos(a) * radius;
            const sy = arr.y + Math.sin(a) * radius * 0.82;
            for (const seg of [...e.segments]) {
              if (!seg.alive || seg.s <= 0 || seg.s >= PATH_LEN) continue;
              const pos = pathPos(seg.s);
              const swordTouch = Math.hypot(pos.x - sx, pos.y - sy) <= 38;
              const centreTouch = Math.hypot(pos.x - arr.x, pos.y - arr.y) <= radius + 14;
              if (!swordTouch && !centreTouch) continue;
              if (!firstSeg) {
                firstSeg = seg; firstSword = i; firstSx = sx; firstSy = sy;
              }
              if (swordTouch) {
                slash(arr, i, seg, sx, sy);
                slashed += 1;
              }
            }
          }
          if (firstSeg) {
            // Centre-only contact: the nearest blade still lands
            // the opening slash on that first enemy.
            if (slashed === 0 && firstSeg.alive) {
              slash(arr, firstSword, firstSeg, firstSx, firstSy);
            }
            spawned = splitSwordArray(e, arr, muted);
            alive = false;
            break;
          }
          if (e.time - arr.bornAt > 5) {
            burst(e, arr.x, arr.y, "#7dd3fc", 20);
            addFloater(e, arr.x, arr.y - radius - 14, "劍陣未碰到敵人，消散", "#7dd3fc", true);
            alive = false;
            break;
          }
          continue;
        }
        // Sub-array: every sword slashes on its own. The hit
        // cooldown is per (sub-array, sword, segment), so a segment
        // touched by several swords — or by two sub-arrays at once —
        // takes that many hits with that many floaters.
        for (let i = 0; i < count; i += 1) {
          const a = arr.angle + (i / count) * Math.PI * 2;
          const sx = arr.x + Math.cos(a) * radius;
          const sy = arr.y + Math.sin(a) * radius * 0.82;
          for (const seg of [...e.segments]) {
            if (!seg.alive || seg.s <= 0 || seg.s >= PATH_LEN) continue;
            const hitKey = (arr.id * 16 + i) * 1000000 + seg.id;
            if (e.time < (e.swordArrayHitAt.get(hitKey) ?? 0)) continue;
            const pos = pathPos(seg.s);
            if (Math.hypot(pos.x - sx, pos.y - sy) <= 36) {
              slash(arr, i, seg, sx, sy);
            }
          }
        }
      }
      if (alive) survivors.push(arr);
      survivors.push(...spawned);
    }
    e.swordArrays = survivors;
    // Prune stale hit-cooldown entries so the map cannot grow for
    // the whole run (ids are unique per array, never reused).
    if (e.swordArrayHitAt.size > 4000) {
      for (const [key, until] of e.swordArrayHitAt) {
        if (until <= e.time) e.swordArrayHitAt.delete(key);
      }
    }
  }

  // --- pet: fixed bottom-right station (never follows the hero; LULU
  // runs the bottom lane instead), auto-attacks / buffs on its own
  // timer, cast art flipped toward the dragon. Attack pets aim at the
  // front / densest part already on the
  // path (s > 320 preferred), never the not-yet-entered tail. Pet
  // damage scales with petGrowthMul so it keeps a real share of total
  // damage late, without pinning the dragon at the spawn point.
  if (e.pet) {
    const pet = e.pet;
    const power = petPower(pet.id, pet.lv);
    if (pet.id === "guineaPig") updateGuinea(e, dt);
    const pp = petPos(e);
    // Rock giant boulder lands: AoE damage + 50% slow on everything hit.
    if (e.petRock && e.time >= e.petRock.at) {
      const rock = e.petRock;
      e.petRock = null;
      e.petFx.push({ x: rock.x, y: rock.y, r: rock.radius, color: "#c9a86a", until: e.time + 0.45 });
      burst(e, rock.x, rock.y, "#d6c39a", 20);
      burst(e, rock.x, rock.y, "#8a7a5c", 12);
      e.shake = Math.max(e.shake, 0.14);
      addFloater(e, rock.x, rock.y - rock.radius - 8, "🪨 投石減速", "#e7d3a1");
      if (!muted) beep(90, 0.22, "triangle", 0.07, 45);
      for (const seg of [...e.segments]) {
        if (!seg.alive || seg.s <= 0) continue;
        const pos = pathPos(seg.s);
        if (Math.hypot(pos.x - rock.x, pos.y - rock.y) <= rock.radius + SEG_R) {
          seg.slowUntil = Math.max(seg.slowUntil, e.time + rock.slowDur);
          damageSegment(e, seg, atk * rock.mul, { source: "pet" }); // rock.mul already growth-scaled at throw time
        }
      }
    }
    // 火焰激光 pillar ticks: stands 3 seconds, one damage tick per
    // second (at cast, +1s, +2s) down the whole column above its base
    // ring — dragons that walk into the pillar between ticks get hit
    // by the next one. All damage lands on the pet row.
    if (e.petLaser) {
      const laser = e.petLaser;
      while (laser.ticksDone < 3 && e.time >= laser.start + laser.ticksDone) {
        laser.ticksDone += 1;
        burst(e, laser.x, laser.y, "#fb923c", 30);
        burst(e, laser.x, laser.y - 120, "#fde68a", 16);
        burst(e, laser.x, laser.y - 240, "#f97316", 12);
        e.shake = Math.max(e.shake, 0.16);
        if (!muted) beep(180, 0.3, "sawtooth", 0.06, 60);
        for (const seg of [...e.segments]) {
          if (!seg.alive || seg.s <= 0) continue;
          const pos = pathPos(seg.s);
          const inColumn = Math.abs(pos.x - laser.x) <= laser.halfW + SEG_R * 0.6
            && pos.y <= laser.y + 24 && pos.y >= laser.y - 370;
          const inRing = Math.hypot(pos.x - laser.x, pos.y - laser.y) <= laser.halfW + 34;
          if (inColumn || inRing) {
            damageSegment(e, seg, atk * laser.mul, { source: "pet" });
          }
        }
      }
      if (e.time >= laser.start + 3) e.petLaser = null;
    }
    const onFieldSegs = e.segments.filter((seg) => seg.alive && seg.s > 0 && seg.s < PATH_LEN);
    const onPath = onFieldSegs.filter((seg) => seg.s > 320);
    // Front-priority: while any enemy is in the front zone every
    // attacking pet works that zone first; above it, the old
    // s > 320 deep-field pool applies (never the entering tail).
    const frontZone = onFieldSegs.filter((seg) => seg.s >= FRONT_PRIORITY_S);
    const pool = frontZone.length > 0 ? frontZone : onPath.length > 0 ? onPath : onFieldSegs;
    const poolFrontmostS = frontmostSeg(pool)?.s ?? 0;
    // AoE pet centres (fire dragon / rock giant): in the front
    // zone the centre must stay within FRONT_CENTRE_BACK behind
    // the frontmost enemy so the blast covers the head.
    const petCentres = frontZone.length > 0
      ? pool.filter((seg) => seg.s >= poolFrontmostS - FRONT_CENTRE_BACK)
      : pool;
    e.petTimer -= dt;
    if (e.petTimer <= 0 && pool.length > 0) {
      if (pet.id === "fireDragon") {
        // Densest spot on the path (same targeting as skill zones;
        // front-zone centre restriction via petCentres).
        const best = densestCentre(petCentres, pool, power.radius * 2);
        if (best) {
          const c = pathPos(best.s);
          e.petFace = c.x < pp.x ? -1 : 1;
          e.dmgStats.pet.casts += 1;
          if (power.laserMul > 0 && e.petSkillCount >= 4 && !e.petLaser) {
            // 究極技能火焰激光 (Lv.18+): alternates with the initial
            // spray — after every 4 sprays the next action is the
            // laser pillar instead. It stands 3 seconds (ticks handled
            // above); the spray timer rests until the pillar is done.
            e.petSkillCount = 0;
            e.petTimer = 3.4;
            petCastAnim(e, 3.0);
            e.petLaser = {
              x: c.x, y: c.y, start: e.time, ticksDone: 0,
              mul: power.laserMul * petGrowthMul(e), halfW: power.laserHalfW,
            };
            addFloater(e, c.x, c.y - 56, "🔥 火焰激光！", "#fdba74", true);
            burst(e, pp.x, pp.y, "#f97316", 14);
            if (!muted) beep(140, 0.45, "sawtooth", 0.07, 420);
          } else {
            e.petTimer = power.cd;
            e.petSkillCount += 1;
            petCastAnim(e, 0.6);
            e.petFx.push({ x: c.x, y: c.y, r: power.radius, color: "#f97316", until: e.time + 0.45 });
            burst(e, c.x, c.y, "#fb923c", 34);
            burst(e, c.x, c.y, "#fde68a", 14);
            burst(e, pp.x, pp.y, "#f97316", 8);
            if (!muted) beep(220, 0.2, "sawtooth", 0.05, 90);
            for (const seg of [...e.segments]) {
              if (!seg.alive || seg.s <= 0) continue;
              const pos = pathPos(seg.s);
              if (Math.hypot(pos.x - c.x, pos.y - c.y) <= power.radius + SEG_R) {
                damageSegment(e, seg, atk * power.mul * petGrowthMul(e), { source: "pet" });
              }
            }
          }
        } else {
          e.petTimer = 0.4;
        }
      } else if (pet.id === "thunderBird") {
        e.petTimer = power.cd;
        petCastAnim(e, 0.6);
        e.dmgStats.pet.casts += 1;
        // No advanced attack skill for now (pure attack pet, no
        // auxiliary move): Lv.18/30 strengthen this basic chain
        // itself — more jumps, shorter cooldown, bigger damage step
        // (all in petPower).
        const jumps = power.jumps;
        const decay = 0.85;
        const chainMul = power.mul;
        const pts: Array<{ x: number; y: number }> = [{ x: pp.x, y: pp.y }];
        const hitIds = new Set<number>();
        let cur: Segment | null = frontmostSeg(pool);
        if (cur) e.petFace = pathPos(cur.s).x < pp.x ? -1 : 1;
        for (let jump = 0; jump < jumps && cur; jump += 1) {
          const pos = pathPos(cur.s);
          pts.push({ x: pos.x, y: pos.y });
          hitIds.add(cur.id);
          burst(e, pos.x, pos.y, "#fde047", 6);
          damageSegment(e, cur, atk * chainMul * petGrowthMul(e) * Math.pow(decay, jump), { source: "pet" });
          cur = chainNext(e, pos, hitIds);
        }
        e.chainFx.push({ pts, until: e.time + 0.26, color: "#fde047" });
        if (!muted) beep(2093, 0.12, "square", 0.04, 784);
      } else if (pet.id === "robot") {
        e.petTimer = power.cd;
        // Front zone active: shoot the frontmost segment, not
        // merely the front-zone segment nearest the pet station.
        let nearest: Segment | null = frontZone.length > 0 ? frontmostSeg(pool) : null;
        if (!nearest) {
          let nd = Infinity;
          for (const seg of pool) {
            const pos = pathPos(seg.s);
            const d = Math.hypot(pos.x - pp.x, pos.y - pp.y);
            if (d < nd) { nd = d; nearest = seg; }
          }
        }
        if (nearest) {
          e.petFace = pathPos(nearest.s).x < pp.x ? -1 : 1;
          e.dmgStats.pet.casts += 1;
          const swordMul = e.cls === "swordsman" ? (SWORD_DMG[e.build.swordLv] ?? 1) : 1;
          // No advanced attack skill for now: Lv.18/30 strengthen the
          // basic shot (petPower damage step); the advanced skill is
          // auxiliary （超頻校準 on the cooldown-refund timer below).
          petCastAnim(e, 0.38);
          const pos = pathPos(nearest.s);
          const ang = Math.atan2(pos.y - pp.y, pos.x - pp.x);
          e.projectiles.push({
            x: pp.x, y: pp.y,
            vx: Math.cos(ang) * 620, vy: Math.sin(ang) * 620,
            pierce: 0, bounce: 0, hit: new Set(), dead: false, bounced: 0, extraLeft: 0,
            source: "pet", petShot: true,
            dmgMul: (power.mul * petGrowthMul(e)) / swordMul,
          });
          if (!muted && e.time - e.lastPetSound > 0.2) {
            e.lastPetSound = e.time;
            beep(520, 0.05, "square", 0.025, 260);
          }
        }
      } else if (pet.id === "owl") {
        e.petTimer = power.cd;
        const front = frontmostSeg(pool);
        if (front) {
          e.petFace = pathPos(front.s).x < pp.x ? -1 : 1;
          petCastAnim(e, 0.6);
          e.dmgStats.pet.casts += 1;
          // Basic dive (strengthened at Lv.18/30 in petPower; no
          // advanced attack skill for now).
          const pos = pathPos(front.s);
          e.petFx.push({ x: pos.x, y: pos.y, r: 30, color: "#a78bfa", until: e.time + 0.35 });
          burst(e, pos.x, pos.y, "#c4b5fd", 12);
          addFloater(e, pos.x, pos.y - 40, "🦉 俯衝", "#c4b5fd");
          damageSegment(e, front, atk * power.mul * petGrowthMul(e), { source: "pet" });
          // 進階輔助技能月夜增益 (Lv.18+): after every 4 dives, open
          // an attack/crit buff window (read by currentAttack and
          // the crit roll via owlBuff).
          if (power.ultDur > 0) {
            e.petSkillCount += 1;
            if (e.petSkillCount >= 4) {
              e.petSkillCount = 0;
              e.petUltUntil = e.time + power.ultDur;
              e.dmgStats.pet.casts += 1;
              burst(e, pp.x, pp.y, "#c4b5fd", 24);
              e.petFx.push({ x: pp.x, y: pp.y, r: 58, color: "#a78bfa", until: e.time + 0.6 });
              addFloater(e, pp.x, pp.y - 56, `🌙 月夜增益！攻擊 +${power.ultMul}%・暴擊 +${power.ultCount}%（${power.ultDur} 秒）`, "#c4b5fd", true);
              if (!muted) beep(1175, 0.25, "triangle", 0.05, 1760);
            }
          }
        }
      } else if (pet.id === "rockGiant") {
        e.petTimer = power.cd;
        // Densest spot on the path (same targeting as the fire
        // dragon, front-zone centre restriction included); the
        // boulder flies there and damage + slow land on impact,
        // timed to the throw/impact frames.
        const best = densestCentre(petCentres, pool, power.radius * 2);
        if (best && !e.petRock) {
          const c = pathPos(best.s);
          e.petFace = c.x < pp.x ? -1 : 1;
          petCastAnim(e, 0.95);
          e.dmgStats.pet.casts += 1;
          // No advanced attack skill for now: the throw itself is
          // strengthened at Lv.18/30 (petPower). 進階輔助技能大地守護：
          // after every 4 throws, shields refill to full and every
          // on-path dragon is slowed for ultDur seconds.
          if (power.ultCount > 0) {
            e.petSkillCount += 1;
            if (e.petSkillCount >= power.ultCount) {
              e.petSkillCount = 0;
              e.shieldCharges = 2;
              e.dmgStats.pet.casts += 1;
              for (const seg of e.segments) {
                if (seg.alive && seg.s > 0 && seg.s < PATH_LEN) {
                  seg.slowUntil = Math.max(seg.slowUntil, e.time + power.ultDur);
                }
              }
              burst(e, pp.x, pp.y, "#c9a86a", 26);
              burst(e, e.heroX, HERO_Y - 50, "#e7d3a1", 18);
              addFloater(e, W / 2, 150, `🪨 大地守護！護盾補滿・全場減速 ${power.ultDur} 秒`, "#e7d3a1", true);
              if (!muted) beep(262, 0.3, "triangle", 0.06, 523);
            }
          }
          e.petRock = {
            fromX: pp.x + e.petFace * 26, fromY: pp.y - 34,
            x: c.x, y: c.y, at: e.time + 0.58,
            mul: power.mul * petGrowthMul(e),
            radius: power.radius,
            slowDur: power.slowDur,
          };
          if (!muted) beep(160, 0.22, "triangle", 0.06, 55);
        }
      } else {
        e.petTimer = 1; // buff pets act on the aux timer below
      }
    }
    // Timer-based 進階輔助技能 (Lv.18+ buff pets whose basic move is
    // a continuous aura / periodic shield rather than a countable
    // cast): 花精靈繁花祝福 / 石像鬼石化凝視.
    if (power.ultCd > 0 && pool.length > 0) {
      e.petUltTimer -= dt;
      if (e.petUltTimer <= 0) {
        e.petUltTimer = power.ultCd;
        e.petFace = -1;
        petCastAnim(e, 0.8);
        e.dmgStats.pet.casts += 1;
        if (pet.id === "flowerFairy") {
          // 繁花祝福： aura multiplied for ultDur + shield.
          e.petUltUntil = e.time + power.ultDur;
          if (e.shieldCharges < 2) e.shieldCharges += 1;
          burst(e, pp.x, pp.y, "#f9a8d4", 30);
          burst(e, e.heroX, HERO_Y - 60, "#fbcfe8", 22);
          e.petFx.push({ x: pp.x, y: pp.y, r: 64, color: "#f9a8d4", until: e.time + 0.6 });
          addFloater(e, pp.x, pp.y - 56, `🌸 繁花祝福！光環 x${power.ultMul}（${power.ultDur} 秒）`, "#fbcfe8", true);
          if (!muted) beep(1047, 0.3, "triangle", 0.06, 1568);
        } else if (pet.id === "gargoyle") {
          // 石化凝視 (auxiliary only, no damage): whole field slowed
          // ultMul% for ultDur seconds, shield granted. The 50% slow
          // is the seg.slowUntil effect (movement x0.5 while active).
          if (e.shieldCharges < 2) e.shieldCharges += 1;
          burst(e, pp.x, pp.y, "#94a3b8", 26);
          addFloater(e, W / 2, 150, `🗿 石化凝視！全場減速 ${power.ultMul}%・${power.ultDur} 秒＋護盾`, "#cbd5e1", true);
          for (const seg of e.segments) {
            if (!seg.alive || seg.s <= 0 || seg.s >= PATH_LEN) continue;
            seg.slowUntil = Math.max(seg.slowUntil, e.time + power.ultDur);
            const sp = pathPos(seg.s);
            burst(e, sp.x, sp.y, "#a5f3fc", 2);
          }
          if (!muted) beep(196, 0.4, "triangle", 0.07, 98);
        }
      }
    }
    // Aux timer: buff pulses / shield regen / cooldown refund.
    e.petAuxTimer -= dt;
    if (e.petAuxTimer <= 0) {
      if (pet.id === "flowerFairy") {
        e.petAuxTimer = 6;
        e.petFace = -1;
        petCastAnim(e, 0.7);
        e.dmgStats.pet.casts += 1;
        burst(e, pp.x, pp.y, "#f9a8d4", 12);
        addFloater(e, pp.x, pp.y - 34, `🌸 光環 攻擊+${power.atkPct.toFixed(0)}% 射速+${power.ratePct.toFixed(0)}%`, "#f9a8d4");
      } else if (pet.id === "guineaPig") {
        // Aura pulse only (she never attacks): the aura itself is
        // always on in currentAttack / fire rate / settlement stars.
        e.petAuxTimer = 6;
        e.dmgStats.pet.casts += 1;
        burst(e, pp.x, pp.y, "#f0b35e", 10);
        addFloater(e, pp.x, pp.y - 46, `🐹 LULU 光環 攻擊+${power.atkPct.toFixed(1)}% 射速+${power.ratePct.toFixed(1)}% 天賦星星+${power.starPct.toFixed(1)}%`, "#fcd9a0");
      } else if (pet.id === "gargoyle") {
        e.petAuxTimer = power.shieldCd;
        if (e.shieldCharges < 2) {
          e.petFace = -1;
          petCastAnim(e, 0.7);
          e.shieldCharges += 1;
          e.dmgStats.pet.casts += 1;
          burst(e, e.heroX, HERO_Y - 50, "#94a3b8", 16);
          addFloater(e, e.heroX, HERO_Y - 110, "🗿 石像鬼護盾 +1", "#cbd5e1", true);
          if (!muted) beep(392, 0.18, "triangle", 0.06, 587);
        }
      } else if (pet.id === "rockGiant") {
        // Tank shield refill (blocks one red orb / fireball penalty,
        // cap 2). Not counted as a cast: the throws are the casts.
        e.petAuxTimer = power.shieldCd;
        if (e.shieldCharges < 2) {
          e.shieldCharges += 1;
          if (e.time >= e.petAnimUntil) { e.petFace = -1; petCastAnim(e, 0.7); }
          burst(e, e.heroX, HERO_Y - 50, "#c9a86a", 16);
          addFloater(e, e.heroX, HERO_Y - 110, "🪨 岩石巨人護盾 +1", "#e7d3a1", true);
          if (!muted) beep(330, 0.18, "triangle", 0.06, 494);
        }
      } else if (pet.id === "robot") {
        e.petAuxTimer = 5;
        e.petFace = -1;
        petCastAnim(e, 0.4);
        e.skill2ReadyAt = Math.max(e.time, e.skill2ReadyAt - power.refund);
        e.ultReadyAt = Math.max(e.time, e.ultReadyAt - power.refund);
        e.skill3ReadyAt = Math.max(e.time, e.skill3ReadyAt - power.refund);
        addFloater(e, pp.x, pp.y - 34, `🤖 技能冷卻 -${power.refund.toFixed(2)}s`, "#7dd3fc");
        // 進階輔助技能超頻校準 (Lv.18+): after every 4 basic refunds,
        // all skill cooldowns drop by a further ultMul seconds.
        if (power.ultCount > 0) {
          e.petSkillCount += 1;
          if (e.petSkillCount >= power.ultCount) {
            e.petSkillCount = 0;
            e.dmgStats.pet.casts += 1;
            petCastAnim(e, 0.7);
            e.skill2ReadyAt = Math.max(e.time, e.skill2ReadyAt - power.ultMul);
            e.ultReadyAt = Math.max(e.time, e.ultReadyAt - power.ultMul);
            e.skill3ReadyAt = Math.max(e.time, e.skill3ReadyAt - power.ultMul);
            burst(e, pp.x, pp.y, "#38bdf8", 24);
            e.petFx.push({ x: pp.x, y: pp.y, r: 56, color: "#38bdf8", until: e.time + 0.6 });
            addFloater(e, pp.x, pp.y - 56, `🤖 超頻校準！所有技能冷卻 -${power.ultMul} 秒`, "#7dd3fc", true);
            if (!muted) beep(880, 0.25, "square", 0.045, 1760);
          }
        }
      } else {
        e.petAuxTimer = 5;
      }
    }
    e.petFx = e.petFx.filter((f) => e.time < f.until);
  }

  // --- cleanup fx
  e.floaters = e.floaters.filter((f) => e.time < f.until);
  e.chainFx = e.chainFx.filter((f) => e.time < f.until);
  e.particles = e.particles.filter((p) => e.time < p.until);
  for (const p of e.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 260 * dt;
  }
  // --- 星辰殞落： after the warning frames, frames 4-9 loop and a
  // damage tick lands every STARFALL_TICK_T — every segment inside
  // the ~1/3-screen ellipse takes the tick and floats its own number,
  // so a segment that stays in the zone eats all 8+ ticks. Targets
  // are collected per tick so kills/splits cannot shrink the set.
  if (e.starfall) {
    const sf = e.starfall;
    while (
      sf.ticksDone < sf.ticks
      && e.time >= sf.start + STARFALL_WARN_T + sf.ticksDone * STARFALL_TICK_T
    ) {
      sf.ticksDone += 1;
      e.shake = Math.max(e.shake, 0.16);
      burst(e, sf.x, sf.y, "#c4b5fd", 16);
      burst(e, sf.x, sf.y, "#fde68a", 10);
      if (!muted) beep(sf.ticksDone % 2 === 0 ? 82 : 64, 0.28, "sawtooth", 0.1, 36);
      const r = sf.width / 2 + SEG_R;
      const targets = e.segments.filter((seg) => {
        if (!seg.alive || seg.s <= 0) return false;
        const pos = pathPos(seg.s);
        const dx = (pos.x - sf.x) / r;
        const dy = (pos.y - sf.y) / r;
        return dx * dx + dy * dy <= 1;
      });
      for (const seg of targets) {
        if (!seg.alive) continue;
        const pos = pathPos(seg.s);
        burst(e, pos.x, pos.y, "#c4b5fd", 5);
        damageSegment(e, seg, sf.dmg, { skill: true, source: "ult" });
      }
    }
    const endAt = sf.start + STARFALL_WARN_T + sf.ticks * STARFALL_TICK_T + STARFALL_END_T;
    if (e.time >= endAt) e.starfall = null;
  }
  // --- ultimate animation: column damage lands on the pierce frame.
  // 天劍 / 暴風箭 pierce the FULL height of the screen and out the
  // top: every segment in the lane is hit, however many dragons are
  // stacked in between — no first-dragon stop, no hit cap. Targets
  // are collected first so kills/splits during the volley cannot
  // shrink the set.
  if (e.ultAnim) {
    const anim = e.ultAnim;
    if (!anim.hitDone && e.time >= anim.start + ULT_PIERCE_FRAME * ULT_FRAME_T) {
      anim.hitDone = true;
      e.shake = Math.max(e.shake, 0.28);
      if (!muted) beep(120, 0.4, "sawtooth", 0.1, 40);
      const targets = e.segments.filter((seg) => {
        if (!seg.alive || seg.s <= 0) return false;
        const pos = pathPos(seg.s);
        return Math.abs(pos.x - anim.x) <= anim.width / 2 + SEG_R && pos.y <= HERO_Y;
      });
      for (const seg of targets) {
        if (!seg.alive) continue;
        const pos = pathPos(seg.s);
        burst(e, pos.x, pos.y, anim.cls === "swordsman" ? "#fde68a" : "#6ee7b7", 6);
        damageSegment(e, seg, anim.dmg, { skill: true, source: "ult" });
      }
    }
    if (e.time >= anim.start + 8 * ULT_FRAME_T + 0.05) e.ultAnim = null;
  }
  e.shake = Math.max(0, e.shake - dt);
}


// ------------------------------------------------------------- dragon look
// Dragons are cut from the user's gridded five-colour sprite sheet and
// enter one after another, each a single colour with its own head, body
// and flame tail; different colours never join. Within one dragon a
// thick colour stroke follows the (corner-rounded) path and
// feather-ended body tiles overlap every 11px so scales and dorsal fin
// run continuously with no seams or kinks; when a middle segment
// bursts, stroke and tiles bridge the gap (no cross-section caps, no
// extra head at the break) while the retreat movement underneath is
// unchanged. HP numbers and +- orbs stay mounted on the body.

function normTilt(angle: number): number {
  let a = angle;
  while (a > Math.PI / 2) a -= Math.PI;
  while (a < -Math.PI / 2) a += Math.PI;
  return a;
}
function drawDragonSprite(
  ctx: CanvasRenderingContext2D, colorIdx: number, col: number,
  x: number, y: number, w: number, h: number,
  rot = 0, flipX = false, kind: SegKind = "normal",
) {
  if (!dragonImg.complete || dragonImg.naturalWidth === 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  if (flipX) ctx.scale(-1, 1);
  try {
    if (kind === "steel") ctx.filter = "grayscale(0.85) brightness(1.08)";
    else if (kind === "demon") ctx.filter = "saturate(1.35) brightness(0.94)";
  } catch {
    // Canvas filter unsupported: steel/demon still differ by icon + overlay.
  }
  ctx.drawImage(
    dragonImg,
    col * DRAGON_CELL, colorIdx * DRAGON_CELL, DRAGON_CELL, DRAGON_CELL,
    -w / 2, -h / 2, w, h,
  );
  ctx.restore();
}

function drawGateOrb(
  ctx: CanvasRenderingContext2D, x: number, y: number, value: number, now: number,
  radius = 14,
) {
  const green = value > 0;
  const pulse = 1 + Math.sin(now / 220 + value * 7) * 0.05;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pulse, pulse);
  const grad = ctx.createRadialGradient(-radius * 0.3, -radius * 0.35, 3, 0, 0, radius + 2);
  grad.addColorStop(0, green ? "#d9ffb0" : "#ffd0d0");
  grad.addColorStop(0.45, green ? "#5ed93e" : "#f43f4e");
  grad.addColorStop(1, green ? "#2f9e1f" : "#b3122e");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.font = `900 ${Math.round(radius * 0.88)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = green ? "rgba(20,80,10,0.8)" : "rgba(90,0,20,0.8)";
  const label = value > 0 ? `+${value}` : `${value}`;
  ctx.strokeText(label, 0, 1);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(label, 0, 1);
  ctx.restore();
}

function burstGlow(ctx: CanvasRenderingContext2D, x: number, y: number) {
  const g = ctx.createRadialGradient(x, y, 1, x, y, 18);
  g.addColorStop(0, "rgba(186,230,253,0.8)");
  g.addColorStop(1, "rgba(56,189,248,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, 18, 0, Math.PI * 2);
  ctx.fill();
}

// ------------------------------------------------------------------ drawing
function drawGame(ctx: CanvasRenderingContext2D, e: Engine) {
  const cls = CLASSES[e.cls];
  ctx.save();
  if (e.shake > 0) {
    ctx.translate((Math.random() - 0.5) * e.shake * 22, (Math.random() - 0.5) * e.shake * 22);
  }
  // background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  if (e.demonStage) {
    bg.addColorStop(0, "#2b0a12");
    bg.addColorStop(0.75, "#3d1020");
    bg.addColorStop(1, "#1c0508");
  } else {
    bg.addColorStop(0, "#16233d");
    bg.addColorStop(0.75, "#1d3a2a");
    bg.addColorStop(1, "#14291d");
  }
  ctx.fillStyle = bg;
  ctx.fillRect(-20, -20, W + 40, H + 40);
  ctx.fillStyle = "rgba(255,255,255,0.05)";
  for (let i = 0; i < 46; i += 1) {
    const x = ((i * 97) % W) + 8;
    const y = ((i * 61) % H) + 6;
    ctx.beginPath();
    ctx.arc(x, y, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  // road
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = e.demonStage ? "#5a2430" : "#3d5a3a";
  ctx.lineWidth = 44;
  ctx.beginPath();
  PATH_DENSE.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
  ctx.strokeStyle = e.demonStage ? "#74303e" : "#57744c";
  ctx.lineWidth = 36;
  ctx.stroke();
  ctx.strokeStyle = "rgba(243,229,195,0.35)";
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 14]);
  ctx.stroke();
  ctx.setLineDash([]);
  // fail gate at path end: a straight upright barrier across the level
  // final stretch (dragon arrives heading left, gate faces it squarely)
  const end = pathPos(PATH_LEN);
  ctx.save();
  ctx.fillStyle = "#7f1d1d";
  ctx.strokeStyle = "#fca5a5";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(end.x - 7, end.y - 26, 14, 52, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fecaca";
  ctx.font = "bold 11px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("防", end.x, end.y - 4);
  ctx.fillText("線", end.x, end.y + 12);
  ctx.restore();

  // Skill-zone ground array （法陣） under the dragons, cut from the
  // user's sheet; the individual falling weapons are drawn over the
  // dragons further down. A faint ring keeps the damage radius readable.
  for (const zone of e.zones) {
    const fadeIn = Math.min(1, (e.time - zone.start) / 0.25);
    const fadeOut = Math.min(1, Math.max(0, (zone.until + 0.35 - e.time) / 0.35));
    const alpha = Math.min(fadeIn, fadeOut);
    ctx.save();
    ctx.globalAlpha = 0.4 * alpha;
    ctx.strokeStyle = CLASSES[zone.kind].color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(zone.x, zone.y, zone.radius, 0, Math.PI * 2);
    ctx.stroke();
    if ((zone.kind === "archer" || zone.kind === "swordsman")
      && skillRainImg.complete && skillRainImg.naturalWidth > 0) {
      const row = zone.kind === "archer" ? 0 : 1;
      const pulse = 1 + Math.sin(e.time * 5 + zone.start) * 0.02;
      const w = zone.radius * 2.05 * pulse;
      const h = w * 0.5;
      ctx.globalAlpha = 0.78 * alpha;
      ctx.drawImage(
        skillRainImg, 32, row * 60, 116, 60,
        zone.x - w / 2, zone.y + 4 - h / 2, w, h,
      );
    }
    ctx.restore();
  }

  // Mage meteor telegraph ring under the dragons: the blast radius
  // stays readable while the magic circle warns and the meteor falls;
  // the sheet frames themselves draw over the dragons further down.
  for (const m of e.meteors) {
    const age = e.time - m.start;
    if (age >= METEOR_HIT_T) continue;
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.3 * Math.min(1, age / METEOR_HIT_T);
    ctx.fillStyle = "rgba(249,115,22,0.14)";
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fb923c";
    ctx.lineWidth = 2.5;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 格林機關槍 barrage lane under the dragons: a faint trapezoid
  // from the muzzle widening to the full 3-5-segment width, so the
  // covered straight line reads at a glance while bullets fly.
  if (e.gatling) {
    const g = e.gatling;
    const firing = e.time >= g.start + GATLING_SPINUP_T && e.time <= g.fireUntil;
    ctx.save();
    const lane = ctx.createLinearGradient(g.x - g.halfWidth, 0, g.x + g.halfWidth, 0);
    lane.addColorStop(0, "rgba(251,191,36,0)");
    lane.addColorStop(0.5, firing ? "rgba(251,191,36,0.13)" : "rgba(251,191,36,0.07)");
    lane.addColorStop(1, "rgba(251,191,36,0)");
    ctx.fillStyle = lane;
    ctx.beginPath();
    ctx.moveTo(g.x - 9, GATLING_MUZZLE_Y);
    ctx.lineTo(g.x - g.halfWidth, 0);
    ctx.lineTo(g.x + g.halfWidth, 0);
    ctx.lineTo(g.x + 9, GATLING_MUZZLE_Y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(251,191,36,0.35)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.moveTo(g.x - 9, GATLING_MUZZLE_Y);
    ctx.lineTo(g.x - g.halfWidth, 0);
    ctx.moveTo(g.x + 9, GATLING_MUZZLE_Y);
    ctx.lineTo(g.x + g.halfWidth, 0);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Grenades, frame-by-frame from the user's sheet: hand pulls the
  // pin and throws beside the hero, the grenade arcs over in its
  // tumbling frames, lands, then flash -> explosion -> mushroom ->
  // smoke at the target. Hand/flying frames near native size, blast
  // scaled with the damage radius.
  for (const g of e.grenades) {
    const age = e.time - g.start;
    const ready = grenadeFramesImg.complete && grenadeFramesImg.naturalWidth > 0;
    ctx.save();
    if (age < GRENADE_HIT_T) {
      // target ring while it is still on its way
      ctx.strokeStyle = "rgba(248,113,113,0.8)";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.arc(g.tx, g.ty, g.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (!ready) {
      if (age >= GRENADE_HAND_T && age < GRENADE_HIT_T) {
        const t = Math.min(1, (age - GRENADE_HAND_T) / 0.48);
        const x = g.x + (g.tx - g.x) * t;
        const y = g.y + (g.ty - g.y) * t - Math.sin(t * Math.PI) * 90;
        ctx.fillStyle = "#365314";
        ctx.beginPath();
        ctx.arc(x, y, 8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      continue;
    }
    if (age < GRENADE_HAND_T) {
      // pull pin (0) -> pin flies (1) -> throw (2), beside the hero
      const frame = age < 0.09 ? 0 : age < 0.18 ? 1 : 2;
      const dw = 92;
      const dh = (dw * GRENADE_CELL_H) / GRENADE_CELL_W;
      ctx.drawImage(
        grenadeFramesImg, frame * GRENADE_CELL_W, 0, GRENADE_CELL_W, GRENADE_CELL_H,
        g.x + 16 - dw / 2, HERO_Y - 14 - dh, dw, dh,
      );
    } else if (age < GRENADE_HIT_T - 0.08) {
      // tumbling arc frames 3-6 along the parabola
      const t = Math.min(1, (age - GRENADE_HAND_T) / 0.48);
      const frame = 3 + Math.min(3, Math.floor(t * 4));
      const x = g.x + (g.tx - g.x) * t;
      const y = g.y + (g.ty - g.y) * t - Math.sin(t * Math.PI) * 90;
      const dw = 86;
      const dh = (dw * GRENADE_CELL_H) / GRENADE_CELL_W;
      ctx.drawImage(
        grenadeFramesImg, frame * GRENADE_CELL_W, 0, GRENADE_CELL_W, GRENADE_CELL_H,
        x - dw / 2, y - dh / 2, dw, dh,
      );
    } else {
      // landed (7) -> flash (8, damage) -> explosion (9) -> mushroom
      // (10) -> dark smoke (11) -> wisp (12, fading out)
      const frame = age < GRENADE_HIT_T ? 7
        : age < GRENADE_HIT_T + 0.09 ? 8
        : age < GRENADE_HIT_T + 0.22 ? 9
        : age < GRENADE_HIT_T + 0.38 ? 10
        : age < GRENADE_HIT_T + 0.54 ? 11 : 12;
      const dw = frame === 7 ? 86 : Math.min(212, g.radius * 2.15);
      const dh = (dw * GRENADE_CELL_H) / GRENADE_CELL_W;
      if (frame === 12) ctx.globalAlpha = Math.max(0, 1 - (age - GRENADE_HIT_T - 0.54) / 0.14);
      ctx.drawImage(
        grenadeFramesImg, frame * GRENADE_CELL_W, 0, GRENADE_CELL_W, GRENADE_CELL_H,
        g.tx - dw / 2, g.ty + g.radius * 0.55 - dh, dw, dh,
      );
    }
    ctx.restore();
  }

  // fireball telegraphs + fireballs
  for (const fb of e.fireballs) {
    if (fb.state === "warn") {
      ctx.save();
      ctx.strokeStyle = "rgba(248,113,113,0.75)";
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.moveTo(fb.x, fb.y);
      ctx.lineTo(fb.x, HERO_Y);
      ctx.stroke();
      ctx.restore();
    } else {
      const g = ctx.createRadialGradient(fb.x, fb.y, 2, fb.x, fb.y, 16);
      g.addColorStop(0, "#fef08a");
      g.addColorStop(0.55, "#f97316");
      g.addColorStop(1, "rgba(220,38,38,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(fb.x, fb.y, 16, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Dragon body, drawn tail-to-head so front parts overlap rear ones:
  // 1) a thick stroke in each dragon's own colour along the path
  //    guarantees an unbroken body through corners;
  // 2) feather-ended body tiles every 11px (horizontal or vertical
  //    sprite by travel direction, tilted with the path) lay the scales
  //    and dorsal fin over it with no hard seams;
  // 3) gaps left by burst segments are bridged inside that dragon only,
  //    so its body stays connected — no cross-section caps, and the gap
  //    between separate dragons is never bridged;
  // 4) each dragon gets its own head and flame tail, then HP numbers
  //    and +- orbs on top.
  const alive = e.segments.filter((s) => s.alive);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = alive.length - 1; i >= 0; i -= 1) {
    const seg = alive[i];
    if (!seg || seg.s < -60 || seg.s > PATH_LEN + 60) continue;
    const idx = dragonColorIdx(seg);
    for (const [width, color] of [
      [31, DRAGON_DARK[idx] ?? "#1d7a5c"],
      [27, DRAGON_MAIN[idx] ?? "#2fae86"],
    ] as Array<[number, string]>) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      let started = false;
      for (let ds = -22; ds <= 22; ds += 8) {
        const ss = seg.s + ds;
        if (ss < 0 || ss > PATH_LEN) continue;
        const pos = pathPos(ss);
        if (!started) { ctx.moveTo(pos.x, pos.y); started = true; }
        else ctx.lineTo(pos.x, pos.y);
      }
      if (started) ctx.stroke();
    }
  }
  // Bridge stroke across any gap a burst segment left inside one dragon,
  // so its body stays connected with no cross-section cap. Gaps between
  // separate dragons are never bridged: different colours never join.
  for (let i = 1; i < alive.length; i += 1) {
    const ahead = alive[i - 1];
    const behind = alive[i];
    if (!ahead || !behind || ahead.dragon !== behind.dragon) continue;
    if (ahead.s - behind.s <= SEG_SPACING + 14) continue;
    const mid = (ahead.s + behind.s) / 2;
    for (const [from, to, ref] of [
      [behind.s, mid, behind],
      [mid, ahead.s, ahead],
    ] as Array<[number, number, Segment]>) {
      const idx = dragonColorIdx(ref);
      for (const [width, color] of [
        [31, DRAGON_DARK[idx] ?? "#1d7a5c"],
        [27, DRAGON_MAIN[idx] ?? "#2fae86"],
      ] as Array<[number, string]>) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        let started = false;
        for (let ss = from; ss <= to; ss += 8) {
          if (ss < 0 || ss > PATH_LEN) continue;
          const pos = pathPos(ss);
          if (!started) { ctx.moveTo(pos.x, pos.y); started = true; }
          else ctx.lineTo(pos.x, pos.y);
        }
        if (started) ctx.stroke();
      }
    }
  }
  for (let i = alive.length - 1; i >= 0; i -= 1) {
    const seg = alive[i];
    if (!seg || seg.s < -60 || seg.s > PATH_LEN + 60) continue;
    const idx = dragonColorIdx(seg);
    for (const ds of [22, 11, 0]) {
      const s = seg.s - ds;
      if (s < 0 || s > PATH_LEN) continue;
      const pos = pathPos(s);
      if (Math.abs(Math.cos(pos.angle)) >= Math.abs(Math.sin(pos.angle))) {
        drawDragonSprite(ctx, idx, 4, pos.x, pos.y - 3, 50, 50, normTilt(pos.angle), false, seg.kind);
      } else {
        drawDragonSprite(ctx, idx, 5, pos.x, pos.y, 50, 50, normTilt(pos.angle - Math.PI / 2), false, seg.kind);
      }
    }
    // steel / demon tint, hit flash, frozen overlay on the segment
    if (seg.s >= 0 && seg.s <= PATH_LEN) {
      const overlay =
        e.time < seg.flash ? "rgba(255,255,255,0.55)"
        : e.time < seg.slowUntil ? "rgba(165,243,252,0.5)"
        : seg.kind === "steel" ? "rgba(148,163,184,0.30)"
        : seg.kind === "demon" ? "rgba(220,38,38,0.22)"
        : seg.kind === "swift" ? "rgba(34,211,238,0.30)"
        : seg.kind === "chest" ? "rgba(251,191,36,0.45)"
        : seg.kind === "splitter" ? "rgba(192,132,252,0.40)"
        : seg.kind === "priest" ? "rgba(167,139,250,0.40)"
        : seg.kind === "elite" ? "rgba(245,158,11,0.5)"
        : seg.kind === "curse" ? "rgba(132,204,22,0.45)"
        : null;
      if (overlay) {
        const pos = pathPos(seg.s);
        ctx.fillStyle = overlay;
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y, 18, 15, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // Bridge tiles across the same in-dragon gaps, so scales and dorsal
  // fin run through the break and the two sides read as one dragon.
  for (let i = 1; i < alive.length; i += 1) {
    const ahead = alive[i - 1];
    const behind = alive[i];
    if (!ahead || !behind || ahead.dragon !== behind.dragon) continue;
    if (ahead.s - behind.s <= SEG_SPACING + 14) continue;
    const mid = (ahead.s + behind.s) / 2;
    for (let s = behind.s + 11; s < ahead.s - 5; s += 11) {
      if (s < 0 || s > PATH_LEN) continue;
      const ref = s < mid ? behind : ahead;
      const idx = dragonColorIdx(ref);
      const pos = pathPos(s);
      if (Math.abs(Math.cos(pos.angle)) >= Math.abs(Math.sin(pos.angle))) {
        drawDragonSprite(ctx, idx, 4, pos.x, pos.y - 3, 50, 50, normTilt(pos.angle), false, ref.kind);
      } else {
        drawDragonSprite(ctx, idx, 5, pos.x, pos.y, 50, 50, normTilt(pos.angle - Math.PI / 2), false, ref.kind);
      }
    }
  }
  // Flame tail at the rear of each dragon.
  for (let i = 0; i < alive.length; i += 1) {
    const seg = alive[i];
    if (!seg) continue;
    const behind = alive[i + 1];
    if (behind && behind.dragon === seg.dragon) continue;
    const s = seg.s - SEG_SPACING - 8;
    if (s < 0 || s > PATH_LEN) continue;
    const pos = pathPos(s);
    const idx = dragonColorIdx(seg);
    if (Math.abs(Math.cos(pos.angle)) >= Math.abs(Math.sin(pos.angle))) {
      drawDragonSprite(
        ctx, idx, 6, pos.x, pos.y - 3, 50, 50,
        normTilt(pos.angle), Math.cos(pos.angle) >= 0, seg.kind,
      );
    } else {
      drawDragonSprite(ctx, idx, 6, pos.x, pos.y, 50, 50, pos.angle + Math.PI, false, seg.kind);
    }
  }
  // Each dragon has its own head at its front, in its own colour; a
  // burst middle segment just leaves body bridging the gap inside that
  // dragon, never an extra head and never a cross-section cap.
  for (let i = 0; i < alive.length; i += 1) {
    const seg = alive[i];
    if (!seg) continue;
    const ahead = alive[i - 1];
    if (ahead && ahead.dragon === seg.dragon) continue;
    const s = seg.s + 16;
    if (s < 0 || s > PATH_LEN) continue;
    const pos = pathPos(s);
    const idx = dragonColorIdx(seg);
    const bob = Math.sin(e.time * 7 + seg.index) * 0.03;
    if (Math.abs(Math.cos(pos.angle)) >= Math.abs(Math.sin(pos.angle))) {
      drawDragonSprite(
        ctx, idx, Math.cos(pos.angle) >= 0 ? 1 : 0,
        pos.x, pos.y - 4, 56, 56, normTilt(pos.angle) * 0.6 + bob, false, seg.kind,
      );
    } else {
      drawDragonSprite(
        ctx, idx, Math.sin(pos.angle) >= 0 ? 3 : 2,
        pos.x, pos.y, 54, 54, normTilt(pos.angle - Math.PI / 2) * 0.6 + bob, false, seg.kind,
      );
    }
  }
  // HP numbers on the body, like the original
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const seg of alive) {
    if (seg.s < 0 || seg.s > PATH_LEN || seg.bonus !== 0) continue;
    const pos = pathPos(seg.s);
    const label = fmtNum(Math.max(0, Math.ceil(seg.hp)));
    const fontSize = label.length <= 2 ? 16 : label.length === 3 ? 14 : label.length === 4 ? 12 : 10;
    ctx.font = `900 ${fontSize}px sans-serif`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(0,0,0,0.72)";
    ctx.strokeText(label, pos.x, pos.y + 1);
    ctx.fillStyle =
      e.time < seg.slowUntil ? "#a5f3fc" : seg.kind === "steel" ? "#fde68a" : seg.kind === "demon" ? "#ffb37a"
      : seg.kind === "chest" ? "#fde047" : seg.kind === "splitter" ? "#e9d5ff"
      : seg.kind === "priest" ? "#ddd6fe" : seg.kind === "swift" ? "#a5f3fc"
      : seg.kind === "elite" ? "#fde68a" : seg.kind === "curse" ? "#d9f99d" : "#ffffff";
    ctx.fillText(label, pos.x, pos.y + 1);
    const icons: Partial<Record<SegKind, string>> = {
      demon: "😈", steel: "🛡", swift: "⚡", chest: "🎁", splitter: "✂", priest: "✨",
      elite: "👑", curse: "☠",
    };
    const icon = icons[seg.kind];
    if (icon) {
      ctx.font = "900 13px sans-serif";
      ctx.lineWidth = 3.5;
      ctx.strokeText(icon, pos.x, pos.y - 27);
      ctx.fillText(icon, pos.x, pos.y - 27);
    }
    if (seg.shield > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(196,181,253,0.9)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 20, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (seg.kind === "elite" || seg.kind === "curse") {
      ctx.save();
      ctx.strokeStyle = seg.kind === "elite" ? "#f59e0b" : "#84cc16";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, seg.kind === "elite" ? 24 : 21, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (e.time < seg.markedUntil) {
      ctx.save();
      ctx.strokeStyle = "#34d399";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 23, 0, Math.PI * 2);
      ctx.moveTo(pos.x - 28, pos.y); ctx.lineTo(pos.x - 18, pos.y);
      ctx.moveTo(pos.x + 18, pos.y); ctx.lineTo(pos.x + 28, pos.y);
      ctx.stroke();
      ctx.restore();
    }
    if (e.time < seg.stunUntil) {
      ctx.font = "900 14px sans-serif";
      ctx.fillText("💫", pos.x, pos.y - 27);
    }
  }
  // 獵魔箭 lock-on reticle: a rotating crimson diamond over the
  // segment the volley has locked (and any in-flight arrow's lock),
  // so the player sees exactly who is about to be struck past the
  // front row.
  {
    const lockedIds = new Set<number>();
    for (const p of e.projectiles) {
      if (p.demonArrow && !p.dead && p.targetId !== undefined) lockedIds.add(p.targetId);
    }
    if (e.demonArrow) lockedIds.add(e.demonArrow.targetId);
    for (const seg of alive) {
      if (!lockedIds.has(seg.id) || seg.s < 0 || seg.s > PATH_LEN) continue;
      const pos = pathPos(seg.s);
      const r = 25 + Math.sin(e.time * 10) * 2.5;
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate(e.time * 2.4);
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r, 0);
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = "#fca5a5";
      ctx.beginPath();
      ctx.arc(0, -r, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  // +- orbs mounted on their carrier segment's body
  for (const seg of alive) {
    if (seg.bonus === 0 || seg.s < 0 || seg.s > PATH_LEN) continue;
    const pos = pathPos(seg.s);
    drawGateOrb(ctx, pos.x, pos.y, seg.bonus, e.time * 1000);
  }
  // Detached +- orbs dropping toward the hero: catch green, dodge red.
  // Slightly larger than mounted orbs, with a landing shadow on the
  // hero line so the catch/dodge column reads at a glance.
  for (const orb of e.fallingOrbs) {
    ctx.save();
    ctx.fillStyle = orb.value > 0 ? "rgba(74,222,128,0.35)" : "rgba(248,113,113,0.35)";
    ctx.beginPath();
    ctx.ellipse(orb.x, HERO_Y + 4, 17, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    drawGateOrb(ctx, orb.x, orb.y, orb.value, e.time * 1000, 17);
  }

  ctx.textBaseline = "alphabetic";

  // 箭雨 / 萬劍訣： many individual arrows/swords raining down at random
  // spots inside the array, each near its native cut size so it stays
  // crisp. Arrows fall along their own diagonal; swords fall point-down
  // with a slight tilt, stick in the ground, then fade.
  if (skillRainImg.complete && skillRainImg.naturalWidth > 0) {
    for (const zone of e.zones) {
      if (zone.kind !== "archer" && zone.kind !== "swordsman") continue;
      const row = zone.kind === "archer" ? 0 : 1;
      const drops = [...zone.drops].sort((a, b) => a.groundY - b.groundY);
      for (const drop of drops) {
        const landed = drop.landedAt > 0;
        const fade = landed
          ? Math.max(0, 1 - Math.max(0, e.time - drop.landedAt - 0.3) / 0.25)
          : 1;
        if (fade <= 0) continue;
        // Arrow sprite runs diagonally (tip bottom-right): slide x with
        // height so it travels along its shaft and lands on groundX.
        const tipX = zone.kind === "archer"
          ? drop.groundX - (drop.groundY - drop.y) * 0.386
          : drop.groundX;
        const sink = landed ? Math.min(3, (e.time - drop.landedAt) * 10) : 0;
        const h = (zone.kind === "archer" ? 54 : 58) * drop.scale;
        const w = h * (32 / 60);
        ctx.save();
        ctx.globalAlpha = fade;
        if (!landed) {
          // speed streak trailing the fall
          ctx.strokeStyle = "rgba(165,243,252,0.4)";
          ctx.lineWidth = 3;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(tipX, drop.y - h * 0.55);
          ctx.lineTo(
            tipX - (zone.kind === "archer" ? 12 : Math.sin(drop.tilt) * 30),
            drop.y - h * 0.55 - 30,
          );
          ctx.stroke();
        }
        ctx.translate(tipX, drop.y + sink);
        ctx.rotate(drop.tilt);
        // anchor: sprite tip at the origin (arrow tip sits right of
        // centre, sword tip centred)
        const anchorX = zone.kind === "archer" ? -w * 0.84 : -w * 0.5;
        ctx.drawImage(
          skillRainImg, 0, row * 60, 32, 60,
          anchorX, -h, w, h,
        );
        ctx.restore();
      }
    }
  }

  // Mage 隕石術： the user's 12 frames over the dragons — magic-circle
  // telegraph, one big meteor growing as it falls, impact (damage
  // lands in stepEngine on that frame), flash, mushroom cloud, smoke
  // and the crater wisp. Blast width scales with the damage radius;
  // the cell bottom (circle / crater) anchors below the target point.
  for (const m of e.meteors) {
    const age = e.time - m.start;
    const frame = meteorFrame(age);
    const dw = Math.min(340, m.radius * 2.15);
    const dh = (dw * METEOR_CELL_H) / METEOR_CELL_W;
    ctx.save();
    if (frame === 11) ctx.globalAlpha = Math.max(0, 1 - (age - 1.78) / (METEOR_END_T - 1.78));
    if (meteorFramesImg.complete && meteorFramesImg.naturalWidth > 0) {
      ctx.drawImage(
        meteorFramesImg,
        (frame % 4) * METEOR_CELL_W, Math.floor(frame / 4) * METEOR_CELL_H,
        METEOR_CELL_W, METEOR_CELL_H,
        m.x - dw / 2, m.y + m.radius * 0.55 - dh, dw, dh,
      );
    } else if (age >= METEOR_HIT_T) {
      // Art still loading: plain blast disc so the hit still reads.
      const g = ctx.createRadialGradient(m.x, m.y, 2, m.x, m.y, m.radius);
      g.addColorStop(0, "#fff7ed");
      g.addColorStop(0.45, "rgba(251,146,60,0.85)");
      g.addColorStop(1, "rgba(220,38,38,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Mage chain lightning: jagged violet arcs hero -> chained segments.
  for (const fx of e.chainFx) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, (fx.until - e.time) * 4));
    ctx.lineCap = "round";
    for (const [width, color] of [[5, fx.color ?? "rgba(167,139,250,0.55)"], [2.2, "#ede9fe"]] as Array<[number, string]>) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 0; i < fx.pts.length - 1; i += 1) {
        const a = fx.pts[i];
        const b = fx.pts[i + 1];
        if (!a || !b) continue;
        ctx.moveTo(a.x, a.y);
        const segs = 4;
        for (let k = 1; k < segs; k += 1) {
          const t = k / segs;
          ctx.lineTo(
            a.x + (b.x - a.x) * t + (Math.random() - 0.5) * 16,
            a.y + (b.y - a.y) * t + (Math.random() - 0.5) * 16,
          );
        }
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // aim guide
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 10]);
  ctx.beginPath();
  ctx.moveTo(e.heroX, HERO_Y - 70);
  ctx.lineTo(e.heroX, 30);
  ctx.stroke();
  ctx.restore();

  // projectiles
  for (const p of e.projectiles) {
    const ang = Math.atan2(p.vy, p.vx);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ang + Math.PI / 2);
    if (p.demonArrow) {
      // 獵魔箭 converging shot: the single arrow cropped from the
      // user's sheet, with a violet portal glow trail.
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 17);
      g.addColorStop(0, "rgba(237,233,254,0.95)");
      g.addColorStop(0.4, "rgba(167,139,250,0.55)");
      g.addColorStop(1, "rgba(124,58,237,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(167,139,250,0.45)";
      ctx.beginPath();
      ctx.moveTo(-4, 8);
      ctx.lineTo(4, 8);
      ctx.lineTo(0, 36);
      ctx.closePath();
      ctx.fill();
      if (demonArrowImg.complete && demonArrowImg.naturalWidth > 0) {
        ctx.drawImage(demonArrowImg, -11, -36, 22, 52);
      } else if (arrowImg.complete && arrowImg.naturalWidth > 0) {
        ctx.drawImage(arrowImg, -8, -30, 16, 60);
      }
    } else if (p.laser) {
      // Flying-robot piercing laser: cyan beam with a white core and
      // a long fading tail, visibly distinct from the amber bullets.
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 11);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.4, "#a5f3fc");
      g.addColorStop(1, "rgba(34,211,238,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ecfeff";
      ctx.beginPath();
      ctx.ellipse(0, -4, 2.4, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(34,211,238,0.65)";
      ctx.fillRect(-2, 6, 4, 34);
      ctx.fillStyle = "rgba(34,211,238,0.3)";
      ctx.fillRect(-3.4, 6, 6.8, 52);
    } else if (p.gatling) {
      // 格林機關槍 tracer: white-hot core, amber body, long fading
      // tail — a stream of these is the barrage.
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 10);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.4, "#fde68a");
      g.addColorStop(1, "rgba(249,115,22,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff7ed";
      ctx.beginPath();
      ctx.ellipse(0, -2, 2.6, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(245,158,11,0.55)";
      ctx.fillRect(-1.8, 5, 3.6, 22);
      ctx.fillStyle = "rgba(249,115,22,0.28)";
      ctx.fillRect(-1.1, 24, 2.2, 18);
    } else if (p.petShot) {
      // 小機器人 bullet: small sky-blue orb with a trail.
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 9);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.45, "#38bdf8");
      g.addColorStop(1, "rgba(2,132,199,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(56,189,248,0.5)";
      ctx.fillRect(-1.6, 5, 3.2, 11);
    } else if (e.cls === "archer" && arrowImg.complete && arrowImg.naturalWidth > 0) {
      ctx.drawImage(arrowImg, -5, -20, 10, 40);
    } else if (e.cls === "gunner") {
      ctx.fillStyle = "#fde68a";
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.2, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(245,158,11,0.5)";
      ctx.fillRect(-1.6, 6, 3.2, 12);
    } else if (e.cls === "mage") {
      // Magic orb with a violet trail (placeholder FX).
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 10);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.4, "#c4b5fd");
      g.addColorStop(1, "rgba(124,58,237,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(167,139,250,0.5)";
      ctx.beginPath();
      ctx.ellipse(0, 13, 3.4, 11, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (e.build.swordLv >= 1) {
      // Sword-qi crescent from the first enhancement, widening each
      // level: ~88px / ~112px / ~140px across, spanning three segments.
      const hw = SWORD_QI_HALF_WIDTH[e.build.swordLv] ?? 44;
      ctx.strokeStyle = "rgba(239,68,68,0.35)";
      ctx.lineWidth = 17;
      ctx.beginPath();
      ctx.arc(0, 12, hw, Math.PI * 1.14, Math.PI * 1.86);
      ctx.stroke();
      ctx.strokeStyle = "#fecaca";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 12, hw, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
      ctx.strokeStyle = "rgba(248,113,113,0.85)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 17, hw * 0.77, Math.PI * 1.18, Math.PI * 1.82);
      ctx.stroke();
    } else {
      // flying sword (grows with each enhancement)
      const scale = 1 + e.build.swordLv * 0.22;
      ctx.scale(scale, scale);
      ctx.fillStyle = "#e2e8f0";
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(4.5, -4);
      ctx.lineTo(2.5, 8);
      ctx.lineTo(-2.5, 8);
      ctx.lineTo(-4.5, -4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = "#b45309";
      ctx.fillRect(-6, 8, 12, 3.4);
      ctx.fillRect(-1.8, 11.4, 3.6, 7);
      ctx.strokeStyle = "rgba(248,113,113,0.75)";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, 19);
      ctx.lineTo(0, 30);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Ultimate animation （暴風箭 / 天劍）: the user's 8 frames in sheet
  // order, charging at the hero's feet then piercing vertically up
  // and out through the top of the screen. Drawn near the sheet's
  // native cell size (198px wide) at base width so it stays crisp;
  // width upgrades widen it along with the damage column. From the
  // pierce frame on, a faint full-height column trail (top edge to
  // hero) shows the lane it tore through every dragon in between.
  // 星辰殞落： the user's 12 frames over the dragons — magic-circle
  // warning (frames 1-3, dashed ellipse shows the exact ~1/3-screen
  // bombardment zone), frames 4-9 looping while the multi-hit ticks
  // land in stepEngine, then smoke/crater frames 10-12 fading out.
  // The frame is drawn a touch wider than the damage ellipse; its
  // impact centre sits a little below the cell middle.
  if (e.starfall) {
    const sf = e.starfall;
    const age = e.time - sf.start;
    const frame = starfallFrame(age, sf.ticks);
    const dw = sf.width * 1.06;
    ctx.save();
    if (age < STARFALL_WARN_T) {
      const pulse = 0.55 + 0.35 * Math.sin(age * 22);
      ctx.globalAlpha = pulse;
      ctx.fillStyle = "rgba(167,139,250,0.13)";
      ctx.beginPath();
      ctx.ellipse(sf.x, sf.y, sf.width / 2, sf.width / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#c4b5fd";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    if (frame === 11) {
      const craterAt = STARFALL_WARN_T + sf.ticks * STARFALL_TICK_T + 0.3;
      ctx.globalAlpha = Math.max(0, 1 - (age - craterAt) / 0.15);
    }
    if (starfallFramesImg.complete && starfallFramesImg.naturalWidth > 0) {
      ctx.drawImage(
        starfallFramesImg,
        (frame % 4) * STARFALL_CELL, Math.floor(frame / 4) * STARFALL_CELL,
        STARFALL_CELL, STARFALL_CELL,
        sf.x - dw / 2, sf.y - dw * 0.56, dw, dw,
      );
    } else if (age >= STARFALL_WARN_T) {
      // Art still loading: plain violet blast disc so ticks still read.
      const g = ctx.createRadialGradient(sf.x, sf.y, 2, sf.x, sf.y, sf.width / 2);
      g.addColorStop(0, "#ede9fe");
      g.addColorStop(0.45, "rgba(167,139,250,0.8)");
      g.addColorStop(1, "rgba(124,58,237,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sf.x, sf.y, sf.width / 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  if (e.ultAnim && ultFramesImg.complete && ultFramesImg.naturalWidth > 0) {
    const anim = e.ultAnim;
    const age = e.time - anim.start;
    const frame = Math.min(7, Math.max(0, Math.floor(age / ULT_FRAME_T)));
    const p = Math.min(1, age / (8 * ULT_FRAME_T));
    const dispW = Math.min(340, Math.max(150, anim.width * (anim.cls === "swordsman" ? 1.7 : 1.9)));
    const dispH = (dispW * ULT_CELL_H) / ULT_CELL_W;
    // Charge in place for the first quarter, then pierce straight up
    // and OUT through the top of the screen (end centre above y=0),
    // matching the full-height damage lane — it never stops at the
    // first dragon or fades mid-field.
    const rise = p < 0.25 ? p * 0.06 : 0.015 + Math.pow((p - 0.25) / 0.75, 0.85) * 0.985;
    const startY = HERO_Y - 62;
    const endY = -dispH * 0.6;
    const cy = startY - rise * (startY - endY);
    ctx.save();
    if (frame >= ULT_PIERCE_FRAME) {
      const trail = ctx.createLinearGradient(anim.x - anim.width / 2, 0, anim.x + anim.width / 2, 0);
      const lane = anim.cls === "swordsman" ? "253,224,71" : "52,211,153";
      trail.addColorStop(0, `rgba(${lane},0)`);
      trail.addColorStop(0.5, `rgba(${lane},0.4)`);
      trail.addColorStop(1, `rgba(${lane},0)`);
      ctx.globalAlpha = frame === 7 ? 0.45 : 1;
      ctx.fillStyle = trail;
      // Lane trail spans the whole pierced column: top edge to hero.
      ctx.fillRect(anim.x - anim.width / 2, 0, anim.width, HERO_Y - 40);
    }
    ctx.globalAlpha = frame === 7 ? Math.max(0, 1 - (age - 7 * ULT_FRAME_T) / (ULT_FRAME_T + 0.05)) : 1;
    ctx.drawImage(
      ultFramesImg,
      frame * ULT_CELL_W, (anim.cls === "swordsman" ? 1 : 0) * ULT_CELL_H, ULT_CELL_W, ULT_CELL_H,
      anim.x - dispW / 2, cy - dispH / 2, dispW, dispH,
    );
    ctx.restore();
  }

  // 獵魔箭演出 frames (user's 12-frame sheet): summon frames 1-4 and
  // vortex frames 5-6 play over the circle at the hero's feet;
  // strike frames 7-12 play on the locked target as the arrows
  // converge. The cell's circle sits near its bottom, so anchor by
  // the circle, not the cell centre.
  if (e.demonArrow && demonArrowFramesImg.complete && demonArrowFramesImg.naturalWidth > 0) {
    const v = e.demonArrow;
    const t = e.time - v.start;
    let frame: number;
    let cx: number;
    let circleY: number;
    let dw: number;
    if (v.phase === "summon") {
      frame = Math.min(3, Math.floor((t / DEMON_SUMMON_T) * 4));
      cx = e.heroX; circleY = HERO_Y + 14; dw = 168;
    } else if (v.phase === "portal") {
      frame = 4 + Math.min(1, Math.floor((t / DEMON_PORTAL_T) * 2));
      cx = e.heroX; circleY = HERO_Y + 14; dw = 168;
    } else {
      frame = 6 + Math.min(5, Math.floor((t / DEMON_STRIKE_T) * 6));
      cx = v.x; circleY = v.y + 26; dw = 196;
    }
    const dh = (dw * DEMON_CELL_H) / DEMON_CELL_W;
    ctx.save();
    if (v.phase === "strike") {
      // The round can outlive its演出 while re-locked arrows are
      // still flying; the strike frames themselves end on time.
      ctx.globalAlpha = t >= DEMON_STRIKE_T
        ? 0
        : frame >= 10 ? Math.max(0.25, 1 - (t / DEMON_STRIKE_T - 0.66) * 1.8) : 1;
    }
    ctx.drawImage(
      demonArrowFramesImg,
      frame * DEMON_CELL_W, 0, DEMON_CELL_W, DEMON_CELL_H,
      cx - dw / 2, circleY - dh * 0.92, dw, dh,
    );
    ctx.restore();
  }
  // 格林機關槍 turret (gunner extra skill): the user's 8 frames —
  // idle, spin-up, then firing frames 3-8 looped in sync with the
  // programmatic bullets leaving the muzzle, cooldown smoke after.
  // Planted in the bottom lane at the densest column and drawn
  // behind the hero, so dragging past it never hides the hero.
  if (e.gatling) {
    const g = e.gatling;
    const age = e.time - g.start;
    const firing = e.time >= g.start + GATLING_SPINUP_T && e.time <= g.fireUntil;
    const frame = age < GATLING_SPINUP_T / 2 ? 0
      : age < GATLING_SPINUP_T ? 1
      : firing ? 2 + (Math.floor((age - GATLING_SPINUP_T) / GATLING_FRAME_T) % 6)
      : e.time < g.fireUntil + 0.22 ? 1 : 0;
    const dw = (GATLING_DISP_H * GATLING_CELL_W) / GATLING_CELL_H;
    const jitter = firing ? (Math.random() * 3 - 1.5) : 0;
    ctx.save();
    if (e.time > g.fireUntil + 0.22) {
      ctx.globalAlpha = Math.max(0, 1 - (e.time - g.fireUntil - 0.22) / 0.23);
    }
    ctx.beginPath();
    ctx.ellipse(g.x, GATLING_BASE_Y + 3, 26, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fill();
    if (gatlingFramesImg.complete && gatlingFramesImg.naturalWidth > 0) {
      ctx.drawImage(
        gatlingFramesImg, frame * GATLING_CELL_W, 0, GATLING_CELL_W, GATLING_CELL_H,
        g.x + jitter - dw / 2, GATLING_BASE_Y - GATLING_DISP_H, dw, GATLING_DISP_H,
      );
    } else {
      // Art still loading: plain turret block so the lane still reads.
      ctx.fillStyle = "#57534e";
      ctx.beginPath();
      ctx.roundRect(g.x - 16, GATLING_MUZZLE_Y, 32, GATLING_BASE_Y - GATLING_MUZZLE_Y, 6);
      ctx.fill();
      ctx.fillStyle = "#b45309";
      ctx.fillRect(g.x - 5, GATLING_MUZZLE_Y - 26, 10, 30);
    }
    if (firing) {
      // Programmatic muzzle glow over the sheet's flash, pulsing
      // with each shot.
      const pulse = 0.75 + 0.25 * Math.sin(e.time * 90);
      const glow = ctx.createRadialGradient(
        g.x, GATLING_MUZZLE_Y - 16, 2, g.x, GATLING_MUZZLE_Y - 16, 34 * pulse,
      );
      glow.addColorStop(0, "rgba(254,240,138,0.85)");
      glow.addColorStop(0.45, "rgba(249,115,22,0.45)");
      glow.addColorStop(1, "rgba(249,115,22,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(g.x, GATLING_MUZZLE_Y - 16, 34 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // hero sprite (whole-figure frame animation from the user's sheet)
  const sheet = SHEETS[e.cls];
  const img = sheetImgs[e.cls];
  const heroH = 96;
  const heroW = (heroH * sheet.cellW) / sheet.cellH;
  ctx.beginPath();
  ctx.ellipse(e.heroX, HERO_Y + 4, 30, 9, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.fill();
  if (img.complete && img.naturalWidth > 0) {
    const stunned = e.time < e.stunUntil;
    const frame = stunned
      ? 0
      : Math.min(sheet.frames - 1, Math.floor((1 - e.fireAnim) * sheet.frames));
    ctx.save();
    if (stunned) ctx.globalAlpha = 0.65;
    ctx.drawImage(
      img,
      frame * sheet.cellW, 0, sheet.cellW, sheet.cellH,
      e.heroX - heroW * sheet.originX, HERO_Y - heroH, heroW, heroH,
    );
    ctx.restore();
  } else {
    ctx.fillStyle = cls.color;
    ctx.beginPath();
    ctx.arc(e.heroX, HERO_Y - 40, 24, 0, Math.PI * 2);
    ctx.fill();
  }

  // Pet from the user's sheets: fixed bottom-right station, back-view
  // idle, cast frames while its action plays, flipped toward the
  // dragon — except LULU, who runs left/right along the bottom lane
  // (native left/right run frames, front view while eating seeds).
  // Evolution stage grows the body and adds light effects (orbiting
  // starlight / light wings / halo, no emoji); buff pets show a pulsing
  // aura ring so the buff reads at a glance. Hero movement never
  // changes the pet's size or position (no shrink/shift yield) and it
  // is always fully opaque — the hero may overlap it.
  // 火焰激光 pillar (小火龍 Lv.18+): the user's 12-frame sheet —
  // eruption frames first, full pillar looping while it stands, then
  // collapse/smoke frames as the 3 seconds run out. Drawn additive
  // over the dragons; 超究極體 (Lv.30) gets a taller, wider pillar.
  if (e.petLaser) {
    const laser = e.petLaser;
    const lt = e.time - laser.start;
    const frame = lt < 0.45
      ? Math.min(2, Math.floor(lt / 0.15))
      : lt > 2.55
        ? 9 + Math.min(2, Math.floor((lt - 2.55) / 0.15))
        : 3 + (Math.floor((lt - 0.45) / 0.18) % 6);
    const superUlt = (e.pet?.lv ?? 0) >= 30;
    const lw = superUlt ? 208 : 172;
    const lh = superUlt ? 438 : 384;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = lt > 2.7 ? Math.max(0, 1 - (lt - 2.7) / 0.3) : 0.96;
    const glow = ctx.createRadialGradient(laser.x, laser.y, 4, laser.x, laser.y, lw * 0.72);
    glow.addColorStop(0, "rgba(249,115,22,0.5)");
    glow.addColorStop(1, "rgba(249,115,22,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(laser.x, laser.y + 8, lw * 0.72, lw * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    if (fireLaserImg.complete && fireLaserImg.naturalWidth > 0) {
      ctx.drawImage(
        fireLaserImg,
        (frame % 4) * LASER_CELL_W, Math.floor(frame / 4) * LASER_CELL_H,
        LASER_CELL_W, LASER_CELL_H,
        laser.x - lw / 2, laser.y + 28 - lh, lw, lh,
      );
    }
    ctx.restore();
  }
  for (const fx of e.petFx) {
    const t = Math.max(0, (fx.until - e.time) / 0.45);
    ctx.save();
    ctx.globalAlpha = 0.55 * t;
    ctx.strokeStyle = fx.color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(fx.x, fx.y, fx.r * (1.15 - 0.35 * t), 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.16 * t;
    ctx.fillStyle = fx.color;
    ctx.beginPath();
    ctx.arc(fx.x, fx.y, fx.r * (1.15 - 0.35 * t), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  // Rock giant's boulder in flight: arcs from its hands to the target.
  if (e.petRock) {
    const rock = e.petRock;
    const t = Math.max(0, Math.min(1, 1 - (rock.at - e.time) / 0.58));
    const rx = rock.fromX + (rock.x - rock.fromX) * t;
    const ry = rock.fromY + (rock.y - rock.fromY) * t - Math.sin(t * Math.PI) * 46;
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.ellipse(rock.x, rock.y + 6, 14 * t + 4, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#9a8a72";
    ctx.strokeStyle = "#5c5040";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(rx, ry, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#c4b294";
    ctx.beginPath();
    ctx.arc(rx - 3, ry - 3, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  if (e.pet) {
    const def = PETS[e.pet.id];
    const { stage } = petStage(e.pet.lv, e.pet.id);
    const base = petPos(e);
    const isRock = e.pet.id === "rockGiant";
    const isGuinea = e.pet.id === "guineaPig";
    // 小火龍 Lv.18+ 究極體 / Lv.30 超究極體 swaps to the molten-dragon
    // atlas; the five pets on the user's evolution sheet swap to
    // pets-ult.png (top rows at Lv.18, bottom rows at Lv.30). Rock
    // giant / LULU keep their art and grow via stage effects.
    const isFireUlt = e.pet.id === "fireDragon" && e.pet.lv >= 18;
    const petUltCol = PET_ULT_COL[e.pet.id];
    const isPetUlt = petUltCol !== undefined && e.pet.lv >= 18;
    const isPetSuper = isPetUlt && e.pet.lv >= 30;
    // Fixed size and position: hero movement never shrinks or shifts
    // the pet (station pets stay at their station; LULU keeps running
    // her own lane route), and it is always drawn fully opaque. The
    // hero may overlap the pet — the pet does not react.
    const pp = base;
    // Same cell aspect as the menu portrait; body grows with stage
    // (growth tapers past 完全體 so 究極體/超究極體 stay on station).
    // LULU is smaller (a guinea pig at the hero's feet); her front-view
    // eat/happy frames get a touch more width than the run frames.
    const grow = Math.min(stage, 3);
    const extra = Math.max(0, stage - 3);
    const dw = isGuinea
      ? (e.petMode === "run" ? 88 + grow * 6 + extra * 5 : 94 + grow * 5 + extra * 4)
      : isFireUlt ? 148 + (stage >= 5 ? 14 : 0)
      : isPetUlt ? 116 + grow * 10 + extra * 7
      : isRock ? 138 + grow * 9 + extra * 6 : 112 + grow * 10 + extra * 7;
    const dh = isGuinea
      ? (dw * GUINEA_CELL_H) / GUINEA_CELL_W
      : isFireUlt ? (dw * FIRE_ULT_CELL_H) / FIRE_ULT_CELL_W
      : isPetUlt ? (dw * PET_ULT_CELL_H) / PET_ULT_CELL_W
      : isRock ? (dw * ROCK_CELL_H) / ROCK_CELL_W : (dw * PET_CELL_H) / PET_CELL_W;
    ctx.save();
    ctx.globalAlpha = 1; // pet body always fully opaque
    ctx.beginPath();
    ctx.ellipse(pp.x, isGuinea ? 632 : pp.y + dh / 2 - 2, (isGuinea ? 30 : 20) + stage * 3, 5, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fill();
    const glow = ctx.createRadialGradient(pp.x, pp.y, 2, pp.x, pp.y, dw * 0.52);
    glow.addColorStop(0, `${def.color}${stage >= 5 ? "8c" : stage >= 4 ? "78" : stage >= 3 ? "66" : "40"}`);
    glow.addColorStop(1, `${def.color}00`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(pp.x, pp.y, dw * 0.52, 0, Math.PI * 2);
    ctx.fill();
    if (def.role === "buff") {
      const pulse = 1 + Math.sin(e.time * 4) * 0.08;
      ctx.strokeStyle = def.color;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 7]);
      ctx.beginPath();
      ctx.arc(pp.x, pp.y, dw * 0.4 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    // 進化光翼 (stage >= 2): soft light wings behind the body.
    if (stage >= 2) {
      for (const dir of [-1, 1]) {
        ctx.save();
        ctx.translate(pp.x + dir * dw * 0.3, pp.y - dh * 0.12);
        ctx.rotate(dir * -0.5);
        const wing = ctx.createRadialGradient(0, 0, 1, 0, 0, dw * 0.34);
        wing.addColorStop(0, "rgba(255,255,255,0.5)");
        wing.addColorStop(0.55, `${def.color}55`);
        wing.addColorStop(1, `${def.color}00`);
        ctx.fillStyle = wing;
        ctx.beginPath();
        ctx.ellipse(0, 0, dw * 0.34, dh * 0.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    // Frame: back-view idle; while casting, side wind-up -> attack
    // frames -> settle. Attack art faces right; flip it toward the
    // dragon (petFace is set from the cast target). LULU instead plays
    // her native run cycle toward her target, front-view seed-eating
    // frames while stopped, and the happy wave after a snack.
    let row = 1;
    if (e.time < e.petAnimUntil) {
      const span = Math.max(0.01, e.petAnimUntil - e.petAnimStart);
      const t = (e.time - e.petAnimStart) / span;
      // Rock giant holds the lift longer （舉石 -> 投石 -> 衝擊 -> 收招）.
      row = isRock
        ? (t < 0.34 ? 2 : t < 0.58 ? 3 : t < 0.82 ? 4 : 5)
        : (t < 0.18 ? 2 : t < 0.55 ? 3 : t < 0.85 ? 4 : 5);
    }
    // pets-ult.png rows: 究極體 front/back/side = 0/1/2, 超究極體
    // front/back/side = 3/4/5. Battle idles on the back row and
    // casts with the single side frame (plus a small lunge below).
    const ultRow = isPetSuper
      ? (e.time < e.petAnimUntil ? 5 : 4)
      : (e.time < e.petAnimUntil ? 2 : 1);
    const castLunge = isPetUlt && e.time < e.petAnimUntil
      ? Math.sin(Math.min(1, (e.time - e.petAnimStart) / Math.max(0.01, e.petAnimUntil - e.petAnimStart)) * Math.PI) * 5
      : 0;
    const guineaFrame = e.petMode === "happy"
      ? 1
      : e.petMode === "eat"
        ? ([2, 3, 2, 3, 4, 5][Math.floor(e.time / 0.36) % 6] ?? 2)
        : (e.petFace > 0 ? 6 : 10) + (Math.floor(e.time / 0.13) % 4);
    const petImg = isGuinea ? guineaPigImg : isRock ? rockGiantImg
      : isFireUlt ? fireDragonUltImg : isPetUlt ? petsUltImg : petsImg;
    if (petImg.complete && petImg.naturalWidth > 0) {
      ctx.save();
      ctx.translate(pp.x, pp.y);
      if (!isGuinea && e.petFace < 0) ctx.scale(-1, 1);
      if (isGuinea) {
        // Bottom-anchored on the lane floor; run/eat frames already
        // face the right way, so no flipping.
        ctx.drawImage(
          petImg,
          (guineaFrame % 4) * GUINEA_CELL_W,
          Math.floor(guineaFrame / 4) * GUINEA_CELL_H,
          GUINEA_CELL_W, GUINEA_CELL_H,
          -dw / 2, 634 - dh - pp.y, dw, dh,
        );
      } else if (isRock) {
        // Body centre anchored at ROCK_ANCHOR_X in the cell.
        ctx.drawImage(
          petImg,
          row * ROCK_CELL_W, 0, ROCK_CELL_W, ROCK_CELL_H,
          -(dw * ROCK_ANCHOR_X) / ROCK_CELL_W, -dh / 2, dw, dh,
        );
      } else if (isFireUlt) {
        // 究極體 atlas: one column, same row order as pets.png.
        ctx.drawImage(
          petImg,
          0, row * FIRE_ULT_CELL_H, FIRE_ULT_CELL_W, FIRE_ULT_CELL_H,
          -dw / 2, -dh / 2, dw, dh,
        );
      } else if (isPetUlt && petUltCol !== undefined) {
        // 五寵究極體／超究極體 atlas: back-row idle, side-row cast.
        // The translate above already flipped toward the dragon, so
        // the lunge is +x in flipped space.
        ctx.drawImage(
          petImg,
          petUltCol * PET_ULT_CELL_W, ultRow * PET_ULT_CELL_H,
          PET_ULT_CELL_W, PET_ULT_CELL_H,
          -dw / 2 + castLunge, -dh / 2, dw, dh,
        );
      } else {
        ctx.drawImage(
          petImg,
          PET_COL[e.pet.id] * PET_CELL_W, row * PET_CELL_H, PET_CELL_W, PET_CELL_H,
          -dw / 2, -dh / 2, dw, dh,
        );
      }
      ctx.restore();
    } else {
      ctx.fillStyle = def.color;
      ctx.beginPath();
      ctx.arc(pp.x, pp.y, 18, 0, Math.PI * 2);
      ctx.fill();
    }
    // 成長星光 (stage >= 1): four-point stars orbiting the pet.
    if (stage >= 1) {
      const n = stage + 2;
      for (let i = 0; i < n; i += 1) {
        const a = e.time * 2.2 + (i / n) * Math.PI * 2;
        const sx = pp.x + Math.cos(a) * dw * 0.42;
        const sy = pp.y + Math.sin(a) * dh * 0.52;
        const r = 4.5 + Math.sin(e.time * 5 + i * 1.7) * 1.4;
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = "#fff7d6";
        ctx.shadowColor = def.color;
        ctx.shadowBlur = 7;
        ctx.beginPath();
        ctx.moveTo(sx, sy - r);
        ctx.quadraticCurveTo(sx, sy, sx + r, sy);
        ctx.quadraticCurveTo(sx, sy, sx, sy + r);
        ctx.quadraticCurveTo(sx, sy, sx - r, sy);
        ctx.quadraticCurveTo(sx, sy, sx, sy - r);
        ctx.fill();
        ctx.restore();
      }
    }
    // 完全體光環 (stage 3): golden halo above the head.
    if (stage >= 3) {
      ctx.save();
      ctx.strokeStyle = "rgba(253,224,71,0.95)";
      ctx.lineWidth = 2.5;
      ctx.shadowColor = "#facc15";
      ctx.shadowBlur = 9;
      ctx.beginPath();
      ctx.ellipse(pp.x, pp.y - dh * 0.52, dw * 0.16, dh * 0.07, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (stage >= 5) {
        // 超究極體： a second, wider halo ring.
        ctx.beginPath();
        ctx.ellipse(pp.x, pp.y - dh * 0.58, dw * 0.23, dh * 0.1, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 究極體火焰光環 (stage >= 4, every pet): a burning ring at the
    // feet plus embers rising around the body; 超究極體 burns bigger.
    if (stage >= 4) {
      const ringY = isGuinea ? 630 : pp.y + dh / 2 - 4;
      const ringR = dw * (stage >= 5 ? 0.52 : 0.44);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 3; i += 1) {
        const pulse = 1 + Math.sin(e.time * 6 + i * 2.1) * 0.07;
        ctx.strokeStyle = `rgba(249,115,22,${0.55 - i * 0.14})`;
        ctx.lineWidth = 3.2 - i * 0.8;
        ctx.shadowColor = "#f97316";
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.ellipse(pp.x, ringY, ringR * pulse - i * 5, ringR * 0.24 * pulse - i * 1.6, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      const embers = stage >= 5 ? 14 : 9;
      for (let i = 0; i < embers; i += 1) {
        const cycle = (e.time * 0.55 + i / embers) % 1;
        const ex = pp.x + Math.sin(i * 2.39 + e.time * 1.7) * dw * 0.4;
        const ey = ringY - cycle * dh * 1.15;
        ctx.globalAlpha = (1 - cycle) * 0.9;
        ctx.fillStyle = i % 3 === 0 ? "#fde68a" : "#fb923c";
        ctx.beginPath();
        ctx.arc(ex, ey, 2.6 - cycle * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    // level badge
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "900 10px sans-serif";
    const label = `Lv.${e.pet.lv}`;
    const wLabel = ctx.measureText(label).width + 10;
    const labelY = isGuinea ? 634 - dh - 14 : pp.y + dh * 0.4;
    ctx.fillStyle = "rgba(0,0,0,0.65)";
    ctx.beginPath();
    ctx.roundRect(pp.x - wLabel / 2, labelY, wLabel, 15, 7);
    ctx.fill();
    ctx.fillStyle = def.color;
    ctx.fillText(label, pp.x, labelY + 8);
    ctx.restore();
    ctx.textBaseline = "alphabetic";
  }

  // 御劍劍陣 formations (dashed ring, tangent swords, motion trail):
  // the mother array flies bigger with a pulsing core until it
  // touches the first enemy; each split sub-array is smaller, in
  // its own shade of sky, with SWORD_ARRAY_BOUNCE_MAX rebound pips
  // above it (filled = rebounds completed; full = dissipating).
  // Clearly distinct from 萬劍訣's sky-falling swords and never
  // centred on the hero.
  for (const arr of e.swordArrays) {
    const { count, radius, speed } = swordArrayParams(e, arr.split);
    const cx = arr.x;
    const cy = arr.y;
    const shade = arr.split
      ? (["125,211,252", "56,189,248", "165,243,252"][arr.id % 3] ?? "125,211,252")
      : "125,211,252";
    ctx.save();
    // fading trail behind the direction of travel
    for (let t = 3; t >= 1; t -= 1) {
      ctx.strokeStyle = `rgba(${shade},${0.10 + (3 - t) * 0.07})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(
        cx - (arr.vx / speed) * t * 22, cy - (arr.vy / speed) * t * 22,
        radius, radius * 0.82, 0, 0, Math.PI * 2,
      );
      ctx.stroke();
    }
    ctx.strokeStyle = `rgba(${shade},${arr.split ? 0.45 : 0.7})`;
    ctx.lineWidth = arr.split ? 2 : 2.5;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, radius, radius * 0.82, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (!arr.split) {
      // Pulsing core: this one has not split yet.
      const pulse = 0.6 + 0.4 * Math.sin(e.time * 14);
      ctx.fillStyle = `rgba(224,242,254,${0.55 * pulse})`;
      ctx.beginPath();
      ctx.arc(cx, cy, 9 + pulse * 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#e0f2fe";
      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < count; i += 1) {
      const a = arr.angle + (i / count) * Math.PI * 2;
      const sx = cx + Math.cos(a) * radius;
      const sy = cy + Math.sin(a) * radius * 0.82;
      ctx.strokeStyle = `rgba(${shade},0.5)`;
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.ellipse(cx, cy, radius, radius * 0.82, 0, a - 0.55, a - 0.08);
      ctx.stroke();
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(a + Math.PI / 2 + Math.PI); // blade along travel direction
      if (skillRainImg.complete && skillRainImg.naturalWidth > 0) {
        ctx.drawImage(skillRainImg, 0, 60, 32, 60, -14, -30, 28, 52);
      } else {
        ctx.fillStyle = "#e0f2fe";
        ctx.beginPath();
        ctx.moveTo(0, -26); ctx.lineTo(5, 8); ctx.lineTo(-5, 8);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      burstGlow(ctx, sx, sy);
    }
    if (arr.split) {
      for (let i = 0; i < SWORD_ARRAY_BOUNCE_MAX; i += 1) {
        ctx.beginPath();
        ctx.arc(
          cx + (i - (SWORD_ARRAY_BOUNCE_MAX - 1) / 2) * 13,
          cy - radius * 0.82 - 13, 4, 0, Math.PI * 2,
        );
        if (i < arr.wallHits) {
          ctx.fillStyle = `rgb(${shade})`;
          ctx.fill();
        } else {
          ctx.strokeStyle = `rgba(${shade},0.8)`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  // Flying robots (gunner ult): the user's 12 frames — idle, charge,
  // machine-gun fire looped in sync with the volleys (left shell /
  // centre laser / right shell leave from the muzzle the firing
  // frames show), then cooldown
  // smoke at the end. Left robot mirrored so both guns point outward.
  if (e.time < e.robotsUntil) {
    const elapsed = e.time - e.robotsStart;
    const remain = e.robotsUntil - e.time;
    const frame = elapsed < 0.13 ? 0
      : elapsed < 0.26 ? 1
      : remain < 0.52 ? 7 + Math.min(4, Math.floor((0.52 - remain) / 0.104))
      : 2 + (Math.floor((elapsed - 0.26) / ROBOT_VOLLEY_T) % 5);
    for (const dir of [-1, 1]) {
      const rx = e.heroX + dir * 54;
      const ry = HERO_Y - 96 + Math.sin(e.time * 6 + dir) * 5;
      ctx.save();
      ctx.translate(rx, ry);
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.beginPath();
      ctx.ellipse(0, 34, 16, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      if (robotFramesImg.complete && robotFramesImg.naturalWidth > 0) {
        const dw = 96;
        const dh = (dw * ROBOT_CELL_H) / ROBOT_CELL_W;
        if (dir < 0) ctx.scale(-1, 1);
        ctx.drawImage(
          robotFramesImg, frame * ROBOT_CELL_W, 0, ROBOT_CELL_W, ROBOT_CELL_H,
          -dw / 2, -dh / 2, dw, dh,
        );
      } else {
        ctx.fillStyle = "#475569";
        ctx.beginPath();
        ctx.roundRect(-15, -13, 30, 22, 7);
        ctx.fill();
        ctx.fillStyle = "#f59e0b";
        ctx.beginPath();
        ctx.arc(0, -3, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // particles + floaters
  for (const p of e.particles) {
    ctx.globalAlpha = Math.max(0, Math.min(1, (p.until - e.time) * 2.4));
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = "center";
  for (const f of e.floaters) {
    const age = f.until - e.time;
    ctx.globalAlpha = Math.max(0, Math.min(1, age * 2.2));
    ctx.font = f.big ? "bold 19px sans-serif" : "bold 13px sans-serif";
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(0,0,0,0.65)";
    const y = f.y - (f.big ? (1.15 - age) * 26 : (0.75 - age) * 30);
    ctx.strokeText(f.text, f.x, y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, y);
  }
  ctx.globalAlpha = 1;
  // Phase banner (small, non-blocking) + combo counter.
  if (e.time < e.bannerUntil && e.banner) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, (e.bannerUntil - e.time) / 0.5);
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.beginPath();
    ctx.roundRect(W / 2 - 165, 34, 330, 44, 12);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.font = "900 19px sans-serif";
    ctx.fillStyle = "#fde047";
    ctx.fillText(e.banner, W / 2, 55);
    ctx.font = "bold 10px sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(e.phaseDesc, W / 2, 71, 318);
    ctx.restore();
  }
  if (e.combo >= 5) {
    ctx.save();
    ctx.textAlign = "right";
    ctx.font = "900 18px sans-serif";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(0,0,0,0.65)";
    ctx.strokeText(`${e.combo} 連殺`, W - 12, 30);
    ctx.fillStyle = "#fb923c";
    ctx.fillText(`${e.combo} 連殺`, W - 12, 30);
    ctx.restore();
  }
  ctx.restore();
}

// -------------------------------------------------------------------- app
type Screen = "home" | "battle";
interface HudState {
  kills: number; total: number; battleLv: number; killsIntoLv: number;
  killsNeed: number; attack: number; time: number;
  skill2Cd: number; ultCd: number; hasSkill2: boolean; hasUlt: boolean;
  projectiles: number; bounce: number; pierce: number;
  hasExtra: boolean; extraCd: number; gatlingLeft: number; demonArrowLeft: number; demonChain: number; demonChasePending: number; robotsLeft: number; swordLv: number;
  phaseName: string; phaseDesc: string; combo: number; shieldCharges: number;
  hasSkill3: boolean; skill3Cd: number; bonusStars: number; demonStage: boolean;
  skillLv: number; skillMul: number; burstLeft: number;
  /** 御劍劍陣 HUD: split sub-arrays in flight (-1 = none, 0 = mother
   *  array still seeking its first enemy) + the highest wall count
   *  among them. */
  swordArrayCount: number; swordArrayHits: number;
}

/** One row of the end-of-run damage table. */
interface DamageRow {
  id: DamageSource; label: string; color: string; castLabel: string;
  damage: number; casts: number; kills: number;
}
/** Rows for the result table: basic attack always, then every skill /
 *  ult the player actually acquired this run (even at 0 damage, so a
 *  dead pick is visible), plus synergy procs they own. Sorted by
 *  damage; the rows sum to the run total by construction. */
function damageRows(e: Engine): DamageRow[] {
  const cls = CLASSES[e.cls];
  const b = e.build;
  const defs: Array<{ id: DamageSource; label: string; color: string; castLabel: string; show: boolean }> = [
    {
      id: "basic",
      label: `基礎攻擊・${e.cls === "swordsman" && b.swordLv >= 1 ? "劍氣" : cls.projectile}`,
      color: cls.color, castLabel: "射擊", show: true,
    },
    { id: "skill2", label: cls.skill2.name, color: "#34d399", castLabel: "施放", show: b.hasSkill2 },
    { id: "skill3", label: cls.skill3.name, color: "#38bdf8", castLabel: "施放", show: b.hasSkill3 },
    {
      id: "extra", label: cls.extraSkill?.name ?? "格林機關槍",
      color: "#fbbf24", castLabel: "施放", show: Boolean(cls.extraSkill) && b.hasExtra,
    },
    { id: "ult", label: `大招・${cls.ult.name}`, color: "#f87171", castLabel: "施放", show: b.hasUlt },
    {
      id: "pet",
      label: e.pet ? `寵物・${PETS[e.pet.id].name} Lv.${e.pet.lv}` : "寵物",
      color: e.pet ? PETS[e.pet.id].color : "#f9a8d4",
      // Aura pets never attack: their row is the aura's damage share
      // and the count is aura pulses; the gargoyle counts shields.
      castLabel: e.pet?.id === "flowerFairy" || e.pet?.id === "guineaPig"
        ? "光環脈衝"
        : e.pet?.id === "gargoyle" ? "護盾" : "出手",
      show: e.pet !== null,
    },
    { id: "critBoom", label: "連攜・暴擊爆炸", color: "#fde047", castLabel: "觸發", show: b.critBoom },
    { id: "killChain", label: "連攜・擊殺閃電", color: "#facc15", castLabel: "觸發", show: b.chainLightning },
  ];
  return defs
    .filter((d) => d.show)
    .map((d) => ({
      id: d.id, label: d.label, color: d.color, castLabel: d.castLabel,
      ...e.dmgStats[d.id],
    }))
    .sort((a, b2) => b2.damage - a.damage);
}

/** Human-readable pet effect at a level (same petPower numbers the
 *  engine uses, so the card never promises what battle does not do). */
function petEffectText(id: PetId, lv: number): string {
  const pw = petPower(id, lv);
  // Only 小火龍 has an advanced attack skill; the rest gain an
  // advanced auxiliary skill at Lv.18 (雷鳥： basic chain strengthened
  // instead, handled in its own case below).
  const ultNote = (name: string, detail: string, kind = "進階輔助技能") => (pw.ultMul > 0
    ? `；${kind}${name}：${detail}`
    : `；Lv.18 究極體新增${kind}${name}`);
  switch (id) {
    case "guineaPig":
      return `免費光環（不會攻擊、不進化究極體，升級光環持續變強）：全程攻擊 +${pw.atkPct.toFixed(1)}%、射速 +${pw.ratePct.toFixed(1)}%、結算天賦星星 +${pw.starPct.toFixed(1)}%；戰鬥中在底部左右跑、偶爾停下吃瓜子`;
    case "fireDragon":
      return `每 ${pw.cd} 秒噴火：密集處（敵人進前線路段後改打前線）半徑 ${Math.round(pw.radius)} 內每段 ${pw.mul.toFixed(2)} 倍攻擊傷害（隨主角攻擊、技能層數與章節成長）`
        + ultNote("🔥火焰激光", `每噴火 4 次後改放激光柱（維持 3 秒、每秒跳傷一次共 3 跳，柱身與柱底範圍內每段 ${pw.laserMul.toFixed(2)} 倍攻擊${lv >= 30 ? "，超究極體激光更粗" : ""}，傷害計入寵物列）`, "究極技能");
    case "thunderBird":
      return `每 ${pw.cd} 秒閃電連鎖 ${pw.jumps} 段：首段 ${pw.mul.toFixed(2)} 倍攻擊、逐跳衰減 15%（隨主角成長）`
        + (lv >= 30
          ? "；超究極體形態：基礎連鎖再強化（跳躍更多、冷卻更短、傷害跳升；先不做進階攻擊技能）"
          : lv >= 18
            ? "；究極體形態：基礎連鎖強化（跳躍 +2 段、冷卻縮短、傷害跳升；先不做進階攻擊技能）"
            : "；Lv.18 究極體換形態並強化基礎連鎖（跳躍 +2 段、冷卻縮短），Lv.30 超究極體再強化（先不做進階攻擊技能）");
    case "flowerFairy":
      return `光環全程：攻擊 +${pw.atkPct.toFixed(1)}%、射速 +${pw.ratePct.toFixed(0)}%`
        + ultNote("🌸繁花祝福", `每 ${pw.ultCd} 秒光環效果 x${pw.ultMul} 持續 ${pw.ultDur} 秒並補 1 層護盾`);
    case "gargoyle":
      return `全場龍減速 ${pw.slowPct.toFixed(1)}%、綠球磁吸大增、開局護盾 +1 且每 ${pw.shieldCd.toFixed(0)} 秒補 1 層（最多 2）`
        + ultNote("🗿石化凝視", `每 ${pw.ultCd} 秒全場龍減速 ${pw.ultMul}% 持續 ${pw.ultDur} 秒並補 1 層護盾（純輔助、不造成傷害）`);
    case "robot":
      return `每 ${pw.cd} 秒射擊最近龍段 ${pw.mul.toFixed(2)} 倍攻擊（隨主角成長）；每 5 秒所有技能冷卻 -${pw.refund.toFixed(2)} 秒`
        + ultNote("🤖超頻校準", `基礎射擊已強化；每縮短冷卻 ${pw.ultCount} 次後，所有技能冷卻再 -${pw.ultMul} 秒（先不做進階攻擊技能）`);
    case "owl":
      return `每 ${pw.cd} 秒俯衝龍頭 ${pw.mul.toFixed(2)} 倍攻擊（隨主角成長）；暴擊率 +${pw.critPct.toFixed(1)}%、過關天賦星星 +${pw.starPct.toFixed(1)}%、寶箱／精英額外天賦 ★+1`
        + ultNote("🌙月夜增益", `基礎俯衝已強化；每俯衝 4 次後攻擊 +${pw.ultMul}%・暴擊率 +${pw.ultCount}% 持續 ${pw.ultDur} 秒（先不做進階攻擊技能）`);
    case "rockGiant":
      return `每 ${pw.cd} 秒投石密集處（敵人進前線路段後改打前線）：半徑 ${Math.round(pw.radius)} 內每段 ${pw.mul.toFixed(2)} 倍攻擊（隨主角成長）＋減速 50% 持續 ${pw.slowDur.toFixed(1)} 秒；開局護盾 +1 且每 ${pw.shieldCd.toFixed(0)} 秒補 1 層（最多 2，擋紅球／火球懲罰一次）`
        + ultNote("🪨大地守護", `基礎投石已強化；每投石 ${pw.ultCount} 次後護盾補滿（2 層）＋全場龍減速 ${pw.ultMul}% 持續 ${pw.ultDur} 秒（先不做進階攻擊技能）`);
  }
}

/** Menu pet portrait: front view (row 0 of the pet atlas; LULU's front
 *  frame) over a
 *  role-coloured medallion. Evolution is light, not emoji: stage 1
 *  starlight diamonds, stage 2 light wings, stage 3 golden halo;
 *  the sprite also grows slightly per stage. Locked pets are greyed. */
function PetAvatar({ id, lv, size = 76 }: { id: PetId; lv: number; size?: number }) {
  const def = PETS[id];
  const { stage, label } = petStage(Math.max(1, lv), id);
  const spriteH = size * (0.84 + Math.min(stage, 3) * 0.05 + Math.max(0, stage - 3) * 0.03);
  // Rock giant / LULU front frames live in their own atlases; show the
  // body window instead of the whole wide cell (rock: cell x 0..214 of
  // 314; LULU: centred 132px window of her 248px cell). 小火龍 Lv.18+
  // shows the molten-dragon front frame; the five sheet pets show
  // their 究極體 (Lv.18) / 超究極體 (Lv.30) front frame instead.
  const isRock = id === "rockGiant";
  const isGuinea = id === "guineaPig";
  const isFireUlt = id === "fireDragon" && lv >= 18;
  // 五寵 Lv.18 究極體 front = pets-ult.png row 0, Lv.30 超究極體
  // front = row 3 (backgroundPosition y 0% / 60% of 6 rows).
  const petUltCol = PET_ULT_COL[id];
  const isPetUlt = petUltCol !== undefined && lv >= 18;
  const spriteW = isGuinea
    ? (spriteH * 132) / GUINEA_CELL_H
    : isFireUlt ? (spriteH * FIRE_ULT_CELL_W) / FIRE_ULT_CELL_H
    : isPetUlt ? (spriteH * PET_ULT_CELL_W) / PET_ULT_CELL_H
    : isRock ? (spriteH * 214) / ROCK_CELL_H : (spriteH * PET_CELL_W) / PET_CELL_H;
  const unlocked = lv > 0;
  return (
    <span
      className="relative mx-auto flex shrink-0 items-center justify-center"
      style={{ width: spriteW, height: size }}
      role="img"
      aria-label={`${def.name}${unlocked ? ` Lv.${lv} ${label}` : " 未解鎖"}`}
    >
      <span
        className="absolute rounded-full"
        style={{
          width: size, height: size,
          background: `radial-gradient(circle at 50% 38%, ${def.color}44, rgba(0,0,0,0.35) 72%)`,
          border: `2px solid ${def.color}`,
          opacity: unlocked ? 1 : 0.55,
        }}
      />
      {stage >= 2 && unlocked && (
        <>
          <span
            className="absolute"
            style={{
              left: -4, top: size * 0.16, width: size * 0.62, height: size * 0.34,
              background: `radial-gradient(ellipse at center, rgba(255,255,255,0.55), ${def.color}44 55%, transparent 72%)`,
              transform: "rotate(28deg)", borderRadius: "50%",
            }}
          />
          <span
            className="absolute"
            style={{
              right: -4, top: size * 0.16, width: size * 0.62, height: size * 0.34,
              background: `radial-gradient(ellipse at center, rgba(255,255,255,0.55), ${def.color}44 55%, transparent 72%)`,
              transform: "rotate(-28deg)", borderRadius: "50%",
            }}
          />
        </>
      )}
      <span
        className="relative"
        style={{
          width: spriteW, height: spriteH,
          backgroundImage: `url(${isGuinea ? guineaPigUrl : isRock ? rockGiantUrl : isFireUlt ? fireDragonUltUrl : isPetUlt ? petsUltUrl : petsUrl})`,
          backgroundSize: isGuinea ? "752% 400%" : isRock ? "880% 100%" : isFireUlt ? "100% 600%" : isPetUlt ? "500% 600%" : "600% 600%",
          backgroundPosition: isGuinea
            ? "6.7% 0%"
            : isRock || isFireUlt ? "0% 0%"
            : isPetUlt && petUltCol !== undefined
              ? `${petUltCol * 25}% ${lv >= 30 ? 60 : 0}%`
              : `${PET_COL[id] * 20}% 0%`,
          backgroundRepeat: "no-repeat",
          opacity: unlocked ? 1 : 0.6,
          filter: unlocked
            ? `drop-shadow(0 0 ${4 + stage * 3}px ${def.color}88)`
            : "grayscale(0.85)",
        }}
      />
      {stage >= 1 && unlocked && (
        <>
          <span
            className="absolute"
            style={{
              right: size * 0.08, top: size * 0.06, width: 7, height: 7,
              background: "#fff7d6", transform: "rotate(45deg)",
              boxShadow: `0 0 8px 2px ${def.color}`,
            }}
          />
          <span
            className="absolute"
            style={{
              left: size * 0.1, top: size * 0.3, width: 5, height: 5,
              background: "#fff7d6", transform: "rotate(45deg)",
              boxShadow: `0 0 7px 2px ${def.color}`,
            }}
          />
        </>
      )}
      {stage >= 3 && unlocked && (
        <span
          className="absolute"
          style={{
            left: "50%", top: -2, width: size * 0.42, height: size * 0.13,
            transform: "translateX(-50%)", borderRadius: "50%",
            border: "2.5px solid rgba(253,224,71,0.95)",
            boxShadow: "0 0 10px 2px rgba(250,204,21,0.65)",
          }}
        />
      )}
      {stage >= 5 && unlocked && (
        <span
          className="absolute"
          style={{
            left: "50%", top: -7, width: size * 0.58, height: size * 0.17,
            transform: "translateX(-50%)", borderRadius: "50%",
            border: "2px solid rgba(253,224,71,0.8)",
            boxShadow: "0 0 12px 3px rgba(250,204,21,0.55)",
          }}
        />
      )}
      {stage >= 4 && unlocked && (
        <span
          className="absolute"
          style={{
            left: "50%", bottom: 1, width: size * (stage >= 5 ? 1.06 : 0.92),
            height: size * 0.24, transform: "translateX(-50%)",
            borderRadius: "50%",
            border: "3px solid rgba(249,115,22,0.85)",
            boxShadow: "0 0 14px 4px rgba(249,115,22,0.55), inset 0 0 10px 2px rgba(251,146,60,0.5)",
          }}
        />
      )}
    </span>
  );
}

export function App() {
  // Re-render when a portrait/pet chunk arrives (menu art).
  useSyncExternalStore(subscribePortraits, () => portraitVersion);
  const [save, setSave] = useState<SaveData>(() => loadLocalSave());
  const [screen, setScreen] = useState<Screen>("home");
  const [chapter, setChapter] = useState(1);
  const [hud, setHud] = useState<HudState | null>(null);
  const [cards, setCards] = useState<TalentCard[] | null>(null);
  const [rerolls, setRerolls] = useState(1);
  const [paused, setPaused] = useState(false);
  const [result, setResult] = useState<{
    win: boolean; stars: number; petCoins: number; petCoinText: string; kills: number; time: number;
    firstClear: boolean; demonStage: boolean; bestCombo: number; petStarText: string;
    damage: DamageRow[]; totalDamage: number;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmPetReset, setConfirmPetReset] = useState(false);
  const [homeTab, setHomeTab] = useState<"main" | "pets">("main");
  const [warning, setWarning] = useState(false);
  const [demonSpecial, setDemonSpecial] = useState(false);
  const engineRef = useRef<Engine | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;
  const resultHandledRef = useRef(false);

  // Static build: the save lives in localStorage only (see updateSave).

  const updateSave = useCallback((patch: Partial<SaveData>) => {
    setSave((prev) => {
      const next = { ...prev, ...patch, updatedAt: Date.now() };
      try {
        window.localStorage.setItem(SAVE_KEY, JSON.stringify(next));
      } catch {
        // localStorage unavailable (private mode etc.): play on without saving.
      }
      return next;
    });
  }, []);

  const cls = CLASSES[save.selectedClass];
  const maxChapter = save.clearedChapter + 1;
  // Enemy HP scales with the equipped pet's level (Lv.18 -> x3.6).
  const equippedPetLv = save.equippedPet ? (save.pets[save.equippedPet] ?? 0) : 0;
  const equippedPetHpMul = petHpMul(equippedPetLv);
  const equippedPetHpText = `敵人血量額外 x${equippedPetHpMul.toFixed(1)}`;

  // Battle BGM only lives on the battle screen.
  useEffect(() => {
    if (screen !== "battle") stopBgmAudio();
  }, [screen]);

  // Demon stage is no longer rolled into formal chapters; clear any
  // old per-chapter rolls so they can never resurface.
  useEffect(() => {
    try {
      window.localStorage.removeItem("zu-ma-zhi-ye-ban-demon-rolls-v1");
    } catch {
      // localStorage may be unavailable; nothing to clear then.
    }
  }, []);

  const startBattle = useCallback((ch: number, demonStage = false) => {
    const s = saveRef.current;
    const petLv = s.equippedPet ? (s.pets[s.equippedPet] ?? 0) : 0;
    engineRef.current = createEngine(
      s.selectedClass, ch, s.baseAttackLv, demonStage,
      s.equippedPet && petLv > 0 ? { id: s.equippedPet, lv: petLv } : null,
    );
    setWarning(demonStage);
    setDemonSpecial(demonStage);
    resultHandledRef.current = false;
    setChapter(ch);
    setCards(null);
    setPaused(false);
    setResult(null);
    setHud(null);
    setScreen("battle");
  }, []);

  useEffect(() => {
    if (!warning) return;
    const t = window.setTimeout(() => setWarning(false), 2600);
    return () => window.clearTimeout(t);
  }, [warning]);

  // Battle loop.
  useEffect(() => {
    if (screen !== "battle") return;
    let raf = 0;
    let last = 0;
    let hudAt = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const e = engineRef.current;
      const canvas = canvasRef.current;
      if (!e || !canvas) return;
      const dt = last === 0 ? 0 : (now - last) / 1000;
      last = now;
      const blocked = cards !== null || paused || result !== null || warning;
      if (!blocked) stepEngine(e, dt, saveRef.current.muted);
      syncGatlingAudio(e, blocked, saveRef.current.muted);
      syncBgmAudio(!e.over, blocked, saveRef.current.muted);

      const ctx = canvas.getContext("2d");
      if (ctx) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== W * dpr) {
          canvas.width = W * dpr;
          canvas.height = H * dpr;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawGame(ctx, e);
      }

      if (now - hudAt > 120) {
        hudAt = now;
        setHud({
          kills: e.kills, total: e.total, battleLv: e.battleLv,
          killsIntoLv: e.killsIntoLv, killsNeed: killsForLevel(e.battleLv - 1),
          attack: Math.round(currentAttack(e)), time: e.time,
          skill2Cd: Math.max(0, e.skill2ReadyAt - e.time),
          ultCd: Math.max(0, e.ultReadyAt - e.time),
          hasSkill2: e.build.hasSkill2, hasUlt: e.build.hasUlt,
          projectiles: e.build.projectiles, bounce: e.build.bounce, pierce: e.build.pierce,
          hasExtra: e.build.hasExtra,
          extraCd: Math.max(0, e.extraReadyAt - e.time),
          gatlingLeft: e.gatling ? Math.max(0, e.gatling.fireUntil - e.time) : 0,
          demonArrowLeft: e.demonArrow ? e.demonArrow.shots : 0,
          demonChain: e.demonArrow ? e.demonArrow.chain : 0,
          demonChasePending: e.demonChasePending,
          robotsLeft: Math.max(0, e.robotsUntil - e.time),
          swordLv: e.build.swordLv,
          phaseName: e.phaseName, phaseDesc: e.phaseDesc, combo: e.combo,
          shieldCharges: e.shieldCharges, hasSkill3: e.build.hasSkill3,
          skill3Cd: Math.max(0, e.skill3ReadyAt - e.time),
          bonusStars: e.bonusStars, demonStage: e.demonStage,
          skillLv: skillLevels(e), skillMul: skillSetMul(e),
          burstLeft: Math.max(0, e.burstUntil - e.time),
          swordArrayCount: e.swordArrays.length === 0
            ? -1
            : e.swordArrays.filter((arr) => arr.split).length,
          swordArrayHits: e.swordArrays.reduce(
            (max, arr) => Math.max(max, arr.split ? arr.wallHits : 0), 0,
          ),
        });
      }

      // Level-up: pause and offer 3 talents.
      if (e.pendingLevels > 0 && cards === null && !e.over) {
        setRerolls(saveRef.current.baseAttackLv >= 15 ? 2 : 1);
        setCards(drawTalents(e.build, CLASSES[e.cls], { phase: e.phaseIdx + 1, skillLv: skillLevels(e), kills: e.kills, battleLv: e.battleLv }));
        if (!saveRef.current.muted) beep(784, 0.18, "triangle", 0.07, 1175);
      }

      if (e.over && !resultHandledRef.current) {
        resultHandledRef.current = true;
        const info = chapterInfo(e.chapter);
        // Demon special stage never touches formal progress: no
        // first-clear, no chapter advance, win pays replay stars x2.
        const firstClear = !e.demonStage && e.over === "win" && e.chapter > saveRef.current.clearedChapter;
        const baseStars = (e.over === "win"
          ? firstClear ? info.firstClearStars : info.replayStars
          : Math.min(6, Math.floor(e.kills / 50))) + e.bonusStars;
        const starPet = e.pet?.id === "owl" || e.pet?.id === "guineaPig" ? e.pet : null;
        const petStarMul = starPet
          ? 1 + petPower(starPet.id, starPet.lv).starPct / 100 : 1;
        const stars = Math.round(baseStars * (e.demonStage ? 2 : 1) * petStarMul);
        const coinReward = petCoinReward({
          chapter: e.chapter, win: e.over === "win", firstClear,
          demonStage: e.demonStage, kills: e.kills,
        });
        const damage = damageRows(e);
        setResult({
          win: e.over === "win", stars,
          petCoins: coinReward.total,
          petCoinText: `${e.over === "win" ? (firstClear ? "首次通關" : "通關") : "奮戰"} 🐾${coinReward.base}`
            + (coinReward.milestone > 0 ? `＋擊殺里程碑 🐾${coinReward.milestone}` : "")
            + (coinReward.doubled ? "，惡魔特殊關 x2" : ""),
          kills: e.kills, time: e.time,
          firstClear, demonStage: e.demonStage, bestCombo: e.bestCombo,
          petStarText: starPet
            ? `${PETS[starPet.id].emoji} ${PETS[starPet.id].name}天賦星星 +${petPower(starPet.id, starPet.lv).starPct.toFixed(1)}%`
            : "",
          damage, totalDamage: damage.reduce((sum, r) => sum + r.damage, 0),
        });
        updateSave({
          stars: saveRef.current.stars + stars,
          petCoins: saveRef.current.petCoins + coinReward.total,
          clearedChapter: e.over === "win" && !e.demonStage
            ? Math.max(saveRef.current.clearedChapter, e.chapter)
            : saveRef.current.clearedChapter,
        });
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      stopGatlingAudio(false);
    };
  }, [screen, cards, paused, result, warning, updateSave]);

  const chooseCard = (card: TalentCard) => {
    const e = engineRef.current;
    if (!e) return;
    const hadSkill2 = e.build.hasSkill2;
    const hadUlt = e.build.hasUlt;
    const hadExtra = e.build.hasExtra;
    const hadSkill3 = e.build.hasSkill3;
    e.build = applyTalent(e.build, card.id);
    if (!hadSkill2 && e.build.hasSkill2) e.skill2ReadyAt = e.time + 2.5;
    if (!hadUlt && e.build.hasUlt) e.ultReadyAt = e.time + 4;
    if (!hadExtra && e.build.hasExtra) e.extraReadyAt = e.time + 2;
    if (!hadSkill3 && e.build.hasSkill3) e.skill3ReadyAt = e.time + 2;
    if (card.id === "swordup") {
      addFloater(
        e, e.heroX, HERO_Y - 130,
        e.build.swordLv >= 3 ? "飛劍進化・大劍氣！" : e.build.swordLv === 2 ? "劍氣橫幅加寬！" : "劍氣！每發打 3 段",
        "#fca5a5", true,
      );
    }
    e.pendingLevels = Math.max(0, e.pendingLevels - 1);
    if (!saveRef.current.muted) beep(988, 0.14, "triangle", 0.06, 1319);
    setCards(null);
  };

  const rerollCards = () => {
    const e = engineRef.current;
    if (!e || rerolls <= 0) return;
    setRerolls(rerolls - 1);
    setCards(drawTalents(e.build, CLASSES[e.cls], { phase: e.phaseIdx + 1, skillLv: skillLevels(e), kills: e.kills, battleLv: e.battleLv }));
  };

  const fireUlt = () => {
    const e = engineRef.current;
    if (e && cards === null && !paused && !warning) castUlt(e, saveRef.current.muted);
  };
  const fireSkill2 = () => {
    const e = engineRef.current;
    if (e && cards === null && !paused && !warning) tryCastSkill2(e, saveRef.current.muted);
  };
  const fireSkill3 = () => {
    const e = engineRef.current;
    if (e && cards === null && !paused && !warning) tryCastSkill3(e, saveRef.current.muted);
  };

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const e = engineRef.current;
      if (!e || screen !== "battle") return;
      if (ev.key === "ArrowLeft") e.heroTargetX = Math.max(30, e.heroTargetX - 34);
      if (ev.key === "ArrowRight") e.heroTargetX = Math.min(W - 30, e.heroTargetX + 34);
      if (ev.key === " ") {
        ev.preventDefault();
        fireUlt();
      }
      if (ev.key === "q" || ev.key === "Q") fireSkill2();
      if (ev.key === "e" || ev.key === "E") fireSkill3();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Diagnostic handle for playtest verification.
  useEffect(() => {
    (window as unknown as { __zuma?: unknown }).__zuma = engineRef;
  }, []);

  const onCanvasPointer = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const e = engineRef.current;
    const canvas = canvasRef.current;
    if (!e || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * W;
    e.heroTargetX = Math.max(30, Math.min(W - 30, x));
  };

  const baseCost = save.baseAttackLv >= BASE_ATTACK_MAX ? null : baseAttackCost(save.baseAttackLv);
  // Pet investment reset: every unlocked pet back to Lv.1, upgrade
  // 肉球幣 refunded in full (LULU at her half price); unlocks are kept, so
  // unlock fees are not refunded and the equipped pet stays equipped.
  const petRefundRows = PET_IDS
    .map((id) => ({ id, lv: save.pets[id] ?? 0, refund: petLevelRefund(id, save.pets[id] ?? 0) }))
    .filter((row) => row.refund > 0);
  const petRefundTotal = petRefundRows.reduce((sum, row) => sum + row.refund, 0);
  const chapterButtons = useMemo(() => {
    const list: number[] = [];
    for (let ch = 1; ch <= maxChapter + 1; ch += 1) list.push(ch);
    return list;
  }, [maxChapter]);

  if (screen === "battle") {
    const e = engineRef.current;
    const ultReady = hud?.hasUlt && hud.ultCd <= 0;
    return (
      <div className="mx-auto flex h-dvh w-full max-w-[480px] flex-col overflow-hidden bg-[var(--bg)]">
        <div className="flex items-center gap-2 px-3 pt-safe text-sm">
          <span className="whitespace-nowrap font-bold">{demonSpecial ? "😈 惡魔特殊關" : `第 ${chapter} 章`}</span>
          <span className="text-[var(--dim)]">
            擊殺 {hud?.kills ?? 0}/{hud?.total ?? "…"}
          </span>
          <span className="text-[var(--dim)]">
            {hud ? `${Math.floor(hud.time / 60)}:${String(Math.floor(hud.time % 60)).padStart(2, "0")}` : "0:00"}
          </span>
          <span className="ml-auto flex gap-1.5">
            <button
              type="button"
              aria-label="切換倍速"
              className="rounded-lg bg-[var(--surface)] px-2.5 py-1 font-bold"
              onClick={() => {
                if (e) e.speedMul = e.speedMul === 1 ? 2 : 1;
                setHud((h) => (h ? { ...h } : h));
              }}
            >
              {e?.speedMul === 2 ? "2x" : "1x"}
            </button>
            <button
              type="button"
              aria-label="暫停"
              className="rounded-lg bg-[var(--surface)] px-2.5 py-1 font-bold"
              onClick={() => setPaused(true)}
            >
              ❚❚
            </button>
          </span>
        </div>
        <div className="px-3 pt-1.5">
          <div className="flex items-center gap-2 text-xs">
            <span className="rounded-md px-1.5 py-0.5 font-bold text-black" style={{ background: cls.color }}>
              戰鬥 Lv.{hud?.battleLv ?? 1}
            </span>
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-black/50" aria-label="升等進度">
              <div
                className="h-full rounded-full bg-amber-400 transition-all"
                style={{ width: `${hud ? Math.min(100, (hud.killsIntoLv / hud.killsNeed) * 100) : 0}%` }}
              />
            </div>
            <span className="text-[var(--dim)]">
              再殺 {hud ? Math.max(0, hud.killsNeed - hud.killsIntoLv) : "…"} 升等
            </span>
          </div>
          <div className="mt-1 flex flex-wrap gap-1.5 text-xs text-[var(--dim)]">
            <span>攻擊 {hud?.attack ?? "…"}</span>
            <span>・{cls.evolves && (hud?.swordLv ?? 0) >= 1 ? "劍氣" : cls.projectile} x{hud?.projectiles ?? 1}</span>
            {(hud?.bounce ?? 0) > 0 && <span>・彈跳 {hud?.bounce}/{BOUNCE_MAX}</span>}
            {(hud?.pierce ?? 0) > 0 && <span>・貫穿 {hud?.pierce}</span>}
            {hud?.hasSkill2 && (
              <span>・{cls.skill2.name} {hud.skill2Cd > 0 ? `${hud.skill2Cd.toFixed(0)}s` : "就緒"}</span>
            )}
            {hud?.hasExtra && (
              <span>・{cls.extraSkill?.name ?? "格林機關槍"} {hud.demonArrowLeft > 0 ? (hud.demonChain > 0 ? `追擊 ${hud.demonChain}/${DEMON_ARROW_CHASE_MAX}・齊射 ${hud.demonArrowLeft}發` : `鎖定齊射 ${hud.demonArrowLeft}發`) : hud.demonChasePending > 0 ? `追擊 ${hud.demonChasePending}/${DEMON_ARROW_CHASE_MAX} 待鎖定` : hud.gatlingLeft > 0 ? `連發中 ${hud.gatlingLeft.toFixed(1)}s` : hud.extraCd > 0 ? `${hud.extraCd.toFixed(0)}s` : "就緒"}</span>
            )}
            {(hud?.robotsLeft ?? 0) > 0 && <span>・飛行機器人 {hud?.robotsLeft.toFixed(0)}s</span>}
            {cls.evolves && (
              <span>・{(hud?.swordLv ?? 0) >= 1 ? `劍氣 Lv.${hud?.swordLv}（每發打 3 段）` : "飛劍強化 0/3"}</span>
            )}
            {(hud?.swordArrayCount ?? -1) >= 0 && <span className="font-bold text-sky-300">・御劍劍陣 {hud?.swordArrayCount === 0 ? `母陣尋敵中・碰怪擴散x${SWORD_ARRAY_SPLIT_COUNT}` : `子陣x${hud?.swordArrayCount}・反彈 ${hud?.swordArrayHits}/${SWORD_ARRAY_BOUNCE_MAX}`}</span>}
            {save.equippedPet && (save.pets[save.equippedPet] ?? 0) > 0 && (
              <span className="font-bold" style={{ color: PETS[save.equippedPet].color }}>
                ・{PETS[save.equippedPet].emoji} {PETS[save.equippedPet].name} Lv.{save.pets[save.equippedPet]}（{equippedPetHpText}）
              </span>
            )}
          </div>
        </div>

        <div className="px-3 pt-0.5 text-xs">
          <span className="font-black text-amber-300">
            {hud?.demonStage ? "😈 惡魔特殊關・" : ""}階段・{hud?.phaseName || "準備中"}
          </span>
          <span className="text-[var(--dim)]"> {hud?.phaseDesc}</span>
          {(hud?.combo ?? 0) >= 5 && <span className="font-black text-orange-400"> ・{hud?.combo} 連殺</span>}
          {(hud?.shieldCharges ?? 0) > 0 && <span className="text-sky-300"> ・護盾 x{hud?.shieldCharges}</span>}
          {(hud?.bonusStars ?? 0) > 0 && <span className="text-amber-300"> ・寶箱 ★+{hud?.bonusStars}</span>}
          <span className="font-bold text-violet-300">
            {" "}・技能戰力 Lv.{hud?.skillLv ?? 0}（集結 x{(hud?.skillMul ?? 1).toFixed(2)}
            {(hud?.skillLv ?? 0) < 3 ? "，3 層質變" : (hud?.skillLv ?? 0) < 6 ? "，6 層技能減速" : (hud?.skillLv ?? 0) < 9 ? "，9 層擊殺返CD" : (hud?.skillLv ?? 0) < 12 ? "，12 層集結爆發" : "，集結完成"}）
          </span>
          {(hud?.burstLeft ?? 0) > 0 && <span className="font-black text-yellow-300"> 集結爆發 {hud?.burstLeft.toFixed(0)}s！</span>}
        </div>
        <div className="relative min-h-0 flex-1 px-2 pt-1">
          <canvas
            ref={canvasRef}
            aria-label="戰鬥畫面，拖動移動角色"
            className="mx-auto block h-auto max-w-full touch-none rounded-2xl"
            style={{
              aspectRatio: `${W}/${H}`,
              width: "min(100%, 440px, calc((100dvh - 152px) * 0.65625))",
            }}
            onPointerDown={onCanvasPointer}
            onPointerMove={(ev) => {
              if (ev.buttons > 0 || ev.pointerType === "touch") onCanvasPointer(ev);
            }}
          />
          {hud?.hasSkill2 && (
            <button
              type="button"
              aria-label={`釋放技能 ${cls.skill2.name}`}
              onClick={fireSkill2}
              disabled={hud.skill2Cd > 0}
              className={`absolute bottom-20 left-4 flex h-20 w-20 flex-col items-center justify-center rounded-full border-4 text-sm font-black shadow-lg ${
                hud.skill2Cd <= 0
                  ? "animate-pulse border-emerald-300 bg-emerald-600 text-white"
                  : "border-slate-500 bg-slate-700/85 text-slate-300"
              }`}
            >
              <span>{cls.skill2.name}</span>
              <span className="text-xs font-bold">{hud.skill2Cd <= 0 ? "點我釋放" : `${Math.ceil(hud.skill2Cd)}s`}</span>
            </button>
          )}
          {hud?.hasSkill3 && (
            <button
              type="button"
              aria-label={`釋放技能 ${cls.skill3.name}`}
              onClick={fireSkill3}
              disabled={hud.skill3Cd > 0}
              className={`absolute bottom-44 left-4 flex h-16 w-16 flex-col items-center justify-center rounded-full border-4 text-xs font-black shadow-lg ${
                hud.skill3Cd <= 0
                  ? "animate-pulse border-sky-300 bg-sky-600 text-white"
                  : "border-slate-500 bg-slate-700/85 text-slate-300"
              }`}
            >
              <span>{cls.skill3.name}</span>
              <span className="text-[11px] font-bold">{hud.skill3Cd <= 0 ? "點我釋放" : `${Math.ceil(hud.skill3Cd)}s`}</span>
            </button>
          )}
          {hud?.hasUlt && (
            <button
              type="button"
              aria-label={`釋放大招 ${cls.ult.name}`}
              onClick={fireUlt}
              disabled={!ultReady}
              className={`absolute bottom-20 right-4 flex h-20 w-20 flex-col items-center justify-center rounded-full border-4 text-sm font-black shadow-lg ${
                ultReady
                  ? "animate-pulse border-yellow-300 bg-red-600 text-white"
                  : "border-slate-500 bg-slate-700/85 text-slate-300"
              }`}
            >
              <span>{cls.ult.name}</span>
              <span className="text-xs font-bold">{ultReady ? "點我釋放" : `${Math.ceil(hud.ultCd)}s`}</span>
            </button>
          )}
        </div>
        <p className="pb-safe px-3 pb-2 text-center text-xs text-[var(--dim)]">
          拖動移動{cls.name}・自動射擊・技能手動點按鈕釋放（Q/E/空白鍵）・接綠球躲紅球與火球紅線
        </p>

        {warning && (
          <button
            type="button"
            aria-label="惡魔特殊關警告，點任意處開始"
            onClick={() => setWarning(false)}
            className="fixed inset-0 z-30 flex flex-col items-center justify-center bg-red-950/85 p-6 text-center"
          >
            <span className="animate-pulse text-5xl font-black tracking-widest text-red-500">WARNING</span>
            <span className="mt-3 text-2xl font-black text-red-200">惡魔特殊關！！</span>
            <span className="mt-2 text-sm text-red-300">
              約四分之一龍段惡魔化・血量較厚・地獄背景・獎勵 x2・失敗不影響正式進度
            </span>
            <span className="mt-6 rounded-xl bg-red-600 px-5 py-2.5 font-black text-white">點任意處開打</span>
          </button>
        )}

        {cards && (
          <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-label="升等三選一天賦">
            <div className="w-full max-w-[440px]">
              <h2 className="text-center text-2xl font-black text-amber-300">
                升等！戰鬥 Lv.{hud?.battleLv}
              </h2>
              <p className="mt-1 text-center text-sm text-[var(--dim)]">三選一，本局限定</p>
              <div className="mt-4 grid gap-3">
                {cards.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => chooseCard(card)}
                    className={`rounded-2xl border-2 p-4 text-left transition active:scale-[0.98] ${RARITY_STYLE[card.rarity].card}`}
                  >
                    <span className="flex items-center gap-2">
                      <span className={`rounded-md px-1.5 py-0.5 text-xs font-bold ${RARITY_STYLE[card.rarity].chip}`}>{card.tag}</span>
                      <span className={`text-lg font-black ${RARITY_STYLE[card.rarity].title}`}>{card.title}</span>
                    </span>
                    <span className="mt-1 block text-sm text-[var(--dim)]">{card.desc}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={rerollCards}
                disabled={rerolls <= 0}
                className="mx-auto mt-4 block rounded-xl bg-[var(--surface)] px-4 py-2 font-bold disabled:opacity-40"
              >
                重抽（剩 {rerolls} 次）
              </button>
            </div>
          </div>
        )}

        {paused && !cards && (
          <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-label="暫停選單">
            <div className="w-full max-w-[360px] rounded-3xl bg-[var(--surface)] p-5">
              <h2 className="text-xl font-black">暫停</h2>
              {e && (
                <p className="mt-2 text-sm leading-6 text-[var(--dim)]">
                  {cls.name}・攻擊 {Math.round(currentAttack(e))}・{cls.projectile} x{e.build.projectiles}
                  <br />
                  彈跳 {e.build.bounce}/{BOUNCE_MAX}（後期解鎖・衰減 70%／50%／35%）・貫穿 {e.build.pierce}・暴擊 {Math.round((e.build.critChance + owlBuff(e).critPct / 100) * 100)}%
                  <br />
                  {e.build.hasSkill2 ? `${cls.skill2.name} 已取得（傷害 Lv.${e.build.skill2DmgLv}）` : `${cls.skill2.name} 未取得`}
                  <br />
                  {e.build.hasUlt ? `${cls.ult.name} 已取得（傷害 Lv.${e.build.ultDmgLv}）` : `${cls.ult.name} 未取得`}
                  <br />
                  {e.build.hasSkill3 ? `${cls.skill3.name} 已取得（強化 Lv.${e.build.skill3Lv}）` : `${cls.skill3.name} 未取得`}
                  {cls.extraSkill && (
                    <>
                      <br />
                      {e.build.hasExtra ? `${cls.extraSkill.name} 已取得（傷害 Lv.${e.build.extraDmgLv}／${e.cls === "gunner" ? "持續與寬度" : e.cls === "archer" ? "連段發數" : "冷卻"} Lv.${e.build.extraUpLv}）` : `${cls.extraSkill.name} 未取得`}
                    </>
                  )}
                  {cls.evolves && (
                    <>
                      <br />
                      {e.build.swordLv >= 1 ? `劍氣 Lv.${e.build.swordLv}/3（每發橫掃 ${e.build.classTalent ? 5 : 3} 段${e.build.swordLv >= 3 ? "・已進化大劍氣" : ""}）` : "飛劍強化 0/3（強化一次變劍氣打 3 段）"}
                    </>
                  )}
                  <br />
                  {e.pet && (
                    <>
                      寵物：{PETS[e.pet.id].emoji} {PETS[e.pet.id].name} Lv.{e.pet.lv}（{PETS[e.pet.id].roleLabel}・{petStage(e.pet.lv, e.pet.id).label}）— {petEffectText(e.pet.id, e.pet.lv)}
                      <br />
                    </>
                  )}
                  連攜：{[e.build.critBoom && "暴擊爆炸", e.build.chainLightning && "擊殺閃電", e.build.magnet && "磁吸接球", e.build.dodgeShield && "閃避護盾", e.build.skillRefund && "技能返還", e.build.comboSurge && "連殺狂潮", e.build.lastStand && "背水一戰", e.build.orbFrenzy && "接球狂熱"].filter(Boolean).join("、") || "尚未取得"}
                  {e.build.classTalent && <><br />職業質變已取得</>}
                </p>
              )}
              <div className="mt-4 grid gap-2">
                <button type="button" className="rounded-xl bg-amber-500 py-2.5 font-black text-black" onClick={() => setPaused(false)}>
                  繼續戰鬥
                </button>
                <button type="button" className="rounded-xl bg-black/30 py-2.5 font-bold" onClick={() => startBattle(chapter, demonSpecial)}>
                  {demonSpecial ? "重新開始惡魔特殊關" : "重新開始本章"}
                </button>
                <button
                  type="button"
                  className="rounded-xl bg-black/30 py-2.5 font-bold"
                  onClick={() => {
                    setPaused(false);
                    setScreen("home");
                  }}
                >
                  回主畫面（本局不結算）
                </button>
              </div>
            </div>
          </div>
        )}

        {result && (
          <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-label="戰鬥結果">
            <div className="max-h-[94dvh] w-full max-w-[420px] overflow-y-auto rounded-3xl bg-[var(--surface)] p-4 text-center">
              <h2 className={`text-3xl font-black ${result.win ? "text-amber-300" : "text-red-400"}`}>
                {result.win ? "勝利！" : "防線被突破"}
              </h2>
              <p className="mt-2 text-sm text-[var(--dim)]">
                {result.demonStage ? `😈 惡魔特殊關（第 ${chapter} 章強度）` : `第 ${chapter} 章`}・擊殺 {result.kills}・用時 {Math.floor(result.time / 60)} 分 {Math.floor(result.time % 60)} 秒
                {result.firstClear ? "・首次通關" : ""}{result.demonStage ? "・惡魔特殊關獎勵 x2・正式進度不變" : ""}{result.petStarText ? `・${result.petStarText}` : ""}・最高 {result.bestCombo} 連殺
              </p>
              <p className="mt-2 text-lg font-black text-amber-300">★ 天賦星星 +{result.stars}</p>
              <p className="text-lg font-black text-pink-300">🐾 肉球幣 +{result.petCoins}</p>
              <p className="text-xs text-[var(--dim)]">{result.petCoinText}（寵物專用，與天賦星星分開）</p>
              <div className="mt-3 text-left" aria-label="招式累計傷害表">
                <div className="flex items-baseline justify-between">
                  <h3 className="text-base font-black">招式累計傷害</h3>
                  <span className="text-sm font-bold text-[var(--dim)]">
                    總傷 {fmtNum(result.totalDamage)}
                  </span>
                </div>
                <div className="mt-2 grid gap-2">
                  {result.damage.map((row) => {
                    const pct = result.totalDamage > 0
                      ? (row.damage / result.totalDamage) * 100 : 0;
                    return (
                      <div key={row.id}>
                        <div className="flex items-baseline gap-2 text-sm">
                          <span className="font-black" style={{ color: row.color }}>{row.label}</span>
                          <span className="ml-auto font-black tabular-nums">{fmtNum(row.damage)}</span>
                          <span className="w-12 text-right font-bold tabular-nums text-[var(--dim)]">
                            {pct >= 0.1 || pct === 0 ? `${pct.toFixed(1)}%` : "<0.1%"}
                          </span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-black/50" aria-hidden="true">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${Math.max(pct, row.damage > 0 ? 1.5 : 0)}%`, background: row.color }}
                          />
                        </div>
                        <p className="mt-0.5 text-xs text-[var(--dim)]">
                          {row.castLabel} {row.casts} 次・擊殺 {row.kills}
                          {row.damage <= 0 ? "・本局無傷害" : ""}
                        </p>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-3 text-[11px] leading-4 text-[var(--dim)]">
                  多重／貫穿／彈跳／劍氣濺射計入基礎攻擊；持續技能、連鎖與集結爆發計入該技能；標記增傷與爆炸計入標記技能；寵物傷害獨立一列（花精靈與天竺鼠LULU列的是光環增傷份額、次數是光環脈衝，石像鬼不打怪、列的是護盾次數，岩石巨人列投石傷害）。傷害以實際扣掉的血量＋護盾計算，溢傷不計，各招加總即總傷。
                </p>
              </div>
              <div className="mt-5 grid gap-2">
                {result.win && !result.demonStage && (
                  <button type="button" className="rounded-xl bg-amber-500 py-3 font-black text-black" onClick={() => startBattle(chapter + 1)}>
                    下一章（第 {chapter + 1} 章）
                  </button>
                )}
                <button type="button" className="rounded-xl bg-black/30 py-3 font-bold" onClick={() => startBattle(chapter, result.demonStage)}>
                  {result.demonStage ? "再挑戰一次惡魔特殊關" : "再打一次本章"}
                </button>
                <button
                  type="button"
                  className="rounded-xl bg-black/30 py-3 font-bold"
                  onClick={() => {
                    setResult(null);
                    setScreen("home");
                  }}
                >
                  回主畫面升級基礎天賦
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Class-card stats, "base -> opening value": attack includes the base
  // talent multiplier and the equipped aura pet (花精靈/天竺鼠LULU), fire
  // rate includes only that aura — the same factors currentAttack and the
  // firing loop apply at battle start (in-battle talents/orbs add later).
  const auraPetId =
    save.equippedPet && (save.pets[save.equippedPet] ?? 0) > 0 &&
    (save.equippedPet === "flowerFairy" || save.equippedPet === "guineaPig")
      ? save.equippedPet
      : null;
  const auraPower = auraPetId ? petPower(auraPetId, save.pets[auraPetId] ?? 1) : null;
  const openingAttack = (info: ClassInfo) =>
    info.attack * baseAttackMultiplier(save.baseAttackLv) * (1 + (auraPower?.atkPct ?? 0) / 100);
  const openingRate = (info: ClassInfo) =>
    info.fireRate * (1 + (auraPower?.ratePct ?? 0) / 100);
  const fmtStat = (v: number, digits: number) => String(Number(v.toFixed(digits)));

  // -------------------------------------------------------------- home
  return (
    <div className="mx-auto min-h-dvh w-full max-w-[560px] bg-[var(--bg)] px-4 pb-safe">
      <div className="flex flex-wrap items-center gap-2 pt-safe">
        <span className="rounded-full bg-amber-500/20 px-3 py-1 font-black text-amber-300" aria-label={`天賦星星 ${save.stars}`}>★ 天賦 {save.stars}</span>
        <span className="rounded-full bg-pink-500/20 px-3 py-1 font-black text-pink-300" aria-label={`寵物肉球幣 ${save.petCoins}`}>🐾 肉球 {save.petCoins}</span>
        <span className="text-sm text-[var(--dim)]">已通關 {save.clearedChapter} 章</span>
        <button
          type="button"
          aria-label={save.muted ? "開啟音效" : "靜音"}
          className="ml-auto rounded-lg bg-[var(--surface)] px-3 py-1 font-bold"
          onClick={() => updateSave({ muted: !save.muted })}
        >
          {save.muted ? "🔇 音效關" : "🔊 音效開"}
        </button>
      </div>
      {save.petMigration && (
        <div className="mt-2 flex items-center gap-2 rounded-2xl bg-pink-500/15 p-3 text-sm leading-6" role="status">
          <p className="min-w-0 flex-1">
            🐾 寵物貨幣已與天賦星星分開：以前解鎖／升級寵物花的
            <b className="text-amber-300"> ★ {save.petMigration.refundStars} 已退回天賦星星</b>，
            並依已通關 {save.clearedChapter} 章補發
            <b className="text-pink-300"> 🐾 {save.petMigration.grantedCoins} 肉球幣</b>；
            寵物解鎖與等級不變，之後寵物只花肉球幣。
          </p>
          <button
            type="button"
            className="shrink-0 rounded-xl bg-black/30 px-3 py-2 font-black"
            onClick={() => updateSave({ petMigration: null })}
          >
            知道了
          </button>
        </div>
      )}

      <h1 className="mt-4 text-lg font-black">章節（一局約 4~5 分鐘）</h1>
      <div className="mt-2 grid grid-cols-4 gap-2">
        {chapterButtons.map((ch) => {
          const locked = ch > maxChapter;
          const cleared = ch <= save.clearedChapter;
          return (
            <button
              key={ch}
              type="button"
              disabled={locked}
              aria-label={locked ? `第 ${ch} 章未解鎖` : `開始第 ${ch} 章`}
              onClick={() => startBattle(ch)}
              className={`rounded-2xl py-3 font-black ${
                locked
                  ? "bg-black/30 text-[var(--dim)] opacity-50"
                  : ch === maxChapter
                    ? "bg-amber-500 text-black"
                    : "bg-[var(--surface)]"
              }`}
            >
              {locked ? "🔒" : cleared ? "★" : "▶"} {ch}
              <span className="block text-[11px] font-bold opacity-80">
                {chapterInfo(ch).segments} 段・龍群
              </span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        disabled={save.clearedChapter < 1}
        aria-label={save.clearedChapter < 1
          ? "惡魔特殊關未解鎖，通關第 1 章後開放"
          : `挑戰惡魔特殊關，第 ${save.clearedChapter} 章強度，獎勵天賦星星與肉球幣 x2，失敗不影響正式進度`}
        onClick={() => startBattle(Math.max(1, save.clearedChapter), true)}
        className={`mt-3 w-full rounded-2xl border-2 border-red-900 py-3 text-left font-black ${
          save.clearedChapter < 1 ? "bg-black/30 text-[var(--dim)] opacity-50" : "bg-red-950 text-red-200"
        }`}
      >
        <span className="px-4">
          😈 惡魔特殊關{save.clearedChapter < 1 ? "（通關第 1 章後解鎖）" : ""}
          <span className="block text-xs font-bold opacity-80">
            {save.clearedChapter < 1
              ? "額外挑戰關，不會出現在正式章節"
              : `以第 ${save.clearedChapter} 章強度挑戰・約四分之一龍段惡魔化・獎勵天賦星星與肉球幣 x2・失敗不影響正式進度`}
          </span>
        </span>
      </button>

      <h2 className="mt-5 text-lg font-black">選職業</h2>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(Object.keys(CLASSES) as ClassId[]).map((id) => {
          const info = CLASSES[id];
          const selected = save.selectedClass === id;
          return (
            <button
              key={id}
              type="button"
              aria-label={`選擇職業 ${info.name}，攻擊 ${info.attack} 到 ${fmtStat(openingAttack(info), 1)}，攻速 ${fmtStat(info.fireRate, 2)} 到 ${fmtStat(openingRate(info), 2)} 發每秒`}
              aria-pressed={selected}
              onClick={() => {
                updateSave({ selectedClass: id });
                playShot(id, save.muted);
              }}
              className={`rounded-2xl border-2 p-2 text-center ${
                selected ? "bg-[var(--surface)]" : "border-[var(--border)] bg-black/20 opacity-80"
              }`}
              style={selected ? { borderColor: info.color } : undefined}
            >
              <img
                src={PORTRAITS[id]}
                alt={`${info.name}正面圖`}
                className="mx-auto block h-40 w-full object-contain sm:h-36"
                draggable={false}
              />
              <span className="mt-1 block font-black" style={{ color: info.color }}>{info.name}</span>
              <span className="block whitespace-nowrap text-[11px] leading-4 tracking-tight text-[var(--dim)] sm:text-[10px]">
                攻擊 {info.attack} → <b className="text-[var(--text)]">{fmtStat(openingAttack(info), 1)}</b>・{info.projectile}
              </span>
              <span className="block whitespace-nowrap text-[11px] leading-4 tracking-tight text-[var(--dim)] sm:text-[10px]">
                攻速 {fmtStat(info.fireRate, 2)} → <b className="text-[var(--text)]">{fmtStat(openingRate(info), 2)}</b> 發/秒
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-xs leading-5 text-[var(--dim)]">
        角色下方為「基礎 → 開局實際」：攻擊含基礎天賦 Lv.{save.baseAttackLv}（x{baseAttackMultiplier(save.baseAttackLv).toFixed(2)}）
        {auraPower && auraPetId
          ? <>＋{PETS[auraPetId].name} Lv.{save.pets[auraPetId]} 光環（攻擊 +{fmtStat(auraPower.atkPct, 1)}%、攻速 +{fmtStat(auraPower.ratePct, 1)}%）</>
          : "，目前未帶攻擊／攻速光環寵物"}
        ；攻速不吃基礎天賦。戰鬥中三選一天賦、接球等加成另計。
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2" role="tablist" aria-label="主畫面分頁">
        <button
          type="button" role="tab" aria-selected={homeTab === "main"}
          onClick={() => setHomeTab("main")}
          className={`rounded-xl py-2.5 font-black ${homeTab === "main" ? "bg-amber-500 text-black" : "bg-[var(--surface)] text-[var(--dim)]"}`}
        >
          ⚔️ 戰鬥
        </button>
        <button
          type="button" role="tab" aria-selected={homeTab === "pets"}
          onClick={() => setHomeTab("pets")}
          className={`rounded-xl py-2.5 font-black ${homeTab === "pets" ? "bg-amber-500 text-black" : "bg-[var(--surface)] text-[var(--dim)]"}`}
        >
          🐾 寵物{save.equippedPet && (save.pets[save.equippedPet] ?? 0) > 0
            ? `・${PETS[save.equippedPet].emoji} ${PETS[save.equippedPet].name} Lv.${save.pets[save.equippedPet]}`
            : ""}
        </button>
      </div>

      {homeTab === "pets" ? (
        <section aria-label="寵物頁">
          <h2 className="mt-4 text-lg font-black">寵物夥伴（裝備一隻上場）</h2>
          <p className="mt-1 text-sm leading-6 text-[var(--dim)]">
            攻擊型自動打怪、Buff 型專心加成、均衡型兩邊都沾。寵物固定站在畫面右下角默默自動出手（不跟隨主角、不擋技能鈕；大小與位置固定，主角移動靠近也不會縮小或移位，保持不透明），傷害在結算表獨立一列；
            例外是免費寵物天竺鼠LULU：開局就解鎖、只有光環不會攻擊，戰鬥中照自己的路線在畫面底部左右跑來跑去、偶爾停下吃瓜子，主角移動不會影響她的大小與位置（保持不透明）。
            用🐾肉球幣解鎖與升級（最高 Lv.{PET_MAX_LV}，LULU 升級半價；★天賦星星只升基礎天賦、兩種貨幣分開取得：通關／重打／惡魔特殊關 x2／每 100 擊殺里程碑都給肉球幣），Lv.4 成長（星光）、Lv.7 進化（光翼）、Lv.10 完全體（光環）、Lv.18 究極體（火焰光環＋數值跳升）、Lv.30 超究極體（雙光環＋大火焰光環）外觀光效會變，體型也變大；小火龍 Lv.18 換熔岩龍形態＋究極技能火焰激光，雷鳥／花精靈／石像鬼／小機器人／貓頭鷹 Lv.18 換究極體形態、Lv.30 換超究極體形態（岩石巨人圖待補、先以放大＋光效呈現）；其他寵物先不做進階攻擊技能、改強化基礎攻擊，有輔助招式的（花精靈／石像鬼／小機器人／貓頭鷹／岩石巨人）Lv.18 新增進階輔助技能、Lv.30 再強化；LULU 不進化究極體，升級光環持續變強。寵物已大幅強化（傷害約 2.2 倍、光環約 2 倍），怪物血量也同步調漲（現行 x1.125 之外，再依上場寵物等級額外調漲：每等 x0.2，Lv.10 x2、Lv.18 x3.6、Lv.30 x6，Lv.5 以下不額外調漲；換低等寵物或卸下就回到 x1.125 基準）。選單看正面、戰鬥中背面待機，出手時朝龍的方向播攻擊動作（LULU 選單正面、戰鬥側面跑／正面吃瓜子）。
          </p>
          {save.equippedPet && (save.pets[save.equippedPet] ?? 0) > 0 ? (
            <div className="mt-3 flex items-center gap-3 rounded-2xl bg-[var(--surface)] p-3">
              <PetAvatar id={save.equippedPet} lv={save.pets[save.equippedPet] ?? 0} size={62} />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-black" style={{ color: PETS[save.equippedPet].color }}>
                  上場中：{PETS[save.equippedPet].name} Lv.{save.pets[save.equippedPet]}
                  （{PETS[save.equippedPet].roleLabel}・{petStage(save.pets[save.equippedPet] ?? 1, save.equippedPet).label}・{equippedPetHpText}）
                </p>
                <p className="text-[var(--dim)]">{petEffectText(save.equippedPet, save.pets[save.equippedPet] ?? 1)}</p>
              </div>
              <button
                type="button"
                className="shrink-0 rounded-xl bg-black/30 px-3 py-2 font-bold"
                onClick={() => updateSave({ equippedPet: null })}
              >
                卸下
              </button>
            </div>
          ) : (
            <p className="mt-3 rounded-2xl bg-[var(--surface)] p-3 text-sm text-[var(--dim)]">
              尚未裝備寵物：天竺鼠LULU 已免費解鎖，點她的「裝備上場」下一局就開光環陪跑；其他寵物解鎖後站在右下角幫你打。
            </p>
          )}
          <div className="mt-3 flex items-center gap-3 rounded-2xl bg-[var(--surface)] p-3 text-sm">
            <p className="min-w-0 flex-1 leading-6 text-[var(--dim)]">
              寵物投資可重置：全部已解鎖寵物等級退回 Lv.1，升級花的肉球幣全額退還（LULU 以半價計，含 Lv.18 究極體／Lv.30 超究極體的投資）；
              <b className="text-[var(--text)]">解鎖保留、解鎖費不退</b>，上場中的寵物照樣上場（變 Lv.1）。
              {petRefundTotal > 0
                ? <>目前可退 <b className="text-pink-300">🐾 {petRefundTotal}</b>。</>
                : "目前沒有可退的升級肉球幣。"}
            </p>
            <button
              type="button"
              disabled={petRefundTotal <= 0}
              aria-label="重置寵物投資"
              className="shrink-0 rounded-xl bg-black/30 px-3 py-2.5 font-black disabled:opacity-40"
              onClick={() => setConfirmPetReset(true)}
            >
              重置寵物投資
            </button>
          </div>
          {(["attack", "buff", "balanced"] as const).map((role) => (
            <div key={role}>
              <h2 className="mt-5 text-base font-black">
                {role === "attack" ? "🔥 攻擊型" : role === "buff" ? "🌸 Buff 型" : "⚖️ 均衡型"}
              </h2>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {PET_IDS.filter((id) => PETS[id].role === role).map((id) => {
                  const def = PETS[id];
                  const lv = save.pets[id] ?? 0;
                  const equipped = save.equippedPet === id && lv > 0;
                  const chapterOk = save.clearedChapter >= def.unlockChapter;
                  const upCost = petUpgradeCost(lv, id);
                  return (
                    <article
                      key={id}
                      className="rounded-2xl border-2 bg-[var(--surface)] p-3"
                      style={{ borderColor: equipped ? def.color : "var(--border)" }}
                      aria-label={`寵物 ${def.name}`}
                    >
                      <div className="flex items-start gap-3">
                        <PetAvatar id={id} lv={lv} size={76} />
                        <div className="min-w-0 flex-1">
                          <p className="font-black" style={{ color: def.color }}>
                            {def.name}
                            <span className="ml-1.5 rounded-md bg-black/40 px-1.5 py-0.5 text-xs font-bold text-[var(--dim)]">
                              {def.roleLabel}
                            </span>
                            {def.unlockCoins === 0 && (
                              <span className="ml-1.5 rounded-md bg-emerald-500/25 px-1.5 py-0.5 text-xs font-black text-emerald-300">
                                免費解鎖
                              </span>
                            )}
                            {equipped && <span className="ml-1.5 text-xs font-black text-amber-300">上場中</span>}
                          </p>
                          <p className="mt-0.5 text-xs leading-5 text-[var(--dim)]">{def.desc}</p>
                          {lv > 0 ? (
                            <>
                              <p className="mt-1 text-sm font-black">
                                Lv.{lv}・{petStage(lv, id).label}
                                {lv < PET_MAX_LV && (
                                  <span className="ml-1 text-xs font-bold text-[var(--dim)]">
                                    {id === "guineaPig" ? "（Lv.4 成長／Lv.7 進化／Lv.10 完全體，之後光環持續成長）" : "（Lv.4 成長／Lv.7 進化／Lv.10 完全體／Lv.18 究極體／Lv.30 超究極體）"}
                                  </span>
                                )}
                              </p>
                              <div
                                className="relative mt-1.5 h-2.5 rounded-full bg-black/50"
                                role="img"
                                aria-label={`${def.name} 等級 Lv.${lv} / ${PET_MAX_LV}`}
                              >
                                <span
                                  className="absolute inset-y-0 left-0 rounded-full"
                                  style={{ width: `${(lv / PET_MAX_LV) * 100}%`, background: def.color }}
                                />
                                {[4, 7, 10, 18, 30].map((mark) => (
                                  <span
                                    key={mark}
                                    className="absolute top-1/2 h-3.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full"
                                    style={{
                                      left: `${(mark / PET_MAX_LV) * 100}%`,
                                      background: lv >= mark ? "#fff7d6" : "rgba(255,255,255,0.35)",
                                      boxShadow: lv >= mark ? `0 0 6px ${def.color}` : undefined,
                                    }}
                                  />
                                ))}
                              </div>
                              <p className="mt-0.5 text-[11px] font-bold text-[var(--dim)]">
                                Lv.{lv} / {PET_MAX_LV}
                                {id === "guineaPig"
                                  ? "・LULU 不進化究極體，光環持續成長"
                                  : lv < 18
                                    ? `・距究極體 Lv.18 還差 ${18 - lv} 級`
                                    : lv < 30
                                      ? `・距超究極體 Lv.30 還差 ${30 - lv} 級`
                                      : "・超究極體達成"}
                                ・上場敵人血量額外 x{petHpMul(lv).toFixed(1)}
                              </p>
                              <p className="mt-1.5 text-xs leading-5">{petEffectText(id, lv)}</p>
                              {lv < PET_MAX_LV && (
                                <p className={`text-xs leading-5 ${id !== "guineaPig" && (lv + 1 === 18 || lv + 1 === 30) ? "font-black text-orange-300" : "text-[var(--dim)]"}`}>
                                  {id !== "guineaPig" && lv + 1 === 18
                                    ? `下一級進化🔥究極體${id === "fireDragon" ? "（換熔岩龍形態＋新增火焰激光）" : id === "rockGiant" ? "（基礎投石強化＋新增進階輔助技能大地守護，圖待補先以光效呈現）" : id === "thunderBird" ? "（換究極體形態＋基礎連鎖強化）" : "（換究極體形態＋新增進階輔助技能）"}：`
                                    : id !== "guineaPig" && lv + 1 === 30
                                      ? `下一級進化🔥超究極體${id === "fireDragon" ? "（激光更粗更痛）" : id === "rockGiant" ? "（投石與大地守護再強化＋雙光環）" : id === "thunderBird" ? "（換超究極體形態＋基礎連鎖再強化）" : "（換超究極體形態＋進階輔助技能強化）"}：`
                                      : "下一級："}
                                  {petEffectText(id, lv + 1)}
                                </p>
                              )}
                            </>
                          ) : (
                            <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
                              解鎖條件：🐾 {def.unlockCoins} 肉球幣
                              {def.unlockChapter > 0 && `＋通關 ${def.unlockChapter} 章（目前 ${save.clearedChapter} 章）`}
                              <br />Lv.1 效果：{petEffectText(id, 1)}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="mt-3 flex gap-2">
                        {lv === 0 ? (
                          <button
                            type="button"
                            disabled={!chapterOk || save.petCoins < def.unlockCoins}
                            aria-label={`解鎖寵物 ${def.name}`}
                            className="flex-1 rounded-xl bg-amber-500 py-2.5 font-black text-black disabled:opacity-40"
                            onClick={() => {
                              if (!chapterOk || save.petCoins < def.unlockCoins) return;
                              updateSave({
                                petCoins: save.petCoins - def.unlockCoins,
                                pets: { ...save.pets, [id]: 1 },
                                equippedPet: id,
                              });
                              if (!save.muted) beep(880, 0.18, "triangle", 0.07, 1320);
                            }}
                          >
                            {!chapterOk
                              ? `🔒 先通關 ${def.unlockChapter} 章`
                              : save.petCoins < def.unlockCoins
                                ? `肉球幣不足（🐾 ${def.unlockCoins}）`
                                : `解鎖並上場（🐾 ${def.unlockCoins}）`}
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={equipped}
                              aria-label={equipped ? `${def.name} 已上場` : `裝備寵物 ${def.name}`}
                              className="flex-1 rounded-xl bg-amber-500 py-2.5 font-black text-black disabled:opacity-40"
                              onClick={() => {
                                updateSave({ equippedPet: id });
                                if (!save.muted) beep(784, 0.14, "triangle", 0.06, 1175);
                              }}
                            >
                              {equipped ? "上場中" : "裝備上場"}
                            </button>
                            <button
                              type="button"
                              disabled={upCost === null || save.petCoins < upCost}
                              aria-label={`升級寵物 ${def.name}`}
                              className="flex-1 rounded-xl bg-black/30 py-2.5 font-black disabled:opacity-40"
                              onClick={() => {
                                if (upCost === null || save.petCoins < upCost) return;
                                updateSave({
                                  petCoins: save.petCoins - upCost,
                                  pets: { ...save.pets, [id]: lv + 1 },
                                });
                                if (!save.muted) beep(988, 0.16, "triangle", 0.06, 1480);
                              }}
                            >
                              {upCost === null ? (id === "guineaPig" ? "已滿級・完全體" : "已滿級・超究極體") : save.petCoins < upCost ? `肉球幣不足（🐾 ${upCost}）` : id !== "guineaPig" && lv + 1 === 18 ? `進化究極體！（🐾 ${upCost}）` : id !== "guineaPig" && lv + 1 === 30 ? `進化超究極體！（🐾 ${upCost}）` : `升級（🐾 ${upCost}）`}
                            </button>
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ))}
          <p className="mt-4 text-xs leading-5 text-[var(--dim)]">
            寵物等級與上場選擇自動存在瀏覽器的 localStorage，舊存檔不受影響（LULU 會自動以 Lv.1 加入）。攻擊寵物只打已進場的龍段，傷害隨主角攻擊、戰鬥中技能層數／多重／射速與章節一起成長（寵物已大幅強化、怪物血量現行 x1.125 再依上場寵物等級額外調漲每等 x0.2，結算表看得到占比），不會把龍堵在出生點；對鋼鐵龍段保留六成傷害（普攻只剩四分之一）。LULU 不攻擊，光環增傷列在結算表的寵物列。
          </p>
          {confirmPetReset && (
            <div
              className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 pb-safe sm:items-center"
              role="dialog"
              aria-modal="true"
              aria-label="確認重置寵物投資"
            >
              <div className="w-full max-w-[420px] rounded-2xl bg-[var(--surface)] p-4 text-sm leading-6">
                <h3 className="text-base font-black">重置寵物投資？</h3>
                <p className="mt-1 text-[var(--dim)]">
                  全部已解鎖寵物等級退回 <b className="text-[var(--text)]">Lv.1</b>，升級肉球幣全額退還；
                  <b className="text-[var(--text)]">解鎖保留、解鎖費不退</b>，上場選擇不變。
                </p>
                <ul className="mt-2 space-y-1">
                  {petRefundRows.map((row) => (
                    <li key={row.id} className="flex justify-between gap-2">
                      <span style={{ color: PETS[row.id].color }}>
                        {PETS[row.id].emoji} {PETS[row.id].name} Lv.{row.lv} → Lv.1
                      </span>
                      <span className="font-bold text-pink-300">退 🐾 {row.refund}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 font-black">共退還 🐾 {petRefundTotal} 肉球幣（目前 🐾 {save.petCoins} → 🐾 {save.petCoins + petRefundTotal}）</p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    className="flex-1 rounded-xl bg-black/30 py-2.5 font-black"
                    onClick={() => setConfirmPetReset(false)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    aria-label="確定重置寵物投資退肉球幣"
                    className="flex-1 rounded-xl bg-amber-500 py-2.5 font-black text-black"
                    onClick={() => {
                      if (petRefundTotal <= 0) { setConfirmPetReset(false); return; }
                      const pets = { ...save.pets };
                      for (const id of PET_IDS) if ((pets[id] ?? 0) > 0) pets[id] = 1;
                      updateSave({ petCoins: save.petCoins + petRefundTotal, pets });
                      setConfirmPetReset(false);
                      if (!save.muted) beep(880, 0.18, "triangle", 0.07, 1320);
                    }}
                  >
                    確定重置退 🐾 {petRefundTotal}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      ) : (
        <>
      <div className="mt-4 rounded-2xl bg-[var(--surface)] p-3 text-sm leading-6">
        <p>{cls.desc}</p>
        <p className="mt-1">
          <b style={{ color: cls.color }}>第二技能・{cls.skill2.name}</b>：{cls.skill2.desc}（冷卻 {cls.skill2.cooldown} 秒，戰鬥中升等三選一取得，點左下按鈕手動釋放）
        </p>
        {cls.extraSkill && (
          <p>
            <b style={{ color: cls.color }}>技能・{cls.extraSkill.name}</b>：{cls.extraSkill.desc}（冷卻 {cls.extraSkill.cooldown} 秒，三選一取得，自動施放）
          </p>
        )}
        <p>
          <b style={{ color: cls.color }}>新技能・{cls.skill3.name}</b>：{cls.skill3.desc}（冷卻 {cls.skill3.cooldown} 秒，三選一取得，點左側按鈕手動釋放）
        </p>
        <p>
          <b className="text-amber-300">大招・{cls.ult.name}</b>：{cls.ult.desc}（冷卻 {cls.ult.cooldown} 秒，同樣三選一取得，點按鈕釋放）
        </p>
        {cls.evolves && (
          <p>
            <b className="text-red-300">基礎進化</b>：戰鬥中抽到「飛劍強化」一次，飛劍就變寬幅劍氣，每發橫掃 3 段（主目標全傷、另外兩段 15%→22%→30% 傷害），強化越多次橫幅越寬、第三次進化大劍氣；多重一樣分裂成多道劍氣，後期彈跳（上限 3 次、傷害衰減）／加傷害都保留。唯一有基礎進化的職業。
          </p>
        )}
        <button
          type="button"
          onClick={() => setHomeTab("pets")}
          className="mt-1 block w-full rounded-xl bg-black/30 px-3 py-2 text-left font-bold"
          aria-label="前往寵物頁"
        >
          {save.equippedPet && (save.pets[save.equippedPet] ?? 0) > 0
            ? <>🐾 寵物上場中：{PETS[save.equippedPet].emoji} {PETS[save.equippedPet].name} Lv.{save.pets[save.equippedPet]}（{PETS[save.equippedPet].roleLabel}・{equippedPetHpText}）— 點我換寵物／升級</>
            : <>🐾 還沒帶寵物：天竺鼠LULU 免費已解鎖（光環陪跑吃瓜子），攻擊／Buff／均衡全部共 8 隻，點我去裝備一隻上場（敵人血量依上場寵物等級額外調漲：每等 x0.2，Lv.10 x2、Lv.18 x3.6、Lv.30 x6）</>}
        </button>
        <p className="text-[var(--dim)]">
          除基本攻擊外技能都有冷卻、不能連放，全部手動按鈕釋放（獵魔箭／格林機關槍／閃電鏈自動）；龍血是指數曲線（前期低清得爽、後段跳倍數到數千），普攻後段只剩鋪墊，要靠技能重複疊層（傷害／範圍／冷卻可疊 5 層）與集結質變：集結 3 層技能傷害提升、6 層技能命中減速、9 層技能擊殺返還冷卻、12 層開技能觸發 5 秒集結爆發。留技能等護盾祭司／寶箱龍／惡魔炮擊階段一起開，爆發窗打穿。自動鎖定前線優先：敵人還在上面路段時，技能與寵物照舊以怪物密集處為主；只要有敵人進到下半場路段（第四條橫向路段起、含更接近防線的全部路段），所有自動鎖定的技能與寵物（箭雨／萬劍訣／手榴彈／隕石術／星辰殞落／閃光彈／冰霜新星／御劍劍陣／獵魔箭／閃電鏈／格林機關槍／飛行機器人與攻擊寵物）就改以該前線路段的敵人為主，範圍招中心貼著最前面的敵人、不再只打後面密集處，免得龍頭漏過去只剩基礎攻擊在刮。
        </p>
      </div>

      <h2 className="mt-5 text-lg font-black">基礎天賦（局外・永久）</h2>
      <div className="mt-2 rounded-2xl bg-[var(--surface)] p-4">
        <div className="flex items-baseline gap-2">
          <span className="text-xl font-black text-amber-300">攻擊強化 Lv.{save.baseAttackLv}</span>
          <span className="text-sm text-[var(--dim)]">
            初始攻擊 x{baseAttackMultiplier(save.baseAttackLv).toFixed(2)}
            {baseCost !== null && ` → 下一級 x${baseAttackMultiplier(save.baseAttackLv + 1).toFixed(2)}`}
          </span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1" aria-label="基礎天賦等級">
          {Array.from({ length: BASE_ATTACK_MAX }, (_, i) => (
            <span
              key={i}
              className={`h-2.5 w-2.5 rounded-full ${i < save.baseAttackLv ? "bg-amber-400" : "bg-black/50"}`}
            />
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={baseCost === null || save.stars < baseCost}
            className="flex-1 rounded-xl bg-amber-500 py-3 font-black text-black disabled:opacity-40"
            onClick={() => {
              if (baseCost === null || save.stars < baseCost) return;
              updateSave({ stars: save.stars - baseCost, baseAttackLv: save.baseAttackLv + 1 });
              if (!save.muted) beep(880, 0.15, "triangle", 0.06, 1320);
            }}
          >
            {baseCost === null ? "已滿級" : `升級（★ ${baseCost}）`}
          </button>
          {save.baseAttackLv > 0 && (
            <button
              type="button"
              className="rounded-xl bg-black/30 px-3 font-bold"
              onClick={() => {
                if (!confirmReset) {
                  setConfirmReset(true);
                  return;
                }
                let refund = 0;
                for (let lv = 0; lv < save.baseAttackLv; lv += 1) refund += baseAttackCost(lv);
                updateSave({ stars: save.stars + refund, baseAttackLv: 0 });
                setConfirmReset(false);
              }}
            >
              {confirmReset ? "確定重置退星？" : "重置"}
            </button>
          )}
        </div>
        <p className="mt-2 text-xs leading-5 text-[var(--dim)]">
          質變解鎖：Lv.5 開局暴擊 5%・Lv.10 開局護盾 1 層・Lv.15 三選一重抽 2 次・Lv.20 開局磁吸接球
          {save.baseAttackLv >= 5 ? "（已解鎖暴擊" : "（未解鎖"}
          {save.baseAttackLv >= 10 ? "／護盾" : ""}{save.baseAttackLv >= 15 ? "／重抽" : ""}{save.baseAttackLv >= 20 ? "／磁吸" : ""}
          {save.baseAttackLv >= 5 ? "）" : "）"}
        </p>
        {baseCost !== null && save.stars < baseCost && (
          <p className="mt-2 text-xs text-[var(--dim)]">天賦星星不足：通關章節可得天賦星星（首次通關最多）；肉球幣不能拿來升天賦。</p>
        )}
      </div>

      <details className="mt-5 rounded-2xl bg-[var(--surface)] p-4 text-sm leading-6">
        <summary className="cursor-pointer font-black">玩法說明（完整版）</summary>
        <div className="mt-2 space-y-3 text-[var(--dim)]">
          <section>
            <h3 className="font-black text-[var(--text)]">目標與操作</h3>
            <ul className="list-disc pl-5">
              <li>拖動移動角色（鍵盤左右也可），自動朝上射擊；龍頭碰到防線就輸，清完所有龍獲勝。一局約 4~5 分鐘，節奏緊湊：升等與技能冷卻都更快、階段事件約每 30 秒換一波、+/- 球更密；敵人血量現行 x1.125，再依上場寵物等級額外調漲（每等 x0.2：Lv.10 x2、Lv.18 x3.6、Lv.30 x6，Lv.5 以下不額外調漲；主畫面與寵物頁會顯示目前倍率，開局鎖定、戰鬥中換寵物不影響本局；畫面滿怪、龍頭壓到中場），龍速也會隨戰鬥等級漲，不會被堵在出生點。章節越高龍越快，後段血量大幅變厚，靠技能疊層打穿。</li>
              <li>自動鎖定前線優先：敵人還在上面路段時，技能與寵物照舊以怪物密集處為主；只要有敵人進到下半場路段（第四條橫向路段起、含更接近防線的全部路段），所有自動鎖定的技能與寵物（箭雨／萬劍訣／手榴彈／隕石術／星辰殞落／閃光彈／冰霜新星／御劍劍陣／獵魔箭／閃電鏈／格林機關槍／飛行機器人與攻擊寵物）就改以該前線路段的敵人為主，範圍招中心貼著最前面的敵人、不再只打後面密集處，免得龍頭漏過去只剩基礎攻擊在刮。</li>
              <li>戰鬥背景音樂：緊張刺激的管弦樂「Epic Boss Battle」（Juhani Junkala／SubspaceAudio，<a className="underline" href="https://opengameart.org/content/boss-battle-music" target="_blank" rel="noreferrer">OpenGameArt，CC0 免費免登入</a>），戰鬥中循環播放、選卡／暫停時自動變小聲；各音效獨立聲道可重疊播放（格林機槍連發時基礎攻擊聲照樣聽得到），靜音開關同時控制音樂與音效。</li>
              <li>多條單色龍依序進場，每條都有自己的頭、身、尾，顏色不相連。每段血量隨機波動，有低血段也有高血段，整體越後面越厚、同章總量維持平衡。打中間段會讓該龍前段後退，爭取時間。</li>
              <li>綠球 +1／+2、紅球 -1 掛在龍身上：打死那一段後球會往下掉，移動角色接住才生效——接住綠球本局攻擊增加，碰到紅球攻擊減少，躲開紅球就不扣；球落地沒接住就消失。攻擊加成有上限，不會無限膨脹。</li>
            </ul>
          </section>
          <section>
            <h3 className="font-black text-[var(--text)]">兩種天賦</h3>
            <ul className="list-disc pl-5">
              <li><b>基礎天賦（局外・永久）</b>：用★天賦星星升攻擊強化，每級初始攻擊 +14%，沒有減少冷卻。通關得天賦星星，首次通關最多，重打也有少量，失敗依擊殺給少量；寵物不用天賦星星，改用分開取得的🐾肉球幣（通關／重打／惡魔特殊關 x2／每 100 擊殺里程碑 🐾3）。</li>
              <li><b>戰鬥天賦（局內・每局重選）</b>：打死一定數量升等（第一次 5 隻，之後越來越多），戰鬥暫停三選一，可重抽一次。一局約升 13 等、三選一約 18 次。</li>
              <li>
                卡片顏色看稀有度：
                <span className="mx-1 inline-block h-3 w-3 rounded-sm border border-[#a97e1c] bg-[#4a3608] align-[-2px]" aria-hidden="true" />
                <b className="text-amber-300">暗金</b>最稀有——大招取得、職業質變、多重、彈跳、技能傷害疊層；
                <span className="mx-1 inline-block h-3 w-3 rounded-sm border border-blue-500 bg-blue-800 align-[-2px]" aria-hidden="true" />
                <b className="text-blue-300">藍色</b>——技能取得與強化、貫穿、連攜；
                <span className="mx-1 inline-block h-3 w-3 rounded-sm border border-emerald-600 bg-emerald-800 align-[-2px]" aria-hidden="true" />
                <b className="text-emerald-300">綠色</b>——攻擊、射速、暴擊等一般屬性，最常出現。自動技能（獵魔箭／格林機關槍／閃電鏈）戰鬥 Lv.6 起、大招 Lv.8 起，就算一直沒抽到也會保證出現在三選一裡，技能取得卡的出現權重也比強化／連攜卡高。
              </li>
              <li>通用：多重（2／3／4 發，每發傷害遞減 100%／92%／85%／78%）、貫穿、攻擊 +15%（上限 5 層，攻擊同時提高普攻與所有技能傷害）、射速 +18%、暴擊 +12%。</li>
              <li><b>彈跳（後期爽感）</b>：前期天賦池不出現，階段 5 後（或技能集結 6 層／擊殺 140）才稀有進池；上限 3 次，彈跳傷害依序衰減 70%／50%／35%，與貫穿共用每發最多額外命中 3 段，鋼鐵段擋下。後段血厚時負責整頁跳數字清小段，厚血段仍靠技能疊層集結。</li>
              <li>連攜質變：暴擊爆炸、擊殺連鎖閃電、磁吸接球（接綠球射速 +40%）、閃避護盾（躲紅球／火球得護盾＋怒氣）、技能命中返還冷卻、連殺狂潮（連殺 15+ 攻擊 +15%／射速 +25%）、背水一戰（龍頭逼近防線時全傷害 +35%）、接球狂熱（接綠球技能冷卻 -1.2 秒）。</li>
              <li>職業質變（每職業一張）：弓箭手獵風連珠（每 6 輪多 2 支側翼箭）、槍手彈藥鏈（每 5 輪多 2 發連射）、劍客劍心通明（劍氣每發橫掃 5 段）、法師元素共鳴（魔法彈命中分裂跳向鄰段 40%）。</li>
              <li>技能疊層與集結：技能傷害／範圍／冷卻可重複抽疊至 5 層，傷害疊層逐層遞減（第一層最痛、越疊越少，分散點不同技能比單招點滿更強）；技能總層數計入集結——3 層技能傷害提升、6 層技能命中減速、9 層技能擊殺返還冷卻、12 層開技能觸發集結爆發（5 秒技能傷害 +60%）。後段血厚到普攻打不動，靠疊層集結逆轉；HUD 顯示技能戰力與集結進度。</li>
              <li>技能加強（傷害／範圍／冷卻）必須先取得該技能，之後升等才會出現。除基本攻擊外技能都有冷卻、不能連放，升等可能抽到減少冷卻。</li>
            </ul>
          </section>
          <section>
            <h3 className="font-black text-[var(--text)]">四職業技能</h3>
            <ul className="list-disc pl-5">
              <li><b>弓箭手</b>：箭雨（冷卻 10 秒，手動，已深入場內的怪物密集區持續降箭，同時只能存在一片、重新施放取代舊的，不守入口；傷害疊層遞減 +55/47/39/31/23%、冷卻疊層 -15%／層，比單發技能溫和，避免點高後整場只剩箭雨、怪卡在入口）；獵手標記（冷卻 12 秒，手動，標記前 6 段受傷 +50%、死亡爆炸）；獵魔箭（冷卻 16 秒，自動，6 發強力箭依序在腳下法陣出現、集體飛入漩渦異空間、再在鎖定目標旁出現全數同時攻擊，每發約 1.6 倍攻擊逐發跳字，前線路段有敵人時先鎖該路段內（該路段內仍惡魔優先／最高血），否則優先鎖定惡魔段且對惡魔 +50% 傷害，沒有惡魔鎖血量最高段，無視前排阻擋；這一輪打死鎖定目標就刷新追擊、再施放一輪同樣 6 發鎖下一個（同樣惡魔優先／最高血），最多追擊 3 輪，某一輪沒打死或追擊達上限就進冷卻，目標被其他傷害打死時未命中的箭換鎖下一個；每發額外附加目標最大 HP 3%（合計 18%，外加基礎傷害全數，每發附加不超過 3 倍攻擊）、左右鄰段各扣自身最大 HP 1.5%／發（各合計 9%，每發不超過 1.5 倍攻擊），只有附加傷害擴散、箭本體單體，附加與本體分開跳字；強化加傷害／發數，附加 % 與合計同步提高，追擊輪同樣適用）；大招暴風箭（冷卻 20 秒，腳下聚風、暴風向上全貫穿到畫面外，不論中間有幾條龍，整條直線上的龍段全部命中，每段約 17.5 倍攻擊，點按鈕釋放）。</li>
              <li><b>槍手</b>：基礎單一手槍；手榴彈（冷卻 8 秒，手動，扔向怪物最密集處，單發範圍高傷害）；閃光彈（冷卻 14 秒，手動，範圍暈眩停住 2.5 秒）；格林機關槍（冷卻 12 秒，自動架設在怪物最密集的直線，持續連發 3.6 秒，彈幕寬度約打 3~5 隻，每發約 0.7 倍攻擊、貫穿 1 段、逐發跳字；強化加傷害／持續／寬度；連發音效為真實 M134 格林機槍錄音，<a className="underline" href="https://freesound.org/people/rob762x51/sounds/165042/" target="_blank" rel="noreferrer">rob762x51／Freesound，CC0</a>）；大招飛行機器人（冷卻 26 秒，召喚兩台持續掃射約 12 秒；每台每次攻擊同時射三發——左、右各一發基礎砲彈（命中小範圍濺射、濺射與直擊同傷），中間一發雷射激光，兩台一次共 6 發，攻擊頻率不變；激光傷害為基礎砲彈 3 倍、無限貫穿（鋼鐵段也擋不住），計入大招傷害列）。</li>
              <li><b>女法師</b>：普攻魔法彈；隕石術（冷卻 9 秒，手動，怪物密集處法陣預警後一顆大隕石墜落，範圍單發高傷害約 6 倍攻擊，強化加傷害與爆炸範圍）；冰霜新星（冷卻 12 秒，手動，範圍傷害＋減速 50% 持續 3 秒阻擋推進）；閃電鏈（冷卻 7 秒，自動，連鎖跳向附近 6 段、傷害逐跳衰減）；大招星辰殞落（冷卻 36 秒，怪物密集處法陣預警後約 1/3 螢幕星辰轟炸，8 段多段傷害、每段約 2.1 倍攻擊合計約 16.8 倍；強化加段數與範圍、冷卻天賦可縮短）。</li>
              <li><b>修仙劍客</b>：基礎飛劍，抽到「飛劍強化」一次就變寬幅劍氣、每發橫掃 3 段（主目標全傷、另外兩段 15%→22%→30%），強化越多次橫幅越寬、第三次進化大劍氣，多重一樣分裂成多道劍氣（後期彈跳上限 3 次衰減／加傷害保留，唯一基礎進化）；萬劍訣（冷卻 9 秒，手動，天上持續降下大量飛劍）；御劍劍陣（冷卻 13 秒，手動，母劍陣快速飛向怪物最密集處，碰到第一個敵人立刻擴散成 3 個子劍陣，隨後在場上快速斜向移動、碰牆不規則反彈，各自反彈滿 6 次後才消散；每把劍碰到龍段各自斬擊扣血跳字、每把約 1.8 倍攻擊，同一段被多把劍／多個子劍陣碰到就多次扣血，強化加每個子劍陣劍數 3→5 把／範圍／速度／傷害但擴散 3 陣與各自反彈 6 次不變，不圍繞主角；場上沒有敵人時不釋放、不吃冷卻）；大招天劍（冷卻 20 秒，腳下聚劍意、天劍向上全貫穿到畫面外，不論中間有幾條龍，整條直線上的龍段全部命中，每段約 17 倍攻擊）。</li>
            </ul>
          </section>
          <section>
            <h3 className="font-black text-[var(--text)]">階段事件（約每 30 秒換一階段）</h3>
            <ul className="list-disc pl-5">
              <li>疾風龍群⚡：龍速大幅提升、疾風段血較低；鋼鐵護衛🛡：鋼鐵段擋普通攻擊，留技能打；惡魔炮擊😈：火球頻繁，看紅線閃；寶箱龍🎁：限時打爆得三選一＋★3；分裂龍✂：打爆變兩小段加速；護盾祭司✨：給鄰段護盾，先集火祭司；精英龍王👑：血量 6 倍，打爆得三選一＋★5；詛咒龍段☠：限時打爆全場龍減速 3.5 秒，放著不管詛咒爆發全龍加速 8 秒。階段擊殺達標另有階段獎勵三選一，連殺有計數。</li>
              <li>惡魔特殊關：正式章節不會再隨機出現惡魔關；改為主畫面章節下方的主動挑戰入口（通關第 1 章後解鎖），以目前已通關的最高章強度開打，先跳 WARNING、地獄背景、約四分之一龍段惡魔化（血量 1.5 倍、火球頻繁），獎勵天賦星星與肉球幣 x2，失敗不影響正式進度、通關也不推進章節。</li>
            </ul>
            <h3 className="font-black text-[var(--text)]">特殊龍段</h3>
            <ul className="list-disc pl-5">
              <li>鋼鐵龍段（中段後出現，灰色調＋🛡）：普通攻擊只剩 1/4 傷害且擋下彈道（貫穿／彈跳也停），技能可全額傷害。</li>
              <li>惡魔龍段（正式章後段少量出現，紅色調＋😈）：血量約 2.2 倍（惡魔特殊關的惡魔段為 1.5 倍、比例約四分之一），會預警紅線後射火球；躲開紅線，被打中攻擊遞減（-1、-2、-3…）並短暫停火。護盾（紫圈）先吸收傷害，打爆祭司才解除。</li>
            </ul>
          </section>
          <section>
            <h3 className="font-black text-[var(--text)]">寵物夥伴（主畫面「🐾 寵物」頁）</h3>
            <ul className="list-disc pl-5">
              <li><b>攻擊型</b>：小火龍（🐾30，每 2.2 秒噴火燒密集處一圈）、雷鳥（🐾100＋通關 2 章，每 2.8 秒閃電連鎖多段）。</li>
              <li><b>Buff 型</b>：天竺鼠LULU（免費、開局解鎖，只有光環不會攻擊：攻擊／射速／結算天賦星星小幅提升，升級肉球幣半價；戰鬥中在底部左右跑、偶爾停下吃瓜子）、花精靈（🐾30，光環攻擊＋射速）、石像鬼（🐾100＋通關 2 章，全場龍減速、綠球磁吸、定期護盾）。</li>
              <li><b>均衡型</b>：小機器人（🐾30，常駐射擊＋定期縮短技能冷卻）、貓頭鷹（🐾80＋通關 1 章，俯衝龍頭＋暴擊與天賦星星加成）、岩石巨人（均衡／坦克型，🐾120＋通關 3 章，每 3 秒投石密集處範圍傷害＋命中減速 50%，開局護盾 +1 且定期補盾擋紅球／火球懲罰一次）。</li>
              <li>裝備一隻上場，固定站在畫面右下角默默自動出手（不跟隨主角、不擋技能鈕；大小與位置固定，主角移動靠近也不縮小不移位、保持不透明；戰鬥中背面待機、出手朝龍播攻擊動作）；LULU 例外，照自己的路線在畫面底部左右跑／吃瓜子，主角移動不影響她的大小與位置（保持不透明）。肉球幣升級至 Lv.30，Lv.4 成長星光／Lv.7 進化光翼／Lv.10 完全體光環／Lv.18 究極體火焰光環（數值跳升）／Lv.30 超究極體雙光環。Lv.18 究極體／Lv.30 超究極體（LULU 除外，她不進化、光環持續成長）：小火龍換熔岩龍形態＋究極技能「火焰激光」（每噴火 4 次後放激光柱，維持 3 秒、每秒跳傷一次共 3 跳）；雷鳥／花精靈／石像鬼／小機器人／貓頭鷹換究極體／超究極體形態，岩石巨人圖待補先以放大＋光效呈現。其他寵物先不做進階攻擊技能、改強化基礎攻擊（雷鳥連鎖跳躍增加＋冷卻縮短，機器人／貓頭鷹／岩石巨人基礎傷害跳升），有輔助招式的 Lv.18 新增進階輔助技能、Lv.30 再強化：花精靈「繁花祝福」（定期光環翻倍＋護盾）、石像鬼「石化凝視」（定期全場減速 50%＋護盾，純輔助無傷害）、小機器人「超頻校準」（每縮短冷卻 4 次後所有技能冷卻大幅縮短）、貓頭鷹「月夜增益」（每俯衝 4 次後數秒攻擊＋暴擊大增）、岩石巨人「大地守護」（每投石 4 次後護盾補滿＋全場減速）。寵物已大幅強化（傷害約 2.2 倍、光環約 2 倍），怪物血量現行 x1.125，再依上場寵物等級額外調漲（每等 x0.2，Lv.18 x3.6、Lv.30 x6）；寵物傷害隨主角攻擊、戰鬥中技能層數／多重／射速與章節成長（對鋼鐵段保留六成傷害），在結算表獨立一列（花精靈與 LULU 列光環增傷份額，火焰激光傷害計入寵物列）。寵物頁可重置投資：全部等級退回 Lv.1、升級肉球幣全額退還，解鎖保留（解鎖費不退）。</li>
            </ul>
          </section>
          <section>
            <h3 className="font-black text-[var(--text)]">存檔</h3>
            <p>天賦星星、肉球幣、基礎天賦、通關章節、所選職業與寵物（等級＋上場選擇）自動存在瀏覽器的 localStorage，重開接續。戰鬥中天賦每局重新選。遊玩不耗 token。</p>
          </section>
        </div>
      </details>
        </>
      )}

      <div className="h-6" />
    </div>
  );
}
