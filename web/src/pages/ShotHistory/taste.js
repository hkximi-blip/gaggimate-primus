// Taste grades replace the 5-star rating in the UI. Storage stays
// compatible: the grade is saved in notes.tasteGrade, and notes.rating
// keeps a numeric encoding (5/4/2/1) so the history index rating byte
// and older clients keep working. Legacy star ratings map back:
// 5 -> 很好喝, 4/3 -> 好喝, 2 -> 难喝, 1 -> 很难喝.
export const TASTE_GRADES = [
  { key: 'great', label: '很好喝', rating: 5, className: 'hoyi-pill-signature' },
  { key: 'good', label: '好喝', rating: 4, className: 'bg-primary/20 text-base-content' },
  { key: 'bad', label: '难喝', rating: 2, className: 'bg-warning/25 text-base-content' },
  { key: 'awful', label: '很难喝', rating: 1, className: 'bg-error/20 text-error' },
];

export function gradeByKey(key) {
  return TASTE_GRADES.find(g => g.key === key) || null;
}

export function gradeFromRating(rating) {
  const r = Number(rating) || 0;
  if (r >= 5) return TASTE_GRADES[0];
  if (r >= 3) return TASTE_GRADES[1];
  if (r === 2) return TASTE_GRADES[2];
  if (r === 1) return TASTE_GRADES[3];
  return null;
}

// Prefer the explicit grade saved in notes; fall back to the legacy
// star rating from the history index.
export function gradeOf(notes, shotRating) {
  return gradeByKey(notes?.tasteGrade) || gradeFromRating(notes?.rating ?? shotRating);
}

// SCA two-level flavor wheel (multi-select). Hierarchy follows the
// SCA/WCR Coffee Taster's Flavor Wheel (2016) as structured by the
// MIT-licensed hc-oss/coffee-flavor-wheel data package; only a
// Chinese-labelled subset is embedded here (the package is 76KB
// unpacked, its core data 4.3KB English with saturated colors) to
// keep the machine-served bundle small. No SCA artwork is copied.
// Saved as notes.flavors (array of labels: category or specific
// word) inside the existing machine notes JSON; legacy free-text
// taste stays in balanceTaste/notes untouched.
export const FLAVOR_WHEEL = [
  {
    label: '花香',
    color: '#d8b8d0',
    groups: [
      ['花香', ['洋甘菊', '玫瑰', '茉莉']],
      ['茶感', ['红茶']],
    ],
  },
  {
    label: '果香',
    color: '#e8b8a0',
    groups: [
      ['莓果', ['黑莓', '覆盆子', '蓝莓', '草莓']],
      ['果干', ['葡萄干', '西梅']],
      ['其他水果', ['椰子', '樱桃', '石榴', '菠萝', '葡萄', '苹果', '桃', '梨']],
      ['柑橘', ['西柚', '橙子', '柠檬', '青柠']],
    ],
  },
  {
    label: '酸香发酵',
    color: '#ecd29a',
    groups: [
      ['酸香', ['醋酸', '柠檬酸', '苹果酸']],
      ['酒香发酵', ['酒香', '威士忌', '发酵', '过熟']],
    ],
  },
  {
    label: '绿植',
    color: '#a9c4a4',
    groups: [
      ['青绿', ['未熟', '豌豆荚', '新鲜', '深绿', '干草', '草本气息']],
      ['其他', ['橄榄油', '生青', '豆腥']],
    ],
  },
  {
    label: '其他',
    color: '#a8c4cc',
    groups: [
      ['化学', ['苦', '咸', '药感', '橡胶']],
      ['纸霉', ['陈旧', '纸板', '木质', '霉味', '泥土', '肉汤']],
    ],
  },
  {
    label: '烘烤',
    color: '#b8a894',
    groups: [
      ['烟草', ['烟斗丝', '烟草']],
      ['焦香', ['辛辣', '灰烬', '烟熏', '焦糖化烘烤']],
      ['谷物', ['谷物', '麦芽']],
    ],
  },
  {
    label: '香料',
    color: '#c9a68e',
    groups: [
      ['辛香', ['刺激', '胡椒']],
      ['棕色香料', ['八角', '肉豆蔻', '肉桂', '丁香']],
    ],
  },
  {
    label: '坚果可可',
    color: '#c4a88e',
    groups: [
      ['坚果', ['花生', '榛子', '杏仁']],
      ['可可', ['巧克力', '黑巧克力']],
    ],
  },
  {
    label: '甜香',
    color: '#e0c090',
    groups: [
      ['红糖', ['糖蜜', '枫糖', '焦糖', '蜂蜜']],
      ['香草', ['香草', '香兰素']],
      ['甜感', ['整体甜', '甜香气']],
    ],
  },
];

// Strong selected-state palette for the embedded flavor mark and
// category-coloured flavor pills (art redesign 2026-12-30). The
// picker keeps the quieter pastel `color` above; only picked
// flavors use these saturated pairs: [outer word, inner category].
export const FLAVOR_MARK_COLORS = {
  花香: ['#D96FB8', '#BE4E9E'],
  果香: ['#F08A4B', '#D96C2C'],
  酸香发酵: ['#E8D44D', '#BFA62B'],
  绿植: ['#7FB069', '#4E7A45'],
  其他: ['#6FA8B8', '#47798A'],
  烘烤: ['#9A7B68', '#6E5340'],
  香料: ['#C65D5D', '#9E4040'],
  坚果可可: ['#C08A5A', '#96613B'],
  甜香: ['#E5B85C', '#C6932F'],
};

export function flavorCategoryOf(label) {
  return (
    FLAVOR_WHEEL.find(
      cat => cat.label === label || cat.groups.some(([, words]) => words.includes(label)),
    ) || null
  );
}

export function flavorMarkColors(label) {
  const cat = flavorCategoryOf(label);
  return cat ? FLAVOR_MARK_COLORS[cat.label] : ['#9A9A92', '#6F6F68'];
}

// Legacy single-ring labels map onto SCA categories (specific words
// that still exist, e.g. 巧克力/焦糖, keep their label).
const LEGACY_FLAVOR_MAP = {
  柑橘: '果香',
  莓果: '果香',
  热带水果: '果香',
  坚果: '坚果可可',
  奶油: '甜香',
  草本: '绿植',
};

export function flavorsOf(notes) {
  let list = [];
  if (Array.isArray(notes?.flavors)) list = notes.flavors.filter(f => typeof f === 'string');
  else if (typeof notes?.flavors === 'string' && notes.flavors.trim()) {
    list = notes.flavors
      .split(/[·,，、\s]+/)
      .map(f => f.trim())
      .filter(Boolean);
  }
  return [...new Set(list.map(f => LEGACY_FLAVOR_MAP[f] || f))];
}
