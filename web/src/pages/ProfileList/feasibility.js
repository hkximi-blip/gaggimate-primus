// Local rule-based feasibility check for extraction profiles.
//
// Honesty constraint: the web UI has no external AI endpoint or API
// key, so this must never pretend to call a cloud model. It is a
// deterministic rule engine over espresso brewing basics (temperature,
// preinfusion, pressure peak, duration, yield ratio, end conditions),
// and the UI labels it 本地规则验证.
//
// Future extension point: pass an `externalValidator` (async
// profile -> result with the same shape) to
// validateProfileFeasibility once a real AI service is wired up with
// user consent and credentials; until then no such button exists.

export const FEASIBILITY_RULES = [
  '水温 88–96°C 为常规萃取区间；偏低易酸涩萃取不足，偏高易苦涩过萃（深烘取低段、浅烘取高段）。',
  '预浸 3–15s、低压（≤6 bar）润湿粉饼可减少通道效应；过长或高压预浸会扰动粉饼。',
  '主萃压力峰值 7–9.5 bar 常见；超过 10 bar 粉饼易被压实/穿孔，萃取不均风险上升。',
  '相邻阶段压力突变超过 4 bar 易冲开粉饼形成通道，建议渐变升压/降压。',
  '总时长 20–45s 为意式常规窗口（有液重结束条件时阶段时长只是上限）。',
  '目标液重按 18g 粉估算粉液比 1:1.5–1:2.5（27–45g）常见；无液重目标靠时间停杯，重复性较差。',
  '流量上限过高（>5 ml/s）时泵会冲刷粉饼；阶段应有明确结束条件（液重/压力/流量/时长）。',
];

const DEDUCTION = { risk: 18, warn: 8, info: 2, ok: 0 };

function phasesOf(profile) {
  return Array.isArray(profile?.phases) ? profile.phases : [];
}

function num(value) {
  return Number.isFinite(value) ? value : null;
}

// Pump target of a phase: { kind: 'pressure'|'flow'|'on'|'off', pressure, flow }
function pumpTarget(phase) {
  const pump = phase?.pump;
  if (typeof pump === 'number') return { kind: pump === 0 ? 'off' : 'on' };
  if (!pump || typeof pump !== 'object') return { kind: 'off' };
  return {
    kind: pump.target === 'flow' ? 'flow' : 'pressure',
    pressure: num(pump.pressure),
    flow: num(pump.flow),
  };
}

