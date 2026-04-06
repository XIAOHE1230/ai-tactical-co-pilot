// ─────────────────────────────────────────────────────────────
// lib/tacticalAI.ts  ·  AI战术解析核心：类型 + 数据 + 动作序列
// ─────────────────────────────────────────────────────────────

import { UnitStatus } from './gameData'
import { aiLog, phaseLog } from './logTemplates'

// ════════════════════════════════════════════════════════════
// 类型定义
// ════════════════════════════════════════════════════════════

export interface RoleAssignment {
  unitId: string
  unitName: string
  emoji: string
  action: string
  target: string
}

export interface Phase {
  phaseNum: number
  name: string
  actions: string[]
}

/** AI识别到的玩家意图 */
export interface AIIntent {
  raw: string          // 玩家原始指令（原文）
  recognized: string   // AI理解的完整意图
  intentTag: string    // 意图分类标签（如"序列控场"）
}

/** 当前战场形势评估 */
export interface ThreatEntry {
  unitId: string
  unitName: string
  level: 'critical' | 'high' | 'medium' | 'low'
  detail: string       // 威胁说明
}

export interface BattlefieldAssessment {
  threats: ThreatEntry[]
  teamStatus: string   // 我方整体状态
  aiJudgment: string   // AI核心判断（一句话，突出显示）
}

/** 执行理由与策略取舍 */
export interface ExecutionFeedback {
  bullets: string[]    // 执行理由列表（2-3条）
  tradeoff: string     // 策略取舍说明（主动说明代价）
}

// ── 动态战术计划（Claude 直接下达，本地验证后执行）──────────

/** 单个角色的本回合行动指令 */
export interface UnitPlan {
  skillId: string      // 技能 ID（严格限定为该角色拥有的技能）
  targetId: string     // 目标 ID（无目标技能传空字符串）
  actionDesc: string   // 简短行动描述（≤ 15字，用于角色分工面板）
}

/** 本回合完整战术计划（只含存活角色）*/
export interface TacticalPlan {
  warrior?: UnitPlan
  mage?: UnitPlan
  healer?: UnitPlan
}

/** 将 TacticalPlan 转换为 RoleAssignment[] 供 UI 显示 */
export function planToRoleAssignments(plan: TacticalPlan): RoleAssignment[] {
  const TARGET_NAMES: Record<string, string> = {
    warrior: '战士', mage: '法师', healer: '辅助',
    boss: 'BOSS', elite_left: '左侧精英', elite_right: '右侧精英',
    '': '—',
  }
  const UNIT_META: Record<string, { name: string; emoji: string }> = {
    warrior: { name: '战士', emoji: '⚔️' },
    mage:    { name: '法师', emoji: '🔮' },
    healer:  { name: '辅助', emoji: '✨' },
  }
  return (['warrior', 'mage', 'healer'] as const)
    .filter(id => plan[id] != null)
    .map(id => {
      const p    = plan[id]!
      const meta = UNIT_META[id]
      return {
        unitId:   id,
        unitName: meta.name,
        emoji:    meta.emoji,
        action:   p.actionDesc,
        target:   TARGET_NAMES[p.targetId] ?? p.targetId,
      }
    })
}

/** 完整AI战术解析结果 */
export interface TacticalAnalysis {
  strategy: string
  strategyTag: string  // 'BURST' | 'CONTROL' | 'SURVIVAL' | 'CUSTOM'
  objective: string    // 核心目标（一句话大字）
  priority?: string    // 可选

  intent: AIIntent
  assessment: BattlefieldAssessment
  feedback: ExecutionFeedback

  // 动态计划（在线时由 Claude 生成；离线时为空，回退到固定策略执行）
  plan?: TacticalPlan

  roleAssignments: RoleAssignment[]
  phases?: Phase[]     // 可选，离线回退时使用静态阶段数据

  // 仅离线回退使用（用于驱动 computePlayerSteps）
  caseType?: 'case1' | 'case2' | 'case3'
}

