// ─────────────────────────────────────────────────────────────
// app/page.tsx  ·  回合制战斗调度器
//
// 状态设计：
//   units       — 战场单位（通过 unitsRef 避免 setTimeout stale closure）
//   battlePhase — 战斗阶段状态机
//   turn        — 回合计数器
//   analysis    — AI 战术解析结果（用于右侧面板）
//
// 回合流程：
//   idle → ai_analyzing → player_acting → enemy_acting → idle
//                                         ↓              ↓
//                                       victory        defeat
// ─────────────────────────────────────────────────────────────

'use client'

import { useState, useCallback, useRef } from 'react'
import BattleField from '@/components/BattleField'
import AIAnalysis from '@/components/AIAnalysis'
import ExecutionLog from '@/components/ExecutionLog'
import CommandInput from '@/components/CommandInput'
import { Unit, LogEntry, INITIAL_UNITS } from '@/lib/gameData'
import { parseCommand, getAnalysis, planToRoleAssignments, TacticalAnalysis } from '@/lib/tacticalAI'
import { systemLog } from '@/lib/logTemplates'
import {
  GameStep,
  computePlayerSteps,
  computePlanSteps,
  computeSkillSteps,
  computeEnemySteps,
  checkOutcome,
  clearTempStatuses,
} from '@/lib/battleEngine'
import { Skill } from '@/lib/manualSkills'

// 战斗阶段类型
type BattlePhase =
  | 'idle'          // 等待玩家输入
  | 'ai_analyzing'  // AI 解析中（分步 loading）
  | 'player_acting' // 玩家回合动画执行中
  | 'enemy_acting'  // 敌方回合动画执行中
  | 'victory'       // 胜利
  | 'defeat'        // 失败

// 深拷贝初始单位
const makeInitialUnits = () => INITIAL_UNITS.map(u => ({ ...u }))

