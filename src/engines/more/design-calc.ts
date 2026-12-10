// Engines for src/tools/more/design-calc.ts: the calculators that are text tools. The maths lives in
// ./lib/design-calc.ts (unit tested). Contrast, palette, type scale and spacing tools are hands-on components in
// src/components/custom/more/.
import { area, dec, num as int, seg, sel, txt } from '../kit';
import type { TextEngine, TextResult } from '../text';
import {
  CM_PER_IN, COMMON_RATIOS, PAPER_SIZES, PHI, clampAt, dpiOnPaper, fluidClamp, goldenSplit, nearestCommon, nice, num, paperInches,
  printQuality, simplifyRatio, snap, type SnapMode,
} from './lib/design-calc';

type Row = [string, string];
const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const tsv = (head: string[], rows: (string | number)[][]) => [head, ...rows].map((r) => r.join('\t')).join('\n');
const px = (n: number, d = 2) => `${num(n, d)}px`;

// ---------- CSS Clamp Generator ----------

const WIDTHS = [320, 360, 375, 390, 414, 768, 1024, 1280, 1440, 1920];

function clampTool(): TextEngine {
  return {
    input: 'none', live: true,
    options: [
      seg('unit', 'Sizes in', 'px', [['px', 'px'], ['rem', 'rem']]),
      dec('minPx', 'Smallest size', 0, 10000, 16, 0.5, 'px', (o) => o.unit === 'px'),
      dec('maxPx', 'Largest size', 0, 10000, 24, 0.5, 'px', (o) => o.unit === 'px'),
      dec('minRem', 'Smallest size', 0, 1000, 1, 0.125, 'rem', (o) => o.unit === 'rem'),
      dec('maxRem', 'Largest size', 0, 1000, 1.5, 0.125, 'rem', (o) => o.unit === 'rem'),
      int('minVw', 'From screen width', 1, 10000, 320, 'px'),
      int('maxVw', 'To screen width', 1, 10000, 1280, 'px'),
      dec('root', 'Root font size', 1, 200, 16, 1, 'px'),
      txt('prop', 'CSS property', 'font-size', 'font-size'),
    ],
    run: (_s, o) => {
      const root = Number(o.root);
      const lo = o.unit === 'rem' ? Number(o.minRem) * root : Number(o.minPx);
      const hi = o.unit === 'rem' ? Number(o.maxRem) * root : Number(o.maxPx);
      const minVw = Number(o.minVw), maxVw = Number(o.maxVw);
      const c = fluidClamp(lo, hi, minVw, maxVw, root);
      if (!c) return bad(minVw === maxVw ? 'The screen widths are the same' : 'The screen widths are the wrong way round', '“From screen width” must be smaller than “To screen width”.');
      const prop = String(o.prop).trim().replace(/:$/, '') || 'font-size';
      const widths = [...new Set([...WIDTHS, minVw, maxVw])].sort((a, b) => a - b);
      const rows: Row[] = [
        ['clamp()', c.css],
        ['CSS', `${prop}: ${c.css};`],
        ['Preferred value', c.preferred],
        ['Change per 100px of width', `${num(c.slope * 100, 3)}px`],
      ];
      let message: TextResult['message'];
      if (lo === hi) message = { tone: 'info', title: 'Both sizes are the same', text: 'The size stays fixed at every screen width.' };
      else if (c.upper / Math.max(c.lower, 1e-9) > 2.5 && /font/i.test(prop)) {
        message = { tone: 'warning', title: 'Check that the text still zooms', text: 'The largest size is more than 2.5 times the smallest. Text this fluid may not reach 200% when zoomed, as WCAG 1.4.4 asks. Test it with browser zoom.' };
      } else if (hi < lo) message = { tone: 'info', title: 'This size shrinks as the screen grows', text: 'clamp() still takes the smaller size first, so the preferred value has a negative vw part.' };
      return {
        message,
        stats: [[`At ${minVw}px`, px(lo)], [`At ${maxVw}px`, px(hi)], ['Fluid part', `${num(c.slope * 100, 4)}vw`]],
        rows,
        output: tsv(['Screen width', 'Size (px)', 'Size (rem)'], widths.map((w) => [`${w}px`, num(clampAt(c, w), 2), num(clampAt(c, w) / root, 4)])),
        outputName: 'clamp-sizes.tsv',
      };
    },
  };
}

