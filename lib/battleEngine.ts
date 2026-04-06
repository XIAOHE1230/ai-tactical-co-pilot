// ─────────────────────────────────────────────────────────────
// lib/battleEngine.ts  ·  回合制战斗引擎
//
// 架构分层：
//   ① mutation 工厂    — 纯函数变换，无副作用
//   ② 目标选择层       — selectPrimaryTarget / selectControlTarget / selectHealTarget
//   ③ 策略模板层       — computePlayerSteps（调用目标选择，不写死 ID）
//   ④ 敌方 AI 层       — computeEnemySteps（已有，保持不变）
//   ⑤ 判断 / 工具层    — checkOutcome / clearTempStatuses
//
// 接入真实后端时：
//   替换目标选择层的函数，或将 computePlayerSteps 改为 async 调用 API
// ─────────────────────────────────────────────────────────────

import { Unit, UnitStatus, LogEntry } from './gameData'
import { Skill, SKILLS_BY_UNIT } from './manualSkills'
import { TacticalPlan } from './tacticalAI'

// ════════════════════════════════════════════════════════════
// GameStep：驱动战场变化的最小单元
// ════════════════════════════════════════════════════════════

export interface GameStep {
  delay: number
  mutation?: (prev: Unit[]) => Unit[]
  logMessage: string
  logType: LogEntry['type']
  phaseLabel?: string
}

// ════════════════════════════════════════════════════════════
// ① mutation 工厂（纯函数，可组合）
// ════════════════════════════════════════════════════════════

const clamp = (v: number, lo = 0, hi = Infinity) => Math.max(lo, Math.min(hi, v))

function syncLowHp(units: Unit[]): Unit[] {
  return units.map(u => {
    const pct = u.hp / u.maxHp
    const has = u.statuses.includes('low_hp')
    if (pct < 0.25 && !has) return { ...u, statuses: [...u.statuses, 'low_hp'] }
    if (pct >= 0.25 && has)  return { ...u, statuses: u.statuses.filter(s => s !== 'low_hp') }
    return u
  })
}

export const mut = {
  hp: (id: string, delta: number) => (prev: Unit[]): Unit[] =>
    syncLowHp(prev.map(u =>
      u.id === id ? { ...u, hp: clamp(u.hp + delta, 0, u.maxHp) } : u
    )),

  hpAoe: (team: 'ally' | 'enemy', delta: number) => (prev: Unit[]): Unit[] =>
    syncLowHp(prev.map(u =>
      u.team === team && u.hp > 0 ? { ...u, hp: clamp(u.hp + delta, 0, u.maxHp) } : u
    )),

  addStatus: (id: string, s: UnitStatus) => (prev: Unit[]): Unit[] =>
    prev.map(u => u.id === id && !u.statuses.includes(s)
      ? { ...u, statuses: [...u.statuses, s] } : u),

  removeStatus: (id: string, s: UnitStatus) => (prev: Unit[]): Unit[] =>
    prev.map(u => u.id === id ? { ...u, statuses: u.statuses.filter(x => x !== s) } : u),

  setTarget: (id: string) => (prev: Unit[]): Unit[] =>
    prev.map(u => ({ ...u, isTarget: u.id === id })),

  clearTargets: () => (prev: Unit[]): Unit[] =>
    prev.map(u => ({ ...u, isTarget: false })),

  setAction: (id: string, text: string | undefined) => (prev: Unit[]): Unit[] =>
    prev.map(u => u.id === id ? { ...u, currentAction: text } : u),

  clearActions: () => (prev: Unit[]): Unit[] =>
    prev.map(u => ({ ...u, currentAction: undefined })),

  batch: (...fns: Array<(p: Unit[]) => Unit[]>) => (prev: Unit[]): Unit[] =>
    fns.reduce((acc, fn) => fn(acc), prev),
}

// ════════════════════════════════════════════════════════════
// ② 目标选择层
//
// 所有函数只接收 Unit[] 快照，返回选中的 Unit 或 null。
// 接入真实 AI 时可替换为异步调用。
// ════════════════════════════════════════════════════════════

