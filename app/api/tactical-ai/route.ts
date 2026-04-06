// ─────────────────────────────────────────────────────────────
// app/api/tactical-ai/route.ts  ·  战术 AI 分析接口（动态计划版）
//
// 接收：{ command, units, turn }
// 返回：{ ok, plan, strategy, strategyTag, objective, intent, assessment, feedback }
//
// 核心变更：Claude 不再输出 caseType 分类标签，
// 而是直接为每个存活角色指定 skillId + targetId，
// 本地对 plan 做合法性校验后传给 computePlanSteps 执行。
// ─────────────────────────────────────────────────────────────

import Anthropic from '@anthropic-ai/sdk'
import { NextResponse } from 'next/server'
import type { Unit, UnitStatus } from '@/lib/gameData'

const client = new Anthropic()

// ════════════════════════════════════════════════════════════
// System Prompt
// 核心：告知 Claude 精确的 skillId / targetId 枚举，
// 要求直接输出可执行的 plan，而非分类标签。
// ════════════════════════════════════════════════════════════

const SYSTEM_PROMPT = `你是回合制战术游戏《AI战术副官》的战术规划模块。
每回合你会收到当前战场快照和玩家自然语言指令，你需要：
① 理解玩家意图
② 评估当前战场形势
③ 为每个存活的我方角色选择本回合的技能和目标
④ 输出结构化 JSON——该 JSON 将直接驱动游戏角色执行动作

## 单位档案

### 我方（team: ally）
| ID      | 名称 | 初始HP |
|---------|------|--------|
| warrior | 战士 | 1000   |
| mage    | 法师 | 800    |
| healer  | 辅助 | 800    |

### 敌方（team: enemy）
| ID          | 名称     | 初始HP |
|-------------|----------|--------|
| boss        | BOSS     | 2500   |
| elite_left  | 左侧精英 | 1200   |
| elite_right | 右侧精英 | 1200   |

## 技能表（必须使用以下精确 skillId）

### warrior（战士）
| skillId         | 技能名   | 效果                                               | targetId 规则             |
|-----------------|----------|----------------------------------------------------|---------------------------|
| warrior_attack  | 猛击     | 对单个敌人造成 340 物理伤害；目标有护盾则减半       | 必填：存活敌人 ID          |
| warrior_defend  | 铁甲防御 | 为自身施加护盾，下次受伤减半                       | 填空字符串 ""              |

### mage（法师）
| skillId       | 技能名     | 效果                                                     | targetId 规则  |
|---------------|------------|----------------------------------------------------------|----------------|
| mage_aoe      | 炎爆       | 对所有存活敌人各造成 220 魔法伤害（穿透护盾）           | 填空字符串 ""  |
| mage_control  | 冰霜禁锢   | 指定两个存活且未冻结的敌人，各造成 150 冰系伤害并冻结（下回合跳过行动） | 填 "id1,id2"，英文逗号分隔两个目标，如 "boss,elite_left"；若只有一个合法目标可填单个 ID |

### healer（辅助）
| skillId      | 技能名   | 效果                              | targetId 规则            |
|--------------|----------|-----------------------------------|--------------------------|
| healer_heal  | 治愈之光 | 治疗单个我方单位，恢复 380 HP     | 必填：存活我方单位 ID     |
| healer_buff  | 战斗强化 | 为单个我方单位施加护盾，减半下次受伤 | 必填：存活我方单位 ID   |

## targetId 合法值

| 技能                         | targetId 格式                                   |
|------------------------------|-------------------------------------------------|
| warrior_attack               | 单个存活敌人 ID：boss / elite_left / elite_right |
| warrior_defend / mage_aoe    | 空字符串 ""                                      |
| mage_control                 | 两个存活且未冻结敌人 ID，英文逗号分隔，如 "boss,elite_left" |
| healer_heal / healer_buff    | 单个存活我方 ID：warrior / mage / healer          |

## 状态效果语义

| 状态       | 含义                                  |
|------------|---------------------------------------|
| frozen     | 本回合跳过行动，结束时解除             |
| shielded   | 下次受伤减半，消耗后移除               |
| low_hp     | HP < 25%，濒死警报                    |

## 策略建议（参考，最终由你结合战场状态和玩家意图决定）

- 集火爆发（BURST）：战士猛击 + 法师炎爆 + 辅助护盾战士——适合我方均值 HP ≥ 55% 且无成员濒死
- 控制压制（CONTROL）：法师冰霜禁锢 + 战士猛击 + 辅助视血量选择——适合有未冻结精英存活且我方均值 HP ≥ 40%
- 生存保护（SURVIVAL）：战士铁甲防御 + 法师炎爆 + 辅助治疗最低血量——适合任意我方成员濒死或均值 HP < 40%
- 如玩家指令有明确偏好（如"先控制精英"），优先尊重指令意图

## 死亡处理规则

- plan 中只包含 HP > 0 的存活角色
- 已死亡角色（HP ≤ 0）不得出现在 plan 中
- warrior_attack 的 targetId 必须是 HP > 0 的敌方单位
- healer 技能的 targetId 必须是 HP > 0 的我方单位

## 输出格式

仅返回合法 JSON，不含任何 markdown 代码块、注释或多余文字：

{
  "strategy": "策略名称（≤ 12字）",
  "strategyTag": "BURST | CONTROL | SURVIVAL | CUSTOM",
  "objective": "本回合核心目标（≤ 20字）",
  "intent": {
    "raw": "玩家原始指令（原文）",
    "recognized": "AI完整理解（≤ 20字）",
    "intentTag": "两字标签（集火 | 控场 | 保命 | 爆发 | 续血 | 清场）"
  },
  "assessment": {
    "threats": [
      {
        "unitId": "boss | elite_left | elite_right",
        "unitName": "BOSS | 左侧精英 | 右侧精英",
        "level": "critical | high | medium | low",
        "detail": "威胁说明（≤ 15字，结合当前 HP 和状态）"
      }
    ],
    "teamStatus": "我方整体状态（≤ 25字）",
    "aiJudgment": "核心判断（≤ 35字，说明选择该方案的决定性原因）"
  },
  "feedback": {
    "bullets": [
      "执行理由1（≤ 20字，结合具体数值）",
      "执行理由2（≤ 20字，结合具体数值）",
      "执行理由3（≤ 20字，结合具体数值）"
    ],
    "tradeoff": "策略取舍（≤ 25字）"
  },
  "plan": {
    "warrior": { "skillId": "warrior_attack | warrior_defend", "targetId": "...", "actionDesc": "≤15字行动描述" },
    "mage":    { "skillId": "mage_aoe | mage_control",         "targetId": "mage_aoe时填\"\" | mage_control时填\"id1,id2\"", "actionDesc": "≤15字行动描述" },
    "healer":  { "skillId": "healer_heal | healer_buff",       "targetId": "...", "actionDesc": "≤15字行动描述" }
  }
}

注意：
- plan 只包含存活角色（HP > 0），死亡角色直接省略对应键
- threats 只包含 HP > 0 的存活敌方单位，按威胁等级从高到低排序
- skillId 必须使用上表中的精确字符串，不得自造`

