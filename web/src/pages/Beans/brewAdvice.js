// Local rule-based brew advice for a bean. Used when no cloud AI
// is configured / allowed; the UI labels it 本地规则建议. Advice
// only — never writes a profile or sends anything to the machine.
export function localBrewAdvice(bean, fresh) {
  const roast = bean.roastLevel ?? '';
  const process = bean.process ?? '';
  let temp = '92–93.5°C';
  let ratio = '1:2 – 1:2.2';
  let pressure = '预浸 2–3 bar 约 8s，升至 9 bar 主萃，后段缓降至 6 bar 左右';
  let grind = '以 25–30s 出液为基准微调：流速快调细，流速慢/苦涩调粗';
  if (/浅烘/.test(roast)) {
    temp = '93–94.5°C';
    ratio = '1:2.2 – 1:2.5';
    pressure = '预浸 2 bar 约 10s 充分浸润，峰值 8–9 bar，后段降压防尾段苦涩';
    grind = '浅烘偏细研磨；酸而薄先调细或拉长粉液比，苦而干再调粗';
  } else if (/深烘/.test(roast)) {
    temp = '90–92°C';
    ratio = '1:1.8 – 1:2';
    pressure = '预浸 3 bar 约 5s，峰值 8.5–9 bar，避免长时间高压带出焦苦';
    grind = '深烘偏粗研磨；焦苦先调粗或降温，寡淡再调细';
  }
  const notes = [];
  if (/厌氧|日晒/.test(process)) {
    notes.push('发酵/日晒豆风味强，水温可比上表再降 0.5°C，粉液比取下限防过萃');
  }
  if (/水洗/.test(process)) notes.push('水洗豆干净明亮，水温取上表上限更易出酸质层次');
  if (fresh?.phase === 'resting') {
    notes.push(`还在养豆（第 ${fresh.days} 天），建议养满 ${fresh.restDays} 天再萃；现在萃可延长预浸排气`);
  } else if (fresh?.phase === 'past') {
    notes.push('已过赏味期，研磨略调细、水温略升弥补风味流失，尽快喝完');
  } else if (fresh?.phase === 'tasting') {
    notes.push('处于赏味期，按上表起步后以味道微调即可');
  } else {
    notes.push('缺烘焙日期，赏味状态未知；补上日期后才能判断养豆/赏味期');
  }
  return [
    `粉量：18g 起步（粉碗容量允许可 18–20g）`,
    `水温：${temp}`,
    `压力曲线思路：${pressure}`,
    `粉液比：${ratio}（18g 粉约出液 ${ratio.includes('2.5') ? '40–45g' : ratio.includes('1.8') ? '32–36g' : '36–40g'}，总时长约 25–32s）`,
    `研磨方向：${grind}`,
    ...notes.map(n => `提示：${n}`),
  ].join('\n');
}
