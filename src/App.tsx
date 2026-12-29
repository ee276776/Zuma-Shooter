import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  BASE_ATTACK_MAX,
  CLASSES,
  applyTalent,
  baseAttackCost,
  baseAttackMultiplier,
  chapterInfo,
  drawTalents,
  freshBuild,
  killsForLevel,
  segmentHp,
  type BattleBuild,
  type ClassId,
  type TalentCard,
} from "./game";
// Art/audio live in src/assets/*.ts as base64 data URLs, one file per
// asset, loaded with dynamic import() below so the bundler splits each
// into its own chunk (every repo file stays under 800KB for GitHub push).

// ------------------------------------------------------------------- save
interface SaveData {
  stars: number;
  baseAttackLv: number;
  clearedChapter: number;
  selectedClass: ClassId;
  muted: boolean;
  updatedAt: number;
}
const SAVE_KEY = "zu-ma-zhi-ye-ban-save-v1";
const DEFAULT_SAVE: SaveData = {
  stars: 0,
  baseAttackLv: 0,
  clearedChapter: 0,
  selectedClass: "archer",
  muted: false,
  updatedAt: 0,
};
function loadLocalSave(): SaveData {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return DEFAULT_SAVE;
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      stars: Math.max(0, Math.floor(parsed.stars ?? 0)),
      baseAttackLv: Math.min(BASE_ATTACK_MAX, Math.max(0, Math.floor(parsed.baseAttackLv ?? 0))),
      clearedChapter: Math.max(0, Math.floor(parsed.clearedChapter ?? 0)),
      selectedClass:
        parsed.selectedClass === "gunner" || parsed.selectedClass === "swordsman"
          ? parsed.selectedClass
          : "archer",
      muted: parsed.muted === true,
      updatedAt: Math.max(0, Math.floor(parsed.updatedAt ?? 0)),
    };
  } catch {
    return DEFAULT_SAVE;
  }
}

// ---------------------------------------------------------------- sprites
const SHEETS: Record<ClassId, { cellW: number; cellH: number; frames: number; originX: number }> = {
  archer: { cellW: 216, cellH: 248, frames: 21, originX: 0.5 },
  gunner: { cellW: 225, cellH: 219, frames: 18, originX: 69 / 225 },
  swordsman: { cellW: 252, cellH: 240, frames: 18, originX: 0.42 },
};
// Images start empty and fill in as their chunks arrive; every draw site
// already guards on complete/naturalWidth, so a late chunk just pops in.
const sheetImgs: Record<ClassId, HTMLImageElement> = {
  archer: new Image(),
  gunner: new Image(),
  swordsman: new Image(),
};
const arrowImg = new Image();
const dragonImg = new Image();
// Menu class portraits use the sheet URLs as CSS backgrounds; notify React
// when they land so the home screen re-renders with the art.
const sheetUrls: Partial<Record<ClassId, string>> = {};
let sheetUrlsVersion = 0;
const sheetUrlListeners = new Set<() => void>();
function subscribeSheetUrls(listener: () => void): () => void {
  sheetUrlListeners.add(listener);
  return () => {
    sheetUrlListeners.delete(listener);
  };
}
let gunnerShotUrl = "";
let swordsmanSlashUrl = "";
function loadAsset(chunk: Promise<{ default: string }>, apply: (url: string) => void) {
  void chunk.then((m) => apply(m.default)).catch(() => undefined);
}
function loadSheet(id: ClassId, chunk: Promise<{ default: string }>) {
  loadAsset(chunk, (url) => {
    sheetImgs[id].src = url;
    sheetUrls[id] = url;
    sheetUrlsVersion += 1;
    sheetUrlListeners.forEach((listener) => listener());
  });
}
// Literal specifiers only: the bundler needs them static to split chunks.
loadSheet("archer", import("./assets/archer"));
loadSheet("gunner", import("./assets/gunner"));
loadSheet("swordsman", import("./assets/swordsman"));
loadAsset(import("./assets/arrow"), (url) => {
  arrowImg.src = url;
});
loadAsset(import("./assets/dragons"), (url) => {
  dragonImg.src = url;
});
loadAsset(import("./assets/gunner-shot"), (url) => {
  gunnerShotUrl = url;
});
loadAsset(import("./assets/swordsman-slash"), (url) => {
  swordsmanSlashUrl = url;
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

// ----------------------------------------------------------------- engine
type SegKind = "normal" | "steel" | "demon";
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
}
interface Projectile {
  x: number; y: number; vx: number; vy: number;
  pierce: number; bounce: number; hit: Set<number>; dead: boolean;
  dmgMul: number;
}
interface Grenade { x: number; y: number; tx: number; ty: number; t: number; radius: number }
interface Floater { x: number; y: number; text: string; color: string; until: number; big: boolean }
interface Particle { x: number; y: number; vx: number; vy: number; until: number; color: string; r: number }
/** One falling arrow/sword inside a 箭雨 / 萬劍訣 zone. */
interface RainDrop {
  groundX: number; groundY: number; y: number; vy: number;
  scale: number; tilt: number; landedAt: number; // 0 = still falling
}
interface Zone {
  kind: ClassId; x: number; y: number; radius: number;
  start: number; until: number; tickAt: number;
  drops: RainDrop[]; dropAt: number;
}
interface Fireball { x: number; y: number; state: "warn" | "fall"; at: number }
/** A detached +- orb dropping from its destroyed carrier segment:
 *  catch green for +attack, dodge red to avoid -attack. Shooting the
 *  carrier only makes the orb fall — nothing is gained or lost until
 *  the hero actually touches it (or it hits the ground and is gone). */
interface FallingOrb { x: number; y: number; vy: number; value: number }
interface Beam { x: number; width: number; until: number; color: string }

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
  beam: Beam | null;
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
  sniperReadyAt: number;
  sniperBeam: Beam | null;
  grenades: Grenade[];
  robotsUntil: number;
  robotFireAt: number;
  speedMul: number;
  over: "win" | "lose" | null;
  shake: number;
  lastShotSound: number;
}

