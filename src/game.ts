// 祖瑪職業版 core definitions: classes, base talent, battle talents.
// Pure data/logic (no DOM) so the talent pool gating can be tested directly.

export type ClassId = "archer" | "gunner" | "swordsman" | "mage";

export interface ClassInfo {
  id: ClassId;
  name: string;
  projectile: string;
  desc: string;
  /** Base attack per projectile before base talent. */
  attack: number;
  /** Volleys per second. */
  fireRate: number;
  projectileSpeed: number;
  /** Projectile hit radius (swordsman sword-qi is wide). */
  projectileRadius: number;
  color: string;
  skill2: { name: string; desc: string; cooldown: number };
  ult: { name: string; desc: string; cooldown: number };
  /** New manual skill (talent-acquired): mark / flashbang / sword array. */
  skill3: { name: string; desc: string; cooldown: number };
  /** Optional auto-cast extra skill (archer demon-hunter arrows /
   *  gunner gatling gun / mage chain lightning). */
  extraSkill?: { name: string; desc: string; cooldown: number };
  /** Swordsman-only: basic projectile evolves after 3 enhancements. */
  evolves?: boolean;
}

/** 獵魔箭 tuning, shared by the engine and every card/description so
 *  the numbers can never drift apart. Nerfed 2026-12-31 after a real
 *  run showed 51.6% of total damage over 72 casts (the chase refresh
 *  never stopped and 36% max-HP + full body damage guaranteed the
 *  kill): chase rounds capped, base multiplier 1.8x -> 1.6x, %
 *  bonus cut from 6%/arrow to 3%/arrow, and the % bonus capped per
 *  arrow at an attack multiple so thick demons/elites cannot be
 *  melted by % alone. Only 獵魔箭 itself was touched — no other
 *  skill or shared multiplier changed. */
export const DEMON_ARROW_SHOTS = 6;
export const DEMON_ARROW_DMG_MUL = 1.6;
/** True-damage bonus per arrow, as a fraction of the target's max
 *  HP (neighbours take half that fraction of their own max HP). */
export const DEMON_ARROW_PCT = 0.03;
export const DEMON_ARROW_PCT_PER_LV = 0.006;
/** Per-arrow cap on the % bonus, as a multiple of current attack
 *  (neighbours cap at half of this). */
export const DEMON_ARROW_BONUS_CAP_MUL = 3;
/** Max chase rounds after the initial cast (initial + 3 chase =
 *  4 rounds per cooldown cycle at most, then cooldown starts). */
export const DEMON_ARROW_CHASE_MAX = 3;

/** 御劍劍陣 tuning, shared by the engine and every card/description.
 *  Reworked 2026-12-31 after a real ch.14 clear showed 1.6% of total
 *  damage (20.0K over 18 casts): the single roaming array spent most
 *  of its four wall bounces crossing empty field. Now one mother
 *  array flies fast at the monster cluster and, on touching the
 *  first enemy, splits into SWORD_ARRAY_SPLIT_COUNT sub-arrays that
 *  race diagonally around the field, each dissipating on its own
 *  SWORD_ARRAY_BOUNCE_MAX-th rebound (a short grace flight after it, so the sixth rebound is seen). Per-sword damage also
 *  rises 1.35x -> SWORD_ARRAY_DMG_MUL so a cast has real presence
 *  without rivalling a stacked 萬劍訣. */
export const SWORD_ARRAY_SPLIT_COUNT = 3;
export const SWORD_ARRAY_BOUNCE_MAX = 6;
export const SWORD_ARRAY_DMG_MUL = 1.8;

/** Flat enemy-HP multiplier on top of the pet-era x4/3 curve.
 *  Raised to 1.5 on 2026-12-31 at the user's call （敵人血量調漲為
 *  現行 1.5 倍） after clears showed the dragon head never crossing
 *  midfield and skills (the old 御劍劍陣 at 1.6% of total damage)
 *  having no stage: thicker segments keep the field full of
 *  monsters, push the head toward midfield, and let stacked skills
 *  and ultimates matter. Applies to every segment kind (steel /
 *  demon / elite multipliers stack on top of this). */
export const ENEMY_HP_MUL = 1.125;

/** Extra enemy-HP multiplier from the EQUIPPED pet's level, on top of
 *  ENEMY_HP_MUL (user's call 2027-01-01: 「按照寵物等級額外調漲血量，
 *  目前寵物 18 等就讓敵人血量 x3.6，以此類推」). Each pet level is
 *  worth x0.2: Lv.10 -> x2, Lv.18 -> x3.6, Lv.30 -> x6. Floored at
 *  x1 so a Lv.1-5 pet (or no pet) never makes enemies thinner than
 *  the current curve — this only ever raises HP, per 「額外調漲」.
 *  Applies to every segment kind and the demon special stage alike
 *  (it multiplies the base curve in segmentHp, kind multipliers
 *  stack on top), and is locked in when the battle starts. */
export const PET_HP_PER_LV = 0.2;
export function petHpMul(petLv: number): number {
  return Math.max(1, (Math.max(0, Math.min(PET_MAX_LV, petLv)) * 2) / 10);
}

/** Dragon advance-speed compensation for the HP raise: autoplay
 *  playtests at ENEMY_HP_MUL=1.5 with unchanged speed breached the
 *  defence at 227/288 (ch.15) and 246/288 (ch.14) even with the
 *  reworked 御劍劍陣 — thicker segments alone turned the head's
 *  midfield push into an unstoppable breach. Speed x0.88 keeps the
 *  pressure well above the old curve (kill rate falls ~1/1.5 while
 *  feed falls only to 0.88) so the head still reaches midfield and
 *  the field stays full, but a competent build can clear. */
export const DRAGON_SPEED_MUL = 0.88;

/** Column ultimates （天劍 / 暴風箭） base damage, as a multiple of
 *  current attack per segment hit. Raised 13/13.5 -> 17/17.5 with
 *  the HP raise after playtests showed 天劍 at 0.4-1.9% of total
 *  damage — the ult had no stage against x1.5 HP. Width also grows
 *  in the engine (110/100 -> 132/122) so a well-placed column
 *  catches a full stack of dragon rows. */
export const ULT_COLUMN_MUL = { swordsman: 17, archer: 17.5 } as const;


/** 攻擊強化 card tuning: attack feeds basic shots AND every skill
 *  (all skill coefficients multiply current attack), so +25% with no
 *  stack cap was effectively "+25% to everything, forever" — five
 *  picks tripled total damage and dwarfed single-skill stacking.
 *  Now +15% per pick, capped at 5 stacks (x2.01 max). */
export const ATTACK_CARD_PCT = 0.15;
export const ATTACK_CARD_MAX = 5;

/** 箭雨 tuning (archer skill2 zone), shared by engine and cards.
 *  Nerfed 2026-12-31 after a ch.10 clear where a rain-stacked build
 *  dealt 81% of total damage and pinned the dragon at the entrance:
 *  tick 0.52 -> 0.46, damage layers diminishing +55/47/39/31/23%
 *  (rain only; see DMG_LAYERS), duration 3+0.7/area ->
 *  2.8+0.45/area, radius 88+15/area -> 86+12/area, cooldown 9 -> 10s
 *  with -15%/CD layer (was -18%), one rain zone at a time (recast
 *  replaces, no overlap stacking), and targeting prefers segments
 *  already deep in the field (s > 320, same rule as pet targeting)
 *  so the zone stops camping the spawn entrance. Max-stack rain
 *  DPS per segment falls from ~49.6x to ~9.4x attack/sec. */
export const ARROW_RAIN_TICK_MUL = 0.46;
export const ARROW_RAIN_DUR0 = 2.8;
export const ARROW_RAIN_DUR_PER_LV = 0.45;
export const ARROW_RAIN_RAD0 = 86;
export const ARROW_RAIN_RAD_PER_LV = 12;
export const ARROW_RAIN_CD_BASE = 0.85;
export const ARROW_RAIN_MIN_S = 320;

/** Damage-layer diminishing returns (2026-12-31): stacking one
 *  skill's damage card used to multiply exponentially (x1.65^5 =
 *  12.2x for skill2), so a single maxed skill late-game out-damaged
 *  everything else combined (arrow rain 81% of a clear) and the
 *  dragon never left the entrance. Each successive layer now adds
 *  less: first layer unchanged (early build feel preserved), max
 *  stack roughly half the old multiplier, so spreading picks
 *  across skills — which also feeds 技能集結 — beats single-skill
 *  stacking and no one skill should pass ~35% of late damage.
 *  Values are per-layer +% in order; layerMul is the cumulative
 *  multiplier the engine and cards share. */
export const DMG_LAYERS = {
  skill2: [65, 55, 45, 35, 25],
  rain: [55, 47, 39, 31, 23],
  ult: [70, 60, 50, 40, 30],
  extra: [50, 42, 34, 26, 18],
  skill3: [40, 32, 24, 16],
} as const;
export type DmgLayerKind = keyof typeof DMG_LAYERS;
/** Cumulative damage multiplier at `lv` layers (lv 0 = 1). */
export function layerMul(kind: DmgLayerKind, lv: number): number {
  const layers = DMG_LAYERS[kind];
  let mul = 1;
  for (let i = 0; i < Math.min(lv, layers.length); i += 1) {
    mul *= 1 + (layers[i] ?? 0) / 100;
  }
  return mul;
}
/** +% the NEXT layer adds at current `lv` (0 when capped). */
export function layerNextPct(kind: DmgLayerKind, lv: number): number {
  return DMG_LAYERS[kind][lv] ?? 0;
}
/** "65/55/45/35/25" style list for card text. */
export function layerList(kind: DmgLayerKind): string {
  return DMG_LAYERS[kind].join("/");
}