/** 单位威胁评分（越高越优先打击） */
function threatScore(u: Unit): number {
  const hpRatio = u.hp / u.maxHp
  const BASE: Record<string, number> = {
    boss:        100,   // BOSS 始终最高威胁
    elite_left:  60,    // 突进型，威胁后排
    elite_right: 40,    // 远程干扰
  }
  const base = BASE[u.id] ?? 30
  // 血量越低 → "即将死亡可优先清掉" → 加分
  const lowHpBonus = hpRatio < 0.3 ? 20 : 0
  return base + lowHpBonus
}

/**
 * selectPrimaryTarget — 爆发输出主目标
 * 规则：Boss 存活 → Boss；否则 → 威胁分最高的存活敌人
 */
export function selectPrimaryTarget(units: Unit[]): Unit | null {
  const alive = units.filter(u => u.team === 'enemy' && u.hp > 0)
  if (alive.length === 0) return null
  const boss = alive.find(u => u.id === 'boss')
  if (boss) return boss
  // Boss 已死，选威胁分最高的
  return alive.sort((a, b) => threatScore(b) - threatScore(a))[0]
}

/**
 * selectControlTarget — 控制压制的副目标
 * 规则：在存活敌人中选威胁较高、且未冻结、且不是主目标的单位；无则返回 null
 */
export function selectControlTarget(units: Unit[], primaryId: string): Unit | null {
  const candidates = units.filter(
    u => u.team === 'enemy' && u.hp > 0
      && u.id !== primaryId
      && !u.statuses.includes('frozen')
  )
  if (candidates.length === 0) return null
  return candidates.sort((a, b) => threatScore(b) - threatScore(a))[0]
}

/**
 * selectHealTarget — 生存续航的治疗目标
 * 规则：血量比例最低的存活我方单位
 */
export function selectHealTarget(units: Unit[]): Unit | null {
  const alive = units.filter(u => u.team === 'ally' && u.hp > 0)
  if (alive.length === 0) return null
  return alive.sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))[0]
}

/**
 * selectBurstOutputTarget — 生存续航在队伍安全时的输出目标
 * 规则：选血量最低的存活敌人（容易击杀，快速清场）
 */
export function selectBurstOutputTarget(units: Unit[]): Unit | null {
  const alive = units.filter(u => u.team === 'enemy' && u.hp > 0)
  if (alive.length === 0) return null
  return alive.sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))[0]
}

// ════════════════════════════════════════════════════════════
// ③ 技能执行层（computeSkillSteps）
//
// 手动模式和 AI 模式的共同执行路径。
// source 参数仅影响日志前缀，不改变任何战斗效果。
// ════════════════════════════════════════════════════════════

/**
 * 惰性存活守卫：mutation 执行时（setTimeout 回调）再次确认目标存活。
 * 用于防止同一回合内前序技能击杀目标后，后续技能的效果步骤仍对其生效。
 */
function ifAlive(id: string, fn: (p: Unit[]) => Unit[]) {
  return (prev: Unit[]): Unit[] => {
    const u = prev.find(x => x.id === id)
    return (u && u.hp > 0) ? fn(prev) : prev
  }
}

