// ─────────────────────────────────────────────────────────────
// lib/manualSkills.ts  ·  手动模式技能定义（数据层，无执行逻辑）
//
// 执行逻辑（computeSkillSteps）已统一移至 battleEngine.ts，
// 使手动模式与 AI 模式共用同一套技能执行路径。
// ─────────────────────────────────────────────────────────────

// ════════════════════════════════════════════════════════════
// 技能数据类型
// ════════════════════════════════════════════════════════════

export type TargetType =
  | 'single_enemy'  // 需要玩家点击一个敌方单位
  | 'single_ally'   // 需要玩家点击一个我方单位
  | 'all_enemies'   // 不需要选目标，直接作用全体敌人
  | 'two_enemies'   // 不需要选目标，自动选威胁最高的两个敌人
  | 'self'          // 不需要选目标，直接作用自身

export interface Skill {
  id: string
  unitId: string     // 属于哪个角色
  name: string
  desc: string
  targetType: TargetType
  emoji: string
  theme: 'orange' | 'cyan' | 'green'
}

// ════════════════════════════════════════════════════════════
// 六个技能定义
// ════════════════════════════════════════════════════════════

export const SKILLS: Skill[] = [
  // ── 战士（橙色）──
  {
    id: 'warrior_attack', unitId: 'warrior',
    name: '猛击', desc: '对单个敌人造成 340 点物理伤害',
    targetType: 'single_enemy', emoji: '⚔️', theme: 'orange',
  },
  {
    id: 'warrior_defend', unitId: 'warrior',
    name: '铁甲防御', desc: '为自身施加护盾，减免下次伤害',
    targetType: 'self', emoji: '🛡', theme: 'orange',
  },
  // ── 法师（青色）──
  {
    id: 'mage_aoe', unitId: 'mage',
    name: '炎爆', desc: '对全体敌人造成 220 点魔法伤害',
    targetType: 'all_enemies', emoji: '💥', theme: 'cyan',
  },
  {
    id: 'mage_control', unitId: 'mage',
    name: '冰霜禁锢', desc: '冻结威胁最高的两个敌人，各受 150 点冰系伤害并跳过下一回合',
    targetType: 'two_enemies', emoji: '❄️', theme: 'cyan',
  },
  // ── 辅助（绿色）──
  {
    id: 'healer_heal', unitId: 'healer',
    name: '治愈之光', desc: '治疗单个队友，恢复 380 HP',
    targetType: 'single_ally', emoji: '💚', theme: 'green',
  },
  {
    id: 'healer_buff', unitId: 'healer',
    name: '战斗强化', desc: '为单个队友施加护盾，提升防御',
    targetType: 'single_ally', emoji: '✨', theme: 'green',
  },
]

// 按角色分组，方便 UI 渲染
export const SKILLS_BY_UNIT: Record<string, Skill[]> = {
  warrior: SKILLS.filter(s => s.unitId === 'warrior'),
  mage:    SKILLS.filter(s => s.unitId === 'mage'),
  healer:  SKILLS.filter(s => s.unitId === 'healer'),
}
