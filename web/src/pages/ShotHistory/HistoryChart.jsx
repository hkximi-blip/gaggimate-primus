import { useEffect, useState } from 'preact/hooks';
import { ChartComponent } from '../../components/Chart.jsx';
import { detectFirstDropSec } from '../../utils/firstDrop.js';

// History curve, two levels (user reference user-ref-07):
// simple by default -- pressure + cup weight only, clean grid;
// detail on demand -- full independent scales for pressure,
// cumulative water pumped, scale reading, temperature and
// estimated output weight. Colors read theme data tokens.
function dataColor(name, fallback) {
  if (typeof document === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function withAlpha(color, alpha) {
  const hex = color.match(/^#([0-9a-f]{6})$/i);
  if (!hex) return color;
  const n = parseInt(hex[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const pts = (samples, fn) =>
  samples
    .filter(s => Number.isFinite(s.t) && Number.isFinite(fn(s)))
    .map(s => ({ x: s.t / 1000, y: fn(s) }))
    .sort((a, b) => a.x - b.x);

const MONO_FONT = "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace";
const fmt1 = value => Number(value).toFixed(1);

// Statistical axis: fixed origin, uniform steps and a rounded ceiling,
// so tick labels never end on an irregular value such as 32.3 s.
function simpleAxis({ title, color, ink, tickAlpha = 0.72, position, max, step, grid = false }) {
  return {
    type: 'linear',
    position,
    min: 0,
    max,
    // afterFit widens the scale box so the rotated title is never
    // clipped at the canvas edge on narrow screens.
    afterFit: scale => {
      scale.width = Math.max(scale.width, 44);
    },
    title: {
      display: true,
      text: title,
      color,
      font: { family: MONO_FONT, size: 11, weight: 700 },
      padding: { top: 0, bottom: 6 },
    },
    ticks: {
      color: withAlpha(ink, tickAlpha),
      font: { family: MONO_FONT, size: 11 },
      stepSize: step,
      autoSkip: false,
      maxRotation: 0,
      padding: 6,
      callback: value => `${Math.round(value)}`,
    },
    grid: grid
      ? { color: withAlpha(ink, 0.1), lineWidth: 1, drawTicks: false }
      : { drawOnChartArea: false, drawTicks: false },
    border: { display: true, color: withAlpha(ink, 0.2), width: 1 },
  };
}

function pointAnnotation({ x, y, yScaleID, color }) {
  return {
    type: 'point',
    xValue: x,
    yValue: y,
    xScaleID: 'x',
    yScaleID,
    radius: 4,
    backgroundColor: color,
    borderColor: '#fff',
    borderWidth: 2,
  };
}

// Opaque label fill: the data color blended over the card surface
// in JS, so a line passing behind a label never shows through the
// text (translucent fills let the weight line strike through the
// narrow peak label).
function blendOver(color, surface, alpha) {
  const parse = c => {
    const m = c?.match(/^#([0-9a-f]{6})$/i);
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const fg = parse(color);
  const bg = parse(surface);
  if (!fg || !bg) return surface;
  const mix = fg.map((v, i) => Math.round(v * alpha + bg[i] * (1 - alpha)));
  return `rgb(${mix[0]}, ${mix[1]}, ${mix[2]})`;
}

function labelAnnotation({
  x,
  y,
  yScaleID,
  color,
  surface,
  content,
  xAdjust,
  yAdjust,
  compact = false,
  callout: forceCallout,
}) {
  return {
    type: 'label',
    xValue: x,
    yValue: y,
    xScaleID: 'x',
    yScaleID,
    content,
    color,
    backgroundColor: blendOver(color, surface, 0.14),
    borderColor: withAlpha(color, 0.35),
    borderWidth: 1,
    borderRadius: 6,
    padding: compact ? { x: 6, y: 3 } : { x: 7, y: 4 },
    font: { family: MONO_FONT, size: compact ? 10.5 : 11, weight: 700 },
    textAlign: 'center',
    xAdjust,
    yAdjust,
    // Narrow screens: no leader line -- the dot plus the label box
    // alone mark the point, the callout only added clutter.
    callout: {
      display: forceCallout ?? !compact,
      borderColor: withAlpha(color, 0.55),
      borderWidth: 1,
      // margin 0: leader meets the label box edge cleanly; the old
      // 5px gap left a hook that read as a data line.
      margin: 0,
    },
  };
}

// 首滴 marker: dashed vertical line at the first sustained
// 0.5 g crossing, labelled at the top of the plot (reference
// screenshot 2026-12-31). Amber keeps it distinct from the phase
// bands and every data line.
const FIRST_DROP_COLOR = '#b07d2b';
function firstDropAnnotation(sec) {
  return {
    type: 'line',
    scaleID: 'x',
    value: sec,
    borderColor: withAlpha(FIRST_DROP_COLOR, 0.75),
    borderWidth: 1.5,
    borderDash: [5, 4],
    label: {
      display: true,
      content: `首滴 ${fmt1(sec)}s`,
      position: 'start',
      backgroundColor: withAlpha(FIRST_DROP_COLOR, 0.16),
      color: FIRST_DROP_COLOR,
      borderColor: withAlpha(FIRST_DROP_COLOR, 0.45),
      borderWidth: 1,
      borderRadius: 999,
      padding: { x: 7, y: 3 },
      font: { family: MONO_FONT, size: 11, weight: 700 },
    },
  };
}

function axis({ title, color, ink, tickAlpha = 0.72, position, min, max, grid = false }) {
  return {
    type: 'linear',
    position,
    min,
    max,
    title: { display: true, text: title, color, font: { size: 11, weight: 600 } },
    ticks: {
      color: ink ? withAlpha(ink, tickAlpha) : color,
      font: { family: MONO_FONT, size: 11 },
      maxTicksLimit: 6,
    },
    grid: grid ? { color: 'rgba(128,128,128,0.14)' } : { drawOnChartArea: false },
    border: { display: false },
  };
}

export function HistoryChart({ shot, detail = false, className }) {
  const samples = shot.samples || [];
  // Re-render when the theme flips so canvas colors (axis text
  // above all) never keep the previous theme's ink -- dark axis
  // labels used to stay near-black on the dark card.
  const [theme, setTheme] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.dataset.theme : 'hoyi-light',
  );
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const observer = new MutationObserver(() => setTheme(document.documentElement.dataset.theme));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);
  const dark = theme === 'hoyi';
  const pressure = dataColor('--data-pressure', dark ? '#5ea8e6' : '#2e6da8');
  const weight = dataColor('--data-weight', dark ? '#b8a9d9' : '#6f5fa8');
  const temp = dataColor('--data-temp', dark ? '#e8a15c' : '#a86a1f');
  const flow = dataColor('--data-flow', dark ? '#8fc1a9' : '#3f7a5c');
  const ink = dark ? '#f2f2ed' : dataColor('--color-base-content', '#1e1e1a');
  // Axis text runs one step brighter on dark: ticks at 88% ink,
  // titles in the full data color.
  const tickAlpha = dark ? 0.88 : 0.72;
  // Card surface the annotations sit on (hoyi-light cards are white,
  // hoyi cards are base-100); used for opaque label fills.
  const surface = dark ? '#1b1e24' : '#ffffff';
  const maxX = samples.length ? samples[samples.length - 1].t / 1000 : 0;
  const narrowChart = typeof window !== 'undefined' && window.innerWidth < 640;

  const cp = pts(samples, s => s.cp);
  const v = pts(samples, s => s.v);
  const hasWeight = v.some(p => p.y > 0);
  // Null without a scale / sustained crossing: no marker drawn.
  const firstDropSec = detectFirstDropSec(v);

  let datasets;
  let scales;
  let annotations = [];
  let xScale;
  if (!detail) {
    const peak = cp.reduce((best, point) => (!best || point.y > best.y ? point : best), null);
    const endpoint = [...v].reverse().find(point => point.y > 0) || null;
    const weightPeak = v.reduce((max, point) => Math.max(max, point.y), 0);
    const weightStep = weightPeak > 80 ? 20 : 10;
    const weightMax = Math.max(40, Math.ceil(weightPeak / weightStep) * weightStep);
    const timeStep = maxX <= 40 ? 5 : maxX <= 90 ? 10 : 15;
    const timeMax = Math.max(timeStep, Math.ceil(maxX / timeStep) * timeStep);

    datasets = [
      {
        label: '压力（bar）',
        borderColor: pressure,
        borderWidth: 2.5,
        pointStyle: false,
        pointRadius: 0,
        pointHoverRadius: 4,
        pointHoverBackgroundColor: pressure,
        pointHoverBorderColor: '#fff',
        pointHoverBorderWidth: 2,
        cubicInterpolationMode: 'monotone',
        tension: 0,
        yAxisID: 'yPressure',
        data: cp,
      },
      ...(hasWeight
        ? [
            {
              label: '液重（g）',
              borderColor: weight,
              borderWidth: 2.5,
              pointStyle: false,
              pointRadius: 0,
              pointHoverRadius: 4,
              pointHoverBackgroundColor: weight,
              pointHoverBorderColor: '#fff',
              pointHoverBorderWidth: 2,
              cubicInterpolationMode: 'monotone',
              tension: 0,
              yAxisID: 'yWeight',
              data: v,
            },
          ]
        : []),
    ];
    scales = {
      yPressure: simpleAxis({
        title: '压力（bar）',
        color: pressure,
        ink,
        tickAlpha,
        position: 'left',
        max: 12,
        step: 2,
        grid: true,
      }),
      yWeight: simpleAxis({
        title: '液重（g）',
        color: weight,
        ink,
        tickAlpha,
        position: 'right',
        max: weightMax,
        step: weightStep,
      }),
    };
    xScale = {
      type: 'linear',
      min: 0,
      max: timeMax,
      title: {
        display: true,
        text: '时间（s）',
        color: withAlpha(ink, tickAlpha),
        font: { family: MONO_FONT, size: 11, weight: 700 },
        padding: { top: 4, bottom: 0 },
      },
      ticks: {
        color: withAlpha(ink, tickAlpha),
        font: { family: MONO_FONT, size: 11 },
        stepSize: timeStep,
        autoSkip: false,
        maxRotation: 0,
        padding: 6,
        callback: value => `${Math.round(value)}s`,
      },
      grid: { color: withAlpha(ink, 0.08), lineWidth: 1, drawTicks: false },
      border: { display: true, color: withAlpha(ink, 0.2), width: 1 },
    };
    // Peak label above its point, in the empty field over the
    // pressure plateau -- below the point the rising weight line
    // strikes straight through it.
    if (peak) {
      annotations.push(
        pointAnnotation({ ...peak, yScaleID: 'yPressure', color: pressure }),
        labelAnnotation({
          ...peak,
          yScaleID: 'yPressure',
          color: pressure,
          surface,
          content: `峰值 ${fmt1(peak.y)} bar · ${fmt1(peak.x)}s`,
          compact: narrowChart,
          xAdjust: narrowChart
            ? 14
            : peak.x < timeMax * 0.22
              ? 52
              : peak.x > timeMax * 0.78
                ? -52
                : 0,
          yAdjust: narrowChart ? -32 : -24,
        }),
      );
    }
    if (endpoint) {
      // Same label style at every width. On narrow screens the
      // label insets below-left of the endpoint, into the empty
      // field under the weight line, so it stays inside the plot
      // and clear of the peak label and both axes.
      annotations.push(
        pointAnnotation({ ...endpoint, yScaleID: 'yWeight', color: weight }),
        labelAnnotation({
          ...endpoint,
          yScaleID: 'yWeight',
          color: weight,
          surface,
          // One caliber with the metric strip (user 2026-12-30):
          // the dot marks the last recorded sample, but the label
          // reads the header final weight / duration (shot.volume /
          // shot.duration from parseBinaryShot) so the two never
          // disagree. Whether the header includes post-stop drips
          // is not documented in the web layer, so the label does
          // not claim "停泵时". Falls back to the sample values
          // when the header has none.
          content:
            shot.volume > 0 && shot.duration > 0
              ? `终点 ${fmt1(shot.volume)} g · ${fmt1(shot.duration / 1000)}s`
              : `采样终点 ${fmt1(endpoint.y)} g · ${fmt1(endpoint.x)}s`,
          compact: narrowChart,
          // Narrow label drops into the empty triangle under the
          // weight line at the plot's lower right, clear of the
          // line itself; the thin leader runs back up to the dot
          // near-vertically, so no elbow hook forms. Desktop
          // keeps the label above-left of the endpoint.
          callout: true,
          xAdjust: narrowChart ? -30 : -78,
          yAdjust: narrowChart ? 90 : -24,
        }),
      );
    }
  } else {
    const wp0 = samples.find(s => Number.isFinite(s.wp))?.wp ?? 0;
    const water = pts(samples, s => (Number.isFinite(s.wp) ? s.wp - wp0 : NaN));
    const ct = pts(samples, s => s.ct);
    const ev = pts(samples, s => s.ev);
    const hasWater = water.some(p => p.y > 0);
    const hasEv = ev.some(p => p.y > 0);
    const temps = ct.map(p => p.y).filter(y => y > 0);
    const tMin = temps.length ? Math.floor(Math.min(...temps)) - 2 : 85;
    const tMax = temps.length ? Math.ceil(Math.max(...temps)) + 2 : 100;
    const wMax = Math.max(40, ...v.map(p => p.y), ...ev.map(p => p.y)) * 1.15;
    const waterMax = Math.max(60, ...water.map(p => p.y)) * 1.15;
    datasets = [
      {
        label: '压力 bar',
        borderColor: pressure,
        backgroundColor: withAlpha(pressure, 0.08),
        fill: true,
        borderWidth: 2.5,
        pointStyle: false,
        tension: 0.25,
        yAxisID: 'yPressure',
        data: cp,
      },
      ...(hasWater
        ? [
            {
              label: '累计注水 ml',
              borderColor: ink,
              borderDash: [7, 5],
              borderWidth: 2,
              pointStyle: false,
              tension: 0.25,
              yAxisID: 'yWater',
              data: water,
            },
          ]
        : []),
      ...(hasWeight
        ? [
            {
              label: '秤读数 g',
              borderColor: flow,
              borderWidth: 2.5,
              pointStyle: false,
              tension: 0.25,
              yAxisID: 'yWeight',
              data: v,
            },
          ]
        : []),
      {
        label: '温度 ℃',
        borderColor: temp,
        borderDash: [2, 3],
        borderWidth: 2,
        pointStyle: false,
        tension: 0.25,
        yAxisID: 'yTemp',
        data: ct,
      },
      ...(hasEv
        ? [
            {
              label: '出液重 g',
              borderColor: '#c97b4a',
              borderWidth: 2.5,
              pointStyle: false,
              tension: 0.25,
              yAxisID: 'yWeight',
              data: ev,
            },
          ]
        : []),
    ];
    xScale = {
      type: 'linear',
      min: 0,
      max: Math.max(maxX, 1),
      ticks: {
        color: withAlpha(ink, tickAlpha),
        font: { family: MONO_FONT, size: 11 },
        maxTicksLimit: 7,
        callback: value => `${value.toFixed(1)} s`,
      },
      grid: { color: 'rgba(128,128,128,0.14)' },
      border: { display: false },
    };
    scales = {
      yTemp: axis({
        title: '℃',
        color: temp,
        ink,
        tickAlpha,
        position: 'left',
        min: tMin,
        max: tMax,
      }),
      yPressure: axis({
        title: 'bar',
        color: pressure,
        ink,
        tickAlpha,
        position: 'left',
        min: 0,
        max: 12,
        grid: true,
      }),
      yWeight: axis({
        title: 'g',
        color: flow,
        ink,
        tickAlpha,
        position: 'right',
        min: 0,
        max: wMax,
      }),
      ...(hasWater
        ? {
            yWater: axis({
              title: 'ml',
              color: ink,
              ink,
              tickAlpha,
              position: 'right',
              min: 0,
              max: waterMax,
            }),
          }
        : {}),
    };
  }

  const data = {
    type: 'line',
    data: { datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      parsing: false,
      spanGaps: detail,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      // The peak label rides above its point; give the canvas
      // enough top padding that it is never clipped by the card.
      layout: detail
        ? undefined
        : {
            padding: narrowChart
              ? { top: 34, right: 10, bottom: 2, left: 10 }
              : { top: 20, right: 6, bottom: 2, left: 2 },
          },
      plugins: {
        legend: { display: false },
        title: { display: false },
        annotation: {
          clip: false,
          drawTime: 'afterDatasetsDraw',
          annotations: [
            ...(detail ? [] : annotations),
            ...(firstDropSec !== null ? [firstDropAnnotation(firstDropSec)] : []),
          ],
        },
        tooltip: detail
          ? undefined
          : {
              displayColors: true,
              titleFont: { family: MONO_FONT, size: 11, weight: 700 },
              bodyFont: { family: MONO_FONT, size: 11 },
              callbacks: {
                title: items => (items.length ? `时间 ${fmt1(items[0].parsed.x)} s` : ''),
                label: item =>
                  `${item.dataset.label}：${fmt1(item.parsed.y)} ${
                    item.dataset.yAxisID === 'yPressure' ? 'bar' : 'g'
                  }`,
              },
            },
      },
      scales: {
        // ChartComponent's resize helper touches y/y1; keep them hidden
        y: { display: false },
        y1: { display: false },
        x: xScale,
        ...scales,
      },
    },
  };

  return (
    <ChartComponent
      className={className || 'min-h-48 flex-1'}
      chartClassName='h-full min-h-48 w-full'
      data={data}
    />
  );
}
