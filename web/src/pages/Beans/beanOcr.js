// Bean-bag photo OCR, fully local: the image never leaves the
// browser. tesseract.js (engine + chi_sim/eng language packs) is
// lazy-loaded from a third-party CDN on first use only (pinned
// versions), so it stays out of the main bundle and the machine's
// SPIFFS image. Only the engine download touches the CDN; the photo
// itself is never uploaded. Offline / CDN failure surfaces an
// honest error and the form stays manual.

import { decodeImageFile } from '../../utils/decodeImage.js';

const TESSERACT_VERSION = '5.1.1';
const TESSERACT_ESM = `https://cdn.jsdelivr.net/npm/tesseract.js@${TESSERACT_VERSION}/dist/tesseract.esm.min.js`;

let workerPromise = null;
let activeWorker = null;
let progressHandler = null; // always the latest caller's callback
let generation = 0; // bumped on cancel; stale work must not write
let idleTimer = null;
let cancelWaiters = [];

function ocrError(code) {
  const e = new Error(code);
  e.code = code;
  return e;
}

function scheduleIdleRecycle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { void cancelBeanOcr(); }, 30000);
}

async function getWorker(gen) {
  clearTimeout(idleTimer);
  if (!workerPromise) {
    workerPromise = (async () => {
      const mod = await import(/* @vite-ignore */ TESSERACT_ESM);
      const createWorker = mod.createWorker ?? mod.default?.createWorker;
      if (!createWorker) throw ocrError('ocr-engine-missing');
      const worker = await createWorker('chi_sim+eng', undefined, {
        workerPath: `https://cdn.jsdelivr.net/npm/tesseract.js@${TESSERACT_VERSION}/dist/worker.min.js`,
        corePath: `https://cdn.jsdelivr.net/npm/tesseract.js-core@${TESSERACT_VERSION}`,
        langPath: 'https://tessdata.projectnaptha.com/4.0.0',
        logger: m => {
          if (progressHandler && typeof m.progress === 'number') {
            progressHandler(m.status, m.progress);
          }
        },
      });
      if (gen !== generation) {
        // Cancelled while the engine was still loading: terminate the
        // freshly created worker immediately instead of leaking it.
        await worker.terminate().catch(() => {});
        throw ocrError('ocr-cancelled');
      }
      activeWorker = worker;
      return worker;
    })().catch(error => {
      workerPromise = null;
      throw error;
    });
  }
  return workerPromise;
}

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_EDGE = 2000; // original pass
const ENHANCED_EDGE = 3000; // upscaled pass: small label text
const SUPPORTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp'];

function canvasBlob(canvas, type = 'image/jpeg', quality = 0.92) {
  return new Promise(resolve => canvas.toBlob(resolve, type, quality));
}

// Enhanced pass preprocessing, measured on 10 real bean-bag photos
// (2026-12-31): grayscale + percentile contrast stretch + mild
// unsharp. Adaptive thresholding was tested and rejected: it added
// only +2 fields but two samples took 76s/141s in tesseract.
function enhanceCanvas(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const gray = new Uint8ClampedArray(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    gray[p] = g;
    hist[g] += 1;
  }
  // Contrast stretch between the 1st and 99th percentile.
  const total = w * h;
  let acc = 0;
  let lo = 0;
  let hi = 255;
  for (let i = 0; i < 256; i += 1) {
    acc += hist[i];
    if (acc >= total * 0.01) { lo = i; break; }
  }
  acc = 0;
  for (let i = 255; i >= 0; i -= 1) {
    acc += hist[i];
    if (acc >= total * 0.01) { hi = i; break; }
  }
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i += 1) {
    lut[i] = hi - lo >= 30 ? ((i - lo) * 255) / (hi - lo) : i;
  }
  for (let p = 0; p < gray.length; p += 1) gray[p] = lut[gray[p]];
  // Mild unsharp via 3x3 sharpen kernel (amount 0.6).
  const out = new Uint8ClampedArray(gray);
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const p = y * w + x;
      const blur = (gray[p - w] + gray[p + w] + gray[p - 1] + gray[p + 1]) / 4;
      out[p] = gray[p] + 0.6 * (gray[p] - blur);
    }
  }
  for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
    d[i] = out[p];
    d[i + 1] = out[p];
    d[i + 2] = out[p];
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

