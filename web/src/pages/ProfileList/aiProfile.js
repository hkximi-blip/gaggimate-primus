// AI/local recommended profile generation with strict validation.
// A generated spec is only a preview until the user confirms;
// saving goes through the existing req:profiles:save path with no
// id (new profile, never overwrites, never auto-selects/brews).

import { truncateUtf8Bytes } from '../ProfileEdit/profileValidation.js';
import { perfPressureCap } from '../../utils/perfStore.js';

const SPEC_KEYS = ['label', 'temperature', 'doseGrams', 'targetWeight', 'phases', 'rationale'];
const PHASE_KEYS = ['name', 'phase', 'duration', 'pressure', 'flow'];

export class ProfileSpecError extends Error {}

const numIn = (value, lo, hi, label) => {
  // Strict types: booleans/blank strings/objects/arrays are
  // rejected, never coerced (Number(true)=1, Number('')=0,
  // Number([])=0 would otherwise slip through range checks).
  if (
    typeof value === 'boolean' ||
    value == null ||
    typeof value === 'object' ||
    (typeof value === 'string' && value.trim() === '')
  ) {
    throw new ProfileSpecError(`${label}类型不合法（须为数字），已拦截。`);
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < lo || n > hi) {
    throw new ProfileSpecError(`${label}超出安全范围（${lo}–${hi}）：${value}，已拦截。`);
  }
  return n;
};

// Strict schema + danger limits: pressure >12 bar, temperature
// >100°C etc. are rejected outright, never clamped silently.
export function validateProfileSpec(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new ProfileSpecError('AI 返回的不是曲线 JSON 对象，已拦截。');
  }
  for (const key of Object.keys(spec)) {
    if (!SPEC_KEYS.includes(key)) throw new ProfileSpecError(`AI 曲线含未知字段「${key}」，已拦截。`);
  }
  const label = typeof spec.label === 'string' ? spec.label.trim().slice(0, 40) : '';
  if (!label) throw new ProfileSpecError('AI 曲线缺少名称，已拦截。');
  const temperature = numIn(spec.temperature, 80, 100, '水温');
  const doseGrams = spec.doseGrams == null ? 18 : numIn(spec.doseGrams, 14, 24, '粉量');
  const targetWeight = numIn(spec.targetWeight, 20, 60, '目标液重');
  if (!Array.isArray(spec.phases) || spec.phases.length < 2 || spec.phases.length > 6) {
    throw new ProfileSpecError('AI 曲线阶段数须为 2–6，已拦截。');
  }
  let total = 0;
  let brewCount = 0;
  const phases = spec.phases.map((phase, i) => {
    if (!phase || typeof phase !== 'object' || Array.isArray(phase)) throw new ProfileSpecError(`第 ${i + 1} 阶段格式错误，已拦截。`);
    for (const key of Object.keys(phase)) {
      if (!PHASE_KEYS.includes(key)) throw new ProfileSpecError(`第 ${i + 1} 阶段含未知字段「${key}」，已拦截。`);
    }
    if (!['preinfusion', 'brew'].includes(phase.phase)) {
      throw new ProfileSpecError(`第 ${i + 1} 阶段类型不合法，已拦截。`);
    }
    if (phase.phase === 'brew') brewCount += 1;
    const duration = numIn(phase.duration, 1, 60, `第 ${i + 1} 阶段时长`);
    total += duration;
    return {
      name: truncateUtf8Bytes(typeof phase.name === 'string' && phase.name.trim() ? phase.name.trim() : phase.phase === 'preinfusion' ? '预浸' : '主萃'),
      phase: phase.phase,
      duration,
      pressure: numIn(phase.pressure, 0, perfPressureCap() ?? 12, `第 ${i + 1} 阶段压力`),
      flow: phase.flow == null ? 0 : numIn(phase.flow, 0, 6, `第 ${i + 1} 阶段流量`),
    };
  });
  if (brewCount === 0) throw new ProfileSpecError('AI 曲线没有主萃阶段，已拦截。');
  if (total < 15 || total > 70) throw new ProfileSpecError(`总时长 ${total}s 超出 15–70s，已拦截。`);
  return {
    label,
    temperature,
    doseGrams,
    targetWeight,
    phases,
    rationale: typeof spec.rationale === 'string' ? spec.rationale.trim().slice(0, 300) : '',
  };
}

export function specToProfile(spec) {
  const lastBrew = spec.phases.map(p => p.phase).lastIndexOf('brew');
  return {
    label: spec.label,
    type: 'pro',
    description: spec.rationale || 'AI 推荐方案（保存前经本地可行性评分）',
    temperature: spec.temperature,
    phases: spec.phases.map((phase, i) => ({
      name: phase.name,
      phase: phase.phase,
      valve: 1,
      duration: phase.duration,
      temperature: 0,
      transition: {
        type: phase.phase === 'preinfusion' ? 'ease-out' : 'instant',
        duration: phase.phase === 'preinfusion' ? 3 : 0,
        adaptive: true,
      },
      pump: { target: 'pressure', pressure: phase.pressure, flow: phase.flow },
      targets: i === lastBrew ? [{ type: 'volumetric', value: spec.targetWeight }] : [],
    })),
  };
}

// Local template when no cloud AI: roast/process based, labeled.
export function localProfileSpec({ name, roastLevel = '', process = '' } = {}) {
  const light = /浅烘/.test(roastLevel);
  const dark = /深烘/.test(roastLevel);
  const fermented = /厌氧|日晒/.test(process);
  const spec = {
    label: `${name || '本地模板'} 推荐方案`,
    temperature: light ? 94 : dark ? 91 : 93,
    doseGrams: 18,
    targetWeight: light ? 42 : dark ? 34 : 38,
    rationale: '本地规则模板：按烘焙度/处理法生成，未调用云端 AI。',
    phases: [
      { name: '低压预浸', phase: 'preinfusion', duration: light ? 10 : 7, pressure: 2.5, flow: 2 },
      { name: '升压主萃', phase: 'brew', duration: 12, pressure: light ? 8.5 : 9, flow: 0 },
      { name: '降压收尾', phase: 'brew', duration: 12, pressure: 6.5, flow: 0 },
    ],
  };
  if (fermented) spec.temperature -= 0.5;
  return validateProfileSpec(spec);
}