const SEG_SPACING = 33;
const SEG_R = 16;
/** Extra path distance between one dragon's tail and the next dragon's
 *  head, so separate dragons never touch or merge. */
const DRAGON_GAP = 68;

function createEngine(cls: ClassId, chapter: number, baseAttackLv: number): Engine {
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
    kinds.push(kind);
    let hp = segmentHp(chapter, i, total);
    if (kind === "steel") hp = Math.round(hp * 0.55);
    if (kind === "demon") hp = Math.round(hp * 2.2); // curve is much thicker now; 3.1x would be a wall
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
  let sCursor = 780;
  for (let i = 0; i < total; i += 1) {
    const kind = kinds[i] ?? "normal";
    const hp = Math.max(1, Math.round((baseHps[i] ?? 1) * (factors[i] ?? 1) * norm));
    let bonus = 0;
    if (kind === "normal" && i > 4) {
      if (i % 18 === 6) bonus = 1 + (i % 2);
      else if (i % 26 === 15) bonus = -1;
    }
    if (i > 0) {
      sCursor -= SEG_SPACING + (dragonOf[i] !== dragonOf[i - 1] ? DRAGON_GAP : 0);
    }
    segments.push({
      id: i, index: i, dragon: dragonOf[i] ?? 0, color: colorOf[i] ?? 0,
      s: sCursor, hp, maxHp: hp, kind, bonus,
      alive: true, slowUntil: 0, flash: 0, demonTimer: 3 + (i % 5),
    });
  }
  return {
    cls, chapter, baseAttackLv, build: freshBuild(), segments,
    projectiles: [], floaters: [], particles: [], zones: [], fireballs: [], fallingOrbs: [],
    beam: null, heroX: W / 2, heroTargetX: W / 2, time: 0, fireTimer: 0.4,
    fireAnim: 0, kills: 0, total, battleLv: 1, killsIntoLv: 0, pendingLevels: 0,
    runBonus: 0, demonPenalty: 0, stunUntil: 0, skill2ReadyAt: 0, ultReadyAt: 0,
    sniperReadyAt: 0, sniperBeam: null, grenades: [], robotsUntil: 0, robotFireAt: 0,
    speedMul: 1, over: null, shake: 0, lastShotSound: 0,
  };
}

function currentAttack(e: Engine): number {
  const cls = CLASSES[e.cls];
  const raw = cls.attack * baseAttackMultiplier(e.baseAttackLv) + e.runBonus * 1.75; // +- orb bonus scaled with HP
  return Math.max(3, raw) * e.build.attackMul;
}
/** Swordsman basic projectile: the first 飛劍強化 already turns the
 *  flying sword into a wide horizontal sword-qi crescent; each further
 *  enhancement widens the crescent and raises the side damage, and the
 *  third evolves it into the biggest crescent. */