/** 驱动战场状态变化的单个动作 */
export interface GameAction {
  type:
    | 'set_target'
    | 'clear_targets'
    | 'add_status'
    | 'remove_status'
    | 'change_hp'
    | 'set_hp'
    | 'set_action'
    | 'set_phase'     // 触发阶段切换（更新页面currentPhase + 写phase日志）
    | 'log_only'
  unitId?: string
  statusValue?: UnitStatus
  hpDelta?: number
  hpValue?: number
  actionText?: string  // set_action
  phaseText?: string   // set_phase
  delay: number
  logMessage: string
  logType: 'action' | 'system' | 'ai' | 'phase'
}

// ════════════════════════════════════════════════════════════
// 指令解析
// ════════════════════════════════════════════════════════════

export function parseCommand(input: string): 'case1' | 'case2' | 'case3' {
  const t = input.toLowerCase()
  if (t.includes('保护') || t.includes('残血') || t.includes('救') ||
      t.includes('生存') || t.includes('危险') || t.includes('治疗队友'))
    return 'case3'
  if (t.includes('先控') || t.includes('先冻') ||
      (t.includes('控') && (t.includes('精英') || t.includes('左侧'))) ||
      (t.includes('控制') && t.includes('boss')))
    return 'case2'
  return 'case1'
}

// ════════════════════════════════════════════════════════════
// 三个Case的完整战术解析数据
// ════════════════════════════════════════════════════════════