export const CLASSES: Record<ClassId, ClassInfo> = {
  archer: {
    id: "archer",
    name: "弓箭手",
    projectile: "箭",
    desc: "中規中矩，箭速快。貫穿與多重箭成型後清整條龍身，獵魔箭追蹤點殺惡魔與厚血段，打死就刷新追擊下一隻（最多追擊 3 輪）。",
    attack: 10,
    fireRate: 3.7,
    projectileSpeed: 560,
    projectileRadius: 7,
    color: "#34d399",
    skill2: {
      name: "箭雨",
      desc: "手動釋放：在已深入場內的怪物密集區降下箭雨，持續數秒範圍傷害（同時只能存在一片，重新施放取代舊的；不守入口，龍會推進場內）",
      cooldown: 10,
    },
    skill3: {
      name: "獵手標記",
      desc: "手動釋放：標記最前方 6 段 6 秒，受傷 +50%，被標記者死亡時爆炸波及鄰段",
      cooldown: 12,
    },
    extraSkill: {
      name: "獵魔箭",
      desc: "自動施放：6 發強力箭依序在腳下法陣出現（每發約 1.6 倍攻擊），集體飛入漩渦異空間，再在鎖定目標旁邊再次出現、全數同時攻擊那隻（逐發跳字）；優先鎖定惡魔段（對惡魔傷害 +50%），沒有惡魔則鎖定血量最高的龍段，無視前排阻擋；這一輪打死鎖定目標就刷新追擊——再施放一輪同樣 6 發鎖下一個目標（同樣惡魔優先／最高血），最多追擊 3 輪，某一輪沒打死目標或追擊達上限就進入冷卻（目標被其他傷害打死時，還沒命中的箭換鎖下一個）；每發額外附加目標最大 HP 3%（6 發合計 18%，外加箭的基礎傷害全數；每發附加不超過 3 倍攻擊）、左右相鄰段各扣自身最大 HP 1.5%／發（各合計 9%，每發不超過 1.5 倍攻擊；只有附加傷害擴散，箭本體單體，附加與本體分開跳字）；強化加傷害／發數，追擊輪同樣適用",
      cooldown: 16,
    },
    ult: {
      name: "暴風箭",
      desc: `手動釋放：腳下聚風成暴，向上全貫穿到畫面外——不論中間有幾條龍，整條直線上的龍段全部命中，每段約 ${ULT_COLUMN_MUL.archer} 倍攻擊巨額傷害`,
      cooldown: 20,
    },
  },
  gunner: {
    id: "gunner",
    name: "槍手",
    projectile: "子彈",
    desc: "基礎單一手槍，射速最快。手榴彈、格林機關槍加大招飛行機器人，技能最齊全。",
    attack: 9,
    fireRate: 4.8,
    projectileSpeed: 720,
    projectileRadius: 6,
    color: "#f59e0b",
    skill2: {
      name: "手榴彈",
      desc: "手動釋放：朝怪物最密集處扔一顆手榴彈，單發範圍高傷害（不是持續範圍）",
      cooldown: 8,
    },
    extraSkill: {
      name: "格林機關槍",
      desc: "自動架設格林機關槍，朝怪物最密集的直線持續連發 3.6 秒，彈幕寬度約打 3~5 隻（每發約 0.7 倍攻擊、貫穿 1 段，子彈逐發飛出逐發跳字）；強化加傷害／持續／寬度",
      cooldown: 12,
    },
    skill3: {
      name: "閃光彈",
      desc: "手動釋放：朝怪物最密集處丟閃光彈，範圍內龍段暈眩停住 2.5 秒並受傷",
      cooldown: 14,
    },
    ult: {
      name: "飛行機器人",
      desc: "手動釋放：召喚兩台飛行機器人，持續一段時間掃射；每台每次攻擊同時射三發——左、右各一發基礎砲彈（命中時小範圍濺射，濺射傷害與直擊相同），中間一發雷射激光，兩台一次共 6 發，攻擊頻率相同；激光傷害為基礎砲彈 3 倍、無限貫穿（鋼鐵段也擋不住），計入大招傷害",
      cooldown: 26,
    },
  },
  swordsman: {
    id: "swordsman",
    name: "修仙劍客",
    projectile: "飛劍",
    desc: "基礎飛劍。唯一有基礎進化的職業：飛劍強化一次就變寬幅劍氣，每發橫掃 3 段，強化越多次橫幅越寬、第三次進化大劍氣；多重一樣分裂成多道劍氣，後期彈跳（上限 3 次、傷害衰減）／加傷害都保留。",
    attack: 14,
    fireRate: 2.9,
    projectileSpeed: 560,
    projectileRadius: 8,
    evolves: true,
    color: "#38bdf8",
    skill2: {
      name: "萬劍訣",
      desc: "手動釋放：在怪物最密集的區域降下大量飛劍，持續範圍傷害（類似箭雨）",
      cooldown: 9,
    },
    skill3: {
      name: "御劍劍陣",
      desc: `手動釋放：母劍陣快速飛向怪物最密集處，碰到第一個敵人立刻擴散成 ${SWORD_ARRAY_SPLIT_COUNT} 個子劍陣，隨後在場上快速斜向移動、碰牆不規則反彈，各自反彈滿 ${SWORD_ARRAY_BOUNCE_MAX} 次後才消散；每把劍碰到龍段各自斬擊扣血跳字（每把約 ${SWORD_ARRAY_DMG_MUL} 倍攻擊），同一段被多把劍／多個子劍陣碰到就多次扣血，不圍繞主角。強化增加每個子劍陣的劍數（3→5 把）、範圍、移動與旋轉速度（擴散 ${SWORD_ARRAY_SPLIT_COUNT} 陣、各自反彈 ${SWORD_ARRAY_BOUNCE_MAX} 次不變）`,
      cooldown: 13,
    },
    ult: {
      name: "天劍",
      desc: `手動釋放：腳下聚劍意，天劍向上全貫穿到畫面外——不論中間有幾條龍，整條直線上的龍段全部命中，每段約 ${ULT_COLUMN_MUL.swordsman} 倍攻擊高傷害（類似暴風箭）`,
      cooldown: 20,
    },
  },
  mage: {
    id: "mage",
    name: "女法師",
    projectile: "魔法彈",
    desc: "普攻魔法彈，射速中等、彈體較大。隕石術範圍單發高傷害＋閃電鏈連鎖清群，冰霜新星減速阻擋，大招星辰殞落約 1/3 螢幕多段轟炸；技能齊全，後段靠技能疊層集結打穿。",
    attack: 11,
    fireRate: 3.6,
    projectileSpeed: 540,
    projectileRadius: 8,
    color: "#a78bfa",
    skill2: {
      name: "隕石術",
      desc: "手動釋放：在怪物最密集處出現法陣預警，隨後一顆大隕石墜落爆炸，範圍內每段單發高傷害（約 6 倍攻擊）；強化可加單發傷害與爆炸半徑、縮短冷卻",
      cooldown: 9,
    },
    extraSkill: {
      name: "閃電鏈",
      desc: "自動釋放閃電鏈，連鎖跳向附近 6 段，傷害逐跳衰減",
      cooldown: 7,
    },
    skill3: {
      name: "冰霜新星",
      desc: "手動釋放：在怪物最密集處爆發冰霜新星，範圍傷害並使龍段減速 50% 持續 3 秒",
      cooldown: 12,
    },
    ult: {
      name: "星辰殞落",
      desc: "手動釋放：在怪物最密集處出現法陣預警，隨後星辰轟炸約 1/3 螢幕範圍，8 段多段傷害（每段約 2.1 倍攻擊、合計約 16.8 倍，每段各自跳字）；強化加段數與範圍，冷卻天賦可縮短",
      cooldown: 36,
    },
  },
};

// ------------------------------------------------------------ base talent
// 基礎天賦 (out of battle): stars buy attack levels only, per the request.
export const BASE_ATTACK_MAX = 40;
/** Attack multiplier from base talent level. */
export function baseAttackMultiplier(lv: number): number {
  return 1 + lv * 0.14;
}
/** Star cost to go from lv to lv+1. */
export function baseAttackCost(lv: number): number {
  return 10 + lv * 6;
}

// --------------------------------------------------------------- chapters
export interface ChapterInfo {
  chapter: number;
  /** Total dragon segments in the long chain (~3.5 minute run). */
  segments: number;
  /** HP of the first segment; HP ramps up along the chain. */
  baseHp: number;
  speed: number;
  firstClearStars: number;
  replayStars: number;
  /** Pet currency （肉球幣） is earned separately from talent stars. */
  firstClearPetCoins: number;
  replayPetCoins: number;
}

export function chapterInfo(chapter: number): ChapterInfo {
  const ch = Math.max(1, chapter);
  return {
    chapter: ch,
    // Compact pacing (2026-12-31, "雷電感" trial): fewer segments so a
    // run lands ~3.5min, but per-segment HP is NOT weakened (see
    // segmentHp: exponent 40 -> 44) and dragon speed/feed rises with
    // battle level, so faster levelling does not pin the head at the
    // spawn point. Old pacing for rollback: segments
    // Math.min(330, 238 + ch * 10), speed Math.min(29, 23.5 + ch * 0.8)
    // with +0.9/battle level, killsForLevel 6 + 3lv, 50s phases,
    // HP exponent 40, head start s=780, orbs every 18/26.
    segments: Math.min(288, 207 + ch * 9),
    // Linear HP growth matching the linear base-talent multiplier, so
    // higher chapters stay clearable with the stars they award.
    baseHp: Math.round(124 * (1 + 0.1 * (ch - 1))), // compact pacing: 119 -> 124, monsters thicker, not weaker
    // Higher chapter = faster dragons; in-run the speed also ramps
    // +1.65 per battle level past Lv.2 (stepEngine), back-loaded so a
    // weak opening is not crushed but late feed keeps up with the
    // faster levelling / shorter cooldowns instead of the head being
    // eaten back to the spawn point.
    speed: Math.min(40, 28.5 + ch * 1.1),
    firstClearStars: 26 + ch * 6,
    replayStars: 8 + ch,
    firstClearPetCoins: 26 + ch * 6,
    replayPetCoins: 8 + ch,
  };
}