// ---------- PX to REM Converter ----------

const COMMON_PX = [1, 2, 4, 6, 8, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 30, 32, 36, 40, 44, 48, 56, 64, 72, 80, 96, 128];

function pxRem(): TextEngine {
  return {
    input: 'none', live: true,
    options: [
      seg('from', 'Convert', 'px', [['px', 'px to rem'], ['rem', 'rem to px'], ['em', 'em to px']]),
      dec('px', 'Pixels', -100000, 100000, 24, 1, 'px', (o) => o.from === 'px'),
      dec('rem', 'Rem', -10000, 10000, 1.5, 0.125, 'rem', (o) => o.from === 'rem'),
      dec('em', 'Em', -10000, 10000, 1.5, 0.125, 'em', (o) => o.from === 'em'),
      dec('root', 'Root font size', 1, 200, 16, 1, 'px'),
      dec('parent', 'Parent font size (for em)', 1, 1000, 16, 1, 'px'),
    ],
    run: (_s, o) => {
      const root = Number(o.root), parent = Number(o.parent);
      const value = o.from === 'rem' ? Number(o.rem) * root : o.from === 'em' ? Number(o.em) * parent : Number(o.px);
      const rem = value / root, em = value / parent;
      const stats: Row[] = o.from === 'px'
        ? [['Rem', `${num(rem, 4)}rem`], ['Em', `${num(em, 4)}em`]]
        : [['Pixels', px(value, 3)], [o.from === 'rem' ? 'Em' : 'Rem', o.from === 'rem' ? `${num(em, 4)}em` : `${num(rem, 4)}rem`]];
      return {
        stats,
        rows: [
          ['Pixels', px(value, 3)],
          ['Rem', `${num(rem, 4)}rem`],
          ['Em', `${num(em, 4)}em`],
          ['Percent of root', `${num(rem * 100, 2)}%`],
        ],
        output: tsv(['Pixels', 'Rem', 'Em'], COMMON_PX.map((p) => [`${p}px`, `${num(p / root, 4)}rem`, `${num(p / parent, 4)}em`])),
        outputName: 'px-rem-table.tsv',
      };
    },
  };
}

// ---------- Viewport Unit Converter ----------

// Width, full screen height and the height the browser's bars take when they are shown, all in CSS pixels.
const DEVICES: [id: string, label: string, w: number, h: number, bars: number][] = [
  ['phone-s', 'Small phone (360 × 800)', 360, 800, 112],
  ['phone', 'Phone (390 × 844)', 390, 844, 112],
  ['phone-l', 'Large phone (430 × 932)', 430, 932, 112],
  ['tablet', 'Tablet (768 × 1024)', 768, 1024, 80],
  ['tablet-l', 'Tablet, landscape (1024 × 768)', 1024, 768, 80],
  ['laptop-s', 'Small laptop (1366 × 768)', 1366, 768, 0],
  ['laptop', 'Laptop (1440 × 900)', 1440, 900, 0],
  ['desktop', 'Desktop (1920 × 1080)', 1920, 1080, 0],
  ['wide', 'Wide desktop (2560 × 1440)', 2560, 1440, 0],
];
const UNITS = ['vw', 'vh', 'vmin', 'vmax', 'svh', 'lvh', 'dvh'] as const;