// ════════════════════════════════════════════════════════════
// User Prompt 构建：结构化战场快照
// ════════════════════════════════════════════════════════════

function hpBar(hp: number, maxHp: number): string {
  const filled = Math.round((hp / maxHp) * 10)
  return '█'.repeat(filled) + '░'.repeat(10 - filled)
}

const STATUS_NOTES: Record<UnitStatus, string> = {
  frozen:     '已冻结·本回合跳过',
  shielded:   '有护盾·下次伤害减半',
  focused:    '集中输出',
  retreating: '已后撤',
  taunting:   '嘲讽中·敌方必须攻击',
  low_hp:     '⚠ 濒死警报',
}

function enemyThreatHint(u: Unit): string {
  if (u.hp <= 0) return '已死亡'
  if (u.statuses.includes('frozen')) return '冻结中·本回合无威胁'
  const pct = u.hp / u.maxHp
  if (u.id === 'boss') {
    if (pct > 0.6) return '★★★★★ 高危'
    if (pct > 0.3) return '★★★★☆ 中危·持续施压'
    return '★★★☆☆ 进入狂暴·危险'
  }
  if (pct > 0.5) return '★★★☆☆ 活跃·有威胁'
  if (pct > 0.2) return '★★☆☆☆ 削弱·威胁降低'
  return '★☆☆☆☆ 濒死·优先清除'
}