export function computeSkillSteps(
  skill: Skill,
  targetId: string,
  units: Unit[],
  source: 'manual' | 'ai' = 'manual'
): GameStep[] {

  // ── 守卫①：行动者存活检查（跨回合：上一轮被杀死）──
  const actor = units.find(u => u.id === skill.unitId)
  if (actor && actor.hp <= 0) {
    return [{
      delay: 0,
      logMessage: `💀 [跳过] ${actor.name} 已死亡，「${skill.name}」行动取消`,
      logType: 'system',
    }]
  }

  const tag    = source === 'ai' ? 'AI' : '手动'
  const target = units.find(u => u.id === targetId)

  switch (skill.id) {

    // ── 战士：猛击（单体物理 340）──
    case 'warrior_attack': {
      // 守卫②：目标必须存活
      if (!target || target.hp <= 0) return []
      const dmg       = 340
      const hasShield = target.statuses.includes('shielded')
      const actualDmg = hasShield ? Math.floor(dmg * 0.5) : dmg
      return [
        { delay: 0,
          mutation: mut.batch(mut.clearTargets(), mut.setTarget(target.id), mut.setAction('warrior', `猛击 ${target.name}`)),
          logMessage: `⚔️ [${tag}] 战士对 ${target.name} 发动「猛击」`,
          logType: 'action', phaseLabel: '战士 · 猛击',
        },
        { delay: 500,
          // 守卫③：目标可能在此 step 触发前被其他技能击杀
          mutation: ifAlive(target.id, mut.batch(
            mut.hp(target.id, -actualDmg),
            hasShield ? mut.removeStatus(target.id, 'shielded') : mut.clearActions(),
          )),
          logMessage: `⚔️ 「猛击」命中！${target.name} 受到 ${actualDmg} 点物理伤害${hasShield ? '（护盾消耗）' : ''}`,
          logType: 'action',
        },
      ]
    }

    // ── 战士：铁甲防御（自身护盾）──
    case 'warrior_defend': {
      return [
        { delay: 0,
          // 守卫③：确认战士仍存活
          mutation: ifAlive('warrior', mut.batch(
            mut.clearTargets(), mut.addStatus('warrior', 'shielded'), mut.setAction('warrior', '铁甲防御'),
          )),
          logMessage: `⚔️ [${tag}] 战士进入「铁甲防御」姿态，施加护盾`,
          logType: 'action', phaseLabel: '战士 · 铁甲防御',
        },
      ]
    }

    // ── 法师：炎爆（全体魔法 220）──
    case 'mage_aoe': {
      const dmg = 220
      return [
        { delay: 0,
          mutation: ifAlive('mage', mut.batch(
            mut.clearTargets(), mut.addStatus('mage', 'focused'), mut.setAction('mage', '释放「炎爆」'),
          )),
          logMessage: `🔮 [${tag}] 法师蓄力「炎爆」，准备 AOE 覆盖`,
          logType: 'action', phaseLabel: '法师 · 炎爆',
        },
        { delay: 600,
          // hpAoe 内部已过滤 hp<=0 的单位，无需额外守卫
          mutation: ifAlive('mage', mut.hpAoe('enemy', -dmg)),
          logMessage: `🔮 「炎爆」引爆！全体敌人各受到 ${dmg} 点魔法伤害`,
          logType: 'action',
        },
      ]
    }

    // ── 法师：冰霜禁锢（双目标冻结 + 150）──
    case 'mage_control': {
      // targetId 可以是逗号分隔的两个目标 ID（AI 指定），
      // 也可以为空（手动模式或 AI 未指定），此时按威胁分自动选前 2。
      const aliveUnfrozen = units.filter(
        u => u.team === 'enemy' && u.hp > 0 && !u.statuses.includes('frozen')
      )

      let candidates: Unit[]

      if (targetId) {
        // 解析 AI 指定的目标（支持单个或 "id1,id2" 格式）
        const requestedIds = targetId.split(',').map(s => s.trim()).filter(Boolean)
        const specified = requestedIds
          .map(id => aliveUnfrozen.find(u => u.id === id))
          .filter((u): u is Unit => u != null)

        if (specified.length > 0) {
          // 指定目标有效：最多取 2 个；若不足 2 则从剩余存活单位中补充
          if (specified.length >= 2) {
            candidates = specified.slice(0, 2)
          } else {
            const extra = aliveUnfrozen
              .filter(u => !specified.some(s => s.id === u.id))
              .sort((a, b) => threatScore(b) - threatScore(a))
            candidates = [...specified, ...extra].slice(0, 2)
          }
        } else {
          // 指定目标全部无效（已死/已冻结），回退自动选
          candidates = aliveUnfrozen.sort((a, b) => threatScore(b) - threatScore(a)).slice(0, 2)
        }
      } else {
        // 未指定目标：按威胁分自动选前 2（手动模式 / 兜底）
        candidates = aliveUnfrozen.sort((a, b) => threatScore(b) - threatScore(a)).slice(0, 2)
      }

      if (candidates.length === 0) return []

      const names = candidates.map(u => u.name).join('、')
      return [
        { delay: 0,
          mutation: (prev) => {
            const targeted = new Set(candidates.map(u => u.id))
            return mut.batch(
              mut.clearTargets(),
              // 高亮两个目标
              (p) => p.map(u => ({ ...u, isTarget: targeted.has(u.id) })),
              mut.setAction('mage', `冰霜禁锢 ${names}`),
            )(prev)
          },
          logMessage: `🔮 [${tag}] 法师对 ${names} 蓄力「冰霜禁锢」`,
          logType: 'action', phaseLabel: '法师 · 冰霜禁锢',
        },
        { delay: 600,
          mutation: (prev) => candidates.reduce((acc, t) => {
            const u = acc.find(x => x.id === t.id)
            if (!u || u.hp <= 0) return acc   // 目标已在此步之前死亡则跳过
            return mut.batch(
              mut.addStatus(t.id, 'frozen'),
              mut.hp(t.id, -150),
              mut.setAction(t.id, '冻结，无法行动'),
            )(acc)
          }, prev),
          logMessage: `❄️ 「冰霜禁锢」命中！${names} 各被冻结，受到 150 点冰系伤害，跳过下一回合`,
          logType: 'action',
        },
      ]
    }

    // ── 辅助：治愈之光（单体治疗 380）──
    case 'healer_heal': {
      if (!target || target.hp <= 0) return []
      const heal = 380
      return [
        { delay: 0,
          mutation: mut.batch(mut.clearTargets(), mut.setTarget(target.id), mut.setAction('healer', `治疗 ${target.name}`)),
          logMessage: `✨ [${tag}] 辅助对 ${target.name} 释放「治愈之光」`,
          logType: 'action', phaseLabel: '辅助 · 治愈之光',
        },
        { delay: 500,
          mutation: ifAlive(target.id, mut.hp(target.id, heal)),
          logMessage: `✨ 「治愈之光」生效！${target.name} 恢复 ${heal} HP`,
          logType: 'action',
        },
      ]
    }

    // ── 辅助：战斗强化（单体护盾）──
    case 'healer_buff': {
      if (!target || target.hp <= 0) return []
      return [
        { delay: 0,
          mutation: mut.batch(mut.clearTargets(), mut.setTarget(target.id), mut.setAction('healer', `强化 ${target.name}`)),
          logMessage: `✨ [${tag}] 辅助为 ${target.name} 施加「战斗强化」护盾`,
          logType: 'action', phaseLabel: '辅助 · 战斗强化',
        },
        { delay: 400,
          mutation: ifAlive(target.id, mut.addStatus(target.id, 'shielded')),
          logMessage: `✨ ${target.name} 获得护盾，下次受伤减半`,
          logType: 'action',
        },
      ]
    }

    default: return []
  }
}