function viewport(): TextEngine {
  return {
    input: 'none', live: true,
    options: [
      sel('device', 'Screen', 'phone', [...DEVICES.map(([id, label]) => [id, label] as [string, string]), ['custom', 'Custom size']]),
      int('w', 'Viewport width', 1, 20000, 390, 'px', (o) => o.device === 'custom'),
      int('h', 'Viewport height', 1, 20000, 844, 'px', (o) => o.device === 'custom'),
      int('bars', 'Browser bars height', 0, 2000, 112, 'px', (o) => o.device === 'custom'),
      seg('mode', 'Convert', 'to', [['to', 'Units to px'], ['from', 'px to units']]),
      dec('amount', 'Amount', -100000, 100000, 50, 1, '', (o) => o.mode === 'to'),
      sel('unit', 'Unit', 'vh', UNITS.map((u) => [u, u] as [string, string]), (o) => o.mode === 'to'),
      dec('px', 'Pixels', -1000000, 1000000, 200, 1, 'px', (o) => o.mode === 'from'),
    ],
    run: (_s, o) => {
      const d = DEVICES.find(([id]) => id === o.device);
      const w = d ? d[2] : Number(o.w), h = d ? d[3] : Number(o.h), bars = d ? d[4] : Number(o.bars);
      if (bars >= h) return bad('The bars are taller than the screen', 'Make the browser bars height smaller than the viewport height.');
      const small = h - bars;
      // One unit in px. vh and the vmin and vmax pair use the large viewport, as browsers do; dvh moves between the two.
      const one: Record<string, [number, number]> = {
        vw: [w / 100, w / 100], vh: [h / 100, h / 100], vmin: [Math.min(w, h) / 100, Math.min(w, h) / 100], vmax: [Math.max(w, h) / 100, Math.max(w, h) / 100],
        svh: [small / 100, small / 100], lvh: [h / 100, h / 100], dvh: [small / 100, h / 100],
      };
      const both = (u: string, n: number) => {
        const [a, b] = one[u].map((x) => x * n);
        return a === b ? px(a) : `${px(a)} to ${px(b)}`;
      };
      const rows: Row[] = [
        ['Viewport', `${w} × ${h}px`],
        ['Small viewport height (bars shown)', px(small, 0)],
        ['Large viewport height (bars hidden)', px(h, 0)],
      ];
      const message: TextResult['message'] = !d ? undefined : bars > 0
        ? { tone: 'info', title: 'Sizes are typical, not exact', text: 'Presets use the full screen and a typical height for the browser bars. Choose Custom size and type your own numbers for an exact result.' }
        : { tone: 'info', title: 'Sizes are typical, not exact', text: 'Desktop presets use the full screen, but the browser’s own tabs and bars take some of the height. Choose Custom size and type the window’s inner size for an exact result.' };
      if (o.mode === 'to') {
        const n = Number(o.amount), u = String(o.unit);
        const stats: Row[] = u === 'dvh'
          ? [[`${num(n, 4)}dvh, bars shown`, px(one.dvh[0] * n)], [`${num(n, 4)}dvh, bars hidden`, px(one.dvh[1] * n)]]
          : [[`${num(n, 4)}${u}`, px(one[u][0] * n)]];
        return {
          message, stats, rows,
          output: tsv(['Unit', '1 unit', `${num(n, 4)} units`], UNITS.map((x) => [x, both(x, 1), both(x, n)])),
          outputName: 'viewport-units.tsv',
        };
      }
      const p = Number(o.px);
      const as = (u: string) => {
        const [a, b] = one[u].map((x) => p / x);
        return a === b ? `${num(a, 4)}${u}` : `${num(b, 4)} to ${num(a, 4)}${u}`;
      };
      return {
        message,
        stats: [['In vw', as('vw')], ['In vh', as('vh')]],
        rows,
        output: tsv(['Unit', `${num(p, 2)}px is`], UNITS.map((u) => [u, as(u)])),
        outputName: 'viewport-units.tsv',
      };
    },
  };
}

// ---------- 8pt Grid Calculator ----------

function readValues(s: string): { values: number[]; skipped: string[] } {
  const parts = s.split(/[\s,;]+/).filter(Boolean);
  const values: number[] = [], skipped: string[] = [];
  for (const p of parts) {
    const n = Number(p.replace(/px$/i, '').replace('−', '-'));
    if (p.replace(/px$/i, '') !== '' && Number.isFinite(n)) values.push(n); else skipped.push(p);
  }
  return { values, skipped };
}
const MAX_VALUES = 100000;
const signed = (n: number) => (n > 0 ? `+${num(n, 3)}` : num(n, 3));