// Two image variants from one decode: original (capped 2000px) and
// enhanced (long edge 3000px, upscaled when smaller). Canvases are
// released (width=0) after encoding to drop the backing store.
async function prepareImages(file) {
  if (!file || file.size === 0) throw ocrError('ocr-empty-file');
  if (file.size > MAX_IMAGE_BYTES) throw ocrError('ocr-too-large');
  // HEIC etc.: try to decode/convert first (Safari can), only
  // report unsupported when the browser truly cannot decode it.
  let bitmap;
  try {
    bitmap = await decodeImageFile(file);
  } catch {
    throw ocrError('ocr-unsupported-format');
  }
  try {
    const longEdge = Math.max(bitmap.width, bitmap.height);
    let original = file;
    if (longEdge > MAX_EDGE || !SUPPORTED_TYPES.includes(file.type)) {
      const scale = Math.min(1, MAX_EDGE / longEdge);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext('2d').drawImage(bitmap.source, 0, 0, canvas.width, canvas.height);
      original = await canvasBlob(canvas);
      canvas.width = 0;
      if (!original) throw ocrError('ocr-unsupported-format');
    }
    let enhanced = null;
    const warnings = [];
    try {
    const eScale = ENHANCED_EDGE / longEdge;
    const eCanvas = document.createElement('canvas');
    eCanvas.width = Math.round(bitmap.width * eScale);
    eCanvas.height = Math.round(bitmap.height * eScale);
    const eCtx = eCanvas.getContext('2d', { willReadFrequently: true });
    eCtx.imageSmoothingEnabled = true;
    eCtx.imageSmoothingQuality = 'high';
    eCtx.drawImage(bitmap.source, 0, 0, eCanvas.width, eCanvas.height);
    enhanceCanvas(eCanvas);
    enhanced = await canvasBlob(eCanvas, 'image/png');
    eCanvas.width = 0;
    } catch {
      warnings.push('增强通道生成失败，已只用原图识别');
    }
    if (!enhanced && !warnings.length) warnings.push('增强通道生成失败，已只用原图识别');
    return { original, enhanced, warnings };
  } finally {
    bitmap.close?.();
  }
}

// Field-level merge across passes: first non-empty wins (pass order
// = measured reliability), flavors union.
export function mergeOcrFields(fieldSets) {
  const out = {};
  for (const fields of fieldSets) {
    for (const [key, value] of Object.entries(fields)) {
      if (key !== 'flavors' && value && !out[key]) out[key] = value;
    }
  }
  const flavors = [
    ...new Set(
      fieldSets.flatMap(f => (f.flavors ?? '').split(' · ').map(s => s.trim()).filter(Boolean)),
    ),
  ];
  if (flavors.length) out.flavors = flavors.slice(0, 6).join(' · ');
  return out;
}

// Multi-pass OCR. Measured 2026-12-31 on the owner's 10 samples
// (54 truth fields): original+auto 19, original+sparse(PSM 11) 24,
// enhanced+sparse 22, merged original-sparse + enhanced-sparse 25.
// Returns { text, fields }; text keeps both passes for inspection.
export async function recognizeBeanImage(file, onProgress) {
  const gen = generation;
  let passIndex = 0;
  const passCount = 2;
  progressHandler = onProgress
    ? (status, progress) => {
        if (status === 'recognizing text') {
          onProgress(`recognizing text ${passIndex + 1}/${passCount}`, (passIndex + progress) / passCount);
        } else {
          onProgress(status, progress / passCount);
        }
      }
    : null;
  const { original, enhanced, warnings = [] } = await prepareImages(file);
  if (gen !== generation) throw ocrError('ocr-cancelled');
  const worker = await getWorker(gen);
  // Sparse-text PSM suits scattered label layouts far better than
  // auto page segmentation on bean bags (measured above).
  await worker.setParameters({ tessedit_pageseg_mode: '11' }).catch(() => {
    warnings.push('稀疏文本模式设置失败，已降级为默认模式识别');
  });
  const texts = [];
  let firstError = null;
  try {
    for (const image of [original, enhanced]) {
      if (!image) { passIndex += 1; continue; }
      if (gen !== generation) throw ocrError('ocr-cancelled');
      const cancelled = new Promise((_, reject) => cancelWaiters.push(reject));
      try {
        const { data } = await Promise.race([worker.recognize(image), cancelled]);
        if (gen !== generation) throw ocrError('ocr-cancelled');
        texts.push(data?.text ?? '');
      } catch (error) {
        if (error?.code === 'ocr-cancelled' || gen !== generation) throw ocrError('ocr-cancelled');
        firstError ??= error; // one pass may fail; the other can still fill
        warnings.push('一个识别通道失败，已用另一通道结果');
        texts.push('');
      } finally {
        cancelWaiters = [];
      }
      passIndex += 1;
    }
    if (!texts.some(t => t.trim()) && firstError) throw firstError;
    const fields = mergeOcrFields(texts.map(t => parseBeanOcrText(t)));
    return { text: texts.filter(Boolean).join('\n——— 增强通道 ———\n'), fields, warnings };
  } finally {
    cancelWaiters = [];
    if (gen === generation) scheduleIdleRecycle();
  }
}

