// Whole-profile validation before any save path (machine, draft,
// sync). The editor only renders one phase at a time in pro mode, so
// HTML min/max on the visible inputs cannot guard the others; every
// phase is checked here and errors carry the phase index so the form
// can jump to the offending phase.
//
// Firmware note: profile.h parses temperature/duration with
// ArduinoJson `as<float>()`, which yields 0 for JSON strings. Numeric
// fields are therefore coerced to real numbers in the normalized copy
// that actually gets saved. Conversely, the simple pump value must be
// an integer: profile.h branches on `p["pump"].is<int>()`, so a
// non-integer would fall into the advanced-object branch and be
// rejected by the machine.
//
// Device capability and measured-machine limits are enforced separately
// by the shared machine-write gate (src/utils/profileWriteGate.js);
// taste / feasibility advice (feasibility.js) is advisory only and must
// never be the hard blocker for a machine write.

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

export const PROFILE_TYPES = ['standard', 'pro'];
export const PHASE_TYPES = ['preinfusion', 'brew'];
export const VALVE_STATES = [0, 1];
export const TRANSITION_TYPES = ['instant', 'linear', 'ease-in', 'ease-out', 'ease-in-out'];
export const TARGET_TYPES = ['volumetric', 'ratio', 'pressure', 'flow', 'pumped'];
export const TARGET_OPERATORS = ['gte', 'lte'];
// Per-target-type value ranges (the schema enforces only >= 0, but a
// 200 g threshold on a pressure target is meaningless and was previously
// accepted by the shared 0.1–200 g targetValue limit).
export const TARGET_VALUE_LIMITS = {
  volumetric: { min: 0.1, max: 200, label: '目标液重', unit: 'g' },
  ratio: { min: 0.1, max: 20, label: '目标粉液比', unit: '1:' },
  pressure: { min: 0.1, max: 12, label: '目标压力', unit: 'bar' },
  flow: { min: 0.1, max: 15, label: '目标流速', unit: 'ml/s' },
  pumped: { min: 0.1, max: 200, label: '目标水量', unit: 'ml' },
};

// Strict numeric coercion: only finite numbers and explicit non-empty decimal
// strings are accepted. Number(true)=1, Number([])=0, Number([9])=9 and
// Number('  ')=0 would otherwise slip past range checks, and firmware
// ArduinoJson as<float>() turns non-numeric values into 0 silently.
export function parseStrictNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return NaN;
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return NaN;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  return NaN;
}

function toNumber(value) {
  return parseStrictNumber(value);
}

