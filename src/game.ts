// 祖瑪職業版 core definitions: classes, base talent, battle talents.
// Pure data/logic (no DOM) so the talent pool gating can be tested directly.

export type ClassId = "archer" | "gunner" | "swordsman";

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
  /** Optional third obtainable skill (gunner sniper rifle). */
  extraSkill?: { name: string; desc: string; cooldown: number };
  /** Swordsman-only: basic projectile evolves after 3 enhancements. */
  evolves?: boolean;
}

export const CLASSES: Record<ClassId, ClassInfo> = {
  archer: {
    id: "archer",
    name: "弓箭手",
    projectile: "箭",
    desc: "中規中矩，箭速快。貫穿與多重箭成型後清整條龍身。",
    attack: 10,
    fireRate: 3.7,
    projectileSpeed: 560,
    projectileRadius: 7,
    color: "#34d399",
    skill2: {
      name: "箭雨",
      desc: "自動在怪物最密集的區域降下箭雨，持續數秒範圍傷害",
      cooldown: 12,
    },
    ult: {
      name: "暴風箭",
      desc: "手動釋放：正前方一整條大範圍暴風箭，巨額傷害",
      cooldown: 26,
    },
  },
  gunner: {
    id: "gunner",
    name: "槍手",
    projectile: "子彈",
    desc: "基礎單一手槍，射速最快。手榴彈、狙擊槍加大招飛行機器人，技能最齊全。",
    attack: 9,
    fireRate: 4.8,
    projectileSpeed: 720,
    projectileRadius: 6,
    color: "#f59e0b",
    skill2: {
      name: "手榴彈",
      desc: "自動朝地圖上隨機有怪的位置扔一顆手榴彈，單發範圍高傷害（不是持續範圍）",
      cooldown: 10,
    },
    extraSkill: {
      name: "狙擊槍",
      desc: "自動架起狙擊槍，單一直線高傷害，但彈道很細",
      cooldown: 9,
    },
    ult: {
      name: "飛行機器人",
      desc: "手動釋放：召喚兩台飛行機器人，持續一段時間機槍掃射",
      cooldown: 34,
    },
  },
  swordsman: {
    id: "swordsman",
    name: "修仙劍客",
    projectile: "飛劍",
    desc: "基礎飛劍。唯一有基礎進化的職業：飛劍強化一次就變寬幅劍氣，每發橫掃 3 段，強化越多次橫幅越寬、第三次進化大劍氣；多重一樣分裂成多道劍氣，彈跳／加傷害都保留。",
    attack: 14,
    fireRate: 2.9,
    projectileSpeed: 560,
    projectileRadius: 8,
    evolves: true,
    color: "#38bdf8",
    skill2: {
      name: "萬劍訣",
      desc: "自動在怪物最密集的區域降下大量飛劍，持續範圍傷害（類似箭雨）",
      cooldown: 12,
    },
    ult: {
      name: "天劍",
      desc: "手動釋放：較粗的單一直線天劍落下，高傷害（類似暴風箭）",
      cooldown: 26,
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
  /** Total dragon segments in the long chain (~5 minute run). */
  segments: number;
  /** HP of the first segment; HP ramps up along the chain. */
  baseHp: number;
  speed: number;
  firstClearStars: number;
  replayStars: number;
}

export function chapterInfo(chapter: number): ChapterInfo {
  const ch = Math.max(1, chapter);
  return {
    chapter: ch,
    // ~330 segments in ch1: with the old 430 the chain's feed-in time
    // alone (chain length / dragon speed) locked a run at ~9.5 minutes
    // and the head got eaten back to the spawn point ("堵出生點").
    segments: Math.min(420, 315 + ch * 12),
    // Linear HP growth matching the linear base-talent multiplier, so
    // higher chapters stay clearable with the stars they award.
    baseHp: Math.round(119 * (1 + 0.1 * (ch - 1))),
    // Higher chapter = faster dragons (plus an in-run ramp per battle
    // level in stepEngine): feed rate must keep up with kill rate or
    // the dragon gets pinned at the spawn point.
    speed: Math.min(29, 23.5 + ch * 0.8),
    firstClearStars: 26 + ch * 6,
    replayStars: 8 + ch,
  };
}

/** HP of segment `index` (0 = head) in a chapter: 1 + 5t + 11t².
 *  Above the old linear ramp (1 + 4.8t) at every point past the head —
 *  at 100 kills (t≈0.3) ~415 HP vs the old ~250, mid-chain ~744,
 *  three-quarter ~1302, tail 17x base (~2023 in ch1 vs old 690).
 *  Playtest: any class pinned the dragon at the spawn point by 100
 *  kills because talent/orb DPS growth dwarfed the old ramp and kill
 *  rate far exceeded the dragon's feed-in rate. Simulated all three
 *  classes (movement/retreat replica, priority talent builds): head
 *  at 100 kills now sits mid-path (~650–1870 of 2131, typical
 *  ~900–1300), max head ~1300–1940, clear ~5.2–5.8 min in ch1. */
export function segmentHp(chapter: number, index: number, total: number): number {
  const info = chapterInfo(chapter);
  const t = total <= 1 ? 0 : index / (total - 1);
  return Math.round(info.baseHp * (1 + 5 * t + 11 * t * t));
}

// ---------------------------------------------------------- battle talents
export interface BattleBuild {
  /** Projectiles per volley: 1, then multi-shot tiers 2 / 3 / 4. */
  projectiles: number;
  bounce: number;
  pierce: number;
  attackMul: number;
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
  /** Gunner sniper rifle (third skill) + its enhancements. */
  hasSniper: boolean;
  sniperDmgLv: number;
  sniperCdLv: number;
}

export function freshBuild(): BattleBuild {
  return {
    projectiles: 1,
    bounce: 0,
    pierce: 0,
    attackMul: 1,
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
    hasSniper: false,
    sniperDmgLv: 0,
    sniperCdLv: 0,
  };
}

/** Kills needed to go from battle level `lv` to lv+1. Early levels come
 *  fast so the build starts forming in the first minute. */
export function killsForLevel(lv: number): number {
  return 6 + lv * 3;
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
  | "sniper"
  | "sniperdmg"
  | "snipercd";

export interface TalentCard {
  id: TalentId;
  title: string;
  desc: string;
  tag: string;
  rare: boolean;
}

const MAXES: Partial<Record<TalentId, number>> = {
  bounce: 3,
  pierce: 3,
  firerate: 5,
  crit: 4,
  skill2dmg: 3,
  skill2area: 3,
  skill2cd: 3,
  ultdmg: 3,
  ultwidth: 3,
  ultcd: 3,
  swordup: 3,
  sniperdmg: 3,
  snipercd: 3,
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
    case "sniper": return build.hasSniper ? 1 : 0;
    case "sniperdmg": return build.sniperDmgLv;
    case "snipercd": return build.sniperCdLv;
    case "attack": return 0; // repeatable filler, always available
  }
}

/** Every talent the player may be offered right now. Skill enhancement
 *  talents appear ONLY after the skill itself has been acquired. */
export function availableTalents(build: BattleBuild, cls: ClassInfo): TalentCard[] {
  const cards: TalentCard[] = [];
  const push = (id: TalentId, title: string, desc: string, tag: string, rare = false) => {
    const max = MAXES[id];
    if (max !== undefined && ownedCount(build, id) >= max) return;
    cards.push({ id, title, desc, tag, rare });
  };

  if (build.projectiles < 4) {
    push(
      "multi",
      `多重${cls.projectile}・${build.projectiles + 1}發`,
      `每次射擊改為同時射出 ${build.projectiles + 1} 發${cls.projectile}`,
      "分裂／多重",
      true,
    );
  }
  push("bounce", "彈跳", `${cls.projectile}命中後彈向附近另一隻怪（目前 ${build.bounce} 次 → ${build.bounce + 1} 次）`, "彈跳");
  push("pierce", "貫穿", `${cls.projectile}可穿透 ${build.pierce + 1} 隻怪再消失（目前 ${build.pierce}）`, "貫穿");
  push("attack", "攻擊強化", "本局攻擊 +25%", "攻擊");
  if (cls.evolves) {
    const lv = build.swordLv;
    push(
      "swordup",
      lv >= 2 ? "飛劍強化・進化大劍氣" : `飛劍強化・劍氣 Lv.${lv + 1}`,
      lv === 0
        ? "飛劍變成寬幅劍氣：每發橫掃 3 段（主目標全傷、另外兩段 20% 傷害）；多重一樣分裂成多道劍氣"
        : lv === 1
          ? "劍氣橫幅更寬：每發橫掃 3 段（主目標全傷、另外兩段 30% 傷害）"
          : "進化大劍氣：橫幅最寬，每發橫掃 3 段（主目標全傷、另外兩段 40% 傷害；多重分裂／彈跳／加傷害保留）",
      "基礎進化",
      true,
    );
  }
  push("firerate", "射速強化", "本局射速 +18%", "射速");
  push("crit", "暴擊", `暴擊率 +12%（暴擊 2 倍傷害，目前 ${Math.round(build.critChance * 100)}%）`, "暴擊");

  if (!build.hasSkill2) {
    push("skill2", `取得技能：${cls.skill2.name}`, cls.skill2.desc, "第二技能", true);
  } else {
    push("skill2dmg", `${cls.skill2.name}・傷害`, `${cls.skill2.name}傷害 +45%`, "技能加強");
    push(
      "skill2area",
      `${cls.skill2.name}・範圍`,
      cls.id === "gunner"
        ? "手榴彈爆炸範圍 +25%"
        : `${cls.skill2.name}範圍與持續時間增加`,
      "技能加強",
    );
    push("skill2cd", `${cls.skill2.name}・冷卻`, `${cls.skill2.name}冷卻 -18%`, "技能加強");
  }

  if (!build.hasUlt) {
    push("ult", `取得大招：${cls.ult.name}`, cls.ult.desc, "大招", true);
  } else {
    push("ultdmg", `${cls.ult.name}・傷害`, `${cls.ult.name}傷害 +50%`, "大招加強");
    push(
      "ultwidth",
      cls.id === "gunner" ? `${cls.ult.name}・持續` : `${cls.ult.name}・寬度`,
      cls.id === "gunner" ? "飛行機器人持續時間 +35%" : `${cls.ult.name}打擊寬度 +35%`,
      "大招加強",
    );
    push("ultcd", `${cls.ult.name}・冷卻`, `${cls.ult.name}冷卻 -20%`, "大招加強");
  }

  if (cls.extraSkill) {
    if (!build.hasSniper) {
      push("sniper", `取得技能：${cls.extraSkill.name}`, cls.extraSkill.desc, "技能", true);
    } else {
      push("sniperdmg", `${cls.extraSkill.name}・傷害`, "狙擊槍傷害 +50%", "技能加強");
      push("snipercd", `${cls.extraSkill.name}・冷卻`, "狙擊槍冷卻 -20%", "技能加強");
    }
  }
  return cards;
}

/** Draw 3 distinct cards. Rare cards (multi / skill / ult acquisition)
 *  are weighted up so a run reliably forms its build. */
export function drawTalents(
  build: BattleBuild,
  cls: ClassInfo,
  rng: () => number = Math.random,
): TalentCard[] {
  const pool = availableTalents(build, cls);
  const picked: TalentCard[] = [];
  while (picked.length < 3 && pool.length > 0) {
    const weights = pool.map((c) => (c.rare ? 2.2 : 1));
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
  return picked;
}

export function applyTalent(build: BattleBuild, id: TalentId): BattleBuild {
  const b = { ...build };
  switch (id) {
    case "multi": b.projectiles = Math.min(4, b.projectiles + 1); break;
    case "bounce": b.bounce = Math.min(3, b.bounce + 1); break;
    case "pierce": b.pierce = Math.min(3, b.pierce + 1); break;
    case "attack": b.attackMul *= 1.25; break;
    case "firerate": b.fireRateMul *= 1.18; break;
    case "crit": b.critChance = Math.min(0.6, b.critChance + 0.12); break;
    case "skill2": b.hasSkill2 = true; break;
    case "skill2dmg": b.skill2DmgLv = Math.min(3, b.skill2DmgLv + 1); break;
    case "skill2area": b.skill2AreaLv = Math.min(3, b.skill2AreaLv + 1); break;
    case "skill2cd": b.skill2CdLv = Math.min(3, b.skill2CdLv + 1); break;
    case "ult": b.hasUlt = true; break;
    case "ultdmg": b.ultDmgLv = Math.min(3, b.ultDmgLv + 1); break;
    case "ultwidth": b.ultWidthLv = Math.min(3, b.ultWidthLv + 1); break;
    case "ultcd": b.ultCdLv = Math.min(3, b.ultCdLv + 1); break;
    case "swordup": b.swordLv = Math.min(3, b.swordLv + 1); break;
    case "sniper": b.hasSniper = true; break;
    case "sniperdmg": b.sniperDmgLv = Math.min(3, b.sniperDmgLv + 1); break;
    case "snipercd": b.sniperCdLv = Math.min(3, b.sniperCdLv + 1); break;
  }
  return b;
}