export async function cancelBeanOcr() {
  generation += 1;
  progressHandler = null;
  clearTimeout(idleTimer);
  const waiters = cancelWaiters;
  cancelWaiters = [];
  waiters.forEach(reject => reject(ocrError('ocr-cancelled')));
  const worker = activeWorker;
  activeWorker = null;
  workerPromise = null;
  if (worker) await worker.terminate().catch(() => {});
}

// Form closed / recognition done: free the engine instead of
// holding WASM memory for the page's lifetime.
export const disposeBeanOcr = cancelBeanOcr;

// ---- rule-based field extraction from OCR text ----

const ORIGINS = [
  ['埃塞俄比亚', /埃塞俄比亚|ethiopia/i],
  ['哥伦比亚', /哥伦比亚|colombia/i],
  ['巴西', /巴西|brazil/i],
  ['肯尼亚', /肯尼亚|kenya/i],
  ['危地马拉', /危地马拉|guatemala/i],
  ['哥斯达黎加', /哥斯达黎加|costa\s*rica/i],
  ['巴拿马', /巴拿马|panama/i],
  ['印度尼西亚', /印度尼西亚|印尼|indonesia|sumatra|苏门答腊/i],
  ['云南', /云南|yunnan/i],
  ['洪都拉斯', /洪都拉斯|honduras/i],
  ['秘鲁', /秘鲁|peru/i],
  ['卢旺达', /卢旺达|rwanda/i],
  ['布隆迪', /布隆迪|burundi/i],
  ['萨尔瓦多', /萨尔瓦多|el\s*salvador/i],
  ['尼加拉瓜', /尼加拉瓜|nicaragua/i],
  ['墨西哥', /墨西哥|mexico/i],
  ['越南', /越南|vietnam/i],
  ['牙买加', /牙买加|jamaica/i],
  ['夏威夷', /夏威夷|hawaii|kona/i],
  ['台湾', /台湾|taiwan/i],
];

const ROASTS = [
  ['中浅烘', /中浅烘|中浅焙|medium[\s-]*light/i],
  ['中深烘', /中深烘|中深焙|medium[\s-]*dark/i],
  ['浅烘', /极浅烘|极浅焙|浅度烘焙|浅烘|浅焙|light\s*roast/i],
  ['深烘', /极深烘|极深焙|深度烘焙|深烘|深焙|dark\s*roast|french\s*roast/i],
  ['中烘', /中度烘焙|中烘|中焙|medium\s*roast/i],
];

// Longest names first so 厌氧日晒 wins over 厌氧 / 日晒.
const PROCESSES = [
  ['厌氧日晒', /厌氧日晒|anaerobic\s*natural/i],
  ['厌氧水洗', /厌氧水洗|anaerobic\s*washed/i],
  ['双重厌氧', /双重厌氧|double\s*anaerobic/i],
  ['蜜处理', /蜜处理|honey\s*process/i],
  ['湿刨', /湿刨|wet\s*hull/i],
  ['厌氧', /厌氧|anaerobic/i],
  ['水洗', /水洗|washed/i],
  ['日晒', /日晒|natural\s*process|sun[\s-]*dried/i],
];

const FLAVOR_WORDS = [
  '柠檬花', '茉莉花', '茉莉', '甜杏', '佛手柑', '秋月梨', '白葡萄', '白桃', '水蜜桃', '柑橘', '橙子', '柠檬', '葡萄柚',
  '莓果', '草莓', '蓝莓', '樱桃', '苹果', '葡萄', '荔枝', '芒果', '菠萝',
  '百香果', '红茶', '绿茶', '乌龙', '蜂蜜', '焦糖', '巧克力', '可可',
  '坚果', '榛果', '杏仁', '香草', '奶油', '花香', '玫瑰', '桂花', '黑糖',
  '红糖', '枫糖', '太妃糖', '柑橘调', '明亮酸质',
];

