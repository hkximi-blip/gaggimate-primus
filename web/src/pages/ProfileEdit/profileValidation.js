// Whole-profile validation before any save path (machine, draft,
// sync). The editor only renders one phase at a time in pro mode, so
// HTML min/max on the visible inputs cannot guard the others; every
// phase is checked here and errors carry the phase index so the form
// can jump to the offending phase.
//
// Firmware note: profile.h parses temperature/duration with
// ArduinoJson `as<float>()`, which yields 0 for JSON strings. Numeric
// fields are therefore coerced to real numbers in the normalized copy
// that actually gets saved.

import { perfPressureCap } from '../../utils/perfStore.js';

export const PROFILE_LIMITS = {
  temperature: { min: 20, max: 110, label: '温度', unit: '°C' },
  phaseTemperature: { min: 20, max: 110, label: '阶段温度', unit: '°C' },
  duration: { min: 0.1, max: 120, label: '时长', unit: 's' },
  power: { min: 0, max: 100, label: '泵功率', unit: '%' },
  pressure: { min: 0, max: 12, label: '目标压力', unit: 'bar' },
  flow: { min: 0, max: 10, label: '目标流速', unit: 'g/s' },
  transitionDuration: { min: 0, max: 60, label: '过渡时长', unit: 's' },
  targetValue: { min: 0.1, max: 200, label: '定量目标', unit: 'g' },
};

function toNumber(value) {
  if (value === '' || value === null || value === undefined) return NaN;
  return typeof value === 'number' ? value : Number(value);
}

function checkRange(errors, phaseIndex, field, raw, limit, { required = true, allowHold = false } = {}) {
  const value = toNumber(raw);
  const where = phaseIndex === null ? '' : `阶段 ${phaseIndex + 1}：`;
  if (!Number.isFinite(value)) {
    if (required) {
      errors.push({ phaseIndex, field, message: `${where}${limit.label}不能为空，请输入数字` });
    }
    return value;
  }
  if (allowHold && value === -1) return value;
  if (value < limit.min || value > limit.max) {
    errors.push({
      phaseIndex,
      field,
      message: `${where}${limit.label} ${value}${limit.unit} 超出范围（${limit.min}–${limit.max}${limit.unit}）`,
    });
  }
  return value;
}

// Firmware stores phase names in a 25-byte buffer incl. NUL, so
// 24 usable bytes; it truncates by byte,
// splitting multi-byte UTF-8 into mojibake. Truncate here on a
// character boundary so what we save is what comes back.
export function truncateUtf8Bytes(text, maxBytes = 24) {
  const value = String(text ?? '');
  const enc = new TextEncoder();
  if (enc.encode(value).length <= maxBytes) return value;
  let out = '';
  for (const ch of value) {
    if (enc.encode(out + ch).length > maxBytes) break;
    out += ch;
  }
  return out;
}