function grid(): TextEngine {
  return {
    input: 'none', live: true,
    options: [
      seg('grid', 'Grid', '8', [['4', '4 pt'], ['8', '8 pt']]),
      seg('mode', 'Round', 'nearest', [['nearest', 'Nearest'], ['up', 'Up'], ['down', 'Down']]),
      area('values', 'Values', '13, 22, 37, 50, 100', 'One value, or a list such as 13, 22, 37', 3, true),
    ],
    run: (_s, o) => {
      const g = Number(o.grid), mode = String(o.mode) as SnapMode;
      const read = readValues(String(o.values));
      const { skipped } = read;
      if (!read.values.length) return skipped.length ? bad('No numbers found', 'Type numbers in pixels, separated by commas, spaces or new lines.') : {};
      const values = read.values.slice(0, MAX_VALUES);
      const message: TextResult['message'] = read.values.length > MAX_VALUES
        ? { tone: 'warning', title: `Only the first ${nice(MAX_VALUES, 0)} values are snapped`, text: `The list has ${nice(read.values.length, 0)} values. Split it into smaller lists for the rest.` }
        : skipped.length
          ? { tone: 'warning', title: `Skipped ${skipped.length === 1 ? '1 entry that is not a number' : `${skipped.length} entries that are not numbers`}`, text: skipped.slice(0, 5).join(', ') }
          : undefined;
      if (values.length === 1) {
        const v = values[0], s = snap(v, g, mode);
        return {
          message,
          stats: [['Snapped', px(s, 3)], ['Change', `${signed(s - v)}px`], ['Grid units', num(s / g, 3)]],
          rows: [['Down', px(snap(v, g, 'down'), 3)], ['Nearest', px(snap(v, g, 'nearest'), 3)], ['Up', px(snap(v, g, 'up'), 3)]],
        };
      }
      const snapped = values.map((v) => snap(v, g, mode));
      const moved = snapped.filter((s, i) => Math.abs(s - values[i]) > 1e-9).length;
      let most = 0;
      snapped.forEach((s, i) => { most = Math.max(most, Math.abs(s - values[i])); });
      return {
        message,
        stats: [['Values', nice(values.length, 0)], ['Changed', nice(moved, 0)], ['Largest change', px(most, 3)]],
        rows: [['Snapped list', snapped.map((s) => num(s, 3)).join(', ')]],
        output: tsv(['Value', 'Snapped', 'Change', 'Grid units'], values.map((v, i) => [num(v, 3), num(snapped[i], 3), signed(snapped[i] - v), num(snapped[i] / g, 3)])),
        outputName: `grid-${g}pt.tsv`,
      };
    },
  };
}

// ---------- Golden Ratio Calculator ----------

function golden(): TextEngine {
  return {
    input: 'none', live: true,
    options: [
      seg('know', 'I know the', 'whole', [['whole', 'Whole length'], ['larger', 'Larger part'], ['smaller', 'Smaller part']]),
      dec('length', 'Length', 0, 1e9, 960, 1),
      dec('base', 'Base font size', 1, 1000, 16, 1, 'px'),
    ],
    run: (_s, o) => {
      const n = Number(o.length);
      const whole = o.know === 'larger' ? n * PHI : o.know === 'smaller' ? n * PHI * PHI : n;
      const { larger, smaller } = goldenSplit(whole);
      const base = Number(o.base);
      const steps = [5, 4, 3, 2, 1, 0, -1, -2];
      return {
        stats: [['Whole', num(whole, 2)], ['Larger part', num(larger, 2)], ['Smaller part', num(smaller, 2)]],
        rows: [
          ['Golden ratio (φ)', num(PHI, 6)],
          ['Content width', `${num(larger, 2)} (61.803%)`],
          ['Sidebar width', `${num(smaller, 2)} (38.197%)`],
          ['CSS grid', 'grid-template-columns: 1.618fr 1fr;'],
          ['Next length up (whole × φ)', num(whole * PHI, 2)],
        ],
        output: tsv(['Step', 'Size (px)', 'Size (rem, 16px root)'], steps.map((s) => [s > 0 ? `+${s}` : String(s), num(base * PHI ** s, 2), num((base * PHI ** s) / 16, 4)])),
        outputName: 'golden-type-scale.tsv',
      };
    },
  };
}

