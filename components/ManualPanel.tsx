// ─────────────────────────────────────────────────────────────
// components/ManualPanel.tsx  ·  手动模式技能面板（队列版）
// 流程：为每个角色选择技能 → 入队列 → 点击「执行回合」
// ─────────────────────────────────────────────────────────────

'use client'

import { SKILLS_BY_UNIT, Skill } from '@/lib/manualSkills'
import { Unit } from '@/lib/gameData'

type BattlePhase = 'idle' | 'ai_analyzing' | 'player_acting' | 'enemy_acting' | 'victory' | 'defeat'

interface Props {
  units:          Unit[]
  targetingSkill: Skill | null                            // 当前等待选目标的技能
  actionQueue:    { skill: Skill; targetId: string }[]   // 已规划的行动
  onSkillSelect:  (skill: Skill) => void
  onCancelSkill:  () => void
  onCancelQueued: (unitId: string) => void
  onExecuteRound: () => void
  battlePhase:    BattlePhase
}

const UNIT_CFG = {
  warrior: {
    label:     '战士',
    border:    'border-orange-800/50',
    bg:        'bg-orange-950/15',
    headText:  'text-orange-400',
    queueBg:   'bg-orange-900/30 border-orange-700/60',
    queueText: 'text-orange-200',
    btnActive: 'border-orange-500 bg-orange-900/40 text-orange-200',
    btnNormal: 'border-orange-900/50 text-orange-600 hover:border-orange-700/70 hover:bg-orange-950/40',
  },
  mage: {
    label:     '法师',
    border:    'border-cyan-800/50',
    bg:        'bg-cyan-950/15',
    headText:  'text-cyan-400',
    queueBg:   'bg-cyan-900/30 border-cyan-700/60',
    queueText: 'text-cyan-200',
    btnActive: 'border-cyan-500 bg-cyan-900/40 text-cyan-200',
    btnNormal: 'border-cyan-900/50 text-cyan-600 hover:border-cyan-700/70 hover:bg-cyan-950/40',
  },
  healer: {
    label:     '辅助',
    border:    'border-green-800/50',
    bg:        'bg-green-950/15',
    headText:  'text-green-400',
    queueBg:   'bg-green-900/30 border-green-700/60',
    queueText: 'text-green-200',
    btnActive: 'border-green-500 bg-green-900/40 text-green-200',
    btnNormal: 'border-green-900/50 text-green-600 hover:border-green-700/70 hover:bg-green-950/40',
  },
} as const