// ════════════════════════════════════════════════════════════
// ③-b AI 策略决策层（pickAIAssignments）
//
// 根据策略类型为每个角色选择技能和目标。
// 返回的 assignments 传给 computeSkillSteps 执行——
// AI 模式本质是"自动帮玩家填写技能面板"。
// ════════════════════════════════════════════════════════════

interface AIAssignment {
  skill:     Skill
  targetId:  string
  reasonLog: string   // 出现在执行日志中的 AI 决策说明
}

function pickAIAssignments(
  caseType: 'case1' | 'case2' | 'case3',
  units: Unit[]
): AIAssignment[] {
  const primary    = selectPrimaryTarget(units)
  const healTarget = selectHealTarget(units)

  // 每回合开始前确认各角色存活状态
  const alive = {
    warrior: (units.find(u => u.id === 'warrior')?.hp ?? 0) > 0,
    mage:    (units.find(u => u.id === 'mage')?.hp    ?? 0) > 0,
    healer:  (units.find(u => u.id === 'healer')?.hp  ?? 0) > 0,
  }

  // 快捷取技能
  const sk = {
    warriorAttack: SKILLS_BY_UNIT['warrior'].find(s => s.id === 'warrior_attack')!,
    warriorDefend: SKILLS_BY_UNIT['warrior'].find(s => s.id === 'warrior_defend')!,
    mageAoe:       SKILLS_BY_UNIT['mage'].find(s => s.id === 'mage_aoe')!,
    mageControl:   SKILLS_BY_UNIT['mage'].find(s => s.id === 'mage_control')!,
    healerHeal:    SKILLS_BY_UNIT['healer'].find(s => s.id === 'healer_heal')!,
    healerBuff:    SKILLS_BY_UNIT['healer'].find(s => s.id === 'healer_buff')!,
  }

  if (!primary) return []   // 无存活敌人，由 checkOutcome 拦截

  const assignments: AIAssignment[] = []

  switch (caseType) {

    // ──────────────────────────────────────────────────────
    // 爆发策略：全员集火主目标，辅助护盾提升输出安全性
    // ──────────────────────────────────────────────────────
    case 'case1': {
      if (alive.warrior) {
        assignments.push({
          skill: sk.warriorAttack, targetId: primary.id,
          reasonLog: `🤖 [AI] 战士 → 猛击 · 目标 ${primary.name}（威胁评分 ${threatScore(primary)}）`,
        })
      }
      if (alive.mage) {
        assignments.push({
          skill: sk.mageAoe, targetId: '',
          reasonLog: `🤖 [AI] 法师 → 炎爆 · AOE 覆盖全体，最大化爆发输出`,
        })
      }
      if (alive.healer) {
        // 护盾战士优先；战士阵亡则治疗血量最低的存活队友
        if (alive.warrior) {
          assignments.push({
            skill: sk.healerBuff, targetId: 'warrior',
            reasonLog: `🤖 [AI] 辅助 → 战斗强化 · 为战士护盾，确保爆发不中断`,
          })
        } else if (healTarget) {
          assignments.push({
            skill: sk.healerHeal, targetId: healTarget.id,
            reasonLog: `🤖 [AI] 辅助 → 治愈之光 · 战士阵亡，转为治疗 ${healTarget.name}`,
          })
        }
      }
      break
    }

    // ──────────────────────────────────────────────────────
    // 控制策略：先控制高威胁副目标，再集火主目标
    // ──────────────────────────────────────────────────────
    case 'case2': {
      const controlTarget = selectControlTarget(units, primary.id)

      if (alive.warrior) {
        assignments.push({
          skill: sk.warriorAttack, targetId: primary.id,
          reasonLog: `🤖 [AI] 战士 → 猛击 · 持续压制主目标 ${primary.name}`,
        })
      }
      if (alive.mage) {
        // 只要有存活且未冻结的敌人，就用冰霜禁锢（技能内部自动选双目标）
        const hasControllable = units.some(
          u => u.team === 'enemy' && u.hp > 0 && !u.statuses.includes('frozen')
        )
        if (hasControllable) {
          assignments.push({
            skill: sk.mageControl, targetId: '',
            reasonLog: `🤖 [AI] 法师 → 冰霜禁锢 · 自动锁定威胁最高的两个敌人`,
          })
        } else {
          assignments.push({
            skill: sk.mageAoe, targetId: '',
            reasonLog: `🤖 [AI] 法师 → 炎爆 · 所有敌人已冻结，改为 AOE 持续输出`,
          })
        }
      }
      if (alive.healer) {
        const needHeal = healTarget && healTarget.hp / healTarget.maxHp < 0.5
        if (needHeal && healTarget) {
          assignments.push({
            skill: sk.healerHeal, targetId: healTarget.id,
            reasonLog: `🤖 [AI] 辅助 → 治愈之光 · ${healTarget.name} HP 低于 50%，优先治疗`,
          })
        } else if (alive.warrior) {
          assignments.push({
            skill: sk.healerBuff, targetId: 'warrior',
            reasonLog: `🤖 [AI] 辅助 → 战斗强化 · 为战士护盾，维持前排承压能力`,
          })
        } else if (healTarget) {
          assignments.push({
            skill: sk.healerHeal, targetId: healTarget.id,
            reasonLog: `🤖 [AI] 辅助 → 治愈之光 · 维持队伍续航`,
          })
        }
      }
      break
    }

    // ──────────────────────────────────────────────────────
    // 生存策略：战士防御，法师 AOE，辅助治疗最低血量
    // ──────────────────────────────────────────────────────
    case 'case3': {
      if (alive.warrior) {
        assignments.push({
          skill: sk.warriorDefend, targetId: '',
          reasonLog: `🤖 [AI] 战士 → 铁甲防御 · 生存优先，护盾减免下次伤害`,
        })
      }
      if (alive.mage) {
        assignments.push({
          skill: sk.mageAoe, targetId: '',
          reasonLog: `🤖 [AI] 法师 → 炎爆 · 保守 AOE 维持输出压力，不冒险单控`,
        })
      }
      if (alive.healer && healTarget) {
        const hPct = Math.round(healTarget.hp / healTarget.maxHp * 100)
        assignments.push({
          skill: sk.healerHeal, targetId: healTarget.id,
          reasonLog: `🤖 [AI] 辅助 → 治愈之光 · 治疗 ${healTarget.name}（HP ${hPct}%，队内最低）`,
        })
      }
      break
    }
  }

  return assignments
}