function formatBattleState(units: Unit[], turn: number, command: string): string {
  const allies  = units.filter(u => u.team === 'ally')
  const enemies = units.filter(u => u.team === 'enemy')

  const aliveAllies    = allies.filter(u => u.hp > 0)
  const avgAllyHpPct   = aliveAllies.length
    ? Math.round(aliveAllies.reduce((s, u) => s + u.hp / u.maxHp, 0) / aliveAllies.length * 100)
    : 0
  const criticalAllies = allies.filter(u => u.statuses.includes('low_hp'))
  const aliveEnemies   = enemies.filter(u => u.hp > 0)
  const frozenEnemies  = aliveEnemies.filter(u => u.statuses.includes('frozen'))

  const lines: string[] = [
    `══════════════════════════════`,
    `回合：第 ${turn} 回合`,
    `══════════════════════════════`,
    '',
    '【我方队伍】',
    `存活：${aliveAllies.length}/${allies.length}  均值HP：${avgAllyHpPct}%${criticalAllies.length ? `  ⚠ 濒死成员：${criticalAllies.map(u => u.name).join('、')}` : ''}`,
    '',
  ]

  for (const u of allies) {
    const pct  = Math.round(u.hp / u.maxHp * 100)
    const bar  = hpBar(u.hp, u.maxHp)
    const dead = u.hp <= 0
    lines.push(`${u.name} [${u.id}]${dead ? '  💀 已死亡（不可选入 plan）' : ''}`)
    lines.push(`  HP: ${u.hp}/${u.maxHp} (${pct}%)  [${bar}]`)
    if (u.statuses.length) {
      lines.push(`  状态: ${u.statuses.map(s => STATUS_NOTES[s]).join('  |  ')}`)
    }
    lines.push('')
  }

  lines.push('【敌方单位】')
  lines.push(`存活：${aliveEnemies.length}/${enemies.length}${frozenEnemies.length ? `  冻结中：${frozenEnemies.map(u => u.name).join('、')}（本回合跳过）` : ''}`)
  lines.push('')

  for (const u of enemies) {
    const pct  = Math.round(u.hp / u.maxHp * 100)
    const bar  = hpBar(u.hp, u.maxHp)
    const dead = u.hp <= 0
    lines.push(`${u.name} [${u.id}]${dead ? '  💀 已死亡（不可作为 targetId）' : ''}`)
    lines.push(`  HP: ${u.hp}/${u.maxHp} (${pct}%)  [${bar}]`)
    lines.push(`  威胁：${dead ? '已死亡' : enemyThreatHint(u)}`)
    if (u.statuses.length) {
      lines.push(`  状态: ${u.statuses.map(s => STATUS_NOTES[s]).join('  |  ')}`)
    }
    lines.push('')
  }

  lines.push('【玩家指令】')
  lines.push(`"${command}"`)

  return lines.join('\n')
}

// ════════════════════════════════════════════════════════════
// 服务端 plan 校验
//
// 确保每个 skillId 属于对应角色，targetId 指向存活单位。
// 若 Claude 返回非法值，自动修正而非直接报错，
// 保证后端校验通过的 plan 对 computePlanSteps 是安全的。
// ════════════════════════════════════════════════════════════

const UNIT_SKILLS: Record<string, string[]> = {
  warrior: ['warrior_attack', 'warrior_defend'],
  mage:    ['mage_aoe', 'mage_control'],
  healer:  ['healer_heal', 'healer_buff'],
}
// 需要敌方目标的技能
const NEEDS_ENEMY_TARGET = new Set(['warrior_attack'])
// 需要我方目标的技能
const NEEDS_ALLY_TARGET  = new Set(['healer_heal', 'healer_buff'])