export function validateProfileLocally(profile) {
  const phases = phasesOf(profile);
  const issues = [];
  const add = (level, title, detail, suggestion) =>
    issues.push({ level, title, detail, suggestion });

  if (profile?.utility) {
    return {
      score: null,
      verdict: '不适用',
      verdictLevel: 'info',
      issues: [
        {
          level: 'info',
          title: '功能方案不做萃取验证',
          detail: '冲洗/除垢等功能方案不按意式萃取参数评估。',
          suggestion: '选择萃取方案后再运行验证。',
        },
      ],
      metrics: {},
      source: 'local-rules',
    };
  }

  if (phases.length === 0) {
    add(
      'risk',
      '没有阶段',
      '方案没有任何阶段，机器无从执行。',
      '在编辑页至少添加预浸与主萃两个阶段。',
    );
  }

  const totalSeconds = phases.reduce((sum, p) => sum + (num(p?.duration) ?? 0), 0);
  const prePhases = phases.filter(p => p?.phase === 'preinfusion');
  const brewPhases = phases.filter(p => p?.phase !== 'preinfusion');
  const preSeconds = prePhases.reduce((sum, p) => sum + (num(p?.duration) ?? 0), 0);
  const targetWeight = (() => {
    for (let i = phases.length - 1; i >= 0; i--) {
      const target = phases[i]?.targets?.find(t => t.type === 'volumetric');
      if (target && Number.isFinite(target.value)) return target.value;
    }
    return null;
  })();
  const brewPressures = brewPhases
    .map(p => pumpTarget(p).pressure)
    .filter(v => v != null && v >= 0);
  const peakPressure = brewPressures.length ? Math.max(...brewPressures) : null;
  const flowCaps = phases.map(p => pumpTarget(p).flow).filter(v => v != null && v >= 0);
  const maxFlow = flowCaps.length ? Math.max(...flowCaps) : null;
  const temperature = num(profile?.temperature);

  // --- Temperature ---
  if (temperature == null || temperature <= 0) {
    add(
      'warn',
      '未设定水温',
      '方案没有温度设定，将沿用机器当前温度。',
      '设定 88–96°C 之间的目标温度，深烘取低段、浅烘取高段。',
    );
  } else if (temperature < 85) {
    add(
      'risk',
      `水温过低 ${temperature}°C`,
      '低于 85°C 溶解速率明显不足，易酸涩、水感重。',
      '提高到 88–94°C 再试。',
    );
  } else if (temperature < 88) {
    add(
      'warn',
      `水温偏低 ${temperature}°C`,
      '88°C 以下萃取偏弱，浅烘豆易酸涩。',
      '深烘可保留；中浅烘建议 90–94°C。',
    );
  } else if (temperature > 98) {
    add(
      'risk',
      `水温过高 ${temperature}°C`,
      '98°C 以上易烫出苦涩与焦感，且接近沸腾不稳定。',
      '降到 92–96°C。',
    );
  } else if (temperature > 96) {
    add(
      'warn',
      `水温偏高 ${temperature}°C`,
      '96°C 以上苦味物质溶出加快。',
      '深烘建议降到 88–92°C；浅烘可保留高段。',
    );
  } else {
    add(
      'ok',
      `水温 ${temperature}°C 合理`,
      '落在 88–96°C 常规区间。',
      '按烘焙度微调：深烘低段、浅烘高段。',
    );
  }
  const phaseTemps = phases.map(p => num(p?.temperature)).filter(v => v != null && v > 0);
  if (temperature && phaseTemps.some(v => Math.abs(v - temperature) > 3)) {
    add(
      'warn',
      '阶段温度跳变大',
      '有阶段温度与方案温度相差超过 3°C，锅炉跟随不及会实际偏离。',
      '阶段温差控制在 3°C 以内。',
    );
  }

  // --- Preinfusion ---
  if (prePhases.length === 0) {
    add(
      'info',
      '无预浸阶段',
      '直接高压萃取，粉饼均匀润湿不足时易通道。',
      '可加 3–8s 低压预浸 + 短暂静置（bloom）。',
    );
  } else if (preSeconds > 25) {
    add(
      'risk',
      `预浸过长 ${Math.round(preSeconds)}s`,
      '预浸超过 25s 粉饼过度浸泡，主萃易过萃发苦。',
      '缩到 5–15s。',
    );
  } else if (preSeconds > 15) {
    add(
      'warn',
      `预浸偏长 ${Math.round(preSeconds)}s`,
      '15s 以上预浸会拉长总接触时间。',
      '深烘/细粉可保留；一般缩到 8–12s。',
    );
  } else if (preSeconds < 2) {
    add(
      'warn',
      `预浸过短 ${Math.round(preSeconds)}s`,
      '不足 2s 水来不及均匀润湿粉饼。',
      '延长到 3–8s。',
    );
  } else {
    add(
      'ok',
      `预浸 ${Math.round(preSeconds)}s 合理`,
      '落在 3–15s 常见区间。',
      '观察粉饼润湿是否均匀再微调。',
    );
  }
  const prePressures = prePhases.map(p => pumpTarget(p).pressure).filter(v => v != null && v >= 0);
  const prePeak = prePressures.length ? Math.max(...prePressures) : null;
  if (prePeak != null && prePeak > 8) {
    add(
      'risk',
      `预浸压力过高 ${prePeak} bar`,
      '高压预浸会直接冲开粉饼，通道风险高。',
      '预浸压力降到 2–4 bar。',
    );
  } else if (prePeak != null && prePeak > 6) {
    add(
      'warn',
      `预浸压力偏高 ${prePeak} bar`,
      '6 bar 以上预浸接近主萃压力。',
      '降到 2–5 bar 更稳妥。',
    );
  }

  // --- Main pressure / flow ---
  if (peakPressure == null) {
    if (brewPhases.some(p => pumpTarget(p).kind === 'on')) {
      add(
        'info',
        '主萃压力由机器决定',
        '简易方案泵为开关式，峰值取决于机器设定，无法在此评估。',
        '确认机器目标压力在 8–9.5 bar 左右。',
      );
    }
  } else if (peakPressure > 10) {
    add(
      'risk',
      `主萃压力过高 ${peakPressure} bar`,
      '超过 10 bar 粉饼易压实或穿孔，流速与萃取不均。',
      '峰值降到 8–9.5 bar。',
    );
  } else if (peakPressure > 9.5) {
    add(
      'warn',
      `主萃压力偏高 ${peakPressure} bar`,
      '9.5 bar 以上对布粉均匀度要求更高。',
      '可降到 9 bar 左右对比口感。',
    );
  } else if (peakPressure < 6) {
    add(
      'warn',
      `主萃压力偏低 ${peakPressure} bar`,
      '6 bar 以下萃取偏弱，易水感、酸感突出（低压萃取风格除外）。',
      '常规意式升到 8–9 bar。',
    );
  } else {
    add(
      'ok',
      `主萃峰值 ${peakPressure} bar 合理`,
      '落在 7–9.5 bar 常见区间。',
      '结合流速观察是否通道。',
    );
  }
  if (maxFlow != null && maxFlow > 6) {
    add(
      'risk',
      `流量上限过高 ${maxFlow} ml/s`,
      '高流量会冲刷粉饼表面，萃取不均。',
      '流量上限降到 2–4 ml/s。',
    );
  } else if (maxFlow != null && maxFlow > 5) {
    add('warn', `流量上限偏高 ${maxFlow} ml/s`, '5 ml/s 以上泵冲刷明显。', '降到 4 ml/s 以内。');
  }

  // --- Pressure jumps between brew phases ---
  let maxJump = 0;
  for (let i = 1; i < brewPhases.length; i++) {
    const prev = pumpTarget(brewPhases[i - 1]).pressure;
    const curr = pumpTarget(brewPhases[i]).pressure;
    if (prev != null && curr != null && prev >= 0 && curr >= 0) {
      maxJump = Math.max(maxJump, Math.abs(curr - prev));
    }
  }
  if (maxJump > 6) {
    add(
      'risk',
      `压力突变 ${maxJump.toFixed(1)} bar`,
      '相邻阶段压力跳变过大，易冲开粉饼形成通道。',
      '中间加过渡阶段渐变升/降压。',
    );
  } else if (maxJump > 4) {
    add(
      'warn',
      `压力突变 ${maxJump.toFixed(1)} bar`,
      '压力跳变超过 4 bar，粉饼受力骤变。',
      '拆成两段渐变更稳。',
    );
  }

  // --- Duration ---
  if (totalSeconds > 0) {
    if (totalSeconds < 15) {
      add(
        'risk',
        `总时长过短 ${Math.round(totalSeconds)}s`,
        '15s 内很难完成意式萃取，易严重萃取不足。',
        '主萃延长到总时长 25–35s。',
      );
    } else if (totalSeconds < 20) {
      add(
        'warn',
        `总时长偏短 ${Math.round(totalSeconds)}s`,
        '20s 以下萃取偏弱。',
        '延长主萃或调细研磨。',
      );
    } else if (totalSeconds > 60) {
      add(
        targetWeight ? 'warn' : 'risk',
        `总时长过长 ${Math.round(totalSeconds)}s`,
        targetWeight
          ? '有液重结束条件时阶段时长只是上限，但上限过长时液重未达会长时间过萃。'
          : '无液重结束且总时长超过 60s，几乎必然过萃。',
        '把上限收到 45s 左右，或加液重结束条件。',
      );
    } else if (totalSeconds > 45) {
      add(
        'warn',
        `总时长偏长 ${Math.round(totalSeconds)}s`,
        '45s 以上接触时间长，苦涩风险上升（有液重结束时为上限）。',
        '观察实际停杯时间，必要时缩短。',
      );
    } else {
      add(
        'ok',
        `总时长 ${Math.round(totalSeconds)}s 合理`,
        '落在 20–45s 常规窗口。',
        '以实际出液与口感为准微调。',
      );
    }
  }
  if (phases.some(p => (num(p?.duration) ?? 0) <= 0)) {
    add('warn', '有阶段时长为 0', '零时长阶段不会执行，可能是误填。', '删除该阶段或补上时长。');
  }
  const longPumpOff = brewPhases.some(
    p => pumpTarget(p).kind === 'off' && (num(p?.duration) ?? 0) > 10,
  );
  if (longPumpOff) {
    add(
      'warn',
      '主萃中长时间停泵',
      '主萃停泵超过 10s，粉饼降温且萃取中断。',
      '停泵静置放在预浸段，主萃保持连续。',
    );
  }

  // --- Target weight / ratio (dose unknown: assume 18g, stated in UI) ---
  if (targetWeight == null) {
    add(
      'warn',
      '无目标液重',
      '没有液重结束条件，只能靠时间停杯，重复性较差。',
      '加 32–40g 液重目标（18g 粉约 1:1.8–1:2.2）。',
    );
  } else if (targetWeight < 25) {
    add(
      'warn',
      `目标液重偏少 ${targetWeight}g`,
      '按 18g 粉估算粉液比低于 1:1.4，属短萃/ristretto。',
      '常规意式可升到 32–40g；刻意短萃可忽略。',
    );
  } else if (targetWeight > 50) {
    add(
      'warn',
      `目标液重偏多 ${targetWeight}g`,
      '按 18g 粉估算粉液比高于 1:2.8，易稀薄过萃（lungo 风格除外）。',
      '常规意式收到 36–45g。',
    );
  } else {
    add(
      'ok',
      `目标液重 ${targetWeight}g 合理`,
      '按 18g 粉估算粉液比在 1:1.5–1:2.5 内。',
      '粉量不同时按比例换算。',
    );
  }

  // --- Stage count & end conditions ---
  if (phases.length === 1) {
    add('info', '只有 1 个阶段', '无预浸与压力变化，控制维度少。', '可拆预浸 + 主萃两段起步。');
  } else if (phases.length > 8) {
    add(
      'warn',
      `阶段过多 ${phases.length} 个`,
      '阶段越多切换扰动与调参难度越高。',
      '合并目标相近的阶段，控制在 4–6 个。',
    );
  }
  const lastBrew = brewPhases[brewPhases.length - 1];
  if (lastBrew && !(Array.isArray(lastBrew.targets) && lastBrew.targets.length > 0)) {
    add(
      'info',
      '末段无结束条件',
      '最后主萃阶段没有液重/压力/流量目标，只能等时长走完。',
      '给末段加液重目标自动停杯。',
    );
  }

  const deduction = issues.reduce((sum, issue) => sum + (DEDUCTION[issue.level] ?? 0), 0);
  const score = Math.max(5, Math.min(98, 100 - deduction));
  const verdict = score >= 85 ? '可行' : score >= 65 ? '需调整' : '风险高';
  const verdictLevel = score >= 85 ? 'ok' : score >= 65 ? 'warn' : 'risk';
  const order = { risk: 0, warn: 1, info: 2, ok: 3 };
  issues.sort((a, b) => order[a.level] - order[b.level]);

  return {
    score,
    verdict,
    verdictLevel,
    issues,
    metrics: {
      temperature,
      preSeconds: Math.round(preSeconds),
      totalSeconds: Math.round(totalSeconds),
      peakPressure,
      maxFlow,
      targetWeight,
      stageCount: phases.length,
    },
    source: 'local-rules',
  };
}

// Reserved interface for a future external AI validator. Without one
// configured this always runs the local rule engine and says so.
export async function validateProfileFeasibility(profile, { externalValidator = null } = {}) {
  if (typeof externalValidator === 'function') {
    return externalValidator(profile);
  }
  return validateProfileLocally(profile);
}