export default function HomePage() {
  // ── 战场状态 ──────────────────────────────────────────────
  const [units,         setUnitsState]  = useState<Unit[]>(makeInitialUnits())
  const unitsRef = useRef<Unit[]>(makeInitialUnits()) // 避免 setTimeout stale closure

  // units 更新时同步 ref（保证 enemy turn 拿到最新状态）
  const updateUnits = useCallback((fn: (prev: Unit[]) => Unit[]) => {
    setUnitsState(prev => {
      const next = fn(prev)
      unitsRef.current = next
      return next
    })
  }, [])

  // ── 战斗元数据 ────────────────────────────────────────────
  const [battlePhase,    setBattlePhase]    = useState<BattlePhase>('idle')
  const [turn,           setTurn]           = useState(1)
  const [currentPhase,   setCurrentPhase]   = useState<string | null>(null)
  const [activeCaseType, setActiveCaseType] = useState<'case1' | 'case2' | 'case3' | null>(null)
  const [analysis,       setAnalysis]       = useState<TacticalAnalysis | null>(null)
  const [analyzingStep,  setAnalyzingStep]  = useState<0|1|2|3>(0)

  // ── 游戏模式 + 手动回合队列 ──────────────────────────────
  const [gameMode,       setGameMode]       = useState<'ai' | 'manual'>('ai')
  // 等待玩家在战场选目标的技能（目标选中后入队列）
  const [targetingSkill, setTargetingSkill] = useState<Skill | null>(null)
  // 本回合行动队列：每个单位最多1条，key = unitId
  const [actionQueue,    setActionQueue]    = useState<{ skill: Skill; targetId: string }[]>([])

  // ── 日志 ──────────────────────────────────────────────────
  const [logs, setLogs] = useState<LogEntry[]>([])
  const logIdRef = useRef(0)

  const addLog = useCallback((message: string, type: LogEntry['type']) => {
    if (!message) return
    const now = new Date()
    const ts  = `${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`
    setLogs(prev => [
      { id: String(logIdRef.current++), timestamp: ts, message, type },
      ...prev,
    ].slice(0, 100))
  }, [])

  // ── 执行一组 GameStep（统一调度器）────────────────────────
  // 返回所有 step 结束时的 maxDelay
  const dispatchSteps = useCallback((steps: GameStep[]): number => {
    steps.forEach(step => {
      setTimeout(() => {
        if (step.mutation)   updateUnits(step.mutation)
        if (step.phaseLabel) setCurrentPhase(step.phaseLabel)
        if (step.logMessage) addLog(step.logMessage, step.logType)
      }, step.delay)
    })
    return steps.length ? Math.max(...steps.map(s => s.delay)) : 0
  }, [updateUnits, addLog])

  // ════════════════════════════════════════════════════════
  // 玩家指令入口（完整回合流程，API + 本地 mock 双路）
  // ════════════════════════════════════════════════════════
  const executeCommand = useCallback(async (command: string) => {
    if (battlePhase !== 'idle') return

    const startAt = Date.now()

    // 1. 开始 AI 解析动画
    setBattlePhase('ai_analyzing')
    addLog(systemLog.commandReceived(command), 'system')

    setAnalyzingStep(1)
    addLog('🔍 正在读取战场状态...', 'ai')
    setTimeout(() => { setAnalyzingStep(2); addLog('⚙️ 正在分析战术态势...', 'ai') }, 230)
    setTimeout(() => { setAnalyzingStep(3); addLog('📋 正在生成执行方案...', 'ai') }, 460)

    // 2. 调用 Anthropic API（与动画并行）
    // usePlan=true → computePlanSteps；usePlan=false → computePlayerSteps（离线回退）
    let usePlan   = false
    let result: TacticalAnalysis
    // 离线回退时使用的 caseType
    let fallbackCaseType: 'case1' | 'case2' | 'case3' = 'case1'

    try {
      const res = await fetch('/api/tactical-ai', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ command, units: unitsRef.current, turn }),
      })
      const data = await res.json()

      if (!data.ok) throw new Error(data.error ?? 'API error')

      // 在线路径：Claude 直接返回 plan + 所有显示字段
      usePlan = true
      result = {
        strategy:    data.strategy    ?? '动态策略',
        strategyTag: data.strategyTag ?? 'CUSTOM',
        objective:   data.objective   ?? '',
        intent:      data.intent,
        assessment:  data.assessment,
        feedback:    data.feedback,
        plan:        data.plan,
        // 从 plan 派生角色分工（供 AIAnalysis 面板显示）
        roleAssignments: planToRoleAssignments(data.plan ?? {}),
      }
      addLog('🤖 [Claude] 战术计划生成完成', 'ai')
    } catch (err) {
      // API 失败 → 降级到本地关键词匹配 + 固定策略执行
      console.warn('[tactical-ai] API failed, using local fallback:', err)
      usePlan          = false
      fallbackCaseType = parseCommand(command)
      result           = getAnalysis(fallbackCaseType)
      addLog('⚙️ [本地] 指令解析完成（离线模式）', 'ai')
    }

    // 3. 确保动画至少播放 720ms
    const elapsed = Date.now() - startAt
    if (elapsed < 720) {
      await new Promise<void>(resolve => setTimeout(resolve, 720 - elapsed))
    }

    // 4. 展示分析结果 → 进入玩家回合
    setAnalysis(result)
    setActiveCaseType(result.caseType ?? null as 'case1' | 'case2' | 'case3' | null)
    setAnalyzingStep(0)
    addLog(systemLog.analysisComplete(result.strategy), 'ai')

    setBattlePhase('player_acting')
    updateUnits(clearTempStatuses)

    // 5. 执行玩家动作序列
    //    在线：用 Claude 生成的 plan 驱动；离线：走固定 caseType 策略
    const playerSteps = usePlan && result.plan
      ? computePlanSteps(result.plan, unitsRef.current)
      : computePlayerSteps(fallbackCaseType, unitsRef.current)
    const playerMaxDelay = dispatchSteps(playerSteps)

    // 6. 玩家回合结束 → 检查胜利 → 敌方回合
    setTimeout(() => {
      const outcome = checkOutcome(unitsRef.current)

      if (outcome === 'victory') {
        setBattlePhase('victory')
        setCurrentPhase('战斗胜利！')
        addLog('🏆 所有敌方单位已被消灭！战斗胜利！', 'phase')
        addLog(`🤖 [AI] 战斗完成，共用 ${turn} 回合`, 'ai')
        return
      }

      // 7. 敌方回合
      setBattlePhase('enemy_acting')
      addLog('', 'system')
      const enemySteps    = computeEnemySteps(unitsRef.current)
      const enemyMaxDelay = dispatchSteps(enemySteps)

      // 8. 敌方回合结束 → 检查结果 → 下一回合
      setTimeout(() => {
        const finalOutcome = checkOutcome(unitsRef.current)

        if (finalOutcome === 'defeat') {
          setBattlePhase('defeat')
          setCurrentPhase('战斗失败')
          addLog('💀 队伍全灭，战斗失败', 'phase')
          return
        }

        setTurn(t => t + 1)
        setBattlePhase('idle')
        setCurrentPhase(null)
        updateUnits(prev => prev.map(u => ({ ...u, isTarget: false, currentAction: undefined })))
        addLog(`── 第 ${turn} 回合结束，等待下一步指令 ──`, 'system')

      }, enemyMaxDelay + 800)

    }, playerMaxDelay + 800)

  }, [battlePhase, turn, dispatchSteps, updateUnits, addLog])

  // ════════════════════════════════════════════════════════
  // 手动模式：技能入队 → 目标选择 → 执行整队回合
  // ════════════════════════════════════════════════════════

  // 点击技能：无目标类型直接入队；需要目标则进入目标选择
  const handleSkillSelect = useCallback((skill: Skill) => {
    if (battlePhase !== 'idle') return
    if (skill.targetType === 'all_enemies' || skill.targetType === 'two_enemies' || skill.targetType === 'self') {
      // 直接入队（替换同 unitId 的旧行动）
      setActionQueue(prev => [
        ...prev.filter(a => a.skill.unitId !== skill.unitId),
        { skill, targetId: '' },
      ])
    } else {
      setTargetingSkill(skill)
    }
  }, [battlePhase])

  // 点击战场单位：确认目标，把技能入队
  const handleTargetSelect = useCallback((unitId: string) => {
    if (!targetingSkill) return
    setActionQueue(prev => [
      ...prev.filter(a => a.skill.unitId !== targetingSkill.unitId),
      { skill: targetingSkill, targetId: unitId },
    ])
    setTargetingSkill(null)
  }, [targetingSkill])

  // 取消目标选择
  const handleCancelSkill = useCallback(() => setTargetingSkill(null), [])

  // 移除队列中某单位的行动
  const handleCancelQueued = useCallback((unitId: string) => {
    setActionQueue(prev => prev.filter(a => a.skill.unitId !== unitId))
  }, [])

  // 执行本回合：依次播放队列技能，然后触发敌方回合
  const executeManualRound = useCallback(() => {
    if (battlePhase !== 'idle' || actionQueue.length === 0) return

    const queue = [...actionQueue]
    // 按固定顺序执行：战士 → 法师 → 辅助
    const ORDER = ['warrior', 'mage', 'healer']
    queue.sort((a, b) => ORDER.indexOf(a.skill.unitId) - ORDER.indexOf(b.skill.unitId))

    setBattlePhase('player_acting')
    setActiveCaseType(null)
    setAnalysis(null)
    setActionQueue([])

    addLog(`🎮 [手动] 本回合 ${queue.length} 个角色行动`, 'system')
    updateUnits(clearTempStatuses)

    // 串联所有技能步骤（每个技能动画结束后 600ms 间隔）
    let offset = 0
    const snapshot = unitsRef.current
    for (const action of queue) {
      const steps = computeSkillSteps(action.skill, action.targetId, snapshot)
      if (steps.length === 0) continue
      const shifted = steps.map(s => ({ ...s, delay: s.delay + offset }))
      dispatchSteps(shifted)
      offset += Math.max(...steps.map(s => s.delay)) + 600
    }
    const totalPlayerDelay = offset

    // 玩家回合结束 → 胜利检查 → 敌方回合
    setTimeout(() => {
      const outcome = checkOutcome(unitsRef.current)
      if (outcome === 'victory') {
        setBattlePhase('victory')
        setCurrentPhase('战斗胜利！')
        addLog('🏆 所有敌方单位已被消灭！战斗胜利！', 'phase')
        addLog(`🎮 [手动] 战斗完成，共用 ${turn} 回合`, 'ai')
        return
      }

      setBattlePhase('enemy_acting')
      addLog('', 'system')
      const enemySteps    = computeEnemySteps(unitsRef.current)
      const enemyMaxDelay = dispatchSteps(enemySteps)

      setTimeout(() => {
        const finalOutcome = checkOutcome(unitsRef.current)
        if (finalOutcome === 'defeat') {
          setBattlePhase('defeat')
          setCurrentPhase('战斗失败')
          addLog('💀 队伍全灭，战斗失败', 'phase')
          return
        }
        setTurn(t => t + 1)
        setBattlePhase('idle')
        setCurrentPhase(null)
        updateUnits(prev => prev.map(u => ({ ...u, isTarget: false, currentAction: undefined })))
        addLog(`── 第 ${turn} 回合结束，等待下一步指令 ──`, 'system')
      }, enemyMaxDelay + 800)

    }, totalPlayerDelay + 800)
  }, [battlePhase, actionQueue, turn, dispatchSteps, updateUnits, addLog])

  // ── 重新开始战斗 ──────────────────────────────────────────
  const restartBattle = useCallback(() => {
    const fresh = makeInitialUnits()
    setUnitsState(fresh)
    unitsRef.current = fresh
    setBattlePhase('idle')
    setTurn(1)
    setCurrentPhase(null)
    setActiveCaseType(null)
    setAnalysis(null)
    setAnalyzingStep(0)
    setTargetingSkill(null)
    setActionQueue([])
    setLogs([])
    logIdRef.current = 0
    addLog('⚙️ 战斗已重置，准备开始新一轮战斗', 'system')
  }, [addLog])

  // ─────────────────────────────────────────────────────────
  // 渲染
  // ─────────────────────────────────────────────────────────
  const isExecuting = battlePhase === 'player_acting' || battlePhase === 'enemy_acting'
  const isAnalyzing = battlePhase === 'ai_analyzing'

  return (
    <div className="h-screen bg-[#080c14] text-gray-100 font-mono flex flex-col overflow-hidden">

      {/* ── 顶部标题栏 ── */}
      <header className="border-b border-[#1a2540] bg-[#04060c] px-5 py-2 flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className={[
            'w-2 h-2 rounded-full transition-all duration-300',
            isAnalyzing || isExecuting
              ? 'bg-orange-400 shadow-[0_0_10px_rgba(251,146,60,1)] animate-pulse'
              : battlePhase === 'victory' ? 'bg-yellow-400 shadow-[0_0_10px_rgba(250,204,21,0.9)]'
              : battlePhase === 'defeat'  ? 'bg-red-500    shadow-[0_0_10px_rgba(239,68,68,0.9)]'
              : 'bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]',
          ].join(' ')} />
          <span className="text-cyan-400 font-bold tracking-[0.22em] text-sm">AI TACTICAL CO-PILOT</span>
          <span className="text-gray-700 text-xs hidden sm:block">/ AI 战术协同副官</span>
        </div>

        <div className="flex items-center gap-4 text-[11px]">
          {/* 系统状态 */}
          <span className={[
            'flex items-center gap-1.5 font-medium',
            isAnalyzing           ? 'text-yellow-400'
            : battlePhase === 'enemy_acting'  ? 'text-red-400'
            : isExecuting         ? 'text-orange-400'
            : battlePhase === 'victory' ? 'text-yellow-400'
            : battlePhase === 'defeat'  ? 'text-red-500'
            : 'text-green-500',
          ].join(' ')}>
            <span className={[
              'w-1.5 h-1.5 rounded-full',
              isAnalyzing             ? 'bg-yellow-400 animate-ping'
              : battlePhase === 'enemy_acting'? 'bg-red-400 animate-pulse'
              : isExecuting           ? 'bg-orange-400 animate-pulse'
              : battlePhase === 'victory' ? 'bg-yellow-400'
              : battlePhase === 'defeat'  ? 'bg-red-500'
              : 'bg-green-500',
            ].join(' ')} />
            {isAnalyzing ? 'AI 解析中'
              : battlePhase === 'player_acting' ? '玩家回合执行中'
              : battlePhase === 'enemy_acting'  ? '敌方回合进行中'
              : battlePhase === 'victory'       ? '战斗胜利'
              : battlePhase === 'defeat'        ? '战斗失败'
              : '等待指令'}
          </span>

          {/* 回合计数 */}
          <span className="text-gray-500 border-l border-gray-800/60 pl-4">
            第 <span className="text-gray-300 font-bold">{turn}</span> 回合
          </span>

          {/* 当前策略标签 */}
          {activeCaseType && (
            <span className={[
              'border-l border-gray-800/60 pl-4 font-bold animate-fade-in',
              activeCaseType === 'case1' ? 'text-orange-500' :
              activeCaseType === 'case2' ? 'text-cyan-500'   : 'text-green-500',
            ].join(' ')}>
              {activeCaseType === 'case1' ? '⚡ BURST' :
               activeCaseType === 'case2' ? '❄ CONTROL' : '🛡 SURVIVAL'}
            </span>
          )}

          {/* 当前阶段 */}
          {currentPhase && !(battlePhase === 'victory' || battlePhase === 'defeat') && (
            <span className="border-l border-gray-800/60 pl-4 text-gray-600 animate-fade-in truncate max-w-[180px]">
              {currentPhase}
            </span>
          )}

          <span className="text-gray-700 border-l border-gray-800/60 pl-4 hidden md:block">
            网易游戏 · 交互设计笔试
          </span>
        </div>
      </header>

      {/* ── 主内容区 ── */}
      <main className="flex-1 flex flex-col p-3 gap-3 overflow-hidden min-h-0">

        {/* 上：战场 + AI解析 */}
        <div className="flex gap-3 min-h-0" style={{ flex: '62' }}>
          <div className="flex-1 min-w-0 min-h-0">
            <BattleField
              units={units}
              activeCaseType={activeCaseType}
              currentPhase={currentPhase}
              battlePhase={battlePhase}
              pendingSkill={targetingSkill}
              onTargetSelect={handleTargetSelect}
            />
          </div>
          <div className="w-[320px] flex-shrink-0 min-h-0">
            <AIAnalysis analysis={analysis} isAnalyzing={isAnalyzing} analyzingStep={analyzingStep} />
          </div>
        </div>

        {/* 下：指令输入 + 执行日志 */}
        <div className="flex gap-3 min-h-0" style={{ flex: '38' }}>
          <div className="flex-1 min-w-0 min-h-0">
            <CommandInput
              onExecute={executeCommand}
              onRestart={restartBattle}
              battlePhase={battlePhase}
              turn={turn}
              gameMode={gameMode}
              onModeChange={setGameMode}
              units={units}
              targetingSkill={targetingSkill}
              actionQueue={actionQueue}
              onSkillSelect={handleSkillSelect}
              onCancelSkill={handleCancelSkill}
              onCancelQueued={handleCancelQueued}
              onExecuteRound={executeManualRound}
            />
          </div>
          <div className="w-[320px] flex-shrink-0 min-h-0">
            <ExecutionLog logs={logs} />
          </div>
        </div>

      </main>
    </div>
  )
}