/** HP of segment `index` (0 = head): exponential along the chain,
 *  baseHp * 44^t (compact pacing: exponent raised from 40, segment
 *  count cut instead). Late HP still jumps in multiples on the same
 *  scale as stacked-skill damage growth: basic attack alone stalls
 *  late, a stacked build bursts through. Overall factor is the
 *  pet-era x4/3 times ENEMY_HP_MUL (x1.5 in total), times petHpMul
 *  for the equipped pet's level (Lv.18 -> a further x3.6). */
export function segmentHp(chapter: number, index: number, total: number, petLv = 0): number {
  const info = chapterInfo(chapter);
  const t = total <= 1 ? 0 : index / (total - 1);
  return Math.round(info.baseHp * Math.pow(44, t) * (4 / 3) * ENEMY_HP_MUL * petHpMul(petLv));
}

// ---------------------------------------------------------- battle talents
export interface BattleBuild {
  /** Projectiles per volley: 1, then multi-shot tiers 2 / 3 / 4. */
  projectiles: number;
  bounce: number;
  pierce: number;
  attackMul: number;
  /** 攻擊強化 stacks taken (cap ATTACK_CARD_MAX). */
  attackLv: number;
  fireRateMul: number;
  critChance: number;
  hasSkill2: boolean;
  skill2DmgLv: number;
  skill2AreaLv: number;
  skill2CdLv: number;
  hasUlt: boolean;
  ultDmgLv: number;
  ultWidthLv: number;
  ultCdLv: number;
  /** Swordsman flying-sword enhancement count; 3 = evolved to sword-qi. */
  swordLv: number;
  /** Auto-cast extra skill （獵魔箭 / 格林機關槍 / 閃電鏈） + enhancements.
   *  extraUpLv: archer = shots/CD, gunner = duration/width/CD,
   *  mage = cooldown. */
  hasExtra: boolean;
  extraDmgLv: number;
  extraUpLv: number;
  hasSkill3: boolean;
  skill3Lv: number;
  /** Qualitative synergy talents (max 1 each). */
  critBoom: boolean;
  chainLightning: boolean;
  magnet: boolean;
  dodgeShield: boolean;
  skillRefund: boolean;
  /** New cross-class synergies (max 1 each). */
  comboSurge: boolean;
  lastStand: boolean;
  orbFrenzy: boolean;
  /** Per-class qualitative talent (one per class, see availableTalents). */
  classTalent: boolean;
}

export function freshBuild(): BattleBuild {
  return {
    projectiles: 1,
    bounce: 0,
    pierce: 0,
    attackMul: 1,
    attackLv: 0,
    fireRateMul: 1,
    critChance: 0,
    hasSkill2: false,
    skill2DmgLv: 0,
    skill2AreaLv: 0,
    skill2CdLv: 0,
    hasUlt: false,
    ultDmgLv: 0,
    ultWidthLv: 0,
    ultCdLv: 0,
    swordLv: 0,
    hasExtra: false,
    extraDmgLv: 0,
    extraUpLv: 0,
    hasSkill3: false,
    skill3Lv: 0,
    critBoom: false,
    chainLightning: false,
    magnet: false,
    dodgeShield: false,
    skillRefund: false,
    comboSurge: false,
    lastStand: false,
    orbFrenzy: false,
    classTalent: false,
  };
}

/** Kills needed to go from battle level `lv` to lv+1. Compact
 *  pacing: first pick at 5 kills, Lv.10 by ~124 kills (was 162), so
 *  the build forms early and 3-choice picks land roughly every
 *  15-20s; total picks per run stay similar (~18) because the chain
 *  is shorter. Dragon speed/HP above are tuned against this curve. */
export function killsForLevel(lv: number): number {
  return Math.round(5 + lv * 2.2);
}

export type TalentId =
  | "multi"
  | "bounce"
  | "pierce"
  | "attack"
  | "firerate"
  | "crit"
  | "skill2"
  | "skill2dmg"
  | "skill2area"
  | "skill2cd"
  | "ult"
  | "ultdmg"
  | "ultwidth"
  | "ultcd"
  | "swordup"
  | "extra"
  | "extradmg"
  | "extraup"
  | "skill3"
  | "skill3up"
  | "critboom"
  | "chainlightning"
  | "magnet"
  | "dodgeshield"
  | "skillrefund"
  | "combosurge"
  | "laststand"
  | "orbfrenzy"
  | "classtalent";

/** Card rarity, shown by colour only (no tier text on the card):
 *  gold （暗金） = rarest — ult acquisition, class transformation,
 *  multi-shot, bounce, skill-damage stacking; blue （藍） = skill
 *  acquisition/upgrades and synergies; green （綠） = plain stats. */
export type TalentRarity = "gold" | "blue" | "green";

export interface TalentCard {
  id: TalentId;
  title: string;
  desc: string;
  tag: string;
  rarity: TalentRarity;
  /** Draw weight override (defaults by rarity, see RARITY_WEIGHT).
   *  Bounce is gold but deliberately hard to draw even after it
   *  unlocks; ult/multi weigh a little more so a build still forms. */
  weight?: number;
}

/** Per-card draw weight by rarity: gold rarest, green most common.
 *  Blue sits between but has the most distinct cards, so skill /
 *  synergy picks dominate a run while plain stats fill ~1 in 4. */
export const RARITY_WEIGHT: Record<TalentRarity, number> = {
  gold: 0.65,
  blue: 1.3,
  green: 1.6,
};

// ------------------------------------------------------- late-game bounce
// Bounce used to be an early common talent at full damage with homing:
// one pick doubled basic damage, and multi 4 + bounce 3 + pierce 3
// stacked multiplicatively to 24.85x a single hit per volley, pinning
// the dragon at spawn. It is now a late-game treat instead: it only
// enters the pool in the back half of a run (phase 5+, skill-set
// level 6+, or 150 kills), draws rarely, caps at 3 bounces, and each
// bounce hit decays. Bounce and pierce also share one extra-hit
// budget per projectile, so multi + bounce + pierce can never
// multiply without limit: the strongest volley is multi 4 (damage
// sum 3.55) x (1 + 0.7 + 0.5 + 0.35) = 9.05x a single hit, spread
// over up to 16 segments — a screen full of numbers that clears
// small segments late, while thick segments still need stacked
// skills. Steel segments still stop the projectile outright.
export const BOUNCE_MAX = 3;
export const BOUNCE_DECAY = [0.7, 0.5, 0.35];
/** Shared bounce+pierce extra-hit budget per projectile. */
export const EXTRA_HIT_CAP = 3;
export const BOUNCE_UNLOCK_PHASE = 5;
export const BOUNCE_UNLOCK_SKILL_LV = 6;
export const BOUNCE_UNLOCK_KILLS = 140;

export interface TalentContext {
  /** 1-indexed phase number (a new phase every ~30s). */
  phase?: number;
  /** Total stacked skill levels （技能集結）. */
  skillLv?: number;
  kills?: number;
  /** Current battle level; from ULT_PITY_LEVEL the ult card is
   *  guaranteed into the draw until taken, so gold-rarity never
   *  locks a run out of its ult. */
  battleLv?: number;
}

export const ULT_PITY_LEVEL = 8;
/** From this battle level the auto-cast extra skill （獵魔箭 /
 *  格林機關槍 / 閃電鏈） acquisition card is guaranteed a slot until
 *  taken. A ch.10 run once never saw the 獵魔箭 card in ~20 picks:
 *  at blue weight 1.3 in a 16-card pool it is offered only ~19% of
 *  draws, so a whole run without it happens a few percent of the
 *  time and reads as "the skill is gone". Acquisition cards also
 *  weigh more than upgrades/synergies now (see availableTalents). */
export const EXTRA_PITY_LEVEL = 6;

export function bounceUnlocked(ctx: TalentContext): boolean {
  return (ctx.phase ?? 1) >= BOUNCE_UNLOCK_PHASE
    || (ctx.skillLv ?? 0) >= BOUNCE_UNLOCK_SKILL_LV
    || (ctx.kills ?? 0) >= BOUNCE_UNLOCK_KILLS;
}

const MAXES: Partial<Record<TalentId, number>> = {
  attack: ATTACK_CARD_MAX,
  bounce: BOUNCE_MAX,
  pierce: 3,
  firerate: 5,
  crit: 4,
  skill2dmg: 5,
  skill2area: 5,
  skill2cd: 5,
  ultdmg: 5,
  ultwidth: 5,
  ultcd: 5,
  swordup: 3,
  extradmg: 5,
  extraup: 5,
  skill3up: 4,
  critboom: 1,
  chainlightning: 1,
  magnet: 1,
  dodgeshield: 1,
  skillrefund: 1,
  combosurge: 1,
  laststand: 1,
  orbfrenzy: 1,
  classtalent: 1,
};

