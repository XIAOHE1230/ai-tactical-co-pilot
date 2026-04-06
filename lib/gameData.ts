// ─────────────────────────────────────────────────────────────
// lib/gameData.ts  ·  基础类型 + 初始战场数据
// HP 数值已针对回合制调整（BOSS=4500，约 2-4 回合可击杀）
// ─────────────────────────────────────────────────────────────

export type UnitStatus =
  | 'frozen'      // 冻结（敌方回合跳过，解冻后移除）
  | 'shielded'    // 护盾（下次受伤减半，消耗后移除）
  | 'focused'     // 集中输出
  | 'retreating'  // 后撤
  | 'taunting'    // 嘲讽（敌方必须攻击此单位）
  | 'low_hp'      // 危险警报（HP < 25% 自动标记）

export interface Unit {
  id: string
  name: string
  role: string
  emoji: string
  hp: number
  maxHp: number
  statuses: UnitStatus[]
  isTarget: boolean
  team: 'ally' | 'enemy'
  currentAction?: string
}

export interface LogEntry {
  id: string
  timestamp: string
  message: string
  type: 'action' | 'system' | 'ai' | 'phase'
}

// ── 初始战场（每局战斗重置到此状态）──────────────────────────
export const INITIAL_UNITS: Unit[] = [
  // 我方（HP 适中，可承受 3-4 轮敌方攻击）
  { id: 'warrior',     name: '战士',     role: '承伤 · 近战输出',   emoji: '⚔️', hp: 1000, maxHp: 1000,  statuses: [], isTarget: false, team: 'ally' },
  { id: 'mage',        name: '法师',     role: '控制 · 范围伤害',   emoji: '🔮', hp: 800,  maxHp: 800,   statuses: [], isTarget: false, team: 'ally' },
  { id: 'healer',      name: '辅助',     role: '治疗 · 护盾',       emoji: '✨', hp: 800,  maxHp: 800,   statuses: [], isTarget: false, team: 'ally' },
  // 敌方（BOSS=3000，爆发策略约 2-3 回合击杀）
  { id: 'boss',        name: 'BOSS',     role: '高血量 · 高威胁',   emoji: '💀', hp: 2500, maxHp: 2500,  statuses: [], isTarget: false, team: 'enemy' },
  { id: 'elite_left',  name: '左侧精英', role: '突进型',            emoji: '🗡️', hp: 1200, maxHp: 1200,  statuses: [], isTarget: false, team: 'enemy' },
  { id: 'elite_right', name: '右侧精英', role: '远程干扰',           emoji: '🏹', hp: 1200, maxHp: 1200,  statuses: [], isTarget: false, team: 'enemy' },
]
