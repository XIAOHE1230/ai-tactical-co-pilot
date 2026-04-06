// ─────────────────────────────────────────────────────────────
// components/UnitCard.tsx  ·  战斗单位卡片（重设计版）
// 改动：更大的HP条、currentAction行动说明、更清晰的状态标签、
//       目标高亮改为卡片顶部横幅、伤害/治疗闪烁动画
// ─────────────────────────────────────────────────────────────

'use client'

import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import { Unit, UnitStatus } from '@/lib/gameData'

const AVATAR: Record<string, string> = {
  warrior:     '/avatars/warrior.png',
  mage:        '/avatars/mage.png',
  healer:      '/avatars/healer.png',
  boss:        '/avatars/boss.png',
  elite_left:  '/avatars/elite_left.png',
  elite_right: '/avatars/elite_right.png',
}

interface Props {
  unit:         Unit
  isSelectable?: boolean          // 目标选择模式：高亮可点击
  onClick?:      () => void
}

function getHpBarColor(pct: number): string {
  if (pct > 0.6) return 'bg-green-500'
  if (pct > 0.3) return 'bg-yellow-500'
  return 'bg-red-500'
}

function getHpTextColor(pct: number): string {
  if (pct > 0.6) return 'text-green-400'
  if (pct > 0.3) return 'text-yellow-400'
  return 'text-red-400 font-bold'
}

// 状态标签：填色背景 + 图标，比边框版更易辨识
const STATUS_CONFIG: Record<UnitStatus, { icon: string; label: string; bg: string; text: string }> = {
  frozen:     { icon: '❄', label: '冻结',  bg: 'bg-cyan-900/70',    text: 'text-cyan-200' },
  shielded:   { icon: '🛡', label: '护盾',  bg: 'bg-purple-900/70',  text: 'text-purple-200' },
  focused:    { icon: '🎯', label: '集中',  bg: 'bg-orange-900/70',  text: 'text-orange-200' },
  retreating: { icon: '↩', label: '后撤',  bg: 'bg-yellow-900/70',  text: 'text-yellow-200' },
  taunting:   { icon: '📣', label: '嘲讽',  bg: 'bg-red-900/70',     text: 'text-red-200' },
  low_hp:     { icon: '⚠', label: '危险',  bg: 'bg-red-800/90',     text: 'text-red-100' },
}