function ownedCount(build: BattleBuild, id: TalentId): number {
  switch (id) {
    case "multi": return build.projectiles - 1;
    case "bounce": return build.bounce;
    case "pierce": return build.pierce;
    case "firerate": return build.fireRateMul > 1 ? Math.round(Math.log(build.fireRateMul) / Math.log(1.18)) : 0;
    case "crit": return Math.round(build.critChance / 0.12);
    case "skill2": return build.hasSkill2 ? 1 : 0;
    case "skill2dmg": return build.skill2DmgLv;
    case "skill2area": return build.skill2AreaLv;
    case "skill2cd": return build.skill2CdLv;
    case "ult": return build.hasUlt ? 1 : 0;
    case "ultdmg": return build.ultDmgLv;
    case "ultwidth": return build.ultWidthLv;
    case "ultcd": return build.ultCdLv;
    case "swordup": return build.swordLv;
    case "extra": return build.hasExtra ? 1 : 0;
    case "extradmg": return build.extraDmgLv;
    case "extraup": return build.extraUpLv;
    case "skill3": return build.hasSkill3 ? 1 : 0;
    case "skill3up": return build.skill3Lv;
    case "critboom": return build.critBoom ? 1 : 0;
    case "chainlightning": return build.chainLightning ? 1 : 0;
    case "magnet": return build.magnet ? 1 : 0;
    case "dodgeshield": return build.dodgeShield ? 1 : 0;
    case "skillrefund": return build.skillRefund ? 1 : 0;
    case "combosurge": return build.comboSurge ? 1 : 0;
    case "laststand": return build.lastStand ? 1 : 0;
    case "orbfrenzy": return build.orbFrenzy ? 1 : 0;
    case "classtalent": return build.classTalent ? 1 : 0;
    case "attack": return build.attackLv;
  }
}

/** Every talent the player may be offered right now. Skill enhancement
 *  talents appear ONLY after the skill itself has been acquired. */
