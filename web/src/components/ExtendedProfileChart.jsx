import { useMemo, useRef } from 'preact/hooks';
import { Chart } from 'chart.js';
import { ChartComponent } from './Chart';
import { t } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';

const POINT_INTERVAL = 0.1; // s

const skipped = (ctx, value) => (!ctx.p0.raw.target ? value : undefined);

// Data colors come from the theme tokens (--data-pressure sky blue,
// --data-flow sage teal) so the target curve matches the legend pills
// and the history curve in both hoyi and hoyi-light.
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

function pressureDatasetDefaults() {
  const color = dataColor('--data-pressure', '#2e6da8');
  return {
    borderColor: color,
    tension: 0.4,
    cubicInterpolationMode: 'monotone',
    segment: {
      borderColor: ctx => skipped(ctx, withAlpha(color, 0.6)),
      borderDash: ctx => skipped(ctx, [6, 6]),
    },
    spanGaps: true,
  };
}

function flowDatasetDefaults() {
  const color = dataColor('--data-flow', '#3f7a5c');
  return {
    borderColor: color,
    tension: 0.4,
    cubicInterpolationMode: 'monotone',
    segment: {
      borderColor: ctx => skipped(ctx, withAlpha(color, 0.6)),
      borderDash: ctx => skipped(ctx, [6, 6]),
    },
    spanGaps: true,
    yAxisID: 'y1',
  };
}

function easeLinear(t) {
  return t;
}
function easeIn(t) {
  return t * t;
}
function easeOut(t) {
  return 1.0 - (1.0 - t) * (1.0 - t);
}
function easeInOut(t) {
  return t < 0.5 ? 2.0 * t * t : 1.0 - 2.0 * (1.0 - t) * (1.0 - t);
}

function applyEasing(t, type) {
  if (t <= 0.0) return 0.0;
  if (t >= 1.0) return 1.0;
  switch (type) {
    case 'linear':
      return easeLinear(t);
    case 'ease-in':
      return easeIn(t);
    case 'ease-out':
      return easeOut(t);
    case 'ease-in-out':
      return easeInOut(t);
    case 'instant':
    default:
      return 1.0;
  }
}

function prepareData(phases, target) {
  if (!Array.isArray(phases) || phases.length === 0) {
    return [];
  }

  const data = [];
  let time = 0;
  let phaseTime = 0;
  let phaseIndex = 0;
  let currentPhase = phases[phaseIndex];
  let currentPressure = 0;
  let currentFlow = 0;
  let phaseStartFlow = 0;
  let phaseStartPressure = 0;
  let effectiveFlow = currentPhase.pump?.flow || 0;
  let effectivePressure = currentPhase.pump?.pressure || 0;

  do {
    currentPhase = phases[phaseIndex];
    const alpha = applyEasing(
      phaseTime / (currentPhase.transition?.duration || currentPhase.duration),
      currentPhase?.transition?.type || 'linear',
    );
    const isPower = typeof currentPhase.pump === 'number' && currentPhase.pump > 0;
    currentFlow =
      currentPhase.pump?.target === 'flow'
        ? phaseStartFlow + (effectiveFlow - phaseStartFlow) * alpha
        : currentPhase.pump?.flow || 0;
    currentPressure = isPower
      ? (Math.min(currentPhase.pump, 100) / 100) * 9
      : currentPhase.pump?.target === 'pressure'
        ? phaseStartPressure + (effectivePressure - phaseStartPressure) * alpha
        : currentPhase.pump?.pressure || 0;
    data.push({
      x: time,
      y: target === 'pressure' ? currentPressure : currentFlow,
      target: currentPhase.pump?.target === target || (isPower && target === 'pressure'),
    });
    time += POINT_INTERVAL;
    phaseTime += POINT_INTERVAL;
    if (phaseTime >= currentPhase.duration) {
      phaseTime = 0;
      phaseIndex++;
      if (phaseIndex < phases.length) {
        phaseStartFlow = currentFlow;
        phaseStartPressure = currentPressure;
        let nextPhase = phases[phaseIndex];
        effectiveFlow = nextPhase.pump?.flow === -1 ? currentFlow : nextPhase.pump?.flow || 0;
        effectivePressure =
          nextPhase.pump?.pressure === -1 ? currentPressure : nextPhase.pump?.pressure || 0;
      }
    }
  } while (phaseIndex < phases.length);

  return data;
}

