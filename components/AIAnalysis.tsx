// ─────────────────────────────────────────────────────────────
// components/AIAnalysis.tsx  ·  AI战术中枢（六模块完整版）
//
// 模块顺序：
//   1. 指令解析   — AI识别到的意图
//   2. 战场判断   — 当前威胁评估 + AI核心判断
//   3. 战术目标   — 策略名称 + 核心目标
//   4. 角色分工   — 三角色各自行动
//   5. 执行阶段   — 横向时间线
//   6. 执行理由   — 决策依据 + 策略取舍
// ─────────────────────────────────────────────────────────────

import { TacticalAnalysis } from '@/lib/tacticalAI'

interface Props {
  analysis: TacticalAnalysis | null
  isAnalyzing: boolean
  analyzingStep: 0 | 1 | 2 | 3  // 0=未解析 1=评估威胁 2=拆解分工 3=生成阶段
}

// 策略配色（三种case各有主题色）
const SCHEME = {
  BURST: {
    header:  'from-orange-950/70 to-transparent border-orange-700/40',
    tag:     'bg-orange-500 text-white',
    accent:  'text-orange-300',
    divider: 'bg-orange-900/50',
    phase:   'bg-orange-700/80 text-orange-100',
    intent:  'border-orange-800/40 bg-orange-950/20',
  },
  CONTROL: {
    header:  'from-cyan-950/70 to-transparent border-cyan-700/40',
    tag:     'bg-cyan-500 text-white',
    accent:  'text-cyan-300',
    divider: 'bg-cyan-900/50',
    phase:   'bg-cyan-700/80 text-cyan-100',
    intent:  'border-cyan-800/40 bg-cyan-950/20',
  },
  SURVIVAL: {
    header:  'from-green-950/70 to-transparent border-green-700/40',
    tag:     'bg-green-600 text-white',
    accent:  'text-green-300',
    divider: 'bg-green-900/50',
    phase:   'bg-green-700/80 text-green-100',
    intent:  'border-green-800/40 bg-green-950/20',
  },
} as const

// 角色分工左边框颜色
const ROLE_ACCENT: Record<string, string> = {
  warrior: 'border-l-2 border-orange-600/60',
  mage:    'border-l-2 border-cyan-600/60',
  healer:  'border-l-2 border-green-600/60',
}

// 威胁等级配色
const THREAT_LEVEL = {
  critical: { dot: 'bg-red-500',    text: 'text-red-400',    label: '极危' },
  high:     { dot: 'bg-orange-500', text: 'text-orange-400', label: '高危' },
  medium:   { dot: 'bg-yellow-500', text: 'text-yellow-400', label: '中危' },
  low:      { dot: 'bg-gray-500',   text: 'text-gray-400',   label: '低危' },
}

// 小节标题组件
function SectionTitle({ label, accentCls }: { label: string; accentCls: string }) {
  return (
    <div className="flex items-center gap-1.5 mb-2">
      <span className={`w-3 h-px ${accentCls}`} />
      <span className="text-[9px] text-gray-600 uppercase tracking-[0.2em]">{label}</span>
    </div>
  )
}

// 三个解析步骤的配置
const ANALYZING_STEPS = [
  { step: 1 as const, icon: '🔍', label: '正在评估敌方威胁分布' },
  { step: 2 as const, icon: '⚙️', label: '正在拆解角色分工' },
  { step: 3 as const, icon: '📋', label: '正在生成执行阶段方案' },
]