function checkRange(errors, phaseIndex, field, raw, limit, { required = true, allowHold = false } = {}) {
  const value = toNumber(raw);
  const where = phaseIndex === null ? '' : `阶段 ${phaseIndex + 1}：`;
  if (!Number.isFinite(value)) {
    if (required) {
      errors.push({ phaseIndex, field, message: `${where}${limit.label}须为有效数字（不能为空，也不能是布尔/数组等非数字类型）` });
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
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    return { ok: false, errors: [{ phaseIndex: null, field: 'profile', message: '方案数据为空' }], profile };
  }
  const normalized = { ...profile };
  if (typeof profile.label !== 'string' || !profile.label.trim()) {
    errors.push({ phaseIndex: null, field: 'label', message: '方案名称不能为空（须为非空文本）' });
  }
  if (!PROFILE_TYPES.includes(profile.type)) {
    errors.push({
      phaseIndex: null,
      field: 'type',
      message: `方案类型无效（${profile.type ?? '缺失'}），只能是简单或 Pro 方案`,
    });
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
  if (!Array.isArray(profile.phases)) {
    errors.push({ phaseIndex: null, field: 'phases', message: '阶段数据格式错误（须为阶段数组）' });
  } else if (phases.length === 0) {
    errors.push({ phaseIndex: null, field: 'phases', message: '至少需要一个阶段' });
  }
  normalized.phases = phases.map((rawPhase, index) => {
    const phase = rawPhase && typeof rawPhase === 'object' && !Array.isArray(rawPhase) ? rawPhase : {};
    if (phase !== rawPhase) errors.push({ phaseIndex: index, field: 'phase', message: `阶段 ${index + 1}：阶段数据为空或格式错误` });
    const next = { ...phase };
    if (typeof phase.name !== 'string' || !phase.name.trim()) {
      errors.push({ phaseIndex: index, field: 'name', message: `阶段 ${index + 1}：阶段名称不能为空（须为非空文本）` });
    } else {
      next.name = truncateUtf8Bytes(phase.name.trim());
    }
    // Missing phase type falls back to brew (same as the firmware parser, and
    // keeps Gaggiuino-style imports working); an explicit unknown value is
    // rejected instead of silently becoming brew.
    const phaseType = phase.phase === undefined ? 'brew' : phase.phase;
    if (!PHASE_TYPES.includes(phaseType)) {
      errors.push({
        phaseIndex: index,
        field: 'phase',
        message: `阶段 ${index + 1}：阶段类型无效（${phase.phase ?? '缺失'}），只能是预浸或冲煮`,
      });
    } else {
      next.phase = phaseType;
    }
    const valve = phase.valve === undefined ? 1 : phase.valve;
    if (!VALVE_STATES.includes(valve)) {
      errors.push({ phaseIndex: index, field: 'valve', message: `阶段 ${index + 1}：阀门状态无效（须为 0 或 1）` });
    } else {
      next.valve = valve;
    }
    next.duration = checkRange(errors, index, 'duration', phase.duration, PROFILE_LIMITS.duration);
    if (phase.temperature === undefined || phase.temperature === null) {
      next.temperature = 0;
    } else {
      const temp = toNumber(phase.temperature);
      if (!Number.isFinite(temp)) {
        errors.push({ phaseIndex: index, field: 'temperature', message: `阶段 ${index + 1}：阶段温度不能为空，请输入数字（0 表示跟随方案温度）` });
      } else if (temp === 0) {
        next.temperature = 0;
      } else {
        next.temperature = checkRange(errors, index, 'temperature', phase.temperature, PROFILE_LIMITS.phaseTemperature);
      }
    }
    const pump = phase.pump;
    if (pump && typeof pump === 'object' && !Array.isArray(pump)) {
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
    } else if (pump === undefined || pump === null || typeof pump === 'object') {
      next.pump = checkRange(errors, index, 'pump', pump, PROFILE_LIMITS.power);
    } else {
      const power = checkRange(errors, index, 'pump', pump, PROFILE_LIMITS.power);
      if (Number.isFinite(power) && !Number.isInteger(power)) {
        errors.push({ phaseIndex: index, field: 'pump', message: `阶段 ${index + 1}：泵功率须为整数百分比（固件只接受整数）` });
      }
      next.pump = power;
    }
    if (phase.transition !== undefined && phase.transition !== null) {
      if (typeof phase.transition !== 'object' || Array.isArray(phase.transition)) {
        errors.push({ phaseIndex: index, field: 'transition', message: `阶段 ${index + 1}：过渡数据格式错误` });
      } else {
        const transitionType = phase.transition.type === undefined ? 'instant' : phase.transition.type;
        if (!TRANSITION_TYPES.includes(transitionType)) {
          errors.push({
            phaseIndex: index,
            field: 'transition',
            message: `阶段 ${index + 1}：过渡类型无效（${phase.transition.type}），只能是 instant/linear/ease-in/ease-out/ease-in-out`,
          });
        }
        if (phase.transition.adaptive !== undefined && typeof phase.transition.adaptive !== 'boolean') {
          errors.push({ phaseIndex: index, field: 'transition', message: `阶段 ${index + 1}：自适应过渡须为布尔值` });
        }
        next.transition = {
          ...phase.transition,
          type: transitionType,
          adaptive: phase.transition.adaptive === true,
          duration: checkRange(
            errors, index, 'transitionDuration', phase.transition.duration ?? 0,
            PROFILE_LIMITS.transitionDuration,
          ),
        };
      }
    }
    if (phase.targets !== undefined && !Array.isArray(phase.targets)) {
      errors.push({ phaseIndex: index, field: 'targets', message: `阶段 ${index + 1}：定量目标数据格式错误` });
    }
    if (Array.isArray(phase.targets)) {
      next.targets = phase.targets.map((rawTarget, targetIndex) => {
        const target = rawTarget && typeof rawTarget === 'object' && !Array.isArray(rawTarget) ? rawTarget : {};
        const where = `阶段 ${index + 1} 第 ${targetIndex + 1} 项目标：`;
        if (target !== rawTarget) {
          errors.push({ phaseIndex: index, field: 'targets', message: `${where}目标数据为空或格式错误` });
        }
        if (!TARGET_TYPES.includes(target.type)) {
          errors.push({ phaseIndex: index, field: 'targets', message: `${where}目标类型无效（${target.type ?? '缺失'}），只能是 volumetric/ratio/pressure/flow/pumped` });
        }
        // Firmware defaults a missing operator to gte, but an unknown string
        // silently becomes lte (profile.h) — reject instead of guessing.
        const operator = target.operator === undefined ? 'gte' : target.operator;
        if (!TARGET_OPERATORS.includes(operator)) {
          errors.push({ phaseIndex: index, field: 'targets', message: `${where}比较方向无效（${target.operator}），只能是 gte 或 lte` });
        }
        const limit = TARGET_VALUE_LIMITS[target.type] ?? PROFILE_LIMITS.targetValue;
        const value = checkRange(errors, index, 'targetValue', target.value, limit);
        return { ...target, operator, value };
      });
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