export function getAnalysis(caseType: 'case1' | 'case2' | 'case3'): TacticalAnalysis {
  const map: Record<string, TacticalAnalysis> = {

    // ──────────────────────────────────────────────────────
    // Case 1：全员集火 BOSS
    // 决策思路：当前局面允许正面输出，无需分散资源
    // ──────────────────────────────────────────────────────
    case1: {
      caseType: 'case1',
      strategy: '单点爆发策略',
      strategyTag: 'BURST',
      objective: '全员集火 BOSS，快速击杀',
      priority: '最高优先级 · 输出最大化',
      plan: undefined,

      intent: {
        raw: '集火BOSS',
        recognized: '单点爆发：全员集中资源，以最短时间击杀最高价值目标',
        intentTag: '单点爆发',
      },

      assessment: {
        threats: [
          { unitId: 'boss',        unitName: 'BOSS',     level: 'high',   detail: '高血量持续施压，不尽快压血将承受持续磁伤' },
          { unitId: 'elite_left',  unitName: '左侧精英', level: 'medium', detail: '暂无突进迹象，短期内风险可接受' },
          { unitId: 'elite_right', unitName: '右侧精英', level: 'medium', detail: '远程干扰，对承伤单位影响有限' },
        ],
        teamStatus: '我方血量充足（均值 ≥ 80%），战士可稳定承伤，具备正面集火条件',
        aiJudgment: '当前局面允许全员集火，两侧精英威胁可暂时接受',
      },

      feedback: {
        bullets: [
          'BOSS 是战场最高威胁源，优先击杀可立即降低全场持续伤害压力',
          '全员集中单目标输出，预计 3-4 轮击杀，显著优于分散输出',
          '战士嘲讽可稳定锁定 BOSS 仇恨，辅助续血充裕，集火窗口安全',
        ],
        tradeoff: '暂不处理两侧精英，接受小量侧翼骚扰，换取最快击杀核心目标',
      },

      roleAssignments: [
        { unitId: 'warrior', unitName: '战士', emoji: '⚔️',
          action: '切换目标 BOSS，持续近战输出，嘲讽锁定仇恨防止输出单位被攻击',
          target: 'BOSS' },
        { unitId: 'mage', unitName: '法师', emoji: '🔮',
          action: '对 BOSS 连续释放「炎爆」，叠加燃烧 Debuff 拉高伤害乘区',
          target: 'BOSS' },
        { unitId: 'healer', unitName: '辅助', emoji: '✨',
          action: '维持战士奶量，提前为战士施加护盾防范 BOSS 爆发',
          target: '战士' },
      ],

      phases: [
        { phaseNum: 1, name: '目标锁定',
          actions: ['全员目标切换至 BOSS', '战士嘲讽锁定仇恨', '法师充能爆发技能'] },
        { phaseNum: 2, name: '集火爆发',
          actions: ['法师释放「炎爆」核心技能', '战士持续连击', '辅助护盾 + 持续治疗'] },
      ],
    },

    // ──────────────────────────────────────────────────────
    // Case 2：先控制左侧精英，再集火 BOSS
    // 决策思路：侧翼突进威胁 > 延迟集火损失，序列处理最优
    // ──────────────────────────────────────────────────────
    case2: {
      caseType: 'case2',
      strategy: '控制优先 · 分阶段打法',
      strategyTag: 'CONTROL',
      objective: '先冻结左侧精英，再集火 BOSS',
      priority: '分阶段执行 · 先控后打',
      plan: undefined,

      intent: {
        raw: '先控左侧精英，再集火BOSS',
        recognized: '序列控场：先消除侧翼高机动威胁，再集中资源输出核心目标',
        intentTag: '序列控场',
      },

      assessment: {
        threats: [
          { unitId: 'elite_left', unitName: '左侧精英', level: 'critical', detail: '下回合将突进后排，直接威胁法师/辅助等脆皮单位' },
          { unitId: 'boss',       unitName: 'BOSS',     level: 'high',     detail: '高持续威胁，但短暂延后集火的输出损失可控' },
          { unitId: 'elite_right',unitName: '右侧精英', level: 'low',      detail: '远程干扰，当前阶段优先级最低' },
        ],
        teamStatus: '法师法力充足，持有「冰霜禁锢」技能，是当前最优控制执行者',
        aiJudgment: '左侧精英突进造成的减员损失 > 延迟 1 轮集火 BOSS 的输出损失',
      },

      feedback: {
        bullets: [
          '左侧精英具有突进能力，下回合将直接威胁法师/辅助，造成后排减员风险',
          '法师持有「冰霜禁锢」，冻结后可立即切换输出 BOSS，技能资源利用率最优',
          '侧翼安全后全队无顾虑集火，综合效率比立即集火高出约 30-40%',
        ],
        tradeoff: '第一阶段主动放弃对 BOSS 的输出窗口，以 1 回合代价换取阵型长期安全',
      },

      roleAssignments: [
        { unitId: 'warrior', unitName: '战士', emoji: '⚔️',
          action: '阶段一移至左侧精英突进路线拦截 → 阶段二转向 BOSS 发动爆发输出',
          target: '左侧精英 → BOSS' },
        { unitId: 'mage', unitName: '法师', emoji: '🔮',
          action: '立即对左侧精英释放「冰霜禁锢」，冻结确认后切换 BOSS 追加 AOE',
          target: '左侧精英 → BOSS' },
        { unitId: 'healer', unitName: '辅助', emoji: '✨',
          action: '阶段一维持奶量待机关注后排安全 → 阶段二为战士施加护盾',
          target: '全队' },
      ],

      phases: [
        { phaseNum: 1, name: '控制阶段',
          actions: ['法师冰霜技能锁定左侧精英', '战士拦截突进路线', '辅助持续治疗待机'] },
        { phaseNum: 2, name: '集火阶段',
          actions: ['左侧精英冻结，侧翼威胁解除', '全员切换 BOSS', '法师追加冰霜 AOE'] },
      ],
    },

    // ──────────────────────────────────────────────────────
    // Case 3：保护残血队友
    // 决策思路：保全关键战力的长期价值 > 短期输出损失
    // ──────────────────────────────────────────────────────
    case3: {
      caseType: 'case3',
      strategy: '生存优先 · 保护策略',
      strategyTag: 'SURVIVAL',
      objective: '保护残血法师，切换生存模式',
      priority: '紧急切换 · 输出模式 → 生存优先',
      plan: undefined,

      intent: {
        raw: '保护残血队友',
        recognized: '紧急生存模式：优先保全濒死核心单位，切换阵型为防御态',
        intentTag: '生存保护',
      },

      assessment: {
        threats: [
          { unitId: 'mage',       unitName: '法师（友方）', level: 'critical', detail: 'HP 仅 15%，下回合大概率被击杀' },
          { unitId: 'boss',       unitName: 'BOSS',         level: 'high',     detail: '高持续威胁，当前优先级暂低于队友保护' },
          { unitId: 'elite_left', unitName: '左侧精英',     level: 'high',     detail: '仍具突进威胁，需战士嘲讽统一管控' },
        ],
        teamStatus: '法师血量危急，辅助法力充足，战士可立即发动全场嘲讽',
        aiJudgment: '法师若阵亡，失去控制 + 主要输出手，代价远高于 1-2 回合暂停进攻',
      },

      feedback: {
        bullets: [
          '法师 HP ≤ 15%，下回合敌方攻击将大概率造成阵亡，后续输出断档',
          '法师是队伍核心控制 + 输出手，阵亡将导致剩余战斗效率大幅下滑',
          '战士嘲讽可立即转移全场仇恨，为辅助续血创造 1-2 回合安全操作窗口',
        ],
        tradeoff: '暂停进攻约 1-2 回合，延迟击杀 BOSS，但保全战力完整性，综合收益为正',
      },

      roleAssignments: [
        { unitId: 'warrior', unitName: '战士', emoji: '⚔️',
          action: '释放「全场嘲讽」，将全部敌方仇恨锁定至自身，为脆皮创造生存空间',
          target: '全场仇恨' },
        { unitId: 'mage', unitName: '法师', emoji: '🔮',
          action: '立即后撤至安全区域，暂停主动输出，等待辅助续血后恢复进攻',
          target: '无（后撤保命）' },
        { unitId: 'healer', unitName: '辅助', emoji: '✨',
          action: '紧急切换目标至法师：先施加护盾吸收伤害，再持续治疗恢复血量',
          target: '法师（紧急优先）' },
      ],

      phases: [
        { phaseNum: 1, name: '危机响应',
          actions: ['触发保护协议（HP < 25%）', '战士全场嘲讽，仇恨转移', '辅助切换治疗目标至法师'] },
        { phaseNum: 2, name: '稳定阵型',
          actions: ['法师后撤脱离威胁范围', '辅助护盾 + 持续治疗', '战士承伤，待法师恢复后重启进攻'] },
      ],
    },
  }

  return map[caseType]
}

