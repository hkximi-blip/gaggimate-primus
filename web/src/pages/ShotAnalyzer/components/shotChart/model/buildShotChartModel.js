/**
 * buildShotChartModel.js
 *
 * Translates raw shot samples + analyzer results into the normalized model used
 * by Chart.js config builders, hover helpers, and replay preparation.
 */

import { buildAxisRanges, buildSampleTimeline, buildSeries } from './chartSeries';
import {
  buildPhaseAnnotations,
  buildPhaseOverviewRows,
  buildTempPhaseAnnotations,
  getExtendedRecordingStartX,
} from './phaseAnnotations';
import {
  buildPhaseHoverRanges,
  buildWaterTooltipSeries,
  createHoverWaterValueGetter,
} from './waterValues';
import { detectFirstDropSec } from '../../../../../utils/firstDrop.js';

export function buildShotChartModel({
  shotData,
  results,
  visibility,
  colors,
  brewModeMeta,
  usePhaseNumbers,
}) {
  const samples = Array.isArray(shotData?.samples) ? shotData.samples : [];
  const { maxTime, shotStartSec, sampleTimesSec, cumulativeWaterTotalBySample } =
    buildSampleTimeline(samples);
  const phaseHoverRanges = buildPhaseHoverRanges(
    results,
    shotStartSec,
    sampleTimesSec,
    cumulativeWaterTotalBySample,
  );
  const series = buildSeries(samples);
  const {
    hasWeight,
    mainAxisMax,
    weightAxisMax,
    puckResistanceAxisMax,
    liquidResistanceAxisMax,
    tempAxisMin,
    tempAxisMax,
  } = buildAxisRanges(series);
  const phaseLabelOverlays = [];
  const phaseBackgroundRanges = [];
  const extendedStartX = getExtendedRecordingStartX(samples, maxTime);
  const stopIconOverlays = [];
  const phaseAnnotations = buildPhaseAnnotations({
    shotData,
    results,
    samples,
    maxTime,
    colors,
    visibility,
    usePhaseNumbers,
    phaseLabelOverlays,
    phaseBackgroundRanges,
    extendedStartX,
    stopIconOverlays,
  });
  // 首滴 marker: first sustained 0.5 g cup-weight crossing.
  // Null without scale data -- no line, no label, nothing invented.
  const firstDropSec = detectFirstDropSec(series.weight);
  if (firstDropSec !== null) {
    phaseAnnotations.first_drop = {
      type: 'line',
      scaleID: 'x',
      value: firstDropSec,
      borderColor: 'rgba(176, 125, 43, 0.8)',
      borderWidth: 1.5,
      borderDash: [5, 4],
      display: true,
      label: {
        display: true,
        content: `首滴 ${firstDropSec.toFixed(1)}s`,
        position: 'start',
        backgroundColor: 'rgba(176, 125, 43, 0.16)',
        color: '#b07d2b',
        borderColor: 'rgba(176, 125, 43, 0.45)',
        borderWidth: 1,
        borderRadius: 999,
        padding: { x: 7, y: 3 },
        font: { size: 11, weight: 700 },
      },
    };
  }
  const tempPhaseAnnotations = buildTempPhaseAnnotations(phaseAnnotations);
  const phaseOverviewRows = buildPhaseOverviewRows({ shotData, results });
  const getHoverWaterValuesAtX = createHoverWaterValueGetter({
    phaseHoverRanges,
    sampleTimesSec,
    cumulativeWaterTotalBySample,
  });
  const { waterTooltipPhaseSeries, waterTooltipTotalSeries } = buildWaterTooltipSeries(
    sampleTimesSec,
    cumulativeWaterTotalBySample,
    getHoverWaterValuesAtX,
  );

  // Return one normalized model so chart config, replay preparation, hover, and
  // export logic all operate on the same already-parsed representation.
  return {
    maxTime,
    shotStartSec,
    sampleTimesSec,
    series,
    hasWeight,
    mainAxisMax,
    weightAxisMax,
    puckResistanceAxisMax,
    liquidResistanceAxisMax,
    tempAxisMin,
    tempAxisMax,
    phaseAnnotations,
    tempPhaseAnnotations,
    phaseLabelOverlays,
    phaseBackgroundRanges,
    stopIconOverlays,
    phaseOverviewRows,
    getHoverWaterValuesAtX,
    waterTooltipPhaseSeries,
    waterTooltipTotalSeries,
    brewLabel: brewModeMeta?.label || null,
    brewIconDef: brewModeMeta?.iconDef || null,
  };
}