export function availableTalents(
  build: BattleBuild, cls: ClassInfo, ctx: TalentContext = {},
): TalentCard[] {
  const cards: TalentCard[] = [];
  /** Seconds with at most two decimals, trimmed (50 -> "50",
   *  25.6 -> "25.6", 3.25 -> "3.25" for arrow-rain duration). */
  const sec = (v: number) => (Math.round(v * 100) / 100).toString();
  const push = (
    id: TalentId, title: string, desc: string, tag: string,
    rarity: TalentRarity = "green", weight?: number,
  ) => {
    const max = MAXES[id];
    if (max !== undefined && ownedCount(build, id) >= max) return;
    cards.push({ id, title, desc, tag, rarity, weight });
  };

  if (build.projectiles < 4) {
    push(
      "multi",
      `多重${cls.projectile}・${build.projectiles + 1}發`,
      `每次射擊改為同時射出 ${build.projectiles + 1} 發${cls.projectile}（多重有遞減：每發傷害依序 100%／92%／85%／78%）`,
      "分裂／多重",
      "gold",
      1.0,
    );
  }
  // Bounce is late-game only (see BOUNCE_* above): absent from the
  // early pool, rare once unlocked, capped at 3 with decaying damage.
  if (bounceUnlocked(ctx)) {
    push(
      "bounce",
      `彈跳・後期解鎖（${build.bounce}/${BOUNCE_MAX}）`,
      `${cls.projectile}命中後彈向附近另一段，最多彈 ${BOUNCE_MAX} 次（目前 ${build.bounce} → ${build.bounce + 1} 次），彈跳傷害依序衰減 70%／50%／35%；與貫穿共用每發最多額外命中 ${EXTRA_HIT_CAP} 段，鋼鐵段擋下。後段整頁跳數字清小段，厚血段仍靠技能集結`,
      "後期爽感",
      "gold",
      0.4,
    );
  }
  push("pierce", "貫穿", `${cls.projectile}可穿透 ${build.pierce + 1} 隻怪再消失（目前 ${build.pierce}；與彈跳共用每發最多額外命中 ${EXTRA_HIT_CAP} 段）`, "貫穿", "blue");
  push(
    "attack",
    `攻擊強化・${build.attackLv + 1}/${ATTACK_CARD_MAX} 層`,
    `本局攻擊 +${Math.round(ATTACK_CARD_PCT * 100)}%（目前 x${build.attackMul.toFixed(2)} → x${(build.attackMul * (1 + ATTACK_CARD_PCT)).toFixed(2)}，上限 ${ATTACK_CARD_MAX} 層；攻擊同時提高普攻與所有技能傷害，所以每層比單一技能疊層更全面、幅度較小）`,
    "攻擊",
  );
  if (cls.evolves) {
    const lv = build.swordLv;
    push(
      "swordup",
      lv >= 2 ? "飛劍強化・進化大劍氣" : `飛劍強化・劍氣 Lv.${lv + 1}`,
      lv === 0
        ? "飛劍變成寬幅劍氣：每發橫掃 3 段（主目標全傷、另外兩段 15% 傷害）；多重一樣分裂成多道劍氣"
        : lv === 1
          ? "劍氣橫幅更寬：每發橫掃 3 段（主目標全傷、另外兩段 22% 傷害）"
          : "進化大劍氣：橫幅最寬，每發橫掃 3 段（主目標全傷、另外兩段 30% 傷害；多重分裂／後期彈跳上限 3 次衰減／加傷害保留）",
      "基礎進化",
      // First pick transforms the basic attack and the third evolves
      // it (gold); the middle widening is a plain upgrade (blue).
      lv === 1 ? "blue" : "gold",
      lv === 0 ? 1.0 : undefined,
    );
  }
  push("firerate", "射速強化", "本局射速 +18%", "射速");
  push("crit", "暴擊", `暴擊率 +12%（暴擊 2 倍傷害，目前 ${Math.round(build.critChance * 100)}%）`, "暴擊");

  if (!build.hasSkill2) {
    push("skill2", `取得技能：${cls.skill2.name}`, `${cls.skill2.desc}（冷卻 ${cls.skill2.cooldown} 秒）`, "第二技能", "blue", 2.2);
  } else {
    // Damage layers diminish per layer (DMG_LAYERS): skill2
    // +65/55/45/35/25%, archer arrow rain +55/47/39/31/23%
    // (sustained zone, gentler). Mage cards spell out the meteor's
    // single-hit coefficient (6.0x base x layerMul, +22% additive
    // per area layer).
    const meteorMul = (dmgLv: number) =>
      6.0 * layerMul("skill2", dmgLv) * (1 + 0.22 * build.skill2AreaLv);
    const s2Kind: DmgLayerKind = cls.id === "archer" ? "rain" : "skill2";
    push(
      "skill2dmg",
      `${cls.skill2.name}・傷害疊層 ${build.skill2DmgLv + 1}/5`,
      cls.id === "mage"
        ? `隕石術單發傷害 +${layerNextPct("skill2", build.skill2DmgLv)}%（目前約 ${meteorMul(build.skill2DmgLv).toFixed(1)} 倍攻擊 → ${meteorMul(build.skill2DmgLv + 1).toFixed(1)} 倍；疊層遞減 +${layerList("skill2")}%，可疊至 5 層，計入技能集結）`
        : cls.id === "archer"
          ? `箭雨傷害 +${layerNextPct("rain", build.skill2DmgLv)}%（疊層遞減 +${layerList("rain")}%，可疊至 5 層，計入技能集結；箭雨是持續範圍傷害，疊層比單發技能溫和，避免點高後整場只剩箭雨、怪卡入口）`
          : `${cls.skill2.name}傷害 +${layerNextPct(s2Kind, build.skill2DmgLv)}%（疊層遞減 +${layerList(s2Kind)}%，可疊至 5 層，計入技能集結）`,
      "技能疊層",
      "gold",
    );
    push(
      "skill2area",
      `${cls.skill2.name}・範圍`,
      cls.id === "gunner"
        ? "手榴彈爆炸範圍 +25%"
        : cls.id === "mage"
          ? `隕石術爆炸半徑 +15（${88 + build.skill2AreaLv * 15} → ${103 + build.skill2AreaLv * 15}）、單發傷害 +22%（範圍層之間加算）`
          : cls.id === "archer"
            ? `箭雨半徑 +${ARROW_RAIN_RAD_PER_LV}（${ARROW_RAIN_RAD0 + build.skill2AreaLv * ARROW_RAIN_RAD_PER_LV} → ${ARROW_RAIN_RAD0 + (build.skill2AreaLv + 1) * ARROW_RAIN_RAD_PER_LV}）、持續 +${ARROW_RAIN_DUR_PER_LV} 秒（${sec(ARROW_RAIN_DUR0 + build.skill2AreaLv * ARROW_RAIN_DUR_PER_LV)} 秒 → ${sec(ARROW_RAIN_DUR0 + (build.skill2AreaLv + 1) * ARROW_RAIN_DUR_PER_LV)} 秒，同時只能存在一片）`
            : `${cls.skill2.name}範圍與持續時間增加`,
      "技能加強",
      "blue",
    );
    push(
      "skill2cd",
      `${cls.skill2.name}・冷卻`,
      cls.id === "mage"
        ? `隕石術冷卻 -18%（${sec(9 * Math.pow(0.82, build.skill2CdLv))} 秒 → ${sec(9 * Math.pow(0.82, build.skill2CdLv + 1))} 秒）`
        : cls.id === "archer"
          ? `箭雨冷卻 -15%（${sec(10 * Math.pow(ARROW_RAIN_CD_BASE, build.skill2CdLv))} 秒 → ${sec(10 * Math.pow(ARROW_RAIN_CD_BASE, build.skill2CdLv + 1))} 秒）`
          : `${cls.skill2.name}冷卻 -18%`,
      "技能加強",
      "blue",
    );
  }

  if (!build.hasUlt) {
    push("ult", `取得大招：${cls.ult.name}`, `${cls.ult.desc}（冷卻 ${cls.ult.cooldown} 秒）`, "大招", "gold", 1.0);
  } else {
    // Mage 星辰殞落 numbers mirror the engine: 2.1x attack per tick,
    // 8 ticks base (+1 per ult-width layer), damage layers diminish
    // +70/60/50/40/30% (DMG_LAYERS.ult), ~1/3-screen zone (+8%
    // range/width layer), CD 36s x0.8/CD layer.
    const starTicks = 8 + build.ultWidthLv;
    const starTickMul = (dmgLv: number) => 2.1 * layerMul("ult", dmgLv);
    push(
      "ultdmg",
      `${cls.ult.name}・傷害疊層 ${build.ultDmgLv + 1}/5`,
      cls.id === "mage"
        ? `星辰殞落每段傷害 +${layerNextPct("ult", build.ultDmgLv)}%（目前每段約 ${starTickMul(build.ultDmgLv).toFixed(1)} 倍攻擊、${starTicks} 段合計約 ${(starTickMul(build.ultDmgLv) * starTicks).toFixed(1)} 倍 → 每段約 ${starTickMul(build.ultDmgLv + 1).toFixed(1)} 倍、合計約 ${(starTickMul(build.ultDmgLv + 1) * starTicks).toFixed(1)} 倍；疊層遞減 +${layerList("ult")}%，可疊至 5 層，計入技能集結）`
        : cls.id === "gunner"
          ? `飛行機器人傷害 +${layerNextPct("ult", build.ultDmgLv)}%：左右基礎砲彈與中間的無限貫穿激光（3 倍砲彈）同步提高（疊層遞減 +${layerList("ult")}%，可疊至 5 層，計入技能集結）`
          : `${cls.ult.name}傷害 +${layerNextPct("ult", build.ultDmgLv)}%（疊層遞減 +${layerList("ult")}%，可疊至 5 層，計入技能集結）`,
      "技能疊層",
      "gold",
    );
    push(
      "ultwidth",
      cls.id === "gunner"
        ? `${cls.ult.name}・持續`
        : cls.id === "mage"
          ? `${cls.ult.name}・轟炸`
          : `${cls.ult.name}・寬度`,
      cls.id === "gunner"
        ? "飛行機器人持續時間 +35%"
        : cls.id === "mage"
          ? `星辰殞落轟炸多 1 段傷害（${starTicks} 段 → ${starTicks + 1} 段）、範圍 +8%（基礎約 1/3 螢幕）`
          : `${cls.ult.name}打擊寬度 +35%`,
      "大招加強",
      "blue",
    );
    push(
      "ultcd",
      `${cls.ult.name}・冷卻`,
      cls.id === "mage"
        ? `星辰殞落冷卻 -20%（${sec(36 * Math.pow(0.8, build.ultCdLv))} 秒 → ${sec(36 * Math.pow(0.8, build.ultCdLv + 1))} 秒）`
        : `${cls.ult.name}冷卻 -20%`,
      "大招加強",
      "blue",
    );
  }

  if (cls.extraSkill) {
    if (!build.hasExtra) {
      push(
        "extra",
        `取得技能：${cls.extraSkill.name}`,
        `${cls.extraSkill.desc}（冷卻 ${cls.extraSkill.cooldown} 秒，自動施放）`,
        "技能",
        "blue",
        2.6,
      );
    } else if (cls.id === "archer") {
      // 獵魔箭 numbers mirror the engine (shared DEMON_ARROW_*
      // constants): each homing arrow 1.6x attack, damage layers
      // diminish +50/42/34/26/18% (DMG_LAYERS.extra), +50% vs demons, plus true damage of 3% +
      // 0.6%/damage layer of the target's max HP per arrow, capped
      // at 3x attack per arrow (neighbours half the fraction of
      // their own max HP, capped at 1.5x attack); 6 arrows base
      // +1/up layer, cooldown 16s x0.92/up layer. Chase refresh: a
      // round that kills its lock recasts at the same shot count
      // (demon-first / highest-HP), at most DEMON_ARROW_CHASE_MAX
      // chase rounds — a round that fails to kill, or the chase
      // cap, starts the cooldown.
      const arrowMul = (dmgLv: number) => DEMON_ARROW_DMG_MUL * layerMul("extra", dmgLv);
      const pct = (dmgLv: number) => (DEMON_ARROW_PCT + dmgLv * DEMON_ARROW_PCT_PER_LV) * 100;
      const shots = (upLv: number) => DEMON_ARROW_SHOTS + upLv;
      const cd = (upLv: number) => 16 * Math.pow(0.92, upLv);
      push(
        "extradmg",
        "獵魔箭・傷害",
        `每發箭傷害 +${layerNextPct("extra", build.extraDmgLv)}%（疊層遞減 +${layerList("extra")}%，目前每發約 ${arrowMul(build.extraDmgLv).toFixed(2)} 倍攻擊 → ${arrowMul(build.extraDmgLv + 1).toFixed(2)} 倍，打惡魔再 +50%，全數同時命中目標）、附加最大 HP 傷害每發 ${pct(build.extraDmgLv).toFixed(1)}% → ${pct(build.extraDmgLv + 1).toFixed(1)}%（${shots(build.extraUpLv)} 發合計 ${(pct(build.extraDmgLv) * shots(build.extraUpLv)).toFixed(0)}% → ${(pct(build.extraDmgLv + 1) * shots(build.extraUpLv)).toFixed(0)}%，每發附加不超過 ${DEMON_ARROW_BONUS_CAP_MUL} 倍攻擊；左右鄰段各每發 ${(pct(build.extraDmgLv) / 2).toFixed(2)}% → ${(pct(build.extraDmgLv + 1) / 2).toFixed(2)}%，各合計 ${(pct(build.extraDmgLv) / 2 * shots(build.extraUpLv)).toFixed(0)}% → ${(pct(build.extraDmgLv + 1) / 2 * shots(build.extraUpLv)).toFixed(0)}%，每發不超過 ${DEMON_ARROW_BONUS_CAP_MUL / 2} 倍攻擊），可重複疊至 5 層，計入技能集結，打死目標刷新追擊的每一輪同樣適用（最多追擊 ${DEMON_ARROW_CHASE_MAX} 輪）`,
        "技能加強",
        "blue",
      );
      push(
        "extraup",
        "獵魔箭・連段",
        `齊射多 1 發（${shots(build.extraUpLv)} 發 → ${shots(build.extraUpLv + 1)} 發，附加最大 HP 合計同步增加：目標 ${(pct(build.extraDmgLv) * shots(build.extraUpLv)).toFixed(0)}% → ${(pct(build.extraDmgLv) * shots(build.extraUpLv + 1)).toFixed(0)}%、左右鄰段各 ${(pct(build.extraDmgLv) / 2 * shots(build.extraUpLv)).toFixed(0)}% → ${(pct(build.extraDmgLv) / 2 * shots(build.extraUpLv + 1)).toFixed(0)}%，每發附加仍不超過 ${DEMON_ARROW_BONUS_CAP_MUL} 倍攻擊；打死目標刷新追擊的每一輪同樣 ${shots(build.extraUpLv + 1)} 發，最多追擊 ${DEMON_ARROW_CHASE_MAX} 輪）、冷卻 -8%（${sec(cd(build.extraUpLv))} 秒 → ${sec(cd(build.extraUpLv + 1))} 秒，沒打死目標或追擊達上限的那輪結束後才開始冷卻）`,
        "技能加強",
        "blue",
      );
    } else if (cls.id === "gunner") {
      // 格林機關槍 numbers mirror the engine: each bullet 0.7x
      // attack, damage layers diminish +50/42/34/26/18%, pierce 1; duration 3.6s +0.6s/up
      // layer, barrage width 116px +22px/up layer (about 3-5
      // segments across), cooldown 12s x0.92/up layer.
      const bulletMul = (dmgLv: number) => 0.7 * layerMul("extra", dmgLv);
      const dur = (upLv: number) => 3.6 + upLv * 0.6;
      const width = (upLv: number) => 116 + upLv * 22;
      const cd = (upLv: number) => 12 * Math.pow(0.92, upLv);
      push(
        "extradmg",
        "格林機關槍・傷害",
        `每發子彈傷害 +${layerNextPct("extra", build.extraDmgLv)}%（疊層遞減 +${layerList("extra")}%，目前每發約 ${bulletMul(build.extraDmgLv).toFixed(2)} 倍攻擊 → ${bulletMul(build.extraDmgLv + 1).toFixed(2)} 倍，可重複疊至 5 層，計入技能集結）`,
        "技能加強",
        "blue",
      );
      push(
        "extraup",
        "格林機關槍・持續與寬度",
        `持續連發 +0.6 秒（${sec(dur(build.extraUpLv))} 秒 → ${sec(dur(build.extraUpLv + 1))} 秒）、彈幕寬度 +22（${width(build.extraUpLv)} → ${width(build.extraUpLv + 1)}，約打 3~5 隻再變寬）、冷卻 -8%（${sec(cd(build.extraUpLv))} 秒 → ${sec(cd(build.extraUpLv + 1))} 秒）`,
        "技能加強",
        "blue",
      );
    } else {
      push("extradmg", `${cls.extraSkill.name}・傷害`, `${cls.extraSkill.name}傷害 +${layerNextPct("extra", build.extraDmgLv)}%（疊層遞減 +${layerList("extra")}%，可疊至 5 層）`, "技能加強", "blue");
      push("extraup", `${cls.extraSkill.name}・冷卻`, `${cls.extraSkill.name}冷卻 -20%`, "技能加強", "blue");
    }
  }
  if (!build.hasSkill3) {
    push("skill3", `取得新技能：${cls.skill3.name}`, cls.skill3.desc, "新技能", "blue", 2.2);
  } else {
    push(
      "skill3up",
      `${cls.skill3.name}・強化`,
      cls.id === "swordsman"
        ? `御劍劍陣強化：每個子劍陣飛劍變多（3→5 把）、劍陣範圍更大、移動與旋轉更快、每把斬擊 +${layerNextPct("skill3", build.skill3Lv)}%（目前每把約 ${(SWORD_ARRAY_DMG_MUL * layerMul("skill3", build.skill3Lv)).toFixed(2)} 倍攻擊 → ${(SWORD_ARRAY_DMG_MUL * layerMul("skill3", build.skill3Lv + 1)).toFixed(2)} 倍，疊層遞減 +${layerList("skill3")}%，上限 4 層），冷卻 -15%（母陣碰第一個敵人擴散 ${SWORD_ARRAY_SPLIT_COUNT} 陣、子陣各自反彈滿 ${SWORD_ARRAY_BOUNCE_MAX} 次後消散不變，目前 Lv.${build.skill3Lv}）`
        : `${cls.skill3.name}效果 +${layerNextPct("skill3", build.skill3Lv)}%（疊層遞減 +${layerList("skill3")}%，上限 4 層）、冷卻 -15%（目前 Lv.${build.skill3Lv}）`,
      "技能加強",
      "blue",
    );
  }
  // Qualitative synergies: change how you play, not just bigger numbers.
  if (build.critChance > 0) push("critboom", "連攜・暴擊爆炸", "暴擊命中時爆炸，波及左右鄰段 40% 攻擊傷害", "連攜", "blue");
  push("chainlightning", "連攜・擊殺閃電", "擊殺時 30% 機率連鎖閃電跳向附近 3 段，各 60% 攻擊傷害", "連攜", "blue");
  push("magnet", "連攜・磁吸接球", "+球大幅磁吸向你；接住綠球後 4 秒射速 +40%", "連攜", "blue");
  push("dodgeshield", "連攜・閃避護盾", "躲開紅球或火球落地時得 1 層護盾（擋下一次火球／紅球懲罰）並短暫攻擊 +20%", "連攜", "blue");
  if (build.hasSkill2 || build.hasUlt || build.hasSkill3) {
    push("skillrefund", "連攜・技能返還", "技能命中龍段時返還其他技能冷卻（每段 0.12 秒，上限 1.5 秒／次）", "連攜", "blue");
  }
  // New cross-class synergies: reward streaks, danger and orb play.
  push("combosurge", "連攜・連殺狂潮", "連殺達 15 以上時攻擊 +15%、射速 +25%，連殺不斷就不熄火", "連攜", "blue");
  push("laststand", "連攜・背水一戰", "龍頭逼近防線（路徑後 30%）時全傷害 +35%，越危險打越痛", "連攜", "blue");
  push("orbfrenzy", "連攜・接球狂熱", "接住綠球時所有技能冷卻 -1.2 秒，接球變成技能加速器", "連攜", "blue");
  // One qualitative talent per class: changes the basic attack's shape.
  const classCard: Record<ClassId, [string, string]> = {
    archer: ["質變・獵風連珠", "每第 6 輪射擊額外射出 2 支側翼箭（80% 傷害），箭幕週期性爆發"],
    gunner: ["質變・彈藥鏈", "每第 5 輪射擊額外打出 2 發連射子彈（70% 傷害），火力週期性爆發"],
    swordsman: ["質變・劍心通明", "劍氣每發橫掃由 3 段變 5 段（主目標＋最近 4 段），多重每道劍氣都生效"],
    mage: ["質變・元素共鳴", "魔法彈命中後分裂出一道共鳴彈，跳向附近另一段造成 40% 傷害"],
  };
  const [ctTitle, ctDesc] = classCard[cls.id];
  push("classtalent", ctTitle, ctDesc, "職業質變", "gold", 0.65);
  // Safety net: 攻擊強化 used to be the infinite filler that kept
  // the pool non-empty; now that it caps at ATTACK_CARD_MAX, a
  // hypothetical all-capped build would draw zero cards and stall
  // the level-up overlay. Talent capacity (~80) far exceeds picks
  // per run (~20), so this only fires in a degenerate build.
  if (cards.length === 0) {
    cards.push({
      id: "attack",
      title: "攻擊強化・額外",
      desc: `本局攻擊 +${Math.round(ATTACK_CARD_PCT * 100)}%（天賦已全滿時的填充卡）`,
      tag: "攻擊",
      rarity: "green",
    });
  }
  return cards;
}