export default function UnitCard({ unit, isSelectable, onClick }: Props) {
  const prevHpRef = useRef(unit.hp)
  const [flashClass, setFlashClass] = useState('')

  // 血量变化触发闪烁
  useEffect(() => {
    if (unit.hp !== prevHpRef.current) {
      const healed = unit.hp > prevHpRef.current
      setFlashClass(healed ? 'animate-heal-flash' : 'animate-damage-flash')
      const t = setTimeout(() => setFlashClass(''), 600)
      prevHpRef.current = unit.hp
      return () => clearTimeout(t)
    }
  }, [unit.hp])

  const hpPct = unit.hp / unit.maxHp
  const isEnemy = unit.team === 'enemy'
  const isDead  = unit.hp <= 0
  const isFrozen   = unit.statuses.includes('frozen')
  const isLowHp    = unit.statuses.includes('low_hp')
  const isTaunting = unit.statuses.includes('taunting')

  // ── 卡片外框样式（优先级：可选目标 > 危险 > 冻结 > 目标高亮 > 普通） ──
  let borderCls: string
  let animCls = ''
  if (isSelectable) {
    borderCls = isEnemy
      ? 'border-yellow-400/80 bg-yellow-950/20 ring-1 ring-yellow-500/40'
      : 'border-yellow-400/80 bg-yellow-950/20 ring-1 ring-yellow-500/40'
    animCls   = 'animate-target-pulse'
  } else if (isLowHp) {
    borderCls = 'border-red-500/80 bg-black/50'
    animCls   = 'animate-danger-border'
  } else if (isFrozen) {
    borderCls = 'border-cyan-400/70 bg-black/50'
    animCls   = 'animate-freeze-pulse'
  } else if (unit.isTarget) {
    if (isEnemy) {
      borderCls = 'border-orange-400/90 bg-black/50'
      animCls   = 'animate-target-pulse'
    } else {
      borderCls = 'border-green-400/80 bg-black/50'
      animCls   = 'animate-target-pulse-blue'
    }
  } else if (isTaunting) {
    borderCls = 'border-red-600/60 bg-black/50'
  } else {
    borderCls = isEnemy ? 'border-red-900/40 bg-black/50' : 'border-blue-900/40 bg-black/50'
  }

  return (
    <div
      onClick={isSelectable && !isDead ? onClick : undefined}
      className={[
        'relative rounded-lg border overflow-hidden transition-all duration-300',
        borderCls,
        animCls,
        flashClass,
        isDead ? 'opacity-30 grayscale pointer-events-none' : '',
        isSelectable && !isDead ? 'cursor-pointer hover:scale-[1.03] hover:brightness-110' : '',
      ].join(' ')}
    >
      {/* ── 可选目标横幅 ── */}
      {isSelectable && !isDead && (
        <div className="px-2 py-0.5 text-[10px] font-bold text-center tracking-widest bg-yellow-500/80 text-black animate-pulse">
          ▶ 点击选择
        </div>
      )}

      {/* ── 目标横幅（顶部全宽色条） ── */}
      {unit.isTarget && !isDead && !isSelectable && (
        <div className={[
          'px-2 py-0.5 text-[10px] font-bold text-center tracking-widest',
          isEnemy
            ? 'bg-orange-500/90 text-white'
            : 'bg-green-600/80 text-white',
        ].join(' ')}>
          {isEnemy ? '▼ 集火目标' : '▲ 治疗目标'}
        </div>
      )}

      <div className="p-3 min-h-[110px] flex flex-col justify-between">
        {/* ── 单位标识 ── */}
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-2.5">
            {/* 圆形头像 */}
            <div className="relative w-14 h-14 flex-shrink-0 rounded-full overflow-hidden border-2 border-gray-700/60">
              <Image
                src={AVATAR[unit.id] ?? ''}
                alt={unit.name}
                fill
                className="object-cover"
                sizes="56px"
              />
            </div>
            <div>
              <div className={`font-bold text-base leading-tight ${isEnemy ? 'text-red-200' : 'text-blue-200'}`}>
                {unit.name}
              </div>
              <div className="text-gray-500 text-[11px] leading-tight mt-0.5">{unit.role}</div>
            </div>
          </div>
          {/* HP 百分比（右上角） */}
          <div className={`text-sm font-bold tabular-nums ${getHpTextColor(hpPct)}`}>
            {Math.round(hpPct * 100)}%
          </div>
        </div>

        {/* ── HP 条 ── */}
        <div className="mb-2.5">
          <div className="flex justify-between items-baseline mb-1">
            <span className="text-[10px] text-gray-600 uppercase tracking-wider">HP</span>
            <span className={`text-xs font-mono ${getHpTextColor(hpPct)}`}>
              {unit.hp}<span className="text-gray-700 font-normal">/{unit.maxHp}</span>
            </span>
          </div>
          <div className="h-2.5 bg-gray-900/80 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${getHpBarColor(hpPct)}`}
              style={{ width: `${Math.max(0, hpPct * 100)}%` }}
            />
          </div>
        </div>

        {/* ── 状态标签行 ── */}
        {unit.statuses.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-1.5">
            {unit.statuses.map(s => {
              const cfg = STATUS_CONFIG[s]
              return (
                <span
                  key={s}
                  className={[
                    'inline-flex items-center gap-0.5 text-[11px] px-1.5 py-0.5 rounded font-medium leading-none',
                    cfg.bg, cfg.text,
                    s === 'low_hp' ? 'animate-pulse' : '',
                  ].join(' ')}
                >
                  {cfg.icon} {cfg.label}
                </span>
              )
            })}
          </div>
        )}

        {/* ── 当前行动描述 ── */}
        {unit.currentAction && (
          <div className="text-[11px] text-gray-500 truncate flex items-center gap-1 mt-1">
            <span className="text-gray-700">›</span>
            <span>{unit.currentAction}</span>
          </div>
        )}
      </div>
    </div>
  )
}