// ---------- Aspect Ratio Calculator ----------

function aspect(): TextEngine {
  return {
    input: 'none', live: true,
    options: [
      dec('w', 'Width', 0, 1e9, 1920, 1),
      dec('h', 'Height', 0, 1e9, 1080, 1),
      seg('to', 'Scale to a new', 'width', [['width', 'Width'], ['height', 'Height']]),
      dec('newW', 'New width', 0, 1e9, 1280, 1, '', (o) => o.to === 'width'),
      dec('newH', 'New height', 0, 1e9, 720, 1, '', (o) => o.to === 'height'),
    ],
    run: (_s, o) => {
      const w = Number(o.w), h = Number(o.h);
      const r = simplifyRatio(w, h);
      if (!r) return bad('Width and height must be more than 0');
      const [a, b] = r;
      const big = a > 9999 || b > 9999;
      const near = nearestCommon(w, h);
      const ratioText = `${a}:${b}`;
      const nw = o.to === 'width' ? Number(o.newW) : (Number(o.newH) * w) / h;
      const nh = o.to === 'width' ? (Number(o.newW) * h) / w : Number(o.newH);
      const exact = (v: number) => (Math.abs(v - Math.round(v)) < 1e-9 ? num(v, 0) : `${num(Math.round(v), 0)} (${num(v, 2)} exactly)`);
      const nearText = near.off < 1e-9 ? 'This is a common ratio' : near.off < 0.02 ? `About ${num(near.w, 2)}:${num(near.h, 2)} (${num(near.off * 100, 2)}% off)` : 'None close';
      const rows: Row[] = [
        ['Ratio', ratioText],
        ['Decimal', `${num(w / h, 4)} : 1`],
        ['Shape', w > h ? 'Landscape' : w < h ? 'Portrait' : 'Square'],
        ['Nearest common ratio', nearText],
        ['New size', `${exact(nw)} × ${exact(nh)}`],
        ['CSS aspect-ratio', `aspect-ratio: ${big ? num(w / h, 4) : `${a} / ${b}`};`],
        ['Padding-top for older browsers', `padding-top: ${num((h / w) * 100, 4)}%;`],
      ];
      const at = o.to === 'width' ? Number(o.newW) : w;
      return {
        stats: [['Ratio', big ? `${num(w / h, 4)}:1` : ratioText], ['Decimal', num(w / h, 4)], ['New size', `${num(Math.round(nw), 0)} × ${num(Math.round(nh), 0)}`]],
        rows,
        output: tsv(['Ratio', 'Decimal', 'Used for', `Height at ${num(at, 2)} wide`], COMMON_RATIOS.map(([x, y, use]) => [`${num(x, 2)}:${num(y, 2)}`, num(x / y, 4), use, num((at * y) / x, 2)])),
        outputName: 'aspect-ratios.tsv',
      };
    },
  };
}

// ---------- DPI and Print Size Calculator ----------