/** Draw 3 distinct cards, weighted by rarity (gold rarest). From
 *  battle level EXTRA_PITY_LEVEL the extra-skill acquisition card
 *  and from ULT_PITY_LEVEL the ult card are each guaranteed a slot
 *  until taken, so a run never misses its core skills to pool
 *  dilution (both can be guaranteed in the same draw). */
export function drawTalents(
  build: BattleBuild,
  cls: ClassInfo,
  ctx: TalentContext = {},
  rng: () => number = Math.random,
): TalentCard[] {
  const pool = availableTalents(build, cls, ctx);
  const picked: TalentCard[] = [];
  while (picked.length < 3 && pool.length > 0) {
    const weights = pool.map((c) => c.weight ?? RARITY_WEIGHT[c.rarity]);
    const total = weights.reduce((a, b) => a + b, 0);
    let roll = rng() * total;
    let idx = 0;
    for (let i = 0; i < pool.length; i += 1) {
      roll -= weights[i] ?? 1;
      if (roll <= 0) {
        idx = i;
        break;
      }
      idx = i;
    }
    const [card] = pool.splice(idx, 1);
    if (card) picked.push(card);
  }
  const pityIds: TalentId[] = [];
  if ((ctx.battleLv ?? 0) >= EXTRA_PITY_LEVEL) pityIds.push("extra");
  if ((ctx.battleLv ?? 0) >= ULT_PITY_LEVEL) pityIds.push("ult");
  for (const pid of pityIds) {
    if (picked.some((c) => c.id === pid)) continue;
    const card = pool.find((c) => c.id === pid);
    if (!card) continue;
    // Replace the last slot that is not itself a pity card.
    for (let j = picked.length - 1; j >= 0; j -= 1) {
      if (!pityIds.includes(picked[j]?.id as TalentId)) {
        picked[j] = card;
        break;
      }
    }
  }
  return picked;
}

export function applyTalent(build: BattleBuild, id: TalentId): BattleBuild {
  const b = { ...build };
  switch (id) {
    case "multi": b.projectiles = Math.min(4, b.projectiles + 1); break;
    case "bounce": b.bounce = Math.min(BOUNCE_MAX, b.bounce + 1); break;
    case "pierce": b.pierce = Math.min(3, b.pierce + 1); break;
    case "attack":
      b.attackMul *= 1 + ATTACK_CARD_PCT;
      b.attackLv += 1;
      break;
    case "firerate": b.fireRateMul *= 1.18; break;
    case "crit": b.critChance = Math.min(0.6, b.critChance + 0.12); break;
    case "skill2": b.hasSkill2 = true; break;
    case "skill2dmg": b.skill2DmgLv = Math.min(5, b.skill2DmgLv + 1); break;
    case "skill2area": b.skill2AreaLv = Math.min(5, b.skill2AreaLv + 1); break;
    case "skill2cd": b.skill2CdLv = Math.min(5, b.skill2CdLv + 1); break;
    case "ult": b.hasUlt = true; break;
    case "ultdmg": b.ultDmgLv = Math.min(5, b.ultDmgLv + 1); break;
    case "ultwidth": b.ultWidthLv = Math.min(5, b.ultWidthLv + 1); break;
    case "ultcd": b.ultCdLv = Math.min(5, b.ultCdLv + 1); break;
    case "swordup": b.swordLv = Math.min(3, b.swordLv + 1); break;
    case "extra": b.hasExtra = true; break;
    case "extradmg": b.extraDmgLv = Math.min(5, b.extraDmgLv + 1); break;
    case "extraup": b.extraUpLv = Math.min(5, b.extraUpLv + 1); break;
    case "skill3": b.hasSkill3 = true; break;
    case "skill3up": b.skill3Lv = Math.min(4, b.skill3Lv + 1); break;
    case "critboom": b.critBoom = true; break;
    case "chainlightning": b.chainLightning = true; break;
    case "magnet": b.magnet = true; break;
    case "dodgeshield": b.dodgeShield = true; break;
    case "skillrefund": b.skillRefund = true; break;
    case "combosurge": b.comboSurge = true; break;
    case "laststand": b.lastStand = true; break;
    case "orbfrenzy": b.orbFrenzy = true; break;
    case "classtalent": b.classTalent = true; break;
  }
  return b;
}

// ------------------------------------------------------------------ pets
// 寵物系統 (out of battle): equip ONE pet; in battle it stands at a
// fixed bottom-right station (never follows the hero, fades aside when
// the hero comes close) and auto-attacks / buffs. Three roles:
// attack （小火龍範圍噴火 / 雷鳥閃電連鎖）, buff （天竺鼠LULU免費光環、
// 不攻擊，戰鬥底部左右跑／吃瓜子 / 花精靈攻擊+射速光環 /
// 石像鬼龍減速+磁吸+護盾）, balanced （小機器人射擊+冷卻縮短 /
// 貓頭鷹暴擊+星星加成 / 岩石巨人投石減速+護盾坦克）. Art: pets.png
// (first six) + rock-giant.png + guinea-pig.png, cut from the user's sheets.
export type PetId =
  | "guineaPig" | "fireDragon" | "thunderBird" | "flowerFairy"
  | "gargoyle" | "robot" | "owl" | "rockGiant";
export type PetRole = "attack" | "buff" | "balanced";

