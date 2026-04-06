// ─────────────────────────────────────────────────────────────
// components/CommandInput.tsx  ·  战术指令输入区（回合制版）
// ─────────────────────────────────────────────────────────────

'use client'

import { useState, useRef, useEffect, FormEvent } from 'react'
import { Unit } from '@/lib/gameData'
import { Skill } from '@/lib/manualSkills'
import ManualPanel from './ManualPanel'

type BattlePhase = 'idle' | 'ai_analyzing' | 'player_acting' | 'enemy_acting' | 'victory' | 'defeat'
type GameMode    = 'ai' | 'manual'

interface Props {
  onExecute:     (command: string) => void
  onRestart:     () => void
  battlePhase:   BattlePhase
  turn:          number
  // 手动模式
  gameMode:       GameMode
  onModeChange:   (mode: GameMode) => void
  units:          Unit[]
  targetingSkill: Skill | null
  actionQueue:    { skill: Skill; targetId: string }[]
  onSkillSelect:  (skill: Skill) => void
  onCancelSkill:  () => void
  onCancelQueued: (unitId: string) => void
  onExecuteRound: () => void
}

const QUICK_COMMANDS = [
  {
    command:  '集火BOSS',
    icon:     '⚡',
    label:    '爆发策略',
    desc:     '全员输出 · 单点爆发',
    tag:      'Case 1',
    active:   'bg-orange-900/50 border-orange-500 text-orange-300 shadow-[0_0_12px_rgba(251,146,60,0.3)]',
    inactive: 'bg-transparent border-orange-800/50 text-orange-500 hover:border-orange-600 hover:bg-orange-950/40',
  },
  {
    command:  '先控左侧精英，再集火BOSS',
    icon:     '❄',
    label:    '控制策略',
    desc:     '分阶段 · 先控后打',
    tag:      'Case 2',
    active:   'bg-cyan-900/50 border-cyan-500 text-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.3)]',
    inactive: 'bg-transparent border-cyan-800/50 text-cyan-500 hover:border-cyan-600 hover:bg-cyan-950/40',
  },
  {
    command:  '保护残血队友',
    icon:     '🛡',
    label:    '生存策略',
    desc:     '生存优先 · 保护队友',
    tag:      'Case 3',
    active:   'bg-green-900/50 border-green-500 text-green-300 shadow-[0_0_12px_rgba(74,222,128,0.3)]',
    inactive: 'bg-transparent border-green-800/50 text-green-500 hover:border-green-600 hover:bg-green-950/40',
  },
]

// 不同阶段下输入区的状态文字
const PHASE_HINT: Record<BattlePhase, { label: string; cls: string }> = {
  idle:           { label: '等待战术指令', cls: 'text-gray-600' },
  ai_analyzing:   { label: 'AI 解析中...', cls: 'text-yellow-500' },
  player_acting:  { label: '玩家回合执行中', cls: 'text-orange-400' },
  enemy_acting:   { label: '敌方回合进行中，请稍候', cls: 'text-red-400' },
  victory:        { label: '战斗胜利！可重新开始', cls: 'text-yellow-400' },
  defeat:         { label: '战斗失败，请重新开始', cls: 'text-red-400' },
}