function dpi(): TextEngine {
  const unitIs = (u: string) => (o: Record<string, unknown>) => o.unit === u && o.solve !== 'size';
  return {
    input: 'none', live: true,
    options: [
      seg('solve', 'Work out', 'size', [['size', 'Print size'], ['dpi', 'DPI'], ['pixels', 'Pixels needed']]),
      seg('unit', 'Units', 'in', [['in', 'Inches'], ['cm', 'Centimetres']]),
      int('pxW', 'Width in pixels', 1, 1000000, 6000, 'px', (o) => o.solve !== 'pixels'),
      int('pxH', 'Height in pixels', 1, 1000000, 4000, 'px', (o) => o.solve !== 'pixels'),
      int('dpi', 'DPI', 1, 10000, 300, 'dpi', (o) => o.solve !== 'dpi'),
      dec('inW', 'Print width', 0.01, 10000, 10, 0.25, 'in', unitIs('in')),
      dec('inH', 'Print height', 0.01, 10000, 8, 0.25, 'in', unitIs('in')),
      dec('cmW', 'Print width', 0.01, 25400, 25, 0.5, 'cm', unitIs('cm')),
      dec('cmH', 'Print height', 0.01, 25400, 20, 0.5, 'cm', unitIs('cm')),
    ],
    run: (_s, o) => {
      const cm = o.unit === 'cm';
      const printIn: [number, number] = cm ? [Number(o.cmW) / CM_PER_IN, Number(o.cmH) / CM_PER_IN] : [Number(o.inW), Number(o.inH)];
      const both = (wIn: number, hIn: number) => `${num(wIn, 2)} × ${num(hIn, 2)} in (${num(wIn * CM_PER_IN, 2)} × ${num(hIn * CM_PER_IN, 2)} cm)`;
      const size = (wIn: number, hIn: number) => (cm ? `${num(wIn * CM_PER_IN, 2)} × ${num(hIn * CM_PER_IN, 2)} cm` : `${num(wIn, 2)} × ${num(hIn, 2)} in`);
      let pxW = Number(o.pxW), pxH = Number(o.pxH), d = Number(o.dpi);
      let stats: Row[]; const rows: Row[] = []; let message: TextResult['message'];
      if (o.solve === 'pixels') {
        pxW = Math.max(1, Math.round(printIn[0] * d)); pxH = Math.max(1, Math.round(printIn[1] * d));
        stats = [['Width', `${nice(pxW, 0)}px`], ['Height', `${nice(pxH, 0)}px`], ['Megapixels', num((pxW * pxH) / 1e6, 1)]];
        rows.push(['Pixels needed', `${pxW} × ${pxH}`], ['Print size', both(...printIn)]);
      } else if (o.solve === 'dpi') {
        const across = pxW / printIn[0], down = pxH / printIn[1];
        d = Math.min(across, down);
        stats = [['DPI', num(d, 0)], ['DPI across', num(across, 0)], ['DPI down', num(down, 0)]];
        rows.push(['Quality', printQuality(d)], ['Print size', both(...printIn)]);
        if (Math.abs(across - down) / Math.max(across, down) > 0.01) {
          message = { tone: 'info', title: 'The image and the print are different shapes', text: `Filling the print crops the image. The lower DPI (${num(d, 0)}) is the one that shows.` };
        }
      } else {
        const wIn = pxW / d, hIn = pxH / d;
        stats = [['Print width', cm ? `${num(wIn * CM_PER_IN, 2)} cm` : `${num(wIn, 2)} in`], ['Print height', cm ? `${num(hIn * CM_PER_IN, 2)} cm` : `${num(hIn, 2)} in`], ['Megapixels', num((pxW * pxH) / 1e6, 1)]];
        rows.push(['Print size', both(wIn, hIn)], ['Quality at this DPI', printQuality(d)]);
      }
      for (const q of [300, 240, 150]) rows.push([`Largest print at ${q} DPI`, size(pxW / q, pxH / q)]);
      const need = o.solve === 'dpi' ? 300 : d;
      const table = PAPER_SIZES.map((p) => {
        const [w, h] = paperInches(p);
        const got = dpiOnPaper(pxW, pxH, w, h);
        return [p.name, `${num(w, 2)} × ${num(h, 2)}`, `${num(w * CM_PER_IN, 1)} × ${num(h * CM_PER_IN, 1)}`, `${Math.round(w * need)} × ${Math.round(h * need)}`, num(got, 0), printQuality(got)];
      });
      return {
        message, stats, rows,
        output: tsv(['Size', 'Inches', 'Centimetres', `Pixels for ${num(need, 0)} DPI`, 'Your image (DPI)', 'Quality'], table),
        outputName: 'print-sizes.tsv',
      };
    },
  };
}

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'css-clamp-generator': clampTool,
  'px-to-rem-converter': pxRem,
  'viewport-unit-converter': viewport,
  '8pt-grid-calculator': grid,
  'golden-ratio-calculator': golden,
  'aspect-ratio-calculator': aspect,
  'dpi-and-print-size-calculator': dpi,
};