export interface PetDef {
  id: PetId;
  name: string;
  role: PetRole;
  roleLabel: string;
  /** Text-label glyph (tab / HUD lines); the drawn art is pets.png. */
  emoji: string;
  color: string;
  desc: string;
  /** 肉球幣 (pet coins) to unlock (level 1); talent stars never pay for pets. */
  unlockCoins: number;
  /** Cleared chapters required before it can be unlocked. */
  unlockChapter: number;
}

export const PETS: Record<PetId, PetDef> = {
  guineaPig: {
    id: "guineaPig", name: "天竺鼠LULU", role: "buff", roleLabel: "Buff 型・免費",
    emoji: "🐹", color: "#f0b35e",
    desc: "免費寵物、開局就解鎖：不會攻擊，只開光環（攻擊／射速／結算天賦星星提升，升級肉球幣半價）；LULU 不會進化究極體／超究極體，升級就是光環持續變強；戰鬥中在畫面底部左右跑來跑去，偶爾停下吃瓜子",
    unlockCoins: 0, unlockChapter: 0,
  },
  fireDragon: {
    id: "fireDragon", name: "小火龍", role: "attack", roleLabel: "攻擊型",
    emoji: "🐲", color: "#f97316",
    desc: "固定右下角自動噴火，燒怪物密集處一整圈範圍傷害；Lv.18 究極體換上熔岩龍形態並新增究極技能「火焰激光」（每噴火 4 次釋放一次，激光柱維持 3 秒、每秒跳傷一次），Lv.30 超究極體激光更粗更痛",
    unlockCoins: 30, unlockChapter: 0,
  },
  thunderBird: {
    id: "thunderBird", name: "雷鳥", role: "attack", roleLabel: "攻擊型",
    emoji: "🦅", color: "#facc15",
    desc: "自動放閃電，從龍頭連鎖跳向附近多段，傷害逐跳衰減；Lv.18 究極體換上究極體形態、基礎連鎖強化（跳躍段數增加、冷卻縮短、傷害跳升，先不做進階攻擊技能），Lv.30 超究極體換上超究極體形態、連鎖再強化",
    unlockCoins: 100, unlockChapter: 2,
  },
  flowerFairy: {
    id: "flowerFairy", name: "花精靈", role: "buff", roleLabel: "Buff 型",
    emoji: "🧚", color: "#f9a8d4",
    desc: "不打怪，專心光環：全程攻擊與射速大幅提升；Lv.18 究極體換上究極體形態並新增進階輔助技能「繁花祝福」（定期讓光環效果翻倍數秒並補護盾），Lv.30 超究極體換上超究極體形態、祝福更久更強",
    unlockCoins: 30, unlockChapter: 0,
  },
  gargoyle: {
    id: "gargoyle", name: "石像鬼", role: "buff", roleLabel: "Buff 型",
    emoji: "🗿", color: "#94a3b8",
    desc: "威壓全場龍減速、綠球磁吸範圍大增，並定期給你護盾擋火球／紅球；Lv.18 究極體換上究極體形態並新增進階輔助技能「石化凝視」（定期全場龍減速 50% 數秒並補護盾），Lv.30 超究極體換上超究極體形態、凝視更久",
    unlockCoins: 100, unlockChapter: 2,
  },
  robot: {
    id: "robot", name: "小機器人", role: "balanced", roleLabel: "均衡型",
    emoji: "🤖", color: "#38bdf8",
    desc: "像槍手大招的飛行機器人但常駐：自動射擊追打最近龍段，並定期縮短所有技能冷卻；Lv.18 究極體換上究極體形態、基礎射擊強化並新增進階輔助技能「超頻校準」（每縮短冷卻 4 次後大幅縮短所有技能冷卻，先不做進階攻擊技能），Lv.30 超究極體換上超究極體形態、校準更強",
    unlockCoins: 30, unlockChapter: 0,
  },
  owl: {
    id: "owl", name: "貓頭鷹", role: "balanced", roleLabel: "均衡型",
    emoji: "🦉", color: "#a78bfa",
    desc: "定期俯衝啄擊龍頭，並提升暴擊率與過關天賦星星、寶箱／精英額外星星；Lv.18 究極體換上究極體形態、基礎俯衝強化並新增進階輔助技能「月夜增益」（每俯衝 4 次後數秒內攻擊與暴擊率大增，先不做進階攻擊技能），Lv.30 超究極體換上超究極體形態、增益更久更強",
    unlockCoins: 80, unlockChapter: 1,
  },
  rockGiant: {
    id: "rockGiant", name: "岩石巨人", role: "balanced", roleLabel: "均衡／坦克型",
    emoji: "🪨", color: "#c9a86a",
    desc: "坦克站樁：舉石投向怪物密集處，範圍傷害＋命中減速，並定期補護盾擋紅球／火球；Lv.18 究極體基礎投石強化並新增進階輔助技能「大地守護」（每投石 4 次後補滿護盾並讓全場龍減速，先不做進階攻擊技能；究極體圖待補，先以放大＋光效呈現），Lv.30 超究極體投石與守護再強化",
    unlockCoins: 120, unlockChapter: 3,
  },
};
export const PET_IDS: PetId[] = [
  "guineaPig", "fireDragon", "thunderBird", "flowerFairy", "gargoyle",
  "robot", "owl", "rockGiant",
];
export const PET_MAX_LV = 30;
/** 肉球幣 cost to raise a pet from lv to lv+1 (null at max).
 *  天竺鼠LULU is the free starter pet: upgrades cost half. The curve
 *  to Lv.10 is unchanged (12 + 9/lv, so old investment/refund maths
 *  still matches what was actually paid); past Lv.10 it extends at a
 *  gentler +6/lv toward 究極體 Lv.18 and 超究極體 Lv.30
 *  (Lv.1->18 totals 1473 coins, Lv.1->30 totals 3633). */
export function petUpgradeCost(lv: number, id?: PetId): number | null {
  if (lv < 1 || lv >= PET_MAX_LV) return null;
  const cost = lv < 10 ? 12 + lv * 9 : 93 + (lv - 9) * 6;
  return id === "guineaPig" ? Math.ceil(cost / 2) : cost;
}
/** 肉球幣 refunded when a pet's level investment is reset back to Lv.1:
 *  every upgrade step actually paid (Lv.1->2 ... ->lv), LULU at her
 *  half price. Unlock fees are NOT part of this — resetting keeps the
 *  pet unlocked at Lv.1. */
export function petLevelRefund(id: PetId, lv: number): number {
  let refund = 0;
  for (let step = 1; step < Math.min(PET_MAX_LV, lv); step += 1) {
    refund += petUpgradeCost(step, id) ?? 0;
  }
  return refund;
}
/** Evolution stage by level: appearance grows at Lv.4 / 7 / 10, then
 *  究極體 at Lv.18 and 超究極體 at Lv.30 for every pet. */
/** Total ever spent on pets (unlock fees + every upgrade step).
 *  Used once by the currency-split migration: old saves paid this in
 *  talent stars, so it is refunded to talent stars in full. */
export function petInvestmentTotal(pets: Partial<Record<PetId, number>>): number {
  let total = 0;
  for (const id of PET_IDS) {
    const lv = pets[id] ?? 0;
    if (lv > 0) total += PETS[id].unlockCoins + petLevelRefund(id, lv);
  }
  return total;
}

/** 肉球幣 earned from one finished run, separate from talent stars:
 *  clear / replay base + kill milestone (every 100 kills), demon
 *  special stage win doubles everything, a loss still pays a little. */
export function petCoinReward(opts: {
  chapter: number; win: boolean; firstClear: boolean; demonStage: boolean; kills: number;
}): { total: number; base: number; milestone: number; doubled: boolean } {
  const info = chapterInfo(opts.chapter);
  const base = opts.win
    ? (opts.firstClear ? info.firstClearPetCoins : info.replayPetCoins)
    : Math.min(4, Math.floor(opts.kills / 75));
  const milestone = Math.floor(opts.kills / 100) * 3;
  const doubled = opts.win && opts.demonStage;
  return { total: (base + milestone) * (doubled ? 2 : 1), base, milestone, doubled };
}

/** 肉球幣 back-pay for the currency-split migration: the first-clear
 *  pet reward of every chapter already cleared, as if pet currency
 *  had been separate from the start. Pets keep their unlock/level. */
export function petCoinsForClearedChapters(clearedChapter: number): number {
  let total = 0;
  for (let ch = 1; ch <= Math.max(0, clearedChapter); ch += 1) {
    total += chapterInfo(ch).firstClearPetCoins;
  }
  return total;
}

export function petStage(lv: number, id?: PetId): { stage: number; label: string } {
  // 天竺鼠LULU never evolves into 究極體/超究極體: she stays 完全體
  // and her aura simply keeps growing with level.
  if (id !== "guineaPig") {
    if (lv >= 30) return { stage: 5, label: "超究極體" };
    if (lv >= 18) return { stage: 4, label: "究極體" };
  }
  if (lv >= 10) return { stage: 3, label: "完全體" };
  if (lv >= 7) return { stage: 2, label: "進化" };
  if (lv >= 4) return { stage: 1, label: "成長" };
  return { stage: 0, label: "幼年" };
}

/** Numeric effect of a pet at a level — single source for the battle
 *  engine and the pet page text, so what the card says is what happens.
 *  Pet damage is tuned for presence, not decoration: attack pets land
 *  around a tenth-plus of total damage, balanced pets a bit less, and
 *  the engine multiplies pet hits by a growth factor that tracks the
 *  hero's in-run build (skill layers / multi-shot / fire rate) and the
 *  chapter, on top of current attack — so pets keep up late instead of
 *  tickling thousand-HP tails. They still target the front / densest
 *  area already on the path (never the not-yet-entered tail), so the
 *  dragon is helped back but never pinned at the spawn point. Buff
 *  auras are unchanged. */