// ════════════════════════════════════════════════════════════
// ③-c 策略模板层（computePlayerSteps）
//
// AI 模式入口：调用 pickAIAssignments 决策，
// 再调用 computeSkillSteps 执行——与手动模式共用同一路径。
// ════════════════════════════════════════════════════════════

export function computePlayerSteps(
  caseType: 'case1' | 'case2' | 'case3',
  units: Unit[]
): GameStep[] {

  const assignments = pickAIAssignments(caseType, units)

  if (assignments.length === 0) return [{
    delay: 0, logMessage: '🤖 [AI] 已无存活单位', logType: 'ai',
  }]

  const PHASE_LABEL: Record<string, string> = {
    case1: 'AI策略 · 爆发输出',
    case2: 'AI策略 · 控制压制',
    case3: 'AI策略 · 生存续航',
  }

  const all: GameStep[] = []

  // 初始化：清除上一回合遗留高亮
  all.push({
    delay: 0,
    mutation: mut.batch(mut.clearTargets(), mut.clearActions()),
    logMessage: '', logType: 'system',
    phaseLabel: PHASE_LABEL[caseType],
  })

  // AI 决策日志（快速输出，交错显示）
  assignments.forEach(({ reasonLog }, i) => {
    all.push({ delay: 80 + i * 100, logMessage: reasonLog, logType: 'ai' })
  })

  // 依次执行技能步骤（战士 → 法师 → 辅助，各间隔 600ms）
  let offset = 400
  for (const { skill, targetId } of assignments) {
    const steps   = computeSkillSteps(skill, targetId, units, 'ai')
    const shifted = steps.map(s => ({ ...s, delay: s.delay + offset }))
    all.push(...shifted)
    offset += Math.max(...steps.map(s => s.delay), 0) + 600
  }

  return all
}