export function validateProfile(profile) {
  const errors = [];
  if (!profile || typeof profile !== 'object') {
    return { ok: false, errors: [{ phaseIndex: null, field: 'profile', message: '方案数据为空' }], profile };
  }
  const normalized = { ...profile };
  if (!String(profile.label ?? '').trim()) {
    errors.push({ phaseIndex: null, field: 'label', message: '方案名称不能为空' });
  }
  normalized.temperature = checkRange(
    errors, null, 'temperature', profile.temperature, PROFILE_LIMITS.temperature,
  );
  if (profile.dose !== undefined && profile.dose !== '' && profile.dose !== null) {
    const dose = toNumber(profile.dose);
    if (!Number.isFinite(dose) || dose < 0 || dose > 100) {
      errors.push({ phaseIndex: null, field: 'dose', message: '粉量超出范围（0–100g）' });
    } else {
      normalized.dose = dose;
    }
  }
  const phases = Array.isArray(profile.phases) ? profile.phases : [];
  if (phases.length === 0) {
    errors.push({ phaseIndex: null, field: 'phases', message: '至少需要一个阶段' });
  }
  normalized.phases = phases.map((rawPhase, index) => {
    const phase = rawPhase && typeof rawPhase === 'object' ? rawPhase : {};
    if (phase !== rawPhase) errors.push({ phaseIndex: index, field: 'phase', message: `阶段 ${index + 1}：阶段数据为空或格式错误` });
    const next = { ...phase };
    if (typeof phase.name === 'string') next.name = truncateUtf8Bytes(phase.name);
    next.duration = checkRange(errors, index, 'duration', phase.duration, PROFILE_LIMITS.duration);
    if (phase.temperature !== undefined && phase.temperature !== null && toNumber(phase.temperature) !== 0) {
      next.temperature = checkRange(
        errors, index, 'temperature', phase.temperature, PROFILE_LIMITS.phaseTemperature,
      );
    } else if (phase.temperature === '' || Number.isNaN(phase.temperature)) {
      errors.push({ phaseIndex: index, field: 'temperature', message: `阶段 ${index + 1}：阶段温度不能为空，请输入数字（0 表示跟随方案温度）` });
    }
    const pump = phase.pump;
    if (pump && typeof pump === 'object') {
      if (pump.target !== 'pressure' && pump.target !== 'flow') {
        errors.push({ phaseIndex: index, field: 'pump', message: `阶段 ${index + 1}：泵模式无效（${pump.target ?? '缺失'}），只能是压力或流速控制` });
      }
      const nextPump = { ...pump };
      const pressureRequired = pump.target === 'pressure';
      const flowRequired = pump.target === 'flow';
      nextPump.pressure = checkRange(
        errors, index, 'pressure', pump.pressure,
        { ...PROFILE_LIMITS.pressure, label: pressureRequired ? '目标压力' : '压力上限' },
        { allowHold: true },
      );
      nextPump.flow = checkRange(
        errors, index, 'flow', pump.flow,
        { ...PROFILE_LIMITS.flow, label: flowRequired ? '目标流速' : '流速上限' },
        { allowHold: true },
      );
      const cap = perfPressureCap();
      if (cap && Number.isFinite(nextPump.pressure) && nextPump.pressure > cap) {
        errors.push({ phaseIndex: index, field: 'pressure', message: `阶段 ${index + 1}：压力 ${nextPump.pressure}bar 超过本机实测上限 ${cap}bar（性能测试）` });
      }
      if (pressureRequired && Number.isFinite(nextPump.pressure) && nextPump.pressure === 0) {
        errors.push({ phaseIndex: index, field: 'pressure', message: `阶段 ${index + 1}：压力模式目标压力不能为 0bar` });
      }
      if (flowRequired && Number.isFinite(nextPump.flow) && nextPump.flow === 0) {
        errors.push({ phaseIndex: index, field: 'flow', message: `阶段 ${index + 1}：流速模式目标流速不能为 0g/s` });
      }
      next.pump = nextPump;
    } else {
      next.pump = checkRange(errors, index, 'pump', pump, PROFILE_LIMITS.power);
    }
    if (phase.transition) {
      next.transition = {
        ...phase.transition,
        duration: checkRange(
          errors, index, 'transitionDuration', phase.transition.duration ?? 0,
          PROFILE_LIMITS.transitionDuration,
        ),
      };
    }
    if (phase.targets !== undefined && !Array.isArray(phase.targets)) {
      errors.push({ phaseIndex: index, field: 'targets', message: `阶段 ${index + 1}：定量目标数据格式错误` });
    }
    if (Array.isArray(phase.targets)) {
      next.targets = phase.targets.map(target => ({
        ...(target && typeof target === 'object' ? target : {}),
        value: checkRange(errors, index, 'targetValue', target?.value, PROFILE_LIMITS.targetValue),
      }));
    }
    return next;
  });
  return { ok: errors.length === 0, errors, profile: normalized };
}

export function validationSummary(errors) {
  if (!errors?.length) return '';
  const first = errors[0];
  return errors.length === 1 ? first.message : `${first.message}（共 ${errors.length} 处问题）`;
}