export interface PetPower {
  /** Seconds between auto actions (attack pets / robot / owl). */
  cd: number;
  /** Damage per hit as a multiple of current attack. */
  mul: number;
  radius: number;
  jumps: number;
  atkPct: number;
  ratePct: number;
  slowPct: number;
  /** Seconds of 50% slow applied on hit (rock giant throw). */
  slowDur: number;
  shieldCd: number;
  refund: number;
  critPct: number;
  starPct: number;
  /** 小火龍究極技能「火焰激光」(Lv.18+): damage per 1-second tick as a
   *  multiple of current attack, and the pillar's half-width in px.
   *  0 below Lv.18 (no laser yet). */
  laserMul: number;
  laserHalfW: number;
  /** Lv.18+ advanced skill (stronger at Lv.30), all zero below Lv.18.
   *  Only 小火龍 has an advanced ATTACK skill （火焰激光， laser fields
   *  above); the other pets get no advanced attack skill for now —
   *  their basic attack is strengthened at Lv.18/30 instead, and pets
   *  with an auxiliary move gain an advanced AUXILIARY skill:
   *  花精靈繁花祝福 ultMul=aura factor, ultCd/ultDur;
   *  石像鬼石化凝視 ultMul=slow %, ultCd/ultDur;
   *  小機器人超頻校準 ultMul=extra cooldown refund seconds,
   *    ultCount=basic refunds needed (4);
   *  貓頭鷹月夜增益 ultMul=attack +%, ultCount=crit +%, ultDur,
   *    triggered after every 4 dives;
   *  岩石巨人大地守護 ultMul=slow %, ultCount=throws needed (4),
   *    ultDur. 雷鳥 (pure attack, no auxiliary move) stays all zero. */
  ultMul: number;
  ultCount: number;
  ultCd: number;
  ultDur: number;
}
export function petPower(id: PetId, lv: number): PetPower {
  const rawT = Math.max(0, Math.min(PET_MAX_LV, lv) - 1);
  // Past Lv.10 each level counts 0.55 of a level so Lv.18 究極體 /
  // Lv.30 超究極體 keep growing without auras and multipliers running
  // away. The two evolution milestones add a step on top: damage
  // x1.15 at Lv.18 and x1.35 at Lv.30, aura percentages +2 / +5.
  // LULU gets no milestone step (no 究極體 for her, aura only).
  const t = rawT <= 9 ? rawT : 9 + (rawT - 9) * 0.55;
  const dmgStep = id === "guineaPig" ? 1 : lv >= 30 ? 1.35 : lv >= 18 ? 1.15 : 1;
  const auraStep = id === "guineaPig" ? 0 : lv >= 30 ? 5 : lv >= 18 ? 2 : 0;
  // Pets are greatly buffed overall (damage x2.2, auras roughly x2)
  // against monster HP x4/3: analytic sim (hero DPS/atk 5/22/80
  // early/mid/late) puts clear time at x0.96-1.14 of before at
  // typical levels and x0.65-0.9 once Lv.18/30 ultimates are online
  // — pets become co-main damage without collapsing run length.
  const DMG_BUFF = 2.2;
  const ult = lv >= 18;
  const superUlt = lv >= 30;
  const base: PetPower = {
    cd: 0, mul: 0, radius: 0, jumps: 0, atkPct: 0, ratePct: 0,
    slowPct: 0, slowDur: 0, shieldCd: 0, refund: 0, critPct: 0, starPct: 0,
    laserMul: 0, laserHalfW: 0, ultMul: 0, ultCount: 0, ultCd: 0, ultDur: 0,
  };
  switch (id) {
    case "guineaPig":
      // Free aura-only starter: weaker combat aura than the paid flower
      // fairy, plus a settlement-star bonus; never attacks, never
      // evolves into 究極體 — the aura just keeps growing (capped).
      return {
        ...base,
        atkPct: Math.min(30, (3.5 + 0.75 * t) * 1.6),
        ratePct: Math.min(26, (3 + 0.65 * t) * 1.6),
        starPct: Math.min(34, (4 + 0.9 * t) * 1.4),
      };
    case "fireDragon": {
      const mul = (0.85 + 0.13 * t) * dmgStep * DMG_BUFF;
      return {
        ...base, cd: 2.2, mul,
        radius: Math.min(96, 64 + 3 * t),
        // 究極技能火焰激光： unlocked at Lv.18 究極體. The pillar stands
        // 3 seconds and ticks once per second (3 ticks); each tick hits
        // harder than one spray (x1.4, x1.7 at 超究極體 Lv.30) across
        // a wider column, so the every-4-sprays laser is a real spike.
        laserMul: ult ? mul * (superUlt ? 1.7 : 1.4) : 0,
        laserHalfW: superUlt ? 58 : ult ? 46 : 0,
        ultMul: ult ? (superUlt ? 1.7 : 1.4) : 0,
      };
    }
    case "thunderBird": {
      // Pure attack pet with no auxiliary move: no advanced attack
      // skill for now. Instead the basic chain itself is strengthened
      // at 究極體/超究極體 (bigger damage step than the generic one,
      // +2/+4 jumps, shorter cooldown) so Lv.18/30 still feel like a
      // real evolution without a separate advanced attack move.
      const step = superUlt ? 1.6 : ult ? 1.35 : 1;
      return {
        ...base,
        cd: superUlt ? 2.2 : ult ? 2.4 : 2.8,
        mul: (0.95 + 0.14 * t) * step * DMG_BUFF,
        jumps: 4 + Math.floor(t / 3) + (superUlt ? 4 : ult ? 2 : 0),
      };
    }
    case "flowerFairy":
      // 進階輔助技能繁花祝福： every ultCd seconds the aura is
      // multiplied by ultMul for ultDur seconds and a shield is
      // granted. (Her basic move is a continuous aura, so this is
      // timer-based rather than every-4-casts.)
      return {
        ...base,
        atkPct: Math.min(45, (6 + 1.2 * t + auraStep) * 1.7),
        ratePct: Math.min(38, (5 + 1.0 * t + auraStep * 0.8) * 1.7),
        ultMul: ult ? (superUlt ? 2.5 : 2) : 0,
        ultCd: ult ? (superUlt ? 18 : 20) : 0,
        ultDur: ult ? (superUlt ? 8 : 6) : 0,
      };
    case "gargoyle":
      // 進階輔助技能石化凝視 (auxiliary only, no damage): every ultCd
      // seconds all on-path dragons are slowed ultMul% for ultDur
      // seconds and a shield is granted. Timer-based: his basic
      // auxiliary move is the periodic shield, which only actually
      // grants when a charge was spent, so counting grants could
      // starve the gaze for a whole run.
      return {
        ...base,
        slowPct: Math.min(22, (4 + 0.7 * t + auraStep * 0.6) * 1.6),
        shieldCd: Math.max(10, (30 - 1.5 * t) * 0.8),
        ultMul: ult ? 50 : 0,
        ultCd: ult ? (superUlt ? 20 : 24) : 0,
        ultDur: ult ? (superUlt ? 5 : 4) : 0,
      };
    case "robot": {
      // No advanced attack skill for now: basic shots get a bigger
      // damage step at Lv.18/30, and his auxiliary move (cooldown
      // refund) gains 進階輔助技能超頻校準 — after every 4 basic
      // refunds, all skill cooldowns drop by a further ultMul seconds.
      const step = superUlt ? 1.55 : ult ? 1.3 : 1;
      return {
        ...base, cd: 0.85, mul: (0.55 + 0.08 * t) * step * DMG_BUFF,
        refund: Math.min(1.2, (0.4 + 0.05 * t) * 1.3),
        ultMul: ult ? (superUlt ? 4.5 : 3) : 0,
        ultCount: ult ? 4 : 0,
      };
    }
    case "owl": {
      // No advanced attack skill for now: basic dives get a bigger
      // damage step at Lv.18/30, and her auxiliary side (crit/star
      // buffs) gains 進階輔助技能月夜增益 — after every 4 dives,
      // attack +ultMul% and crit +ultCount% for ultDur seconds.
      const step = superUlt ? 1.55 : ult ? 1.3 : 1;
      return {
        ...base, cd: 2.4, mul: (1.15 + 0.16 * t) * step * DMG_BUFF,
        critPct: Math.min(24, (4 + 0.8 * t + auraStep * 0.6) * 1.3),
        starPct: Math.min(48, (8 + 1.5 * t + auraStep) * 1.2),
        ultMul: ult ? (superUlt ? 15 : 10) : 0,
        ultCount: ult ? (superUlt ? 22 : 15) : 0,
        ultDur: ult ? (superUlt ? 7 : 5) : 0,
      };
    }
    case "rockGiant":
      // Tank: slower, smaller AoE than the fire dragon, but every hit
      // slows 50% and it keeps a shield up (start +1, periodic refill,
      // cap 2 — same shield that blocks red orbs / demon fireballs).
      // No advanced attack skill for now: basic throws get a bigger
      // damage step at Lv.18/30, and his auxiliary side (shield +
      // slow) gains 進階輔助技能大地守護 — after every 4 throws,
      // shields refill to full and all on-path dragons are slowed
      // ultMul% for ultDur seconds.
      const step = superUlt ? 1.65 : ult ? 1.35 : 1;
      return {
        ...base, cd: 3.0, mul: (1.05 + 0.13 * t) * step * DMG_BUFF,
        radius: Math.min(84, 56 + 2 * t),
        slowDur: Math.min(3.2, 1.6 + 0.15 * t),
        shieldCd: Math.max(12, (34 - 1.6 * t) * 0.85),
        ultMul: ult ? 50 : 0,
        ultCount: ult ? 4 : 0,
        ultDur: ult ? (superUlt ? 3 : 2) : 0,
      };
  }
}