export default function CommandInput({
  onExecute, onRestart, battlePhase, turn,
  gameMode, onModeChange, units,
  targetingSkill, actionQueue, onSkillSelect, onCancelSkill, onCancelQueued, onExecuteRound,
}: Props) {
  const [input,      setInput]      = useState('')
  const [activeCmd,  setActiveCmd]  = useState<string | null>(null)
  const [isListening, setIsListening] = useState(false)
  const recognitionRef = useRef<SpeechRecognition | null>(null)

  const isLocked = battlePhase !== 'idle'
  const isEnded  = battlePhase === 'victory' || battlePhase === 'defeat'
  const hint     = PHASE_HINT[battlePhase]

  // 停止录音（组件卸载时也调用）
  useEffect(() => {
    return () => { recognitionRef.current?.abort() }
  }, [])

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    const cmd = input.trim()
    if (!cmd || isLocked) return
    onExecute(cmd)
    setInput('')
  }

  // 快捷按钮：先填入输入框 350ms 再执行（录屏友好）
  const handleQuick = (command: string) => {
    if (isLocked) return
    setInput(command)
    setActiveCmd(command)
    setTimeout(() => {
      onExecute(command)
      setInput('')
      setActiveCmd(null)
    }, 350)
  }

  // 语音输入：点击切换录音开/关
  const handleVoice = () => {
    if (isLocked) return

    // 正在录音 → 停止
    if (isListening) {
      recognitionRef.current?.stop()
      return
    }

    const SpeechRecognition =
      (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition
    if (!SpeechRecognition) {
      alert('当前浏览器不支持 Web Speech API，请使用 Chrome 或 Edge')
      return
    }

    const recognition: SpeechRecognition = new SpeechRecognition()
    recognition.lang              = 'zh-CN'
    recognition.continuous        = false   // 一段话后自动停止
    recognition.interimResults    = false   // 只要最终结果

    recognition.onstart = () => setIsListening(true)
    recognition.onend   = () => setIsListening(false)
    recognition.onerror = () => setIsListening(false)

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      const transcript = event.results[0][0].transcript.trim()
      if (!transcript) return
      // 填入输入框，300ms 后自动执行
      setInput(transcript)
      setTimeout(() => {
        onExecute(transcript)
        setInput('')
      }, 300)
    }

    recognitionRef.current = recognition
    recognition.start()
  }

  return (
    <div className="h-full flex flex-col rounded-lg border border-[#1a2540] bg-[#06090f] overflow-hidden">

      {/* 面板标题 + 模式切换 + 状态提示 */}
      <div className="px-4 py-2 border-b border-[#1a2540] flex items-center justify-between flex-shrink-0 gap-3">
        {/* 模式切换按钮组 */}
        <div className="flex rounded overflow-hidden border border-[#1a2540] flex-shrink-0">
          <button
            onClick={() => onModeChange('ai')}
            disabled={battlePhase !== 'idle' && battlePhase !== 'victory' && battlePhase !== 'defeat'}
            className={[
              'px-3 py-1 text-[10px] font-bold tracking-wider transition-all duration-150',
              'disabled:opacity-40 disabled:cursor-not-allowed',
              gameMode === 'ai'
                ? 'bg-cyan-900/50 text-cyan-300 border-r border-cyan-800/50'
                : 'bg-transparent text-gray-600 hover:text-gray-400 border-r border-[#1a2540]',
            ].join(' ')}
          >
            🤖 AI策略
          </button>
          <button
            onClick={() => onModeChange('manual')}
            disabled={battlePhase !== 'idle' && battlePhase !== 'victory' && battlePhase !== 'defeat'}
            className={[
              'px-3 py-1 text-[10px] font-bold tracking-wider transition-all duration-150',
              'disabled:opacity-40 disabled:cursor-not-allowed',
              gameMode === 'manual'
                ? 'bg-orange-900/40 text-orange-300'
                : 'bg-transparent text-gray-600 hover:text-gray-400',
            ].join(' ')}
          >
            🎮 手动
          </button>
        </div>

        <div className="flex items-center gap-3 flex-1 justify-end min-w-0">
          <span className={`text-[11px] truncate ${hint.cls}`}>{hint.label}</span>
          <span className="text-[11px] text-gray-700 border-l border-gray-800/60 pl-3 flex-shrink-0">
            第 <span className="text-gray-500 font-bold">{turn}</span> 回合
          </span>
        </div>
      </div>

      <div className="flex-1 flex flex-col justify-center px-4 py-3 gap-3 min-h-0">

        {/* ── 战斗结束时：重新开始按钮 ── */}
        {isEnded ? (
          <div className="flex flex-col items-center gap-3 py-2">
            <div className={`text-sm font-bold ${battlePhase === 'victory' ? 'text-yellow-400' : 'text-red-400'}`}>
              {battlePhase === 'victory' ? '🏆 战斗胜利' : '💀 战斗失败'}
            </div>
            <button
              onClick={onRestart}
              className="px-8 py-2.5 rounded bg-cyan-800 hover:bg-cyan-700 text-white font-bold text-sm transition-colors"
            >
              ↺ 重新开始战斗
            </button>
          </div>

        ) : gameMode === 'manual' ? (
          /* ── 手动模式：技能面板 ── */
          <>
            <ManualPanel
              units={units}
              targetingSkill={targetingSkill}
              actionQueue={actionQueue}
              onSkillSelect={onSkillSelect}
              onCancelSkill={onCancelSkill}
              onCancelQueued={onCancelQueued}
              onExecuteRound={onExecuteRound}
              battlePhase={battlePhase}
            />
            {battlePhase === 'enemy_acting' && (
              <div className="flex items-center justify-center gap-2 text-[11px] text-red-500/70 animate-pulse flex-shrink-0">
                <span className="w-1.5 h-1.5 bg-red-500 rounded-full" />
                敌方正在行动中...
              </div>
            )}
          </>

        ) : (
          /* ── AI 策略模式：快捷按钮 + 文本输入 ── */
          <>
            {/* 快捷战术按钮 */}
            <div className="flex gap-2">
              {QUICK_COMMANDS.map(qc => {
                const isActive = activeCmd === qc.command
                return (
                  <button
                    key={qc.command}
                    onClick={() => handleQuick(qc.command)}
                    disabled={isLocked}
                    className={[
                      'flex-1 px-2 py-2 rounded border text-left',
                      'transition-all duration-150',
                      'disabled:opacity-30 disabled:cursor-not-allowed',
                      isActive ? qc.active : qc.inactive,
                    ].join(' ')}
                  >
                    <div className="flex items-center gap-1.5 mb-0.5">
                      <span className="text-sm leading-none">{qc.icon}</span>
                      <span className="text-xs font-bold leading-none">{qc.label}</span>
                      <span className="ml-auto text-[9px] opacity-40">{qc.tag}</span>
                    </div>
                    <div className="text-[9px] opacity-60 leading-none">{qc.desc}</div>
                  </button>
                )
              })}
            </div>

            {/* 文本输入 + 语音按钮 + 执行按钮 */}
            <form onSubmit={handleSubmit} className="flex gap-2">
              <input
                type="text"
                value={input}
                onChange={e => setInput(e.target.value)}
                disabled={isLocked}
                placeholder={
                  isListening          ? '正在聆听...'
                  : isLocked           ? '等待当前回合结束...'
                  : '自由输入战术意图，例如：全力攻击 BOSS'
                }
                className={[
                  'flex-1 bg-gray-950 border rounded px-3 py-2',
                  'text-sm text-gray-200 placeholder-gray-700',
                  'focus:outline-none transition-colors duration-150',
                  'disabled:opacity-40 disabled:cursor-not-allowed',
                  isListening
                    ? 'border-red-600/70 focus:border-red-500'
                    : 'border-gray-800 focus:border-gray-600',
                ].join(' ')}
              />

              {/* 语音输入按钮 */}
              <button
                type="button"
                onClick={handleVoice}
                disabled={isLocked}
                title={isListening ? '点击停止录音' : '点击开始语音输入'}
                className={[
                  'relative w-9 h-9 rounded flex items-center justify-center flex-shrink-0',
                  'transition-all duration-150 disabled:opacity-30 disabled:cursor-not-allowed',
                  isListening
                    ? 'bg-red-700/80 text-white'
                    : 'bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-gray-200',
                ].join(' ')}
              >
                {/* 录音中：红色呼吸光晕 */}
                {isListening && (
                  <span className="absolute inset-0 rounded animate-ping bg-red-500/40" />
                )}
                {/* 麦克风图标（SVG，不依赖字体） */}
                <svg
                  viewBox="0 0 24 24" fill="currentColor"
                  className="w-4 h-4 relative z-10"
                >
                  <path d="M12 1a4 4 0 0 1 4 4v6a4 4 0 0 1-8 0V5a4 4 0 0 1 4-4zm-1.5 14.93A7.002 7.002 0 0 1 5 9H3a9 9 0 0 0 8 8.94V21H9v2h6v-2h-2v-2.07A9 9 0 0 0 21 9h-2a7 7 0 0 1-5.5 6.93z"/>
                </svg>
              </button>

              <button
                type="submit"
                disabled={isLocked || !input.trim()}
                className={[
                  'px-4 py-2 rounded font-bold text-xs whitespace-nowrap',
                  'flex items-center gap-1.5 transition-all duration-150',
                  !isLocked && input.trim()
                    ? 'bg-gray-700 hover:bg-gray-600 text-white'
                    : 'bg-gray-900 text-gray-600 cursor-not-allowed',
                ].join(' ')}
              >
                {isLocked ? (
                  <><span className="w-3 h-3 border border-gray-600 border-t-gray-400 rounded-full animate-spin" />执行中</>
                ) : '▶ 执行'}
              </button>
            </form>

            {battlePhase === 'enemy_acting' && (
              <div className="flex items-center justify-center gap-2 text-[11px] text-red-500/70 animate-pulse">
                <span className="w-1.5 h-1.5 bg-red-500 rounded-full" />
                敌方正在行动中...
              </div>
            )}

            {battlePhase === 'idle' && (
              <div className="text-[10px] text-gray-800 text-center">
                支持自由输入 · 系统自动匹配最近战术方案
              </div>
            )}
          </>
        )}

      </div>
    </div>
  )
}