function makeChartData(
  data,
  selectedPhase,
  phaseRanges,
  onPhaseClick,
  isDarkMode = false,
  showPhaseLabels = true,
  showLegend = true,
) {
  const phases = Array.isArray(data?.phases) ? data.phases : [];
  let duration = 0;
  for (const phase of phases) {
    duration += Number.parseFloat(phase.duration);
  }
  const chartData = {
    type: 'line',
    data: {
      datasets: [
        {
          ...pressureDatasetDefaults(),
          label: phases.some(ph => typeof ph.pump === 'number' && ph.pump > 0) ? '压力/功率示意' : t`Pressure`,
          data: prepareData(phases, 'pressure'),
        },
        {
          ...flowDatasetDefaults(),
          label: t`Flow`,
          data: prepareData(phases, 'flow'),
        },
      ],
    },
    options: {
      fill: false,
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        intersect: false,
      },
      plugins: {
        legend: {
          position: 'top',
          display: showLegend,
          labels: {
            usePointStyle: true,
            pointStyle: 'line',
            pointStyleWidth: 20,
            padding: 8,
            font: {
              size: window.innerWidth < 640 ? 10 : 12,
            },
            generateLabels(chart) {
              const original = Chart.defaults.plugins.legend.labels.generateLabels;
              const labels = original.call(this, chart);

              labels.forEach((label, index) => {
                const dataset = chart.data.datasets[index];
                label.lineWidth = 3;
                if (dataset.borderDash && dataset.borderDash.length > 0) {
                  label.lineDash = dataset.borderDash;
                }
              });

              return labels;
            },
          },
        },
        title: {
          display: false,
          text: t`Temperature History`,
          font: {
            size: window.innerWidth < 640 ? 14 : 16,
          },
        },
      },
      animations: false,
      radius: 0,
      scales: {
        x: {
          type: 'linear',
          min: 0,
          max: duration,
          display: true,
          position: 'bottom',
          title: {},
          ticks: {
            source: 'auto',
            callback: value => {
              return `${value?.toFixed()}s`;
            },
            font: {
              size: window.innerWidth < 640 ? 10 : 12,
            },
            maxTicksLimit: 10,
          },
        },
        y: {
          type: 'linear',
          display: true,
          position: 'left',
          title: {
            display: true,
            text: t`Pressure (bar)`,
          },
          min: 0,
          max: 12,
          ticks: {
            font: {
              size: window.innerWidth < 640 ? 10 : 12,
            },
          },
        },
        y1: {
          type: 'linear',
          display: true,
          position: 'right',
          title: {
            display: true,
            text: t`Flow (ml/s)`,
          },
          min: 0,
          max: 10,
          ticks: {
            font: {
              size: window.innerWidth < 640 ? 10 : 12,
            },
          },
        },
      },
    },
  };

  // Always show phase dividers and labels
  chartData.options.plugins.annotation = {
    drawTime: 'afterDatasetsDraw',
    clip: false,
    annotations: [],
  };

  // Add highlighting box only if a phase is selected
  if (selectedPhase !== null && phaseRanges[selectedPhase]) {
    const start = phaseRanges[selectedPhase].start;
    const end = phaseRanges[selectedPhase].end;

    chartData.options.plugins.annotation.annotations.push({
      id: 'box1',
      type: 'box',
      xMin: start + 0.1,
      xMax: end - 0.1,
      backgroundColor: 'rgba(0,105,255,0.2)',
      borderColor: 'rgba(100, 100, 100, 0)',
    });
  }

  const chartWidth = window.innerWidth;
  const showLabels = showPhaseLabels && chartWidth >= 520;
  const isSmall = window.innerWidth < 640;
  // const yMax = chartData.options.scales.y.max ?? 12;

  for (let i = 0; i < phases.length; i++) {
    const phase = phases[i];
    const phaseNumber = i + 1;
    const phaseName = phase.name || t`Phase ${phaseNumber}`;

    chartData.options.plugins.annotation.annotations.push({
      type: 'line',
      xMin: phaseRanges[i].start,
      xMax: phaseRanges[i].start,
      borderColor: 'rgb(128,128,128)',
      borderWidth: 1,
      label: showLabels
        ? {
            display: true,
            content: phaseName,
            rotation: -90,
            position: 'end', // anchor at top of line
            xAdjust: i === 0 ? -7 : 8, // tweak first label inward to compensate for y-axis padding
            yAdjust: 0,
            padding: { x: 4, y: 0 },
            color: isDarkMode ? 'rgb(255,255,255)' : 'rgb(0,0,0)',
            backgroundColor: isDarkMode ? 'rgba(22,33,50,0.75)' : 'rgba(255,255,255,0.75)',
            textAlign: 'start',
            font: {
              size: isSmall ? 9 : 11,
              weight: 500,
            },
            clip: false,
          }
        : undefined,
    });
  }

  // If we are in the edit profile page (we have phases and a phase is selected) set the hover effect and onPhaseClick()
  if (selectedPhase !== null && phases.length > 0) {
    chartData.options.plugins.annotation.interaction = {
      intersect: false,
      mode: 'x',
      axis: 'x',
    };

    const hoverEnterColor = 'rgb(0 105 255 / 0.07)';
    const hoverLeaveColor = 'rgb(0 0 0 / 0)';

    for (let i = 0; i < phaseRanges.length; i++) {
      const start = phaseRanges[i].start;
      const end = phaseRanges[i].end;
      chartData.options.plugins.annotation.annotations.push({
        id: `phase${i}`,
        type: 'box',
        xMin: start + 0.1,
        xMax: end - 0.1,
        backgroundColor: hoverLeaveColor,
        borderColor: 'rgba(100, 100, 100, 0)',
        clip: true,
        enter({ element }) {
          element.options.backgroundColor = hoverEnterColor;
          return true;
        },
        leave({ element }) {
          element.options.backgroundColor = hoverLeaveColor;
          return true;
        },
        click() {
          if (onPhaseClick) onPhaseClick(i);
          return true;
        },
      });
    }
  }

  return chartData;
}