// ════════════════════════════════════════════════════════════
// ③-d 动态计划执行层（computePlanSteps）
//
// 接收 Claude 直接下达的 TacticalPlan，
// 转换为 AIAssignment[] 后复用 computeSkillSteps 执行。
// 与 computePlayerSteps 的区别：不走固定 caseType 分支，
// 完全由 API 返回的 plan 驱动。
// ════════════════════════════════════════════════════════════

/** 将 unit ID 映射为显示名（用于日志） */
function unitDisplayName(id: string): string {
  const MAP: Record<string, string> = {
    warrior: '战士', mage: '法师', healer: '辅助',
    boss: 'BOSS', elite_left: '左侧精英', elite_right: '右侧精英',
  }
  return MAP[id] ?? id
}

export function computePlanSteps(
  plan: TacticalPlan,
  units: Unit[]
): GameStep[] {

  // 按固定顺序：战士 → 法师 → 辅助
  const ORDER: (keyof TacticalPlan)[] = ['warrior', 'mage', 'healer']

  const assignments: AIAssignment[] = []

  for (const unitId of ORDER) {
    const unitPlan = plan[unitId]
    if (!unitPlan) continue

    const unit = units.find(u => u.id === unitId)
    if (!unit || unit.hp <= 0) continue           // 死亡单位跳过

    const skill = SKILLS_BY_UNIT[unitId]?.find(s => s.id === unitPlan.skillId)
    if (!skill) continue                           // 无效 skillId 跳过

    const targetName = unitPlan.targetId ? unitDisplayName(unitPlan.targetId) : ''
    assignments.push({
      skill,
      targetId: unitPlan.targetId,
      reasonLog: `🤖 [AI] ${unit.name} → ${skill.name}${targetName ? ` · 目标 ${targetName}` : ''}`,
    })
  }

  if (assignments.length === 0) return [{
    delay: 0, logMessage: '🤖 [AI] 已无存活单位可行动', logType: 'ai',
  }]

  const all: GameStep[] = []

  // 清除上一回合遗留高亮
  all.push({
    delay: 0,
    mutation: mut.batch(mut.clearTargets(), mut.clearActions()),
    logMessage: '', logType: 'system',
  })

  // AI 决策日志（快速交错输出）
  assignments.forEach(({ reasonLog }, i) => {
    all.push({ delay: 80 + i * 100, logMessage: reasonLog, logType: 'ai' })
  })

  // 依次执行技能（各间隔 600ms）
  let offset = 400
  for (const { skill, targetId } of assignments) {
    const steps   = computeSkillSteps(skill, targetId, units, 'ai')
    const shifted = steps.map(s => ({ ...s, delay: s.delay + offset }))
    all.push(...shifted)
    offset += Math.max(...steps.map(s => s.delay), 0) + 600
  }

  return all
}

