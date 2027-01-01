// Local rule fallbacks for AI advice features. Deterministic,
// based only on the data passed in; UI labels them 本地规则.

export function localShotDiagnosis({ durationSec, volume, ratio, grade, balance, flavors }) {
  const lines = [];
  if (durationSec != null) {
    if (durationSec < 20) lines.push(`时长 ${durationSec}s 偏短：可能研磨偏粗或粉量不足，下杯调细一格或加粉 0.5g。`);
    else if (durationSec > 35) lines.push(`时长 ${durationSec}s 偏长：可能研磨偏细，下杯调粗一格防苦涩。`);
    else lines.push(`时长 ${durationSec}s 在常规窗口。`);
  }
  if (ratio != null) {
    if (ratio < 1.7) lines.push(`粉液比 1:${ratio.toFixed(1)} 偏浓短：酸苦集中，可拉长到 1:2。`);
    else if (ratio > 2.6) lines.push(`粉液比 1:${ratio.toFixed(1)} 偏长：易水感，下杯缩短液重。`);
    else lines.push(`粉液比 1:${ratio.toFixed(1)} 常规。`);
  }
  if (balance === 'sour') lines.push('评价偏酸：下杯调细研磨、升温 1°C 或拉长粉液比，三选一改。');
  if (balance === 'bitter') lines.push('评价偏苦：下杯调粗研磨、降温 1°C 或缩短粉液比，三选一改。');
  if (grade && /很难喝|难喝/.test(grade)) lines.push(`本杯评价「${grade}」：先查布粉/压粉均匀与通道，再动参数，一次只改一个变量。`);
  if (grade && /很好喝|好喝/.test(grade) && balance !== 'sour' && balance !== 'bitter') {
    lines.push(`本杯评价「${grade}」：参数可复现，下杯保持，只微调研磨对齐时长。`);
  }
  if (flavors?.length) lines.push(`记录风味：${flavors.join('、')}。`);
  if (!lines.length) lines.push('记录指标不足，先补粉量/液重/评价再诊断。');
  return lines.join('\n');
}

export function localCurveInterpretation(stats) {
  if (!stats) return '暂无曲线数据，先选择一条萃取记录。';
  const lines = [];
  const { durationSec, peakPressure, pressureDrop, flowSpike, tempRange } = stats;
  if (peakPressure != null && peakPressure > 10) lines.push(`峰值压力 ${peakPressure.toFixed(1)} bar 偏高，粉饼易压实/穿孔。`);
  if (pressureDrop != null && pressureDrop > 3) lines.push(`主萃压力骤降 ${pressureDrop.toFixed(1)} bar，疑似通道效应：查布粉压粉、降低峰值或延长预浸。`);
  if (flowSpike) lines.push('流量出现尖峰，与压力骤降同时出现更像通道；单独尖峰先查秤/传感器毛刺。');
  if (tempRange != null && tempRange > 3) lines.push(`温度波动 ${tempRange.toFixed(1)}°C 偏大，预热与冲洗后再萃。`);
  if (durationSec != null && durationSec < 20) lines.push(`总时长 ${durationSec.toFixed(0)}s 偏短，研磨偏粗嫌疑。`);
  if (durationSec != null && durationSec > 40) lines.push(`总时长 ${durationSec.toFixed(0)}s 偏长，研磨偏细嫌疑。`);
  if (!lines.length) lines.push('曲线无明显异常：压力/流量/温度走势平稳，未见通道嫌疑。');
  return lines.join('\n');
}

export function localStatsInsight(summary) {
  if (!summary || !summary.totalShots) return '暂无统计数据，先生成统计再看洞察。';
  const lines = [`共 ${summary.totalShots} 杯`];
  if (summary.avgDuration) lines.push(`平均时长 ${Number(summary.avgDuration).toFixed(1)}s`);
  if (summary.avgWeight) lines.push(`平均液重 ${Number(summary.avgWeight).toFixed(1)}g`);
  if (summary.goodRate != null) lines.push(`好喝率 ${Math.round(summary.goodRate * 100)}%（基于已评价记录）`);
  if (summary.bestBean) lines.push(`评价最好的豆：${summary.bestBean}`);
  if (summary.bestProfile) lines.push(`评价最好的曲线：${summary.bestProfile}`);
  lines.push('以上只汇总本地已有数据；评价样本少时结论仅供参考。');
  return lines.join('；') + '。';
}

export function localOneLineAdvice({ bean, fresh, lastGrade, lastBalance }) {
  if (!bean) return '先在豆仓选一袋在用豆，再开萃。';
  if (fresh?.phase === 'resting') return `${bean.name} 还在养豆第 ${fresh.days} 天，建议养满 ${fresh.restDays} 天；现在萃延长预浸排气。`;
  if (lastBalance === 'sour') return `上一杯偏酸：${bean.name} 这杯调细一格或升温 1°C。`;
  if (lastBalance === 'bitter') return `上一杯偏苦：${bean.name} 这杯调粗一格或降温 1°C。`;
  if (lastGrade && /很好喝|好喝/.test(lastGrade)) return `上一杯${lastGrade}，${bean.name} 保持参数复现即可。`;
  if (fresh?.phase === 'past') return `${bean.name} 已过赏味期，研磨略调细尽快喝完。`;
  if (fresh?.phase === 'tasting')
    return `${bean.name} 在赏味期，按当前方案开萃，盯 25–32s 出液。`;
  // No roast date: freshness is unknown, never claim 赏味期.
  return `${bean.name} 缺烘焙日期，赏味状态未知；补上日期再判断，先按当前方案开萃盯 25–32s。`;
}