interface RawUnitPlan { skillId?: unknown; targetId?: unknown; actionDesc?: unknown }

function validatePlan(
  rawPlan: Record<string, RawUnitPlan>,
  units: Unit[]
): Record<string, { skillId: string; targetId: string; actionDesc: string }> {
  const aliveEnemyIds = units.filter(u => u.team === 'enemy' && u.hp > 0).map(u => u.id)
  const aliveAllyIds  = units.filter(u => u.team === 'ally'  && u.hp > 0).map(u => u.id)

  const result: Record<string, { skillId: string; targetId: string; actionDesc: string }> = {}

  for (const unitId of ['warrior', 'mage', 'healer']) {
    const raw = rawPlan[unitId]
    if (!raw) continue

    // 死亡角色不得出现在 plan 中
    const unit = units.find(u => u.id === unitId)
    if (!unit || unit.hp <= 0) continue

    // skillId 合法性修正
    const validSkills = UNIT_SKILLS[unitId]
    const skillId = typeof raw.skillId === 'string' && validSkills.includes(raw.skillId)
      ? raw.skillId
      : validSkills[0]   // 非法时取第一个默认技能

    // targetId 合法性修正
    const rawTarget = typeof raw.targetId === 'string' ? raw.targetId : ''
    let targetId = rawTarget

    if (NEEDS_ENEMY_TARGET.has(skillId)) {
      // warrior_attack：单个存活敌人
      if (!aliveEnemyIds.includes(rawTarget)) {
        targetId = aliveEnemyIds[0] ?? ''
      }
    } else if (skillId === 'mage_control') {
      // 冰霜禁锢：允许 "id1,id2" 格式指定最多两个存活敌人，
      // 过滤掉无效/已死 ID；若全无效则传空串（执行层自动选）
      const ids = rawTarget.split(',').map(s => s.trim()).filter(Boolean)
      const validIds = ids.filter(id => aliveEnemyIds.includes(id))
      targetId = validIds.slice(0, 2).join(',')   // 最多保留 2 个
    } else if (NEEDS_ALLY_TARGET.has(skillId)) {
      // healer 技能：单个存活我方
      if (!aliveAllyIds.includes(rawTarget)) {
        targetId = aliveAllyIds[0] ?? ''
      }
    } else {
      // warrior_defend / mage_aoe：无目标，强制清空
      targetId = ''
    }

    result[unitId] = {
      skillId,
      targetId,
      actionDesc: typeof raw.actionDesc === 'string' ? raw.actionDesc.slice(0, 20) : '',
    }
  }

  return result
}

// ════════════════════════════════════════════════════════════
// POST handler
// ════════════════════════════════════════════════════════════

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const { command, units, turn } = body as {
      command: string
      units:   Unit[]
      turn:    number
    }

    const userContent = formatBattleState(units, turn, command)

    const message = await client.messages.create({
      model:      'claude-sonnet-4-6',
      max_tokens: 1200,
      system:     SYSTEM_PROMPT,
      messages:   [{ role: 'user', content: userContent }],
    })

    const raw = message.content[0].type === 'text' ? message.content[0].text : ''

    // 兼容 Claude 偶尔输出 markdown 代码块
    const jsonStr = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim()

    const parsed = JSON.parse(jsonStr)

    // 校验并修正 plan
    const validatedPlan = validatePlan(
      (parsed.plan ?? {}) as Record<string, RawUnitPlan>,
      units
    )

    if (Object.keys(validatedPlan).length === 0) {
      throw new Error('plan is empty after validation — no alive units or all skills invalid')
    }

    return NextResponse.json({
      ok:          true,
      strategy:    parsed.strategy    ?? '动态策略',
      strategyTag: parsed.strategyTag ?? 'CUSTOM',
      objective:   parsed.objective   ?? '',
      intent:      parsed.intent,
      assessment:  parsed.assessment,
      feedback:    parsed.feedback,
      plan:        validatedPlan,
    })

  } catch (err) {
    console.error('[tactical-ai API]', err)
    return NextResponse.json(
      { ok: false, error: String(err) },
      { status: 500 }
    )
  }
}