// ════════════════════════════════════════════════════════════
// ④ 敌方 AI（基于当前战场状态自适应，已有动态逻辑保持不变）
// ════════════════════════════════════════════════════════════

export function computeEnemySteps(units: Unit[]): GameStep[] {
  const aliveAllies  = units.filter(u => u.team === 'ally'  && u.hp > 0)
  const aliveEnemies = units.filter(u => u.team === 'enemy' && u.hp > 0)

  if (aliveAllies.length === 0 || aliveEnemies.length === 0) return []

  const boss       = units.find(u => u.id === 'boss')!
  const eliteLeft  = units.find(u => u.id === 'elite_left')!
  const eliteRight = units.find(u => u.id === 'elite_right')!
  const warrior    = aliveAllies.find(u => u.id === 'warrior')

  const steps: GameStep[] = []

  steps.push({
    delay: 0,
    mutation: mut.batch(mut.clearTargets(), mut.clearActions()),
    logMessage: '敌方回合  ·  开始',
    logType: 'phase',
    phaseLabel: '敌方回合',
  })

  let t = 200

  // ── BOSS 行动 ──
  if (boss.hp > 0) {
    if (boss.statuses.includes('frozen')) {
      steps.push({
        delay: t,
        mutation: mut.removeStatus('boss', 'frozen'),
        logMessage: '❄️ BOSS 从冻结中苏醒，本回合无法行动',
        logType: 'system',
      })
      t += 300
    } else {
    const bossRatio = boss.hp / boss.maxHp
    const isEnraged = bossRatio < 0.3
    const hasTaunt  = warrior?.statuses.includes('taunting')

    const sortedByHp  = [...aliveAllies].sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))
    const lowestHp    = sortedByHp[0]
    const attackTarget = hasTaunt && warrior
      ? warrior
      : (lowestHp.hp / lowestHp.maxHp < 0.3
          ? lowestHp
          : aliveAllies[Math.floor(Math.random() * aliveAllies.length)])

    const hasShield = attackTarget.statuses.includes('shielded')

    if (isEnraged) {
      const rageDmg = hasShield ? 280 : 560
      steps.push({
        delay: t,
        mutation: mut.batch(mut.setAction('boss', '狂暴打击！'), mut.setTarget(attackTarget.id)),
        logMessage: `💀 BOSS 进入狂暴状态！HP 剩余 ${Math.round(bossRatio * 100)}%`,
        logType: 'ai',
      })
      t += 400
      steps.push({
        delay: t,
        mutation: mut.batch(
          mut.hp(attackTarget.id, -rageDmg),
          hasShield ? mut.removeStatus(attackTarget.id, 'shielded') : mut.clearActions(),
        ),
        logMessage: `💀 BOSS「狂暴打击」！${attackTarget.name} 受到 ${rageDmg} 点伤害${hasShield ? '（护盾抵消一半）' : ''}`,
        logType: 'action',
      })
      t += 500
      if (bossRatio < 0.15) {
        steps.push({
          delay: t,
          mutation: mut.hpAoe('ally', -180),
          logMessage: '💀 BOSS 释放「横扫千军」！全队各受到 180 点伤害',
          logType: 'action',
        })
        t += 500
      }
    } else {
      const normalDmg = hasShield
        ? 130 + Math.floor(Math.random() * 40)
        : 240 + Math.floor(Math.random() * 80)
      const tauntNote = hasTaunt ? '（嘲讽锁定）' : ''
      steps.push({
        delay: t,
        mutation: mut.batch(mut.setTarget(attackTarget.id), mut.setAction('boss', `攻击 ${attackTarget.name}`)),
        logMessage: `💀 BOSS 锁定目标：${attackTarget.name}${tauntNote}`,
        logType: 'action',
      })
      t += 400
      steps.push({
        delay: t,
        mutation: mut.batch(
          mut.hp(attackTarget.id, -normalDmg),
          hasShield ? mut.removeStatus(attackTarget.id, 'shielded') : mut.clearActions(),
        ),
        logMessage: `💀 BOSS 普通攻击！${attackTarget.name} 受到 ${normalDmg} 点伤害${hasShield ? '（护盾消耗）' : ''}`,
        logType: 'action',
      })
      t += 450
    }
    } // end frozen else
  }

  // ── 左侧精英行动 ──
  if (eliteLeft.hp > 0) {
    if (eliteLeft.statuses.includes('frozen')) {
      steps.push({
        delay: t,
        mutation: mut.removeStatus('elite_left', 'frozen'),
        logMessage: '❄️ 左侧精英从冻结中苏醒，本回合无法行动',
        logType: 'system',
      })
      t += 300
    } else {
      const target    = aliveAllies[Math.floor(Math.random() * aliveAllies.length)]
      const dmg       = 140 + Math.floor(Math.random() * 60)
      const hasShield = target.statuses.includes('shielded')
      const actualDmg = hasShield ? Math.floor(dmg * 0.5) : dmg
      steps.push({
        delay: t,
        mutation: mut.batch(
          mut.setTarget(target.id),
          mut.setAction('elite_left', `突进 ${target.name}`),
          mut.hp(target.id, -actualDmg),
          hasShield ? mut.removeStatus(target.id, 'shielded') : mut.clearActions(),
        ),
        logMessage: `🗡️ 左侧精英突进！${target.name} 受到 ${actualDmg} 点伤害${hasShield ? '（护盾消耗）' : ''}`,
        logType: 'action',
      })
      t += 400
    }
  }

  // ── 右侧精英行动 ──
  if (eliteRight.hp > 0) {
    if (eliteRight.statuses.includes('frozen')) {
      steps.push({
        delay: t,
        mutation: mut.removeStatus('elite_right', 'frozen'),
        logMessage: '❄️ 右侧精英从冻结中苏醒，本回合无法行动',
        logType: 'system',
      })
      t += 300
    } else {
      const target    = aliveAllies[Math.floor(Math.random() * aliveAllies.length)]
      const dmg       = 100 + Math.floor(Math.random() * 50)
      const hasShield = target.statuses.includes('shielded')
      const actualDmg = hasShield ? Math.floor(dmg * 0.5) : dmg
      steps.push({
        delay: t,
        mutation: mut.batch(
          mut.setTarget(target.id),
          mut.setAction('elite_right', `远程攻击 ${target.name}`),
          mut.hp(target.id, -actualDmg),
          hasShield ? mut.removeStatus(target.id, 'shielded') : mut.clearActions(),
        ),
        logMessage: `🏹 右侧精英远程射击！${target.name} 受到 ${actualDmg} 点伤害${hasShield ? '（护盾消耗）' : ''}`,
        logType: 'action',
      })
      t += 350
    }
  }

  return steps
}

// ════════════════════════════════════════════════════════════
// ⑤ 判断 / 工具层
// ════════════════════════════════════════════════════════════

export type BattleOutcome = 'victory' | 'defeat' | 'ongoing'

export function checkOutcome(units: Unit[]): BattleOutcome {
  const allEnemiesDead = units.filter(u => u.team === 'enemy').every(u => u.hp <= 0)
  const allAlliesDead  = units.filter(u => u.team === 'ally' ).every(u => u.hp <= 0)
  if (allEnemiesDead) return 'victory'
  if (allAlliesDead)  return 'defeat'
  return 'ongoing'
}

const TEMP_STATUSES: UnitStatus[] = ['focused', 'retreating', 'taunting']

export function clearTempStatuses(units: Unit[]): Unit[] {
  return units.map(u => ({
    ...u,
    statuses: u.statuses.filter(s => !TEMP_STATUSES.includes(s)),
    isTarget: false,
    currentAction: undefined,
  }))
}