function buildPhaseRanges(phases) {
  const ranges = [];
  let start = 0;
  for (const phase of phases) {
    const duration = Number.parseFloat(phase.duration);
    ranges.push({ start, end: start + duration });
    start += duration;
  }
  return ranges;
}

export function ExtendedProfileChart({
  data,
  className = 'max-h-36 w-full',
  selectedPhase = null,
  onPhaseClick = null,
  showPhaseLabels = true,
  showLegend = true,
  style,
}) {
  const { i18n } = useLingui();
  const onPhaseClickRef = useRef(onPhaseClick);
  onPhaseClickRef.current = onPhaseClick;
  // Content key of everything the config is built from; callers pass fresh objects on every render
  const configKey = JSON.stringify({
    phases: Array.isArray(data?.phases) ? data.phases : [],
    selectedPhase,
    clickable: !!onPhaseClick,
    showPhaseLabels,
    showLegend,
    darkMode: !!window.matchMedia?.('(prefers-color-scheme: dark)').matches,
    theme: document.documentElement.dataset.theme || '',
    labelsFit: window.innerWidth >= 520,
    smallScreen: window.innerWidth < 640,
    locale: i18n.locale,
  });
  // A new config object makes ChartComponent run a full chart.update(), so rebuild only when the key changes (GM-292)
  const config = useMemo(() => {
    const key = JSON.parse(configKey);
    return makeChartData(
      { phases: key.phases },
      key.selectedPhase,
      buildPhaseRanges(key.phases),
      key.clickable ? index => onPhaseClickRef.current?.(index) : null,
      key.darkMode,
      key.showPhaseLabels,
      key.showLegend,
    );
  }, [configKey]);

  return (
    <ChartComponent
      className='min-h-0 max-w-full flex-shrink flex-grow'
      chartClassName={`${className}${onPhaseClick ? ' cursor-pointer' : ''}`}
      data={config}
      style={style}
    />
  );
}