export default function ManualPanel({
  units, targetingSkill, actionQueue,
  onSkillSelect, onCancelSkill, onCancelQueued, onExecuteRound,
  battlePhase,
}: Props) {
  const isLocked         = battlePhase !== 'idle'
  const isTargeting      = targetingSkill !== null
  const queuedCount      = actionQueue.length
  const canExecute       = !isLocked && queuedCount > 0 && !isTargeting

  const getUnit    = (id: string) => units.find(u => u.id === id)
  const getQueued  = (unitId: string) => actionQueue.find(a => a.skill.unitId === unitId) ?? null

  return (
    <div className="h-full flex flex-col gap-2">

      {/* ── 目标选择提示 / 常规提示 ── */}
      {isTargeting ? (
        <div className="flex items-center justify-between px-3 py-1.5 rounded border border-yellow-700/60 bg-yellow-950/25 animate-fade-in flex-shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-yellow-400 animate-pulse" />
            <span className="text-yellow-300 text-[11px] font-bold">
              {targetingSkill.emoji} {targetingSkill.name}
            </span>
            <span className="text-yellow-600 text-[10px]">
              · {targetingSkill.targetType === 'single_enemy' ? '点击敌方单位' : '点击我方单位'}
            </span>
          </div>
          <button
            onClick={onCancelSkill}
            className="text-[10px] text-yellow-700 hover:text-yellow-400 border border-yellow-800/50 hover:border-yellow-600 px-2 py-0.5 rounded transition-colors"
          >
            取消
          </button>
        </div>
      ) : (
        <div className="text-[10px] text-gray-700 text-center flex-shrink-0">
          为每个角色选择技能，然后一键执行整队回合
        </div>
      )}

      {/* ── 三角色技能列 ── */}
      <div className="flex gap-2 flex-1 min-h-0">
        {(['warrior', 'mage', 'healer'] as const).map(unitId => {
          const cfg     = UNIT_CFG[unitId]
          const unit    = getUnit(unitId)
          const skills  = SKILLS_BY_UNIT[unitId] ?? []
          const queued  = getQueued(unitId)
          const isDead  = !unit || unit.hp <= 0

          return (
            <div
              key={unitId}
              className={[
                'flex-1 rounded border flex flex-col gap-1.5 p-2',
                cfg.border, cfg.bg,
                isDead ? 'opacity-40' : '',
              ].join(' ')}
            >
              {/* 角色头部 */}
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <span className="text-base leading-none">{unit?.emoji ?? '💀'}</span>
                <span className={`text-[11px] font-bold leading-none ${cfg.headText}`}>{cfg.label}</span>
                {isDead && <span className="ml-auto text-[9px] text-red-500 font-bold">阵亡</span>}
                {queued && !isDead && (
                  <span className="ml-auto text-[9px] text-green-400">✓ 已规划</span>
                )}
              </div>

              {/* 已规划行动 → 显示已选技能 + 取消 */}
              {queued && !isDead ? (
                <div className={`rounded border px-2 py-1.5 flex items-center gap-1.5 animate-fade-in ${cfg.queueBg}`}>
                  <span className="text-sm leading-none">{queued.skill.emoji}</span>
                  <span className={`text-[10px] font-bold flex-1 leading-none ${cfg.queueText}`}>
                    {queued.skill.name}
                  </span>
                  <button
                    onClick={() => onCancelQueued(unitId)}
                    disabled={isLocked}
                    className="text-[9px] text-gray-600 hover:text-gray-300 transition-colors disabled:opacity-30 px-1"
                  >
                    ✕
                  </button>
                </div>
              ) : (
                /* 未规划 → 显示技能按钮 */
                skills.map(skill => {
                  const isThisTargeting  = targetingSkill?.id === skill.id
                  const isOtherTargeting = isTargeting && !isThisTargeting
                  const disabled         = isLocked || isDead || isOtherTargeting

                  return (
                    <button
                      key={skill.id}
                      onClick={() => !disabled && onSkillSelect(skill)}
                      disabled={disabled}
                      className={[
                        'w-full text-left px-2 py-1.5 rounded border text-[10px]',
                        'transition-all duration-150',
                        'disabled:opacity-25 disabled:cursor-not-allowed',
                        isThisTargeting ? cfg.btnActive : cfg.btnNormal,
                      ].join(' ')}
                    >
                      <div className="flex items-center gap-1 mb-0.5">
                        <span className="text-sm leading-none">{skill.emoji}</span>
                        <span className="font-bold leading-none flex-1">{skill.name}</span>
                        {isThisTargeting && (
                          <span className="text-[9px] animate-pulse opacity-70">选目标↗</span>
                        )}
                      </div>
                      <div className="text-[9px] opacity-45 leading-tight">{skill.desc}</div>
                    </button>
                  )
                })
              )}
            </div>
          )
        })}
      </div>

      {/* ── 执行回合按钮 ── */}
      <div className="flex items-center gap-2 flex-shrink-0">
        <div className="flex-1 h-px bg-gray-800/60" />
        <button
          onClick={onExecuteRound}
          disabled={!canExecute}
          className={[
            'px-5 py-2 rounded border font-bold text-xs tracking-wider',
            'flex items-center gap-2 transition-all duration-200',
            canExecute
              ? 'bg-indigo-900/50 border-indigo-600/80 text-indigo-200 hover:bg-indigo-800/60 hover:border-indigo-500 shadow-[0_0_12px_rgba(99,102,241,0.25)]'
              : 'bg-transparent border-gray-800/50 text-gray-700 cursor-not-allowed',
          ].join(' ')}
        >
          {isLocked ? (
            <>
              <span className="w-3 h-3 border border-indigo-700 border-t-indigo-300 rounded-full animate-spin" />
              执行中
            </>
          ) : (
            <>
              ▶ 执行回合
              {queuedCount > 0 && (
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-normal ${canExecute ? 'bg-indigo-700/60 text-indigo-200' : 'bg-gray-800 text-gray-600'}`}>
                  {queuedCount}/3
                </span>
              )}
            </>
          )}
        </button>
        <div className="flex-1 h-px bg-gray-800/60" />
      </div>

    </div>
  )
}
