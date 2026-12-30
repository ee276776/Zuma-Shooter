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
  /** Optional auto-cast extra skill (gunner sniper rifle / mage chain lightning). */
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
      desc: "手動釋放：在怪物最密集的區域降下箭雨，持續數秒範圍傷害",
      cooldown: 12,
    },
    skill3: {
      name: "獵手標記",
      desc: "手動釋放：標記最前方 6 段 6 秒，受傷 +50%，被標記者死亡時爆炸波及鄰段",
      cooldown: 16,
    },
    ult: {
      name: "暴風箭",
      desc: "手動釋放：腳下聚風成暴，向上全貫穿到畫面外——不論中間有幾條龍，整條直線上的龍段全部命中，巨額傷害",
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
      desc: "手動釋放：朝怪物最密集處扔一顆手榴彈，單發範圍高傷害（不是持續範圍）",
      cooldown: 10,
    },
    extraSkill: {
      name: "狙擊槍",
      desc: "自動架起狙擊槍，單一直線高傷害，但彈道很細",
      cooldown: 9,
    },
    skill3: {
      name: "閃光彈",
      desc: "手動釋放：朝怪物最密集處丟閃光彈，範圍內龍段暈眩停住 2.5 秒並受傷",
      cooldown: 18,
    },
    ult: {
      name: "飛行機器人",
      desc: "手動釋放：召喚兩台飛行機器人，持續一段時間機槍掃射；砲彈命中時小範圍濺射，濺射傷害與直擊相同",
      cooldown: 34,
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
      cooldown: 12,
    },
    skill3: {
      name: "御劍劍陣",
      desc: "手動釋放：3 把飛劍結成劍陣飛入戰場，不規則斜向移動、碰牆反彈，碰牆第 3 次消散；每把劍碰到龍段各自斬擊扣血跳字，同一段被多把劍碰到就多次扣血，不圍繞主角。強化增加劍數（最多 6 把）、劍陣範圍、移動與旋轉速度（反彈次數不變）",
      cooldown: 17,
    },
    ult: {
      name: "天劍",
      desc: "手動釋放：腳下聚劍意，天劍向上全貫穿到畫面外——不論中間有幾條龍，整條直線上的龍段全部命中，高傷害（類似暴風箭）",
      cooldown: 26,
    },
  },
  mage: {
    id: "mage",
    name: "女法師",
    projectile: "魔法彈",
    desc: "普攻魔法彈，射速中等、彈體較大。隕石術持續範圍＋閃電鏈連鎖清群，冰霜新星減速阻擋，大招星辰墜落寬幅轟擊；技能齊全，後段靠技能疊層集結打穿。",
    attack: 11,
    fireRate: 3.6,
    projectileSpeed: 540,
    projectileRadius: 8,
    color: "#a78bfa",
    skill2: {
      name: "隕石術",
      desc: "手動釋放：在怪物最密集的區域降下火球隕石，持續數秒範圍傷害",
      cooldown: 12,
    },
    extraSkill: {
      name: "閃電鏈",
      desc: "自動釋放閃電鏈，連鎖跳向附近 6 段，傷害逐跳衰減",
      cooldown: 9,
    },
    skill3: {
      name: "冰霜新星",
      desc: "手動釋放：在怪物最密集處爆發冰霜新星，範圍傷害並使龍段減速 50% 持續 3 秒",
      cooldown: 16,
    },
    ult: {
      name: "星辰墜落",
      desc: "手動釋放：召喚星辰墜落，轟擊正前方一整條寬幅範圍，巨額傷害",
      cooldown: 30,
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
    segments: Math.min(330, 238 + ch * 10),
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

/** HP of segment `index` (0 = head): exponential along the chain,
 *  baseHp * 40^t. Front is softer than the old polynomial (t=0.15:
 *  1.8x vs 2.0x) so early clearing feels good; mid is comparable
 *  (t=0.5: ~6.3x); late jumps in multiples (t=0.75: ~15.9x, tail 40x,
 *  ~4.8K in ch1) on the same scale as stacked-skill damage growth
 *  (skill layers 1.55-1.7x each, set multiplier, burst window), so
 *  late HP visibly grows with your skill damage instead of +100.
 *  Basic attack alone stalls late; a stacked build bursts through. */
export function segmentHp(chapter: number, index: number, total: number): number {
  const info = chapterInfo(chapter);
  const t = total <= 1 ? 0 : index / (total - 1);
  return Math.round(info.baseHp * Math.pow(40, t));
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
  | "snipercd"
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
// enters the pool in the back half of a run (phase 4+, skill-set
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
export const BOUNCE_UNLOCK_PHASE = 4;
export const BOUNCE_UNLOCK_SKILL_LV = 6;
export const BOUNCE_UNLOCK_KILLS = 150;

export interface TalentContext {
  /** 1-indexed phase number (a new phase every ~50s). */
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

export function bounceUnlocked(ctx: TalentContext): boolean {
  return (ctx.phase ?? 1) >= BOUNCE_UNLOCK_PHASE
    || (ctx.skillLv ?? 0) >= BOUNCE_UNLOCK_SKILL_LV
    || (ctx.kills ?? 0) >= BOUNCE_UNLOCK_KILLS;
}

const MAXES: Partial<Record<TalentId, number>> = {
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
  sniperdmg: 5,
  snipercd: 5,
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
    case "sniper": return build.hasSniper ? 1 : 0;
    case "sniperdmg": return build.sniperDmgLv;
    case "snipercd": return build.sniperCdLv;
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
    case "attack": return 0; // repeatable filler, always available
  }
}

/** Every talent the player may be offered right now. Skill enhancement
 *  talents appear ONLY after the skill itself has been acquired. */
export function availableTalents(
  build: BattleBuild, cls: ClassInfo, ctx: TalentContext = {},
): TalentCard[] {
  const cards: TalentCard[] = [];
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
  push("attack", "攻擊強化", "本局攻擊 +25%", "攻擊");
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
    push("skill2", `取得技能：${cls.skill2.name}`, cls.skill2.desc, "第二技能", "blue");
  } else {
    push("skill2dmg", `${cls.skill2.name}・傷害疊層`, `${cls.skill2.name}傷害 +55%（可重複疊至 5 層，計入技能集結）`, "技能疊層", "gold");
    push(
      "skill2area",
      `${cls.skill2.name}・範圍`,
      cls.id === "gunner"
        ? "手榴彈爆炸範圍 +25%"
        : `${cls.skill2.name}範圍與持續時間增加`,
      "技能加強",
      "blue",
    );
    push("skill2cd", `${cls.skill2.name}・冷卻`, `${cls.skill2.name}冷卻 -18%`, "技能加強", "blue");
  }

  if (!build.hasUlt) {
    push("ult", `取得大招：${cls.ult.name}`, cls.ult.desc, "大招", "gold", 1.0);
  } else {
    push("ultdmg", `${cls.ult.name}・傷害疊層`, `${cls.ult.name}傷害 +60%（可重複疊至 5 層，計入技能集結）`, "技能疊層", "gold");
    push(
      "ultwidth",
      cls.id === "gunner" ? `${cls.ult.name}・持續` : `${cls.ult.name}・寬度`,
      cls.id === "gunner" ? "飛行機器人持續時間 +35%" : `${cls.ult.name}打擊寬度 +35%`,
      "大招加強",
      "blue",
    );
    push("ultcd", `${cls.ult.name}・冷卻`, `${cls.ult.name}冷卻 -20%`, "大招加強", "blue");
  }

  if (cls.extraSkill) {
    if (!build.hasSniper) {
      push("sniper", `取得技能：${cls.extraSkill.name}`, cls.extraSkill.desc, "技能", "blue");
    } else {
      push("sniperdmg", `${cls.extraSkill.name}・傷害`, `${cls.extraSkill.name}傷害 +50%`, "技能加強", "blue");
      push("snipercd", `${cls.extraSkill.name}・冷卻`, `${cls.extraSkill.name}冷卻 -20%`, "技能加強", "blue");
    }
  }
  if (!build.hasSkill3) {
    push("skill3", `取得新技能：${cls.skill3.name}`, cls.skill3.desc, "新技能", "blue");
  } else {
    push(
      "skill3up",
      `${cls.skill3.name}・強化`,
      cls.id === "swordsman"
        ? `御劍劍陣強化：飛劍變多（3→6 把）、劍陣範圍更大、移動與旋轉更快、斬擊 +40%，冷卻 -15%（碰牆第 3 次消散不變，目前 Lv.${build.skill3Lv}）`
        : `${cls.skill3.name}效果 +40%、冷卻 -15%（目前 Lv.${build.skill3Lv}）`,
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
  return cards;
}

/** Draw 3 distinct cards, weighted by rarity (gold rarest). From
 *  battle level ULT_PITY_LEVEL the ult card is guaranteed a slot
 *  until taken, so a run never misses its ult to gold rarity. */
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
  if ((ctx.battleLv ?? 0) >= ULT_PITY_LEVEL && !picked.some((c) => c.id === "ult")) {
    const ult = pool.find((c) => c.id === "ult");
    if (ult && picked.length > 0) picked[picked.length - 1] = ult;
  }
  return picked;
}

export function applyTalent(build: BattleBuild, id: TalentId): BattleBuild {
  const b = { ...build };
  switch (id) {
    case "multi": b.projectiles = Math.min(4, b.projectiles + 1); break;
    case "bounce": b.bounce = Math.min(BOUNCE_MAX, b.bounce + 1); break;
    case "pierce": b.pierce = Math.min(3, b.pierce + 1); break;
    case "attack": b.attackMul *= 1.25; break;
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
    case "sniper": b.hasSniper = true; break;
    case "sniperdmg": b.sniperDmgLv = Math.min(5, b.sniperDmgLv + 1); break;
    case "snipercd": b.sniperCdLv = Math.min(5, b.sniperCdLv + 1); break;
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
  /** Stars to unlock (level 1). */
  unlockStars: number;
  /** Cleared chapters required before it can be unlocked. */
  unlockChapter: number;
}

export const PETS: Record<PetId, PetDef> = {
  guineaPig: {
    id: "guineaPig", name: "天竺鼠LULU", role: "buff", roleLabel: "Buff 型・免費",
    emoji: "🐹", color: "#f0b35e",
    desc: "免費寵物、開局就解鎖：不會攻擊，只開光環（攻擊／射速／結算星星小幅提升，升級星星半價）；戰鬥中在畫面底部左右跑來跑去，偶爾停下吃瓜子，主角靠近會淡出不擋視線",
    unlockStars: 0, unlockChapter: 0,
  },
  fireDragon: {
    id: "fireDragon", name: "小火龍", role: "attack", roleLabel: "攻擊型",
    emoji: "🐲", color: "#f97316",
    desc: "固定右下角自動噴火，燒怪物密集處一整圈範圍傷害",
    unlockStars: 30, unlockChapter: 0,
  },
  thunderBird: {
    id: "thunderBird", name: "雷鳥", role: "attack", roleLabel: "攻擊型",
    emoji: "🦅", color: "#facc15",
    desc: "自動放閃電，從龍頭連鎖跳向附近多段，傷害逐跳衰減",
    unlockStars: 100, unlockChapter: 2,
  },
  flowerFairy: {
    id: "flowerFairy", name: "花精靈", role: "buff", roleLabel: "Buff 型",
    emoji: "🧚", color: "#f9a8d4",
    desc: "不打怪，專心光環：全程攻擊與射速提升",
    unlockStars: 30, unlockChapter: 0,
  },
  gargoyle: {
    id: "gargoyle", name: "石像鬼", role: "buff", roleLabel: "Buff 型",
    emoji: "🗿", color: "#94a3b8",
    desc: "威壓全場龍減速、綠球磁吸範圍大增，並定期給你護盾擋火球／紅球",
    unlockStars: 100, unlockChapter: 2,
  },
  robot: {
    id: "robot", name: "小機器人", role: "balanced", roleLabel: "均衡型",
    emoji: "🤖", color: "#38bdf8",
    desc: "像槍手大招的飛行機器人但常駐：自動射擊追打最近龍段，並定期縮短所有技能冷卻",
    unlockStars: 30, unlockChapter: 0,
  },
  owl: {
    id: "owl", name: "貓頭鷹", role: "balanced", roleLabel: "均衡型",
    emoji: "🦉", color: "#a78bfa",
    desc: "定期俯衝啄擊龍頭，並提升暴擊率與過關星星、寶箱／精英額外星星",
    unlockStars: 80, unlockChapter: 1,
  },
  rockGiant: {
    id: "rockGiant", name: "岩石巨人", role: "balanced", roleLabel: "均衡／坦克型",
    emoji: "🪨", color: "#c9a86a",
    desc: "坦克站樁：舉石投向怪物密集處，範圍傷害＋命中減速，並定期補護盾擋紅球／火球",
    unlockStars: 120, unlockChapter: 3,
  },
};
export const PET_IDS: PetId[] = [
  "guineaPig", "fireDragon", "thunderBird", "flowerFairy", "gargoyle",
  "robot", "owl", "rockGiant",
];
export const PET_MAX_LV = 10;
/** Star cost to raise a pet from lv to lv+1 (null at max).
 *  天竺鼠LULU is the free starter pet: upgrades cost half. */
export function petUpgradeCost(lv: number, id?: PetId): number | null {
  if (lv < 1 || lv >= PET_MAX_LV) return null;
  const cost = 12 + lv * 9;
  return id === "guineaPig" ? Math.ceil(cost / 2) : cost;
}
/** Evolution stage by level: appearance grows at Lv.4 / 7 / 10. */
export function petStage(lv: number): { stage: number; label: string } {
  if (lv >= 10) return { stage: 3, label: "完全體" };
  if (lv >= 7) return { stage: 2, label: "進化" };
  if (lv >= 4) return { stage: 1, label: "成長" };
  return { stage: 0, label: "幼年" };
}

/** Numeric effect of a pet at a level — single source for the battle
 *  engine and the pet page text, so what the card says is what happens.
 *  Pet damage is a modest share of basic DPS (spread / periodic), so a
 *  pet helps without pinning the dragon at the spawn point; attack pets
 *  target the front / densest area already on the path, never the
 *  not-yet-entered tail. */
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
}
export function petPower(id: PetId, lv: number): PetPower {
  const t = Math.max(0, Math.min(PET_MAX_LV, lv) - 1);
  const base: PetPower = {
    cd: 0, mul: 0, radius: 0, jumps: 0, atkPct: 0, ratePct: 0,
    slowPct: 0, slowDur: 0, shieldCd: 0, refund: 0, critPct: 0, starPct: 0,
  };
  switch (id) {
    case "guineaPig":
      // Free aura-only starter: weaker combat aura than the paid flower
      // fairy, plus a small settlement-star bonus; never attacks.
      return {
        ...base, atkPct: 3.5 + 0.75 * t, ratePct: 3 + 0.65 * t,
        starPct: 4 + 0.9 * t,
      };
    case "fireDragon":
      return { ...base, cd: 2.4, mul: 0.55 + 0.09 * t, radius: 58 + 3 * t };
    case "thunderBird":
      return { ...base, cd: 3.0, mul: 0.7 + 0.1 * t, jumps: 4 + Math.floor(t / 3) };
    case "flowerFairy":
      return { ...base, atkPct: 6 + 1.2 * t, ratePct: 5 + 1.0 * t };
    case "gargoyle":
      return { ...base, slowPct: 4 + 0.7 * t, shieldCd: 30 - 1.5 * t };
    case "robot":
      return { ...base, cd: 0.9, mul: 0.32 + 0.045 * t, refund: 0.4 + 0.05 * t };
    case "owl":
      return {
        ...base, cd: 2.6, mul: 0.6 + 0.08 * t,
        critPct: 4 + 0.8 * t, starPct: 8 + 1.5 * t,
      };
    case "rockGiant":
      // Tank: slower, smaller AoE than the fire dragon, but every hit
      // slows 50% and it keeps a shield up (start +1, periodic refill,
      // cap 2 — same shield that blocks red orbs / demon fireballs).
      return {
        ...base, cd: 3.2, mul: 0.75 + 0.09 * t, radius: 52 + 2 * t,
        slowDur: 1.6 + 0.15 * t, shieldCd: 34 - 1.6 * t,
      };
  }
}
