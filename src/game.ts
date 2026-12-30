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
      desc: "手動釋放：標記最前方 5 段 6 秒，受傷 +50%，被標記者死亡時爆炸波及鄰段",
      cooldown: 16,
    },
    ult: {
      name: "暴風箭",
      desc: "手動釋放：腳下聚風成暴，向上貫穿正前方一整條大範圍，巨額傷害",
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
      desc: "手動釋放：召喚兩台飛行機器人，持續一段時間機槍掃射",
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
      name: "劍陣",
      desc: "手動釋放：在怪物最密集處布劍陣 4 秒，持續傷害並使陣內龍段減速 50%",
      cooldown: 17,
    },
    ult: {
      name: "天劍",
      desc: "手動釋放：腳下起劍陣，天劍向上貫穿較粗的單一直線，高傷害（類似暴風箭）",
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
  | "skillrefund";

export interface TalentCard {
  id: TalentId;
  title: string;
  desc: string;
  tag: string;
  rare: boolean;
  /** Draw weight override (rare cards normally weigh 2.2). Bounce is
   *  rare-styled but deliberately hard to draw even after it unlocks. */
  weight?: number;
}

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
}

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
    rare = false, weight?: number,
  ) => {
    const max = MAXES[id];
    if (max !== undefined && ownedCount(build, id) >= max) return;
    cards.push({ id, title, desc, tag, rare, weight });
  };

  if (build.projectiles < 4) {
    push(
      "multi",
      `多重${cls.projectile}・${build.projectiles + 1}發`,
      `每次射擊改為同時射出 ${build.projectiles + 1} 發${cls.projectile}（多重有遞減：每發傷害依序 100%／92%／85%／78%）`,
      "分裂／多重",
      true,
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
      true,
      0.5,
    );
  }
  push("pierce", "貫穿", `${cls.projectile}可穿透 ${build.pierce + 1} 隻怪再消失（目前 ${build.pierce}；與彈跳共用每發最多額外命中 ${EXTRA_HIT_CAP} 段）`, "貫穿");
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
      true,
    );
  }
  push("firerate", "射速強化", "本局射速 +18%", "射速");
  push("crit", "暴擊", `暴擊率 +12%（暴擊 2 倍傷害，目前 ${Math.round(build.critChance * 100)}%）`, "暴擊");

  if (!build.hasSkill2) {
    push("skill2", `取得技能：${cls.skill2.name}`, cls.skill2.desc, "第二技能", true);
  } else {
    push("skill2dmg", `${cls.skill2.name}・傷害疊層`, `${cls.skill2.name}傷害 +55%（可重複疊至 5 層，計入技能集結）`, "技能疊層");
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
    push("ultdmg", `${cls.ult.name}・傷害疊層`, `${cls.ult.name}傷害 +60%（可重複疊至 5 層，計入技能集結）`, "技能疊層");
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
      push("sniperdmg", `${cls.extraSkill.name}・傷害`, `${cls.extraSkill.name}傷害 +50%`, "技能加強");
      push("snipercd", `${cls.extraSkill.name}・冷卻`, `${cls.extraSkill.name}冷卻 -20%`, "技能加強");
    }
  }
  if (!build.hasSkill3) {
    push("skill3", `取得新技能：${cls.skill3.name}`, cls.skill3.desc, "新技能", true);
  } else {
    push("skill3up", `${cls.skill3.name}・強化`, `${cls.skill3.name}效果 +40%、冷卻 -15%（目前 Lv.${build.skill3Lv}）`, "技能加強");
  }
  // Qualitative synergies: change how you play, not just bigger numbers.
  if (build.critChance > 0) push("critboom", "連攜・暴擊爆炸", "暴擊命中時爆炸，波及左右鄰段 40% 攻擊傷害", "連攜", true);
  push("chainlightning", "連攜・擊殺閃電", "擊殺時 30% 機率連鎖閃電跳向附近 3 段，各 60% 攻擊傷害", "連攜", true);
  push("magnet", "連攜・磁吸接球", "+球大幅磁吸向你；接住綠球後 4 秒射速 +40%", "連攜");
  push("dodgeshield", "連攜・閃避護盾", "躲開紅球或火球落地時得 1 層護盾（擋下一次火球／紅球懲罰）並短暫攻擊 +20%", "連攜");
  if (build.hasSkill2 || build.hasUlt || build.hasSkill3) {
    push("skillrefund", "連攜・技能返還", "技能命中龍段時返還其他技能冷卻（每段 0.12 秒，上限 1.5 秒／次）", "連攜");
  }
  return cards;
}

/** Draw 3 distinct cards. Rare cards (multi / skill / ult acquisition)
 *  are weighted up so a run reliably forms its build. */
export function drawTalents(
  build: BattleBuild,
  cls: ClassInfo,
  ctx: TalentContext = {},
  rng: () => number = Math.random,
): TalentCard[] {
  const pool = availableTalents(build, cls, ctx);
  const picked: TalentCard[] = [];
  while (picked.length < 3 && pool.length > 0) {
    const weights = pool.map((c) => c.weight ?? (c.rare ? 2.2 : 1));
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
  }
  return b;
}
