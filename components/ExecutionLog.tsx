// ─────────────────────────────────────────────────────────────
// components/ExecutionLog.tsx  ·  执行日志（完整版）
//
// 日志类型渲染规则：
//   'phase'  → 全宽阶段横幅（最醒目，用色条区隔）
//   'ai'     → 青色高亮块（AI生成内容）
//   'action' → 彩色前缀点（根据发言单位着色）
//   'system' → 浅灰细字（系统信息）
// ─────────────────────────────────────────────────────────────

'use client'

import { useEffect, useRef } from 'react'
import { LogEntry } from '@/lib/gameData'

interface Props {
  logs: LogEntry[]
}

// 根据消息前缀判断角色颜色
function getActionStyle(msg: string): { dot: string; text: string } {
  if (msg.startsWith('⚔'))  return { dot: 'bg-orange-500', text: 'text-orange-300' }
  if (msg.startsWith('🔮')) return { dot: 'bg-cyan-500',   text: 'text-cyan-300' }
  if (msg.startsWith('✨')) return { dot: 'bg-green-500',  text: 'text-green-300' }
  if (msg.startsWith('❄'))  return { dot: 'bg-cyan-400',   text: 'text-cyan-400' }
  if (msg.startsWith('⚠'))  return { dot: 'bg-red-500',    text: 'text-red-400' }
  return { dot: 'bg-gray-600', text: 'text-gray-300' }
}

export default function ExecutionLog({ logs }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)

  // 新日志出现时滚到顶部（最新在上）
  useEffect(() => {
    if (containerRef.current) containerRef.current.scrollTop = 0
  }, [logs.length])

  return (
    <div className="h-full flex flex-col rounded-lg border border-[#1a2540] bg-[#06090f] overflow-hidden">

      {/* 标题栏 */}
      <div className="px-4 py-2 border-b border-[#1a2540] flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-[9px] text-gray-700">▶</span>
          <span className="text-[11px] text-gray-500 uppercase tracking-widest">执行日志</span>
        </div>
        {logs.length > 0 && (
          <span className="text-[10px] text-gray-700 tabular-nums">{logs.length} 条</span>
        )}
      </div>

      {/* 日志列表 */}
      <div ref={containerRef} className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {logs.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <div className="text-gray-800 text-xs">暂无战斗记录</div>
            <div className="text-gray-800 text-[10px] mt-1">等待战术执行...</div>
          </div>
        ) : (
          logs.map(log => {
            // ── 阶段横幅（最显眼） ──
            if (log.type === 'phase') {
              return (
                <div key={log.id} className="animate-slide-in py-1.5">
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-px bg-gradient-to-r from-cyan-900/60 to-transparent" />
                    <span className="text-[10px] text-cyan-400 font-bold tracking-wider px-1">
                      ◆ {log.message}
                    </span>
                    <div className="flex-1 h-px bg-gradient-to-l from-cyan-900/60 to-transparent" />
                  </div>
                </div>
              )
            }

            // ── 新指令分隔线 ──
            if (log.type === 'system' && log.message.includes('战术指令已接收')) {
              return (
                <div key={log.id} className="animate-slide-in">
                  <div className="flex items-center gap-2 py-1 mb-0.5">
                    <div className="flex-1 h-px bg-gray-800/60" />
                  </div>
                  <div className="flex gap-2 px-2 py-1.5 rounded bg-gray-900/40 border border-gray-800/30">
                    <span className="text-gray-700 text-[10px] flex-shrink-0 font-mono pt-0.5">{log.timestamp}</span>
                    <span className="text-gray-500 text-[11px] leading-snug">{log.message}</span>
                  </div>
                </div>
              )
            }

            // ── 完成消息 ──
            if (log.type === 'system' && log.message.includes('执行完毕')) {
              return (
                <div key={log.id} className="animate-slide-in">
                  <div className="flex gap-2 px-2 py-1 rounded bg-green-950/20 border border-green-900/30">
                    <span className="text-gray-700 text-[10px] flex-shrink-0 font-mono pt-0.5">{log.timestamp}</span>
                    <span className="text-green-500 text-[11px]">{log.message}</span>
                  </div>
                </div>
              )
            }

            // ── AI协调消息 ──
            if (log.type === 'ai') {
              const isAlert = log.message.includes('⚠')
              return (
                <div key={log.id} className={[
                  'animate-slide-in flex gap-2 px-2.5 py-1.5 rounded border',
                  isAlert
                    ? 'bg-red-950/20 border-red-900/40'
                    : 'bg-cyan-950/20 border-cyan-900/30',
                ].join(' ')}>
                  <span className="text-gray-700 text-[10px] flex-shrink-0 font-mono pt-0.5">{log.timestamp}</span>
                  <span className={`text-[11px] leading-snug ${isAlert ? 'text-red-400' : 'text-cyan-400'}`}>
                    {log.message}
                  </span>
                </div>
              )
            }

            // ── 系统信息（战场快照等） ──
            if (log.type === 'system') {
              return (
                <div key={log.id} className="animate-slide-in flex gap-2 px-2 py-0.5">
                  <span className="text-gray-800 text-[10px] flex-shrink-0 font-mono pt-0.5">{log.timestamp}</span>
                  <span className="text-gray-700 text-[11px] leading-snug">{log.message}</span>
                </div>
              )
            }

            // ── 行动消息（有色前缀点） ──
            const style = getActionStyle(log.message)
            return (
              <div key={log.id} className="animate-slide-in flex gap-2 px-2 py-0.5 items-start">
                <span className="text-gray-800 text-[10px] flex-shrink-0 font-mono pt-0.5">{log.timestamp}</span>
                <span className={`flex-shrink-0 w-1.5 h-1.5 rounded-full mt-1 ${style.dot}`} />
                <span className={`text-[11px] leading-snug ${style.text}`}>{log.message}</span>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
