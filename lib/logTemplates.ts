// ─────────────────────────────────────────────────────────────
// lib/logTemplates.ts
//
// 所有"AI生成"文本的统一出口。
// 这是接入真实大模型API的"边界文件"：
//   当前：返回静态模拟文本
//   接入真实AI时：将每个函数替换为 await callLLM(prompt)
//
// 分为三类：
//   systemLog   — 系统固定文本（无需AI）
//   aiLog       — 模拟AI输出文本（接入边界）
//   phaseLog    — 阶段切换提示（接入边界）
// ─────────────────────────────────────────────────────────────

// ── 系统日志（固定格式）─────────────────────────────────────
export const systemLog = {
  commandReceived: (cmd: string) =>
    `▶ 战术指令已接收："${cmd}"`,

  analysisComplete: (strategy: string) =>
    `🤖 [AI] 策略已确定：${strategy}`,

  executionComplete: () =>
    `✅ 本轮战术执行完毕`,

  case3Snapshot: (hp: number, maxHp: number) =>
    `⚠️ 战场快照：法师 HP ${hp}/${maxHp}（${Math.round(hp / maxHp * 100)}%）`,
}

// ── AI协调日志（模拟AI生成，接入真实API后替换）────────────────

export const aiLog = {
  // Case 1：全员集火
  case1: {
    phaseOneCoord:  () => '🤖 [AI协调] 全员目标锁定 BOSS，战士前压维持嘲讽，输出单位就位',
    phaseTwoCoord:  () => '🤖 [AI协调] 进入全火力输出状态，辅助全程维持战士奶量',
    evalComplete:   () => '🤖 [AI评估] 集火策略有效，BOSS 血量已压低约 19%，态势稳定',
  },

  // Case 2：先控后打
  case2: {
    phaseOneCoord:  () => '🤖 [AI协调] 第一阶段目标锁定：左侧精英，法师优先发动冰霜控制',
    phaseTwoCoord:  () => '🤖 [AI协调] 左侧精英已冻结，威胁解除 → 全员转向 BOSS，进入集火阶段',
    evalComplete:   () => '🤖 [AI评估] 分阶段策略完整执行，侧翼安全，当前集火态势良好',
  },

  // Case 3：保护残血
  case3: {
    triggerAlert:   () => '🤖 [AI] 战斗模式切换：[输出优先] → [生存优先]，判断依据：核心输出单位面临阵亡',
    phaseOneCoord:  () => '🤖 [AI协调] 战士嘲讽已激活，全场仇恨锁定 → 法师后撤窗口开启',
    phaseTwoCoord:  () => '🤖 [AI协调] 法师已进入安全区，辅助持续续血中，等待恢复后重启进攻阵型',
    evalComplete:   () => '🤖 [AI评估] 法师脱离危险（HP ~75%），战力完整性已保全，可准备重启进攻',
  },
}

// ── 阶段切换提示（渲染为日志中的分隔横幅）──────────────────────

export const phaseLog = {
  case1: {
    phase1: '第一阶段  ·  目标锁定',
    phase2: '第二阶段  ·  集火爆发',
  },
  case2: {
    phase1: '第一阶段  ·  控制左侧精英',
    phase2: '第二阶段  ·  转火 BOSS',
  },
  case3: {
    phase1: '第一阶段  ·  危机响应',
    phase2: '第二阶段  ·  稳定阵型',
  },
}