// Trimmed from [1, 1.2, 1.45, 1.9] / splash [0, .35, .5, .6]: swordsman
// DPS ran 1.25–2x the other classes and pinned the dragon at spawn even
// on the thickened HP curve. Rules unchanged (wide crescent, always 3
// segments, multi splits); only the numbers came down.
const SWORD_DMG = [1, 1.15, 1.35, 1.7];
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
const SWORD_QI_SPLASH_MUL = [0, 0.2, 0.3, 0.4];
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
function beep(freq: number, dur: number, type: OscillatorType, gain: number, slideTo?: number) {
  try {
    audioCtx ??= new AudioContext();
    if (audioCtx.state === "suspended") void audioCtx.resume();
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

function damageSegment(e: Engine, seg: Segment, rawDmg: number, opts: { skill?: boolean } = {}) {
  if (!seg.alive) return;
  let dmg = rawDmg;
  // Skill damage scaled with the 1.75x HP raise (basic DPS already rose
  // via fire rate), keeping skill-vs-basic balance and run length.
  if (opts.skill) dmg *= 1.75;
  if (seg.kind === "steel" && !opts.skill) dmg *= 0.25;
  const crit = !opts.skill && Math.random() < e.build.critChance;
  if (crit) dmg *= 2;
  seg.hp -= dmg;
  seg.flash = e.time + 0.09;
  const pos = pathPos(seg.s);
  addFloater(
    e, pos.x + (Math.random() * 16 - 8), pos.y - 18,
    crit ? `${Math.round(dmg)}!` : `${Math.round(dmg)}`,
    crit ? "#fde047" : seg.kind === "steel" && !opts.skill ? "#cbd5e1" : "#ffffff",
    crit,
  );
  if (seg.hp > 0) return;
  seg.alive = false;
  e.kills += 1;
  e.killsIntoLv += 1;
  while (e.killsIntoLv >= killsForLevel(e.battleLv - 1)) {
    e.killsIntoLv -= killsForLevel(e.battleLv - 1);
    e.battleLv += 1;
    e.pendingLevels += 1;
  }
  burst(e, pos.x, pos.y, seg.kind === "demon" ? "#ef4444" : seg.kind === "steel" ? "#94a3b8" : (DRAGON_MAIN[dragonColorIdx(seg)] ?? "#4ade80"), seg.kind === "demon" ? 26 : 12);
  if (seg.bonus !== 0) {
    // The orb loses its ride and drops: green must be caught for the
    // +attack, red must be dodged or it costs attack. Destroying the
    // carrier alone changes nothing.
    e.fallingOrbs.push({ x: pos.x, y: pos.y, vy: 30, value: seg.bonus });
  }
  if (e.kills >= e.total) e.over = "win";
}

function densestPoint(e: Engine): { x: number; y: number } | null {
  const alive = e.segments.filter((s) => s.alive && s.s > 0 && s.s < PATH_LEN);
  if (alive.length === 0) return null;
  let best: Segment | null = null;
  let bestCount = -1;
  for (const seg of alive) {
    let count = 0;
    for (const other of alive) {
      if (Math.abs(other.s - seg.s) < 190) count += 1;
    }
    if (count > bestCount) {
      bestCount = count;
      best = seg;
    }
  }
  return best ? pathPos(best.s) : null;
}

function castSkill2(e: Engine, muted: boolean) {
  const cls = CLASSES[e.cls];
  if (e.cls === "gunner") {
    // 手榴彈: one grenade thrown at a random spot that has monsters,
    // single high-damage blast (not a sustained zone).
    const alive = e.segments.filter((seg) => seg.alive && seg.s > 0 && seg.s < PATH_LEN);
    if (alive.length === 0) return;
    const target = alive[Math.floor(Math.random() * alive.length)];
    if (!target) return;
    const pt = pathPos(target.s);
    e.grenades.push({
      x: e.heroX, y: HERO_Y - 70, tx: pt.x, ty: pt.y, t: 0,
      radius: 80 * Math.pow(1.25, e.build.skill2AreaLv),
    });
    e.skill2ReadyAt = e.time + cls.skill2.cooldown * Math.pow(0.82, e.build.skill2CdLv);
    addFloater(e, pt.x, pt.y - 52, cls.skill2.name, cls.color, true);
    if (!muted) beep(300, 0.15, "triangle", 0.05, 140);
    return;
  }
  const pt = densestPoint(e);
  if (!pt) return;
  const areaLv = e.build.skill2AreaLv;
  e.zones.push({
    kind: e.cls, x: pt.x, y: pt.y,
    radius: 88 + areaLv * 15,
    start: e.time,
    until: e.time + 3 + areaLv * 0.7,
    tickAt: e.time,
    drops: [],
    // Backdated so the first step spawns an opening volley at staggered
    // heights instead of the zone starting empty.
    dropAt: e.time - 0.3,
  });
  e.skill2ReadyAt = e.time + cls.skill2.cooldown * Math.pow(0.82, e.build.skill2CdLv);
  addFloater(e, pt.x, pt.y - 52, cls.skill2.name, cls.color, true);
  if (!muted) beep(660, 0.22, "sawtooth", 0.06, 90);
}

function castUlt(e: Engine, muted: boolean): boolean {
  if (!e.build.hasUlt || e.time < e.ultReadyAt || e.over) return false;
  const cls = CLASSES[e.cls];
  if (e.cls === "gunner") {
    // 大招: summon two flying robots that machine-gun for a while.
    e.robotsUntil = e.time + 12 * Math.pow(1.35, e.build.ultWidthLv);
    e.robotFireAt = e.time;
    e.ultReadyAt = e.time + cls.ult.cooldown * Math.pow(0.8, e.build.ultCdLv);
    addFloater(e, e.heroX, HERO_Y - 140, cls.ult.name, "#fde047", true);
    if (!muted) beep(520, 0.3, "square", 0.06, 880);
    return true;
  }
  const baseWidth = e.cls === "swordsman" ? 110 : 94;
  const width = baseWidth * Math.pow(1.35, e.build.ultWidthLv);
  const baseMul = e.cls === "swordsman" ? 13 : 12;
  const dmg = currentAttack(e) * baseMul * Math.pow(1.5, e.build.ultDmgLv);
  e.beam = { x: e.heroX, width, until: e.time + 0.45, color: cls.color };
  e.shake = Math.max(e.shake, 0.28);
  e.ultReadyAt = e.time + cls.ult.cooldown * Math.pow(0.8, e.build.ultCdLv);
  addFloater(e, e.heroX, HERO_Y - 120, cls.ult.name, "#fde047", true);
  if (!muted) beep(120, 0.4, "sawtooth", 0.1, 40);
  for (const seg of e.segments) {
    if (!seg.alive || seg.s <= 0) continue;
    const pos = pathPos(seg.s);
    if (Math.abs(pos.x - e.heroX) <= width / 2 + SEG_R && pos.y < HERO_Y) {
      damageSegment(e, seg, dmg, { skill: true });
    }
  }
  return true;
}

function stepEngine(e: Engine, dtRaw: number, muted: boolean) {
  if (e.over) return;
  const dt = Math.max(0, Math.min(0.05, dtRaw)) * e.speedMul;
  e.time += dt;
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
  // plus +1.35 per battle level gained this run, so the feed-in rate
  // keeps pace with talent-driven kill rate instead of the dragon
  // being eaten back and pinned at the spawn point.
  const dragonSpeed = info.speed + 1.35 * (e.battleLv - 1);
  for (const seg of alive) {
    const slowed = e.time < seg.slowUntil ? 0.5 : 1;
    const retreatIdx = retreatBefore.get(seg.dragon);
    if (
      retreatIdx !== undefined &&
      seg.index <= retreatIdx &&
      (dragonHeadS.get(seg.dragon) ?? 0) > 580
    ) {
      seg.s -= 62 * dt;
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
      seg.demonTimer = 4.2 + Math.random() * 1.8;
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
        e.demonPenalty += 1;
        e.runBonus -= e.demonPenalty;
        e.stunUntil = e.time + 0.8;
        e.shake = Math.max(e.shake, 0.3);
        addFloater(e, e.heroX, HERO_Y - 96, `被火球打中！攻擊 -${e.demonPenalty}`, "#f87171", true);
        if (!muted) beep(140, 0.25, "square", 0.08, 60);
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
      if (Math.abs(dx) < 96) orb.x += Math.sign(dx) * Math.min(Math.abs(dx), 170 * dt);
    }
    const caught = orb.y >= HERO_Y - 64 && Math.abs(orb.x - e.heroX) <= 58;
    if (caught) {
      e.runBonus = Math.min(24, e.runBonus + orb.value);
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
      const rate = cls.fireRate * e.build.fireRateMul;
      e.fireTimer = 1 / rate;
      e.fireAnim = 1;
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
          hit: new Set(), dead: false, dmgMul: 1,
        });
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
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.x < -30 || p.x > W + 30 || p.y < -40 || p.y > H + 20) {
      p.dead = true;
      continue;
    }
    let target: Segment | null = null;
    let bestDist = Infinity;
    for (const seg of e.segments) {
      if (!seg.alive || seg.s <= -SEG_R || seg.s >= PATH_LEN || p.hit.has(seg.id)) continue;
      const pos = pathPos(seg.s);
      const d = Math.hypot(pos.x - p.x, pos.y - p.y);
      if (d < SEG_R + basicRadius(e) && d < bestDist) {
        bestDist = d;
        target = seg;
      }
    }
    if (!target) continue;
    p.hit.add(target.id);
    const wasSteel = target.kind === "steel";
    const hitDmg = basicDamage(e) * p.dmgMul;
    damageSegment(e, target, hitDmg);
    if (e.cls === "swordsman" && e.build.swordLv >= 1) {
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
        .slice(0, SWORD_QI_SPLASH_TARGETS);
      for (const o of others) {
        p.hit.add(o.seg.id);
        damageSegment(e, o.seg, hitDmg * (SWORD_QI_SPLASH_MUL[e.build.swordLv] ?? 0.2));
      }
      burst(e, tp.x, tp.y, "#f87171", 6);
    }
    if (wasSteel) {
      p.dead = true;
      const pos = pathPos(target.s);
      addFloater(e, pos.x, pos.y - 34, "鋼鐵・減傷", "#cbd5e1");
      continue;
    }
    if (p.bounce > 0) {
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
        continue;
      }
    }
    if (p.pierce > 0) {
      p.pierce -= 1;
      continue;
    }
    p.dead = true;
  }
  e.projectiles = e.projectiles.filter((p) => !p.dead);

  // --- gunner sniper rifle (auto-cast, thin straight line, high damage)
  if (e.build.hasSniper && e.time >= e.sniperReadyAt) {
    const aliveSegs = e.segments.filter((seg) => seg.alive && seg.s > 0 && seg.s < PATH_LEN);
    const front = aliveSegs[0];
    if (front) {
      const pt = pathPos(front.s);
      e.sniperBeam = { x: pt.x, width: 16, until: e.time + 0.3, color: "#fbbf24" };
      e.sniperReadyAt = e.time + 9 * Math.pow(0.8, e.build.sniperCdLv);
      const dmg = atk * 7 * Math.pow(1.5, e.build.sniperDmgLv);
      addFloater(e, pt.x, pt.y - 52, "狙擊槍", "#fbbf24", true);
      if (!muted) beep(180, 0.2, "square", 0.09, 60);
      for (const seg of e.segments) {
        if (!seg.alive || seg.s <= 0) continue;
        const pos = pathPos(seg.s);
        if (Math.abs(pos.x - pt.x) <= 15 && pos.y < HERO_Y) {
          damageSegment(e, seg, dmg, { skill: true });
        }
      }
    }
  }
  if (e.sniperBeam && e.time >= e.sniperBeam.until) e.sniperBeam = null;

  // --- flying robots (gunner ult): two drones machine-gunning
  if (e.time < e.robotsUntil && e.time >= e.robotFireAt) {
    e.robotFireAt = e.time + 0.16;
    for (const dir of [-1, 1]) {
      const rx = e.heroX + dir * 54;
      const ry = HERO_Y - 96 + Math.sin(e.time * 6 + dir) * 5;
      let nearest: Segment | null = null;
      let nd = Infinity;
      for (const seg of e.segments) {
        if (!seg.alive || seg.s <= 0 || seg.s >= PATH_LEN) continue;
        const pos = pathPos(seg.s);
        const d = Math.hypot(pos.x - rx, pos.y - ry);
        if (d < nd) { nd = d; nearest = seg; }
      }
      if (nearest) {
        const pos = pathPos(nearest.s);
        const ang = Math.atan2(pos.y - ry, pos.x - rx);
        e.projectiles.push({
          x: rx, y: ry,
          vx: Math.cos(ang) * 640, vy: Math.sin(ang) * 640,
          pierce: 0, bounce: 0, hit: new Set(), dead: false,
          dmgMul: 0.42 * Math.pow(1.5, e.build.ultDmgLv), // robot bullets scaled with HP raise
        });
      }
    }
    if (!muted && e.time - e.lastShotSound > 0.2) {
      e.lastShotSound = e.time;
      beep(240, 0.05, "square", 0.03, 120);
    }
  }

  // --- grenades in flight
  for (const g of e.grenades) {
    g.t += dt / 0.55;
    if (g.t >= 1) {
      burst(e, g.tx, g.ty, "#f59e0b", 30);
      e.shake = Math.max(e.shake, 0.22);
      if (!muted) beep(90, 0.3, "sawtooth", 0.1, 40);
      const dmg = atk * 4.5 * Math.pow(1.45, e.build.skill2DmgLv);
      for (const seg of e.segments) {
        if (!seg.alive || seg.s <= 0) continue;
        const pos = pathPos(seg.s);
        if (Math.hypot(pos.x - g.tx, pos.y - g.ty) <= g.radius + SEG_R) {
          damageSegment(e, seg, dmg, { skill: true });
        }
      }
    }
  }
  e.grenades = e.grenades.filter((g) => g.t < 1);

  // --- skill 2 (auto-cast)
  if (e.build.hasSkill2 && e.time >= e.skill2ReadyAt) castSkill2(e, muted);
  const skillMul = Math.pow(1.45, e.build.skill2DmgLv);
  for (const zone of e.zones) {
    if (e.time < zone.until && e.time >= zone.tickAt) {
      zone.tickAt = e.time + 0.25;
      // Sustained zone must out-damage the gunner's one-shot grenade
      // (4.5x attack per segment): 12 ticks over 3s at 0.45/0.48x =
      // 5.4/5.76x per segment eating the full zone (1.2–1.28x grenade),
      // and simulated cast totals ~54–57 mul-sum vs grenade ~34
      // (zone centres on the densest spot, grenade targets at random).
      const mul = zone.kind === "archer" ? 0.45 : 0.48;
      for (const seg of e.segments) {
        if (!seg.alive || seg.s <= 0) continue;
        const pos = pathPos(seg.s);
        if (Math.hypot(pos.x - zone.x, pos.y - zone.y) <= zone.radius + SEG_R) {
          damageSegment(e, seg, atk * mul * skillMul, { skill: true });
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

  // --- cleanup fx
  e.floaters = e.floaters.filter((f) => e.time < f.until);
  e.particles = e.particles.filter((p) => e.time < p.until);
  for (const p of e.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 260 * dt;
  }
  if (e.beam && e.time >= e.beam.until) e.beam = null;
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

// ------------------------------------------------------------------ drawing
function drawGame(ctx: CanvasRenderingContext2D, e: Engine) {
  const cls = CLASSES[e.cls];
  ctx.save();
  if (e.shake > 0) {
    ctx.translate((Math.random() - 0.5) * e.shake * 22, (Math.random() - 0.5) * e.shake * 22);
  }
  // background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#16233d");
  bg.addColorStop(0.75, "#1d3a2a");
  bg.addColorStop(1, "#14291d");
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
  ctx.strokeStyle = "#3d5a3a";
  ctx.lineWidth = 44;
  ctx.beginPath();
  PATH_DENSE.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
  ctx.strokeStyle = "#57744c";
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
    if (skillRainImg.complete && skillRainImg.naturalWidth > 0) {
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

  // ult beam
  if (e.beam) {
    const grad = ctx.createLinearGradient(e.beam.x - e.beam.width / 2, 0, e.beam.x + e.beam.width / 2, 0);
    grad.addColorStop(0, "rgba(255,255,255,0)");
    grad.addColorStop(0.5, e.beam.color);
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.save();
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = grad;
    ctx.fillRect(e.beam.x - e.beam.width / 2, 0, e.beam.width, HERO_Y - 40);
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(e.beam.x - 3, 0, 6, HERO_Y - 40);
    ctx.restore();
  }

  // sniper beam (thin straight line)
  if (e.sniperBeam) {
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = "#fbbf24";
    ctx.fillRect(e.sniperBeam.x - 2, 0, 4, HERO_Y - 40);
    ctx.globalAlpha = 0.35;
    ctx.fillRect(e.sniperBeam.x - e.sniperBeam.width / 2, 0, e.sniperBeam.width, HERO_Y - 40);
    ctx.restore();
  }

  // grenades arcing toward their target
  for (const g of e.grenades) {
    const t = Math.min(1, g.t);
    const x = g.x + (g.tx - g.x) * t;
    const y = g.y + (g.ty - g.y) * t - Math.sin(t * Math.PI) * 90;
    ctx.save();
    ctx.strokeStyle = "rgba(248,113,113,0.8)";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 6]);
    ctx.beginPath();
    ctx.arc(g.tx, g.ty, g.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#365314";
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#a3e635";
    ctx.fillRect(x - 2, y - 13, 4, 6);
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
    const label = String(Math.max(0, Math.ceil(seg.hp)));
    const fontSize = label.length <= 2 ? 16 : label.length === 3 ? 14 : label.length === 4 ? 12 : 10;
    ctx.font = `900 ${fontSize}px sans-serif`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(0,0,0,0.72)";
    ctx.strokeText(label, pos.x, pos.y + 1);
    ctx.fillStyle =
      e.time < seg.slowUntil ? "#a5f3fc" : seg.kind === "steel" ? "#fde68a" : seg.kind === "demon" ? "#ffb37a" : "#ffffff";
    ctx.fillText(label, pos.x, pos.y + 1);
    if (seg.kind === "demon" || seg.kind === "steel") {
      ctx.font = "900 13px sans-serif";
      ctx.lineWidth = 3.5;
      const icon = seg.kind === "demon" ? "😈" : "🛡";
      ctx.strokeText(icon, pos.x, pos.y - 27);
      ctx.fillText(icon, pos.x, pos.y - 27);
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
    if (e.cls === "archer" && arrowImg.complete && arrowImg.naturalWidth > 0) {
      ctx.drawImage(arrowImg, -5, -20, 10, 40);
    } else if (e.cls === "gunner") {
      ctx.fillStyle = "#fde68a";
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.2, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(245,158,11,0.5)";
      ctx.fillRect(-1.6, 6, 3.2, 12);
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

  // flying robots (gunner ult)
  if (e.time < e.robotsUntil) {
    for (const dir of [-1, 1]) {
      const rx = e.heroX + dir * 54;
      const ry = HERO_Y - 96 + Math.sin(e.time * 6 + dir) * 5;
      ctx.save();
      ctx.translate(rx, ry);
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.beginPath();
      ctx.ellipse(0, 34, 16, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      // rotor
      ctx.strokeStyle = "rgba(226,232,240,0.85)";
      ctx.lineWidth = 3;
      const rotor = Math.sin(e.time * 40 + dir) * 20;
      ctx.beginPath();
      ctx.moveTo(-22, -16);
      ctx.lineTo(22, -16);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-rotor, -19);
      ctx.lineTo(rotor, -19);
      ctx.stroke();
      // body
      ctx.fillStyle = "#475569";
      ctx.beginPath();
      ctx.roundRect(-15, -13, 30, 22, 7);
      ctx.fill();
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.arc(0, -3, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#111827";
      ctx.beginPath();
      ctx.arc(0, -3, 2.6, 0, Math.PI * 2);
      ctx.fill();
      // machine guns
      ctx.fillStyle = "#1f2937";
      ctx.fillRect(-13, 7, 5, 15);
      ctx.fillRect(8, 7, 5, 15);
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
  ctx.restore();
}

// -------------------------------------------------------------------- app
type Screen = "home" | "battle";
interface HudState {
  kills: number; total: number; battleLv: number; killsIntoLv: number;
  killsNeed: number; attack: number; time: number;
  skill2Cd: number; ultCd: number; hasSkill2: boolean; hasUlt: boolean;
  projectiles: number; bounce: number; pierce: number;
  hasSniper: boolean; sniperCd: number; robotsLeft: number; swordLv: number;
}

export function App() {
  // Re-render when a class-sheet chunk arrives (menu portraits).
  useSyncExternalStore(subscribeSheetUrls, () => sheetUrlsVersion);
  const [save, setSave] = useState<SaveData>(() => loadLocalSave());
  const [screen, setScreen] = useState<Screen>("home");
  const [chapter, setChapter] = useState(1);
  const [hud, setHud] = useState<HudState | null>(null);
  const [cards, setCards] = useState<TalentCard[] | null>(null);
  const [rerolls, setRerolls] = useState(1);
  const [paused, setPaused] = useState(false);
  const [result, setResult] = useState<{ win: boolean; stars: number; kills: number; time: number; firstClear: boolean } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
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

  const startBattle = useCallback((ch: number) => {
    const s = saveRef.current;
    engineRef.current = createEngine(s.selectedClass, ch, s.baseAttackLv);
    resultHandledRef.current = false;
    setChapter(ch);
    setCards(null);
    setPaused(false);
    setResult(null);
    setHud(null);
    setScreen("battle");
  }, []);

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
      const blocked = cards !== null || paused || result !== null;
      if (!blocked) stepEngine(e, dt, saveRef.current.muted);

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
          hasSniper: e.build.hasSniper,
          sniperCd: Math.max(0, e.sniperReadyAt - e.time),
          robotsLeft: Math.max(0, e.robotsUntil - e.time),
          swordLv: e.build.swordLv,
        });
      }

      // Level-up: pause and offer 3 talents.
      if (e.pendingLevels > 0 && cards === null && !e.over) {
        setRerolls(1);
        setCards(drawTalents(e.build, CLASSES[e.cls]));
        if (!saveRef.current.muted) beep(784, 0.18, "triangle", 0.07, 1175);
      }

      if (e.over && !resultHandledRef.current) {
        resultHandledRef.current = true;
        const info = chapterInfo(e.chapter);
        const firstClear = e.over === "win" && e.chapter > saveRef.current.clearedChapter;
        const stars = e.over === "win"
          ? firstClear ? info.firstClearStars : info.replayStars
          : Math.min(6, Math.floor(e.kills / 50));
        setResult({ win: e.over === "win", stars, kills: e.kills, time: e.time, firstClear });
        updateSave({
          stars: saveRef.current.stars + stars,
          clearedChapter: e.over === "win"
            ? Math.max(saveRef.current.clearedChapter, e.chapter)
            : saveRef.current.clearedChapter,
        });
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [screen, cards, paused, result, updateSave]);

  const chooseCard = (card: TalentCard) => {
    const e = engineRef.current;
    if (!e) return;
    const hadSkill2 = e.build.hasSkill2;
    const hadUlt = e.build.hasUlt;
    const hadSniper = e.build.hasSniper;
    e.build = applyTalent(e.build, card.id);
    if (!hadSkill2 && e.build.hasSkill2) e.skill2ReadyAt = e.time + 2.5;
    if (!hadUlt && e.build.hasUlt) e.ultReadyAt = e.time + 4;
    if (!hadSniper && e.build.hasSniper) e.sniperReadyAt = e.time + 2;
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
    setCards(drawTalents(e.build, CLASSES[e.cls]));
  };

  const fireUlt = () => {
    const e = engineRef.current;
    if (e && cards === null && !paused) castUlt(e, saveRef.current.muted);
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
          <span className="font-bold">第 {chapter} 章</span>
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
            {(hud?.bounce ?? 0) > 0 && <span>・彈跳 {hud?.bounce}</span>}
            {(hud?.pierce ?? 0) > 0 && <span>・貫穿 {hud?.pierce}</span>}
            {hud?.hasSkill2 && (
              <span>・{cls.skill2.name} {hud.skill2Cd > 0 ? `${hud.skill2Cd.toFixed(0)}s` : "就緒"}</span>
            )}
            {hud?.hasSniper && (
              <span>・狙擊槍 {hud.sniperCd > 0 ? `${hud.sniperCd.toFixed(0)}s` : "就緒"}</span>
            )}
            {(hud?.robotsLeft ?? 0) > 0 && <span>・飛行機器人 {hud?.robotsLeft.toFixed(0)}s</span>}
            {cls.evolves && (
              <span>・{(hud?.swordLv ?? 0) >= 1 ? `劍氣 Lv.${hud?.swordLv}（每發打 3 段）` : "飛劍強化 0/3"}</span>
            )}
          </div>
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
          {hud?.hasUlt && (
            <button
              type="button"
              aria-label={`釋放大招 ${cls.ult.name}`}
              onClick={fireUlt}
              disabled={!ultReady}
              className={`absolute bottom-4 right-4 flex h-20 w-20 flex-col items-center justify-center rounded-full border-4 text-sm font-black shadow-lg ${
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
          拖動移動{cls.name}・自動射擊・接住掉落的綠球、躲開紅球與惡魔火球紅線
        </p>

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
                    className={`rounded-2xl border-2 p-4 text-left shadow-lg transition active:scale-[0.98] ${
                      card.rare
                        ? "border-amber-300 bg-gradient-to-br from-amber-500/35 to-[var(--surface)]"
                        : "border-[var(--border)] bg-[var(--surface)]"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span className="rounded-md bg-black/40 px-1.5 py-0.5 text-xs font-bold text-amber-200">{card.tag}</span>
                      <span className="text-lg font-black">{card.title}</span>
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
                  彈跳 {e.build.bounce}・貫穿 {e.build.pierce}・暴擊 {Math.round(e.build.critChance * 100)}%
                  <br />
                  {e.build.hasSkill2 ? `${cls.skill2.name} 已取得（傷害 Lv.${e.build.skill2DmgLv}）` : `${cls.skill2.name} 未取得`}
                  <br />
                  {e.build.hasUlt ? `${cls.ult.name} 已取得（傷害 Lv.${e.build.ultDmgLv}）` : `${cls.ult.name} 未取得`}
                  {cls.extraSkill && (
                    <>
                      <br />
                      {e.build.hasSniper ? `${cls.extraSkill.name} 已取得（傷害 Lv.${e.build.sniperDmgLv}）` : `${cls.extraSkill.name} 未取得`}
                    </>
                  )}
                  {cls.evolves && (
                    <>
                      <br />
                      {e.build.swordLv >= 1 ? `劍氣 Lv.${e.build.swordLv}/3（每發橫掃 3 段${e.build.swordLv >= 3 ? "・已進化大劍氣" : ""}）` : "飛劍強化 0/3（強化一次變劍氣打 3 段）"}
                    </>
                  )}
                </p>
              )}
              <div className="mt-4 grid gap-2">
                <button type="button" className="rounded-xl bg-amber-500 py-2.5 font-black text-black" onClick={() => setPaused(false)}>
                  繼續戰鬥
                </button>
                <button type="button" className="rounded-xl bg-black/30 py-2.5 font-bold" onClick={() => startBattle(chapter)}>
                  重新開始本章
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
            <div className="w-full max-w-[360px] rounded-3xl bg-[var(--surface)] p-6 text-center">
              <h2 className={`text-3xl font-black ${result.win ? "text-amber-300" : "text-red-400"}`}>
                {result.win ? "勝利！" : "防線被突破"}
              </h2>
              <p className="mt-2 text-sm text-[var(--dim)]">
                第 {chapter} 章・擊殺 {result.kills}・用時 {Math.floor(result.time / 60)} 分 {Math.floor(result.time % 60)} 秒
                {result.firstClear ? "・首次通關" : ""}
              </p>
              <p className="mt-3 text-xl font-black text-amber-300">★ +{result.stars}</p>
              <div className="mt-5 grid gap-2">
                {result.win && (
                  <button type="button" className="rounded-xl bg-amber-500 py-3 font-black text-black" onClick={() => startBattle(chapter + 1)}>
                    下一章（第 {chapter + 1} 章）
                  </button>
                )}
                <button type="button" className="rounded-xl bg-black/30 py-3 font-bold" onClick={() => startBattle(chapter)}>
                  再打一次本章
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

  // -------------------------------------------------------------- home
  return (
    <div className="mx-auto min-h-dvh w-full max-w-[560px] bg-[var(--bg)] px-4 pb-safe">
      <div className="flex items-center gap-2 pt-safe">
        <span className="rounded-full bg-amber-500/20 px-3 py-1 font-black text-amber-300">★ {save.stars}</span>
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

      <h1 className="mt-4 text-lg font-black">選職業</h1>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {(Object.keys(CLASSES) as ClassId[]).map((id) => {
          const info = CLASSES[id];
          const sheet = SHEETS[id];
          const selected = save.selectedClass === id;
          return (
            <button
              key={id}
              type="button"
              aria-label={`選擇職業 ${info.name}`}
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
              <span
                aria-hidden
                className="mx-auto block h-24 w-full bg-no-repeat"
                style={{
                  backgroundImage: sheetUrls[id] ? `url(${sheetUrls[id]})` : undefined,
                  backgroundSize: `${sheet.frames * 100}% 100%`,
                  backgroundPosition: "0% 0%",
                }}
              />
              <span className="mt-1 block font-black" style={{ color: info.color }}>{info.name}</span>
              <span className="block text-xs text-[var(--dim)]">
                攻擊 {Math.round(info.attack * baseAttackMultiplier(save.baseAttackLv))}・{info.projectile}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-2 rounded-2xl bg-[var(--surface)] p-3 text-sm leading-6">
        <p>{cls.desc}</p>
        <p className="mt-1">
          <b style={{ color: cls.color }}>第二技能・{cls.skill2.name}</b>：{cls.skill2.desc}（冷卻 {cls.skill2.cooldown} 秒，戰鬥中升等三選一取得，自動施放）
        </p>
        {cls.extraSkill && (
          <p>
            <b style={{ color: cls.color }}>技能・{cls.extraSkill.name}</b>：{cls.extraSkill.desc}（冷卻 {cls.extraSkill.cooldown} 秒，三選一取得，自動施放）
          </p>
        )}
        <p>
          <b className="text-amber-300">大招・{cls.ult.name}</b>：{cls.ult.desc}（冷卻 {cls.ult.cooldown} 秒，同樣三選一取得，點按鈕釋放）
        </p>
        {cls.evolves && (
          <p>
            <b className="text-red-300">基礎進化</b>：戰鬥中抽到「飛劍強化」一次，飛劍就變寬幅劍氣，每發橫掃 3 段（主目標全傷、另外兩段 20%→30%→40% 傷害），強化越多次橫幅越寬、第三次進化大劍氣；多重一樣分裂成多道劍氣，彈跳／加傷害都保留。唯一有基礎進化的職業。
          </p>
        )}
        <p className="text-[var(--dim)]">
          除基本攻擊外技能都有冷卻、不能連放；升等可能抽到減少冷卻的天賦。技能加強天賦要先取得該技能，之後才會出現。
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
        {baseCost !== null && save.stars < baseCost && (
          <p className="mt-2 text-xs text-[var(--dim)]">星星不足：通關章節可得星星（首次通關最多）。</p>
        )}
      </div>

      <h2 className="mt-5 text-lg font-black">章節（一局約 5~6 分鐘）</h2>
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

      <details className="mt-5 rounded-2xl bg-[var(--surface)] p-4 text-sm leading-6">
        <summary className="cursor-pointer font-black">玩法說明（完整版）</summary>
        <div className="mt-2 space-y-3 text-[var(--dim)]">
          <section>
            <h3 className="font-black text-[var(--text)]">目標與操作</h3>
            <ul className="list-disc pl-5">
              <li>拖動移動角色（鍵盤左右也可），自動朝上射擊；龍頭碰到防線就輸，清完所有龍獲勝。一局約 5~6 分鐘。章節越高、戰鬥等級越高，龍移動越快，後段血量也大幅變厚，不會被堵在出生點。</li>
              <li>多條單色龍依序進場，每條都有自己的頭、身、尾，顏色不相連。每段血量隨機波動，有低血段也有高血段，整體越後面越厚、同章總量維持平衡。打中間段會讓該龍前段後退，爭取時間。</li>
              <li>綠球 +1／+2、紅球 -1 掛在龍身上：打死那一段後球會往下掉，移動角色接住才生效——接住綠球本局攻擊增加，碰到紅球攻擊減少，躲開紅球就不扣；球落地沒接住就消失。攻擊加成有上限，不會無限膨脹。</li>
            </ul>
          </section>
          <section>
            <h3 className="font-black text-[var(--text)]">兩種天賦</h3>
            <ul className="list-disc pl-5">
              <li><b>基礎天賦（局外・永久）</b>：用星星升攻擊強化，每級初始攻擊 +14%，沒有減少冷卻。通關得星星，首次通關最多，重打也有少量，失敗依擊殺給少量。</li>
              <li><b>戰鬥天賦（局內・每局重選）</b>：打死一定數量升等（第一次 6 隻，之後越來越多），戰鬥暫停三選一，可重抽一次。一局約升 13 等。</li>
              <li>通用：多重（2／3／4 發）、彈跳、貫穿、攻擊 +25%、射速 +18%、暴擊 +12%。</li>
              <li>技能加強（傷害／範圍／冷卻）必須先取得該技能，之後升等才會出現。除基本攻擊外技能都有冷卻、不能連放，升等可能抽到減少冷卻。</li>
            </ul>
          </section>
          <section>
            <h3 className="font-black text-[var(--text)]">三職業技能</h3>
            <ul className="list-disc pl-5">
              <li><b>弓箭手</b>：箭雨（冷卻 12 秒，怪物密集區持續降箭）；大招暴風箭（冷卻 26 秒，正前方一整條大範圍，點按鈕釋放）。</li>
              <li><b>槍手</b>：基礎單一手槍；手榴彈（冷卻 10 秒，扔向隨機有怪處，單發範圍高傷害）；狙擊槍（冷卻 9 秒，單一直線高傷害但很細）；大招飛行機器人（冷卻 34 秒，召喚兩台持續機槍掃射約 12 秒）。</li>
              <li><b>修仙劍客</b>：基礎飛劍，抽到「飛劍強化」一次就變寬幅劍氣、每發橫掃 3 段（主目標全傷、另外兩段 20%→30%→40%），強化越多次橫幅越寬、第三次進化大劍氣，多重一樣分裂成多道劍氣（彈跳／加傷害保留，唯一基礎進化）；萬劍訣（冷卻 12 秒，持續降下大量飛劍）；大招天劍（冷卻 26 秒，較粗單一直線高傷害）。</li>
            </ul>
          </section>
          <section>
            <h3 className="font-black text-[var(--text)]">特殊龍段</h3>
            <ul className="list-disc pl-5">
              <li>鋼鐵龍段（中段後出現，灰色調＋🛡）：普通攻擊只剩 1/4 傷害且擋下彈道（貫穿／彈跳也停），技能可全額傷害。</li>
              <li>惡魔龍段（後段出現，紅色調＋😈）：血量約 2.2 倍，會預警紅線後射火球；躲開紅線，被打中攻擊遞減（-1、-2、-3…）並短暫停火。</li>
            </ul>
          </section>
          <section>
            <h3 className="font-black text-[var(--text)]">存檔</h3>
            <p>星星、基礎天賦、通關章節與所選職業自動存在瀏覽器的 localStorage，重開接續（每台裝置／每個瀏覽器各自一份，清除瀏覽資料會一起清掉）。戰鬥中天賦每局重新選。</p>
          </section>
        </div>
      </details>
      <div className="h-6" />
    </div>
  );
}