function parseDate(text) {
  // Roast date only when explicitly labelled; an unlabelled date is
  // as likely to be production / best-before. 宁缺毋滥.
  const labeled = text.match(
    /(?:烘焙日期|烘焙日|roast(?:ed)?\s*(?:date|on)?)[^\d]{0,6}(\d{4})[-./年](\d{1,2})[-./月](\d{1,2})/i,
  );
  const labeledCompact = text.match(
    /(?:烘焙日期|烘焙日|roast(?:ed)?\s*(?:date|on)?)[^\d]{0,6}(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/i,
  );
  const m = labeled ?? labeledCompact;
  if (!m) return '';
  const [, y, mo, d] = m;
  const date = new Date(Number(y), Number(mo) - 1, Number(d));
  if (
    date.getFullYear() !== Number(y) ||
    date.getMonth() !== Number(mo) - 1 ||
    date.getDate() !== Number(d)
  ) {
    return '';
  }
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function gramsFrom(segment) {
  for (const kg of segment.matchAll(/(\d+(?:\.\d+)?)\s*kg(?![a-z])/gi)) {
    const grams = Math.round(Number(kg[1]) * 1000);
    if (grams >= 50 && grams <= 2000) return String(grams);
  }
  // No \b after 克: CJK characters are non-word in JS regex, so a
  // boundary assertion there never matches before punctuation.
  const candidates = [
    ...segment.matchAll(/(\d{2,4})\s*(?:g(?![a-z])|克|grams?(?![a-z]))/gi),
  ]
    .map(m => Number(m[1]))
    .filter(n => n >= 50 && n <= 2000);
  if (!candidates.length) return '';
  const common = [100, 125, 150, 200, 227, 250, 300, 340, 400, 454, 500, 1000];
  return String(candidates.find(n => common.includes(n)) ?? candidates[0]);
}

function parseGrams(text) {
  // Net-weight context wins over any other weight on the bag.
  const netLine = text
    .split('\n')
    .find(l => /净含量|净重|net\s*(?:wt|weight)/i.test(l));
  if (netLine) {
    const fromNet = gramsFrom(netLine);
    if (fromNet) return fromNet;
  }
  // Dual-spec bags print "200g / 454g" as options; guessing
  // either is a coin flip, so leave grams for the user.
  if (/\d{2,4}\s*g\s*\/\s*\d{2,4}\s*g/i.test(text)) return '';
  return gramsFrom(text);
}

function labeledValue(lines, labels) {
  for (const line of lines) {
    for (const label of labels) {
      const m = line.match(new RegExp(`(?:${label})\\s*[:：]?\\s*(.{2,30})$`, 'i'));
      if (m && m[1].trim()) return m[1].trim();
    }
  }
  return '';
}

// Tesseract spaces out CJK glyphs on poster-style layouts
// （埃 塞 俄 比 亚）, which breaks every keyword rule. Collapse
// spaces between CJK characters (and around CJK punctuation)
// before parsing; Latin word spacing is untouched.
function normalizeOcrText(rawText) {
  let text = (rawText ?? '').replace(/\r/g, '');
  const cjk = '\\u3400-\\u9fff';
  const between = new RegExp(`([${cjk}])[ \\t]+(?=[${cjk}])`, 'g');
  let prev;
  do {
    prev = text;
    text = text.replace(between, '$1');
  } while (text !== prev);
  return text
    .replace(new RegExp(`([${cjk}])[ \\t]+([/·・])[ \\t]*(?=[${cjk}])`, 'g'), '$1$2')
    .replace(new RegExp(`([/·・])[ \\t]+(?=[${cjk}])`, 'g'), '$1');
}

export function parseBeanOcrText(rawText) {
  const text = normalizeOcrText(rawText);
  const lines = text
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.length >= 2);
  const joined = lines.join('\n');
  const fields = {};

  const roastDate = parseDate(joined);
  if (roastDate) fields.roastDate = roastDate;

  const grams = parseGrams(joined);
  if (grams) fields.totalGrams = grams;

  for (const [value, re] of ROASTS) {
    if (re.test(joined)) {
      fields.roastLevel = value;
      break;
    }
  }
  for (const [value, re] of PROCESSES) {
    if (re.test(joined)) {
      fields.process = value;
      break;
    }
  }
  for (const [value, re] of ORIGINS) {
    if (re.test(joined)) {
      fields.origin = value;
      break;
    }
  }

  const roaster = labeledValue(lines, ['烘焙商', '烘焙品牌', '品牌', 'roastery', 'roasted by']);
  if (roaster) fields.roaster = roaster.replace(/[。.,，]+$/, '');

  const batch = labeledValue(lines, ['批次', 'batch', 'lot']);
  if (batch) fields.batch = batch.replace(/^(?:no\.?|#)\s*/i, '').slice(0, 20);
  if (!fields.batch) {
    // Poster style: "2026产季3月空运批次" — 批次 is the suffix,
    // the value is the whole line.
    const batchLine = lines.find(l => /批次$/.test(l) && l.length <= 24);
    if (batchLine) fields.batch = batchLine;
  }
  if (fields.origin) {
    const region = ['古姬', '古吉', '耶加雪菲', '西达摩', '瑰夏村', '慧兰', '薇拉'].find(r =>
      joined.includes(r),
    );
    if (region && !fields.origin.includes(region)) fields.origin = `${fields.origin}·${region}`;
  }

  const rest = joined.match(/养豆[^\d]{0,4}(\d{1,2})\s*[-~至]\s*(\d{1,2})\s*天/) ??
    joined.match(/养豆[^\d]{0,4}(\d{1,2})\s*天/);
  if (rest) fields.restDays = String(Math.max(...rest.slice(1).map(Number)));

  const flavorLine = labeledValue(lines, ['风味描述', '风味', 'flavor notes?', 'tasting notes?']);
  const flavorWords = FLAVOR_WORDS.filter(w => joined.includes(w));
  const flavors = flavorLine || [...new Set(flavorWords)].slice(0, 6).join(' · ');
  if (flavors) fields.flavors = flavors;

  // Name candidate: the most title-like line — contains origin or
  // process, or simply the longest clean line that is not a label,
  // date, weight or flavor list.
const labeledName = labeledValue(lines, ['豆名', '咖啡豆', '品名', 'name']);
  if (labeledName) fields.name = labeledName.replace(/[。.,，]+$/, '');
  const noise =
    /烘焙日期|净含量|净重|保质期|生产日期|烘焙商|烘焙品牌|品牌|批次|产地|处理法|烘焙度|roastery|roasted\s*by|batch|lot\b|roast|net\s*wt|best\s*before|\d{4}[-./]\d{1,2}|\d+\s*(g|克|kg)|风味|flavor/i;
  const excluded = new Set(
    [fields.roaster, fields.batch, fields.origin, fields.process, fields.roastLevel].filter(Boolean),
  );
  const candidates = fields.name
    ? []
    : lines.filter(
        l =>
          !noise.test(l) &&
          !excluded.has(l) &&
          l.length >= 2 &&
          l.length <= 40 &&
          !/^[\d\s.,:：/-]+$/.test(l) &&
          !/^(?:水洗|日晒|蜜处理|厌氧|湿刨)\s*(?:AA|AB|PB)?$/i.test(l) &&
          !/之味$/.test(l) &&
          (l.match(/[\u3400-\u9fffA-Za-z]/g) ?? []).length / l.length >= 0.7 &&
          !/[\\®©|~^_=+<>]/.test(l) &&
          !/竞赛|甄选|北欧烘焙|精品庄园/.test(l) &&
          !/[?？]/.test(l) &&
          !/fermentation|process|variety|altitude|location/i.test(l) &&
          FLAVOR_WORDS.filter(w => l.includes(w)).length < 2 &&
          ((l.match(/[\u3400-\u9fff]/g) ?? []).length >= 2 || l.length >= 8),
      );
  const scored = candidates
    .map(l => ({
      line: l,
      score:
        (fields.origin && l.includes(fields.origin) ? 3 : 0) +
        (fields.process && l.includes(fields.process) ? 2 : 0) +
        (/处理站|庄园|station|finca/i.test(l) ? 2 : 0) -
        (l.match(/\d/g) ?? []).length * 0.3 +
        Math.min(l.length, 20) / 10,
    }))
    .sort((a, b) => b.score - a.score);
  if (scored[0]) {
    // Title lines often carry the process as a suffix
    // （法塞尔·阿卜杜什 三重发酵水洗）; the process has its own
    // field, so strip it (and any origin prefix) from the name.
    fields.name = scored[0].line
      .replace(/\s*(?:三重发酵水洗|三重发酵|双重发酵|延长发酵日晒|厌氧日晒|厌氧水洗|蜜处理|水洗|日晒|厌氧|湿刨)\s*$/, '')
      .replace(/^(?:埃塞俄比亚|哥伦比亚|巴西|肯尼亚)[·\s]*/, '')
      .replace(/\s*\.\s*/g, '·')
      .replace(/[。.,，]+$/, '')
      .trim();
  }

  return fields;
}