// ════════════════════════════════════════════════════════════
// 战场动作序列（驱动状态变化 + 日志 + 阶段切换）
// ════════════════════════════════════════════════════════════

export function getActionSequence(caseType: 'case1' | 'case2' | 'case3'): GameAction[] {
  switch (caseType) {

    // ── Case 1：全员集火 BOSS ────────────────────────────────
    case 'case1': return [
      { type: 'clear_targets', delay: 100, logMessage: '', logType: 'system' },

      // 阶段一进入
      { type: 'set_phase', phaseText: phaseLog.case1.phase1, delay: 250,
        logMessage: phaseLog.case1.phase1, logType: 'phase' },
      { type: 'log_only', delay: 350, logMessage: aiLog.case1.phaseOneCoord(), logType: 'ai' },

      { type: 'set_target',  unitId: 'boss',    delay: 550,
        logMessage: '⚔️ 战士锁定 BOSS，切换攻击目标', logType: 'action' },
      { type: 'set_action',  unitId: 'warrior', delay: 550,  actionText: '攻击 BOSS', logMessage: '', logType: 'system' },
      { type: 'add_status',  unitId: 'warrior', statusValue: 'focused', delay: 750,
        logMessage: '⚔️ 战士进入集中输出状态，嘲讽锁定 BOSS 仇恨', logType: 'action' },
      { type: 'set_action',  unitId: 'mage',    delay: 950,  actionText: '释放「炎爆」', logMessage: '', logType: 'system' },
      { type: 'add_status',  unitId: 'mage',    statusValue: 'focused', delay: 950,
        logMessage: '🔮 法师充能，准备对 BOSS 施放「炎爆」', logType: 'action' },
      { type: 'set_action',  unitId: 'healer',  delay: 950,  actionText: '为战士持续奶量', logMessage: '', logType: 'system' },

      // 阶段二进入
      { type: 'set_phase', phaseText: phaseLog.case1.phase2, delay: 1150,
        logMessage: phaseLog.case1.phase2, logType: 'phase' },
      { type: 'log_only', delay: 1250, logMessage: aiLog.case1.phaseTwoCoord(), logType: 'ai' },

      { type: 'change_hp', unitId: 'boss', hpDelta: -480, delay: 1450,
        logMessage: '⚔️ 战士发动「猛击」，BOSS 受到 480 点物理伤害', logType: 'action' },
      { type: 'change_hp', unitId: 'boss', hpDelta: -820, delay: 1850,
        logMessage: '🔮 「炎爆」命中！BOSS 受到 820 点魔法伤害，叠加燃烧效果', logType: 'action' },
      { type: 'add_status', unitId: 'warrior', statusValue: 'shielded', delay: 2150,
        logMessage: '✨ 辅助为战士施加「魔法护盾」，吸收下次伤害', logType: 'action' },
      { type: 'set_action', unitId: 'healer', delay: 2150, actionText: '护盾已施加', logMessage: '', logType: 'system' },
      { type: 'change_hp', unitId: 'boss', hpDelta: -350, delay: 2400,
        logMessage: '⚔️ 战士连击，BOSS 再受 350 点伤害', logType: 'action' },
      { type: 'change_hp', unitId: 'warrior', hpDelta: 120, delay: 2650,
        logMessage: '✨ 辅助治疗战士，恢复 120 HP', logType: 'action' },
      { type: 'log_only', delay: 2900, logMessage: aiLog.case1.evalComplete(), logType: 'ai' },
    ]

    // ── Case 2：先控左侧精英，再集火 BOSS ───────────────────
    case 'case2': return [
      { type: 'clear_targets', delay: 100, logMessage: '', logType: 'system' },

      // 阶段一进入
      { type: 'set_phase', phaseText: phaseLog.case2.phase1, delay: 250,
        logMessage: phaseLog.case2.phase1, logType: 'phase' },
      { type: 'log_only', delay: 350, logMessage: aiLog.case2.phaseOneCoord(), logType: 'ai' },

      { type: 'set_target',  unitId: 'elite_left', delay: 550,
        logMessage: '🔮 法师锁定左侧精英，「冰霜禁锢」蓄力中', logType: 'action' },
      { type: 'set_action',  unitId: 'warrior', delay: 650, actionText: '拦截突进路线', logMessage: '', logType: 'system' },
      { type: 'add_status',  unitId: 'warrior', statusValue: 'focused', delay: 750,
        logMessage: '⚔️ 战士移至左侧精英突进路线，准备拦截', logType: 'action' },
      { type: 'set_action',  unitId: 'mage', delay: 750, actionText: '冰霜禁锢蓄力', logMessage: '', logType: 'system' },
      { type: 'add_status',  unitId: 'elite_left', statusValue: 'frozen', delay: 1250,
        logMessage: '❄️ 「冰霜禁锢」命中！左侧精英被冻结，无法行动', logType: 'action' },
      { type: 'set_action',  unitId: 'elite_left', delay: 1250, actionText: '冻结，无法行动', logMessage: '', logType: 'system' },
      { type: 'change_hp',   unitId: 'elite_left', hpDelta: -420, delay: 1500,
        logMessage: '❄️ 冰霜持续伤害：左侧精英 -420 HP', logType: 'action' },

      // 阶段二进入
      { type: 'set_phase', phaseText: phaseLog.case2.phase2, delay: 1800,
        logMessage: phaseLog.case2.phase2, logType: 'phase' },
      { type: 'log_only', delay: 1900, logMessage: aiLog.case2.phaseTwoCoord(), logType: 'ai' },

      { type: 'clear_targets', delay: 2050, logMessage: '', logType: 'system' },
      { type: 'set_target',  unitId: 'boss', delay: 2200,
        logMessage: '⚔️ 战士转向 BOSS，全员目标切换', logType: 'action' },
      { type: 'set_action',  unitId: 'warrior', delay: 2200, actionText: '转向攻击 BOSS', logMessage: '', logType: 'system' },
      { type: 'set_action',  unitId: 'mage',    delay: 2400, actionText: '追加冰霜 AOE', logMessage: '', logType: 'system' },
      { type: 'add_status',  unitId: 'mage', statusValue: 'focused', delay: 2450,
        logMessage: '🔮 法师切换目标 BOSS，追加「冰霜新星」AOE', logType: 'action' },
      { type: 'change_hp', unitId: 'boss', hpDelta: -680, delay: 2800,
        logMessage: '🔮 「冰霜新星」命中 BOSS！受到 680 点冰系伤害', logType: 'action' },
      { type: 'change_hp', unitId: 'boss', hpDelta: -420, delay: 3150,
        logMessage: '⚔️ 战士爆发，BOSS 受到 420 点物理伤害', logType: 'action' },
      { type: 'add_status', unitId: 'warrior', statusValue: 'shielded', delay: 3400,
        logMessage: '✨ 辅助为战士施加护盾，进入稳定输出阶段', logType: 'action' },
      { type: 'log_only', delay: 3700, logMessage: aiLog.case2.evalComplete(), logType: 'ai' },
    ]

    // ── Case 3：保护残血队友 ─────────────────────────────────
    case 'case3': return [
      // 阶段一进入（并触发警报）
      { type: 'set_phase', phaseText: phaseLog.case3.phase1, delay: 150,
        logMessage: phaseLog.case3.phase1, logType: 'phase' },
      { type: 'log_only', delay: 250,
        logMessage: '⚠️ 系统警报：法师 HP ≤ 15%（90/600），触发紧急保护协议', logType: 'ai' },
      { type: 'log_only', delay: 600, logMessage: aiLog.case3.triggerAlert(), logType: 'ai' },

      { type: 'set_action',  unitId: 'warrior', delay: 950, actionText: '全场嘲讽，锁定仇恨', logMessage: '', logType: 'system' },
      { type: 'add_status',  unitId: 'warrior', statusValue: 'taunting', delay: 1000,
        logMessage: '⚔️ 战士释放「全场嘲讽」，所有仇恨锁定至战士', logType: 'action' },
      { type: 'log_only', delay: 1300, logMessage: aiLog.case3.phaseOneCoord(), logType: 'ai' },
      { type: 'set_action',  unitId: 'mage',    delay: 1350, actionText: '后撤，脱离威胁', logMessage: '', logType: 'system' },
      { type: 'add_status',  unitId: 'mage', statusValue: 'retreating', delay: 1400,
        logMessage: '🔮 法师开始后撤，脱离近战攻击范围', logType: 'action' },
      { type: 'set_target',  unitId: 'mage', delay: 1650,
        logMessage: '✨ 辅助切换治疗目标至法师（紧急优先级）', logType: 'action' },
      { type: 'set_action',  unitId: 'healer', delay: 1650, actionText: '紧急治疗法师', logMessage: '', logType: 'system' },
      { type: 'add_status',  unitId: 'mage', statusValue: 'shielded', delay: 2050,
        logMessage: '✨ 辅助为法师施加「紧急护盾」，吸收下次伤害', logType: 'action' },

      // 阶段二进入
      { type: 'set_phase', phaseText: phaseLog.case3.phase2, delay: 2350,
        logMessage: phaseLog.case3.phase2, logType: 'phase' },
      { type: 'log_only', delay: 2450, logMessage: aiLog.case3.phaseTwoCoord(), logType: 'ai' },

      { type: 'change_hp', unitId: 'mage', hpDelta: 200, delay: 2650,
        logMessage: '✨ 「治愈之光」，法师恢复 200 HP', logType: 'action' },
      { type: 'change_hp', unitId: 'mage', hpDelta: 160, delay: 3000,
        logMessage: '✨ 持续治疗生效，法师再恢复 160 HP', logType: 'action' },
      { type: 'remove_status', unitId: 'mage', statusValue: 'low_hp', delay: 3150, logMessage: '', logType: 'system' },
      { type: 'set_action',    unitId: 'mage', delay: 3200, actionText: '脱离危险，待命', logMessage: '', logType: 'system' },
      { type: 'log_only', delay: 3400, logMessage: aiLog.case3.evalComplete(), logType: 'ai' },
    ]
  }
}
