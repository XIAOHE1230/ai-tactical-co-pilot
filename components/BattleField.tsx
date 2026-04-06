// ─────────────────────────────────────────────────────────────
// components/BattleField.tsx  ·  战场区域（改进版）
// 改动：网格背景纹理、模式色带、更强的阵营视觉分区
// ─────────────────────────────────────────────────────────────

import { Unit } from '@/lib/gameData'
import { TacticalAnalysis } from '@/lib/tacticalAI'
import { Skill } from '@/lib/manualSkills'
import UnitCard from './UnitCard'

type BattlePhase = 'idle' | 'ai_analyzing' | 'player_acting' | 'enemy_acting' | 'victory' | 'defeat'

interface Props {
  units:           Unit[]
  activeCaseType?: TacticalAnalysis['caseType'] | null
  currentPhase?:   string | null
  battlePhase?:    BattlePhase
  pendingSkill?:   Skill | null        // 手动模式：等待目标选择的技能
  onTargetSelect?: (unitId: string) => void
}

// 根据case类型显示战场模式标签
const MODE_CONFIG = {
  case1: { label: '⚡ 爆发模式',  cls: 'text-orange-400 bg-orange-950/40 border-orange-800/50' },
  case2: { label: '❄ 控制模式',  cls: 'text-cyan-400   bg-cyan-950/40   border-cyan-800/50' },
  case3: { label: '🛡 生存模式',  cls: 'text-green-400  bg-green-950/40  border-green-800/50' },
}

export default function BattleField({ units, activeCaseType, currentPhase, battlePhase, pendingSkill, onTargetSelect }: Props) {
  const enemies = units.filter(u => u.team === 'enemy')
  const allies  = units.filter(u => u.team === 'ally')

  const sortedEnemies = [...enemies].sort((a, b) =>
    ['elite_left', 'boss', 'elite_right'].indexOf(a.id) -
    ['elite_left', 'boss', 'elite_right'].indexOf(b.id)
  )
  const sortedAllies = [...allies].sort((a, b) =>
    ['warrior', 'mage', 'healer'].indexOf(a.id) -
    ['warrior', 'mage', 'healer'].indexOf(b.id)
  )

  const modeInfo = activeCaseType ? MODE_CONFIG[activeCaseType] : null

  // 手动模式目标选择：哪些单位可以被点击
  const selectableTeam = pendingSkill?.targetType === 'single_enemy' ? 'enemy'
    : pendingSkill?.targetType === 'single_ally' ? 'ally'
    : null

  const isEnemyTurn = battlePhase === 'enemy_acting'
  const isVictory   = battlePhase === 'victory'
  const isDefeat    = battlePhase === 'defeat'

  return (
    <div
      className={[
        'h-full flex flex-col rounded-lg border overflow-hidden relative transition-all duration-500',
        isEnemyTurn ? 'border-red-700/60'
        : isVictory ? 'border-yellow-500/60'
        : isDefeat  ? 'border-red-600/60'
        : 'border-[#1a2540]',
      ].join(' ')}
      style={{
        backgroundImage:    "url('/battle.png')",
        backgroundSize:     'cover',
        backgroundPosition: 'center',
      }}
    >
      {/* ── 半透明黑色遮罩（确保文字可读）── */}
      <div className="absolute inset-0 bg-black/60 pointer-events-none z-0" />

      {/* ── 胜负覆盖层 ── */}
      {(isVictory || isDefeat) && (
        <div className={[
          'absolute inset-0 z-20 flex flex-col items-center justify-center',
          'bg-[#06090f]/80 backdrop-blur-[1px] animate-fade-in',
        ].join(' ')}>
          <div className="text-5xl mb-3">{isVictory ? '🏆' : '💀'}</div>
          <div className={`text-2xl font-bold tracking-widest ${isVictory ? 'text-yellow-400' : 'text-red-400'}`}>
            {isVictory ? '战斗胜利' : '战斗失败'}
          </div>
          <div className="text-gray-500 text-xs mt-2">
            {isVictory ? '所有敌方单位已被消灭' : '队伍全灭，战术失败'}
          </div>
        </div>
      )}

      {/* ── 面板标题栏 ── */}
      <div className={[
        'relative z-10 px-4 py-2 border-b bg-black/60 flex items-center justify-between flex-shrink-0 transition-colors duration-300',
        isEnemyTurn ? 'border-red-900/60' : 'border-[#1a2540]',
      ].join(' ')}>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-gray-500 uppercase tracking-widest">战场态势</span>
          {isEnemyTurn && (
            <span className="text-[11px] text-red-400 font-bold animate-pulse">· 敌方回合</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {modeInfo && !isEnemyTurn && (
            <span className={`text-[11px] px-2 py-0.5 rounded border font-bold animate-fade-in ${modeInfo.cls}`}>
              {modeInfo.label}
            </span>
          )}
          {currentPhase && !isEnemyTurn && (
            <span className="text-[11px] text-gray-500 animate-fade-in">
              · {currentPhase}
            </span>
          )}
        </div>
      </div>

      <div className="relative z-10 flex-1 flex flex-col p-4 gap-3 overflow-hidden">

        {/* ── 敌方区域 ── */}
        <div className="flex-1 flex flex-col">
          <div className="flex items-center gap-2 mb-3">
            <div className="h-px flex-1 bg-gradient-to-r from-red-900/60 to-transparent" />
            <span className="text-[10px] text-red-500/70 uppercase tracking-[0.2em] font-bold">
              敌方单位
            </span>
            <div className="h-px flex-1 bg-gradient-to-l from-red-900/60 to-transparent" />
          </div>
          <div className="grid grid-cols-3 gap-3 flex-1 content-start pt-2">
            {sortedEnemies.map(unit => (
              <UnitCard
                key={unit.id}
                unit={unit}
                isSelectable={selectableTeam === 'enemy' && unit.hp > 0}
                onClick={() => onTargetSelect?.(unit.id)}
              />
            ))}
          </div>
        </div>

        {/* ── 战场分隔 ── */}
        <div className="flex items-center gap-3 flex-shrink-0 py-0.5">
          <div className="flex-1 h-px bg-gradient-to-r from-transparent via-gray-700/50 to-transparent" />
          <div className="flex items-center gap-1.5 text-gray-700 text-[11px] border border-gray-800/60 rounded px-3 py-1 bg-[#06090f]/60">
            <span>⚔</span>
            <span className="tracking-wider">VS</span>
          </div>
          <div className="flex-1 h-px bg-gradient-to-l from-transparent via-gray-700/50 to-transparent" />
        </div>

        {/* ── 我方区域 ── */}
        <div className="flex-1 flex flex-col">
          <div className="flex items-center gap-2 mb-3">
            <div className="h-px flex-1 bg-gradient-to-r from-blue-900/60 to-transparent" />
            <span className="text-[10px] text-blue-500/70 uppercase tracking-[0.2em] font-bold">
              我方队伍
            </span>
            <div className="h-px flex-1 bg-gradient-to-l from-blue-900/60 to-transparent" />
          </div>
          <div className="grid grid-cols-3 gap-3 flex-1 content-start">
            {sortedAllies.map(unit => (
              <UnitCard
                key={unit.id}
                unit={unit}
                isSelectable={selectableTeam === 'ally' && unit.hp > 0}
                onClick={() => onTargetSelect?.(unit.id)}
              />
            ))}
          </div>
        </div>

      </div>
    </div>
  )
}