export default function AIAnalysis({ analysis, isAnalyzing, analyzingStep }: Props) {
  // CUSTOM 或未知 strategyTag 回落到 BURST 配色
  const s = analysis
    ? (SCHEME[analysis.strategyTag as keyof typeof SCHEME] ?? SCHEME.BURST)
    : null

  return (
    <div className="h-full flex flex-col rounded-lg border border-[#1a2540] bg-[#06090f] overflow-hidden">

      {/* 面板标题 */}
      <div className="px-4 py-2 border-b border-[#1a2540] bg-[#06090f] flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-[9px] text-cyan-700">◈</span>
          <span className="text-[11px] text-gray-500 uppercase tracking-widest">AI 战术中枢</span>
        </div>
        {isAnalyzing && (
          <span className="text-[11px] text-yellow-400 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 bg-yellow-400 rounded-full animate-ping" />解析中
          </span>
        )}
        {analysis && !isAnalyzing && (
          <span className="text-[11px] text-green-500 flex items-center gap-1">
            <span className="w-1.5 h-1.5 bg-green-500 rounded-full" />就绪
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">

        {/* ── 空状态 ── */}
        {!analysis && !isAnalyzing && (
          <div className="flex flex-col items-center justify-center h-full text-center px-6 py-10">
            <div className="text-5xl mb-4 opacity-10">◈</div>
            <div className="text-gray-600 text-xs">战术中枢待机中</div>
            <div className="text-gray-700 text-[10px] mt-1.5 leading-relaxed">
              输入战术意图，AI 将解析指令、评估战场<br />并实时下达行动指令
            </div>
          </div>
        )}

        {/* ── 分步解析 loading UI ── */}
        {isAnalyzing && (
          <div className="p-5 flex flex-col gap-3">
            {/* 顶部标题 */}
            <div className="flex items-center gap-2 mb-1">
              <span className="w-1.5 h-1.5 bg-yellow-400 rounded-full animate-ping" />
              <span className="text-[11px] text-yellow-400 font-medium tracking-wider">AI 解析中</span>
            </div>

            {/* 三步进度列表：已完成步骤淡显，当前步骤高亮 + 闪烁 */}
            {ANALYZING_STEPS.filter(s => s.step <= analyzingStep).map(s => {
              const isCurrent = s.step === analyzingStep
              return (
                <div
                  key={s.step}
                  className={[
                    'flex items-center gap-3 px-3 py-2.5 rounded-lg border animate-fade-in transition-all duration-300',
                    isCurrent
                      ? 'border-yellow-700/50 bg-yellow-950/20'
                      : 'border-gray-800/40 bg-gray-900/30 opacity-50',
                  ].join(' ')}
                >
                  {/* 状态图标 */}
                  <div className="flex-shrink-0 w-5 text-center">
                    {isCurrent
                      ? <span className="text-sm">{s.icon}</span>
                      : <span className="text-green-500 text-xs font-bold">✓</span>
                    }
                  </div>
                  {/* 步骤文字 */}
                  <span className={`text-[12px] ${isCurrent ? 'text-yellow-300' : 'text-gray-500'}`}>
                    {s.label}
                    {isCurrent && (
                      <span className="ml-1 inline-flex gap-0.5">
                        <span className="animate-bounce" style={{ animationDelay: '0ms'   }}>.</span>
                        <span className="animate-bounce" style={{ animationDelay: '150ms' }}>.</span>
                        <span className="animate-bounce" style={{ animationDelay: '300ms' }}>.</span>
                      </span>
                    )}
                  </span>
                  {/* 当前步骤进度条 */}
                  {isCurrent && (
                    <div className="ml-auto w-12 h-1 bg-gray-800 rounded-full overflow-hidden flex-shrink-0">
                      <div className="h-full bg-yellow-500/60 animate-phase-fill rounded-full" />
                    </div>
                  )}
                </div>
              )
            })}

            {/* 底部骨架预览（暗示即将展示的内容） */}
            <div className="mt-2 space-y-2 opacity-20">
              <div className="h-2 bg-gray-700 rounded w-3/4" />
              <div className="h-2 bg-gray-700 rounded w-1/2" />
              <div className="h-2 bg-gray-700 rounded w-2/3" />
            </div>
          </div>
        )}

        {/* ── 解析结果（六模块）── */}
        {analysis && !isAnalyzing && (
          <div className="animate-fade-in">

            {/* ══ 模块一：指令解析 ═══════════════════════════════ */}
            <div className={`px-4 pt-3 pb-3 border-b border-[#111927] ${s!.intent}`}>
              <SectionTitle label="指令解析" accentCls={s!.divider} />
              {/* 原始指令 */}
              <div className="flex items-start gap-2 mb-1.5">
                <span className="text-[9px] text-gray-700 flex-shrink-0 pt-0.5 w-8 text-right">原始</span>
                <span className="text-[11px] text-gray-300 font-mono bg-gray-900/50 px-1.5 py-0.5 rounded border border-gray-800/60">
                  "{analysis.intent.raw}"
                </span>
              </div>
              {/* AI识别意图 */}
              <div className="flex items-start gap-2 mb-1.5">
                <span className="text-[9px] text-gray-700 flex-shrink-0 pt-0.5 w-8 text-right">识别</span>
                <span className="text-[11px] text-gray-300 leading-snug">{analysis.intent.recognized}</span>
              </div>
              {/* 意图标签 */}
              <div className="flex items-center gap-2">
                <span className="text-[9px] text-gray-700 w-8 text-right">分类</span>
                <span className={`text-[10px] px-2 py-0.5 rounded font-bold tracking-wider ${s!.tag}`}>
                  {analysis.intent.intentTag}
                </span>
              </div>
            </div>

            {/* ══ 模块二：战场判断 ═══════════════════════════════ */}
            <div className="px-4 pt-3 pb-3 border-b border-[#111927]">
              <SectionTitle label="当前战场判断" accentCls={s!.divider} />
              {/* 威胁列表 */}
              <div className="space-y-1 mb-2">
                {analysis.assessment.threats.map(t => {
                  const lvl = THREAT_LEVEL[t.level]
                  return (
                    <div key={t.unitId} className="flex items-start gap-2">
                      <div className="flex items-center gap-1 flex-shrink-0 mt-0.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${lvl.dot}`} />
                        <span className={`text-[9px] font-bold w-5 ${lvl.text}`}>{lvl.label}</span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[11px] text-gray-300 font-medium">{t.unitName}</span>
                        <span className="text-gray-600 text-[10px]"> · {t.detail}</span>
                      </div>
                    </div>
                  )
                })}
              </div>
              {/* 我方状态 */}
              <div className="text-[10px] text-gray-600 mb-2 pl-4">{analysis.assessment.teamStatus}</div>
              {/* AI核心判断（高亮显示） */}
              <div className={`rounded px-2.5 py-1.5 border text-[11px] ${s!.intent} ${s!.accent} font-medium leading-snug`}>
                💡 {analysis.assessment.aiJudgment}
              </div>
            </div>

            {/* ══ 模块三：战术目标 ═══════════════════════════════ */}
            <div className={`px-4 pt-3 pb-3 border-b border-[#111927] bg-gradient-to-b ${s!.header}`}>
              <div className="flex items-center gap-2 mb-1">
                <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold tracking-wider ${s!.tag}`}>
                  {analysis.strategyTag}
                </span>
                <span className={`text-sm font-bold ${s!.accent}`}>{analysis.strategy}</span>
              </div>
              <div className="text-[13px] font-bold text-white leading-snug">{analysis.objective}</div>
              {analysis.priority && (
                <div className="text-[11px] text-gray-500 mt-1">{analysis.priority}</div>
              )}
            </div>

            <div className="px-4 py-3 space-y-3">

              {/* ══ 模块四：角色分工 ══════════════════════════════ */}
              <div>
                <SectionTitle label="角色分工" accentCls={s!.divider} />
                <div className="space-y-1.5">
                  {analysis.roleAssignments.map(r => (
                    <div key={r.unitId} className={`flex gap-2.5 px-2.5 py-2 rounded bg-gray-950/50 ${ROLE_ACCENT[r.unitId] ?? 'border-l-2 border-gray-700'}`}>
                      <div className="flex-shrink-0 w-12 text-right">
                        <span className="text-[11px]">{r.emoji}</span>
                        <span className="text-[11px] text-gray-300 font-bold ml-0.5">{r.unitName}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[11px] text-gray-400 leading-snug">{r.action}</div>
                        <div className="text-[9px] text-gray-700 mt-0.5">→ {r.target}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* ══ 模块五：执行阶段（离线回退时显示，在线模式下省略）══ */}
              {analysis.phases && analysis.phases.length > 0 && (
                <div>
                  <SectionTitle label="执行阶段" accentCls={s!.divider} />
                  <div className="flex items-stretch gap-0 rounded overflow-hidden border border-gray-800/50">
                    {analysis.phases.map((phase, idx) => (
                      <div key={phase.phaseNum} className="flex-1 relative">
                        <div className={`flex items-center gap-1.5 px-2 py-1.5 ${s!.phase}`}>
                          <span className="text-[10px] font-bold opacity-70">{phase.phaseNum}</span>
                          <span className="text-[11px] font-bold truncate">{phase.name}</span>
                        </div>
                        <div className="px-2 py-1.5 bg-gray-950/60">
                          {phase.actions.map((act, i) => (
                            <div key={i} className="text-[10px] text-gray-600 flex gap-1 leading-snug mb-0.5">
                              <span className="text-gray-800 flex-shrink-0">·</span><span>{act}</span>
                            </div>
                          ))}
                        </div>
                        {idx < analysis.phases!.length - 1 && (
                          <div className="absolute right-0 top-0 bottom-0 flex items-center z-10">
                            <div className={`w-4 h-full flex items-center justify-center ${s!.phase}`}>
                              <span className="text-[8px] opacity-70">›</span>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ══ 模块六：执行理由 ══════════════════════════════ */}
              <div>
                <SectionTitle label="执行理由" accentCls={s!.divider} />
                <div className="space-y-1.5 mb-2">
                  {analysis.feedback.bullets.map((b, i) => (
                    <div key={i} className="flex gap-2 text-[11px]">
                      <span className="text-gray-700 flex-shrink-0 font-bold">{i + 1}.</span>
                      <span className="text-gray-400 leading-snug">{b}</span>
                    </div>
                  ))}
                </div>
                {/* 策略取舍（主动说明代价） */}
                <div className="rounded bg-gray-900/50 border border-gray-800/40 px-2.5 py-2">
                  <span className="text-[9px] text-gray-700 uppercase tracking-wider">策略取舍 · </span>
                  <span className="text-[11px] text-gray-500 italic">{analysis.feedback.tradeoff}</span>
                </div>
              </div>

            </div>
          </div>
        )}
      </div>
    </div>
  )
}
