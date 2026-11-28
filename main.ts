// The World in One Page — Friday, 27 November 2026.
// A one-image newspaper front page, drawn entirely in code: Node standard
// library only, no fonts, no image libraries, no network. The program renders
// the page on a supersampled canvas with a hand-made 5x7 bitmap font and
// simple shape primitives, downsamples it, encodes a PNG with its own
// encoder, and writes it to /output/entry.png. Two runs write the same bytes.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';

// ---------------------------------------------------------------------------
// PNG encoder (own implementation, zlib from the standard library)
// ---------------------------------------------------------------------------

const CRC_TABLE: number[] = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table.push(c >>> 0);
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

/** Encode an RGB pixel buffer (width*height*3) as a PNG, picking the best
 *  filter per row by a sum-of-absolute-signed-bytes heuristic. Deterministic. */
function encodePNG(width: number, height: number, rgb: Uint8Array): Buffer {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  const prev = new Int16Array(stride);
  const cur = new Int16Array(stride);
  const cand = new Int16Array(stride);
  for (let y = 0; y < height; y++) {
    cur.set(rgb.subarray(y * stride, (y + 1) * stride));
    let bestFilter = 0;
    let bestScore = Infinity;
    let bestRow: Int16Array | null = null;
    for (let f = 0; f <= 4; f++) {
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= 3 ? cur[i - 3]! : 0;
        const b = prev[i]!;
        const c = i >= 3 ? prev[i - 3]! : 0;
        let v: number;
        if (f === 0) v = cur[i]!;
        else if (f === 1) v = cur[i]! - a;
        else if (f === 2) v = cur[i]! - b;
        else if (f === 3) v = cur[i]! - ((a + b) >> 1);
        else {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          v = cur[i]! - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
        }
        cand[i] = v & 0xff;
        score += Math.abs(v & 0x80 ? (v & 0xff) - 256 : v & 0xff);
        if (score >= bestScore) break;
      }
      if (score < bestScore) {
        bestScore = score;
        bestFilter = f;
        bestRow = Int16Array.from(cand);
      }
    }
    const off = y * (stride + 1);
    raw[off] = bestFilter;
    for (let i = 0; i < stride; i++) raw[off + 1 + i] = bestRow![i]!;
    prev.set(cur);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Canvas: a supersampled RGB framebuffer with shape primitives.
// All layout numbers are in final-image pixels; SS is the supersample factor.
// ---------------------------------------------------------------------------

const SS = 2;
const W = 1024, H = 1024;
const DW = W * SS, DH = H * SS;
const fb = new Uint8Array(DW * DH * 3);

type RGB = [number, number, number];
const PAPER: RGB = [244, 238, 221];
const INK: RGB = [25, 21, 18];
const RED: RGB = [176, 42, 32];
const GRAY: RGB = [111, 103, 90];
const RULE: RGB = [178, 166, 140];
const SKY: RGB = [204, 217, 226];
const SEA: RGB = [40, 83, 110];
const SEA_LIGHT: RGB = [127, 166, 189];
const HULL: RGB = [34, 45, 58];
const SUN: RGB = [242, 227, 179];
const GOLD: RGB = [185, 138, 47];
const BOXBG: RGB = [238, 230, 208];

function setPx(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= DW || y >= DH) return;
  const i = (y * DW + x) * 3;
  fb[i] = c[0]; fb[i + 1] = c[1]; fb[i + 2] = c[2];
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.round(x * SS), y0 = Math.round(y * SS);
  const x1 = Math.round((x + w) * SS), y1 = Math.round((y + h) * SS);
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) setPx(xx, yy, c);
}

function fillCircle(cx: number, cy: number, r: number, c: RGB): void {
  const ccx = cx * SS, ccy = cy * SS, rr = r * SS;
  const x0 = Math.floor(ccx - rr), x1 = Math.ceil(ccx + rr);
  const y0 = Math.floor(ccy - rr), y1 = Math.ceil(ccy + rr);
  for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
    const dx = xx - ccx, dy = yy - ccy;
    if (dx * dx + dy * dy <= rr * rr) setPx(xx, yy, c);
  }
}

function ringCircle(cx: number, cy: number, r: number, thick: number, c: RGB): void {
  const ccx = cx * SS, ccy = cy * SS, rr = r * SS, tt = thick * SS;
  const x0 = Math.floor(ccx - rr - tt), x1 = Math.ceil(ccx + rr + tt);
  const y0 = Math.floor(ccy - rr - tt), y1 = Math.ceil(ccy + rr + tt);
  for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
    const d = Math.hypot(xx - ccx, yy - ccy);
    if (Math.abs(d - rr) <= tt / 2) setPx(xx, yy, c);
  }
}

function fillPoly(points: [number, number][], c: RGB): void {
  const pts = points.map(([x, y]) => [x * SS, y * SS] as [number, number]);
  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of pts) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  for (let yy = Math.floor(minY); yy <= Math.ceil(maxY); yy++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i]!;
      const [x2, y2] = pts[(i + 1) % pts.length]!;
      if ((y1 <= yy && y2 > yy) || (y2 <= yy && y1 > yy)) xs.push(x1 + ((yy - y1) / (y2 - y1)) * (x2 - x1));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      for (let xx = Math.round(xs[i]!); xx <= Math.round(xs[i + 1]!); xx++) setPx(xx, yy, c);
    }
  }
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, rot: number, c: RGB): void {
  const pts: [number, number][] = [];
  for (let i = 0; i < 28; i++) {
    const t = (i / 28) * Math.PI * 2;
    const ex = Math.cos(t) * rx, ey = Math.sin(t) * ry;
    pts.push([cx + ex * Math.cos(rot) - ey * Math.sin(rot), cy + ex * Math.sin(rot) + ey * Math.cos(rot)]);
  }
  fillPoly(pts, c);
}

function drawLine(x1: number, y1: number, x2: number, y2: number, thick: number, c: RGB): void {
  const ax = x1 * SS, ay = y1 * SS, bx = x2 * SS, by = y2 * SS;
  const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / (SS * 0.75)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    fillCircle((ax + (bx - ax) * t) / SS, (ay + (by - ay) * t) / SS, thick / 2, c);
  }
}

// ---------------------------------------------------------------------------
// Hand-made 5x7 bitmap font. Each glyph: 7 rows of 5 pixels.
// ---------------------------------------------------------------------------

const FONT: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.####', '#....', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '....#', '....#', '....#', '....#', '#...#', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
  X: ['#...#', '.#.#.', '..#..', '..#..', '..#..', '.#.#.', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  a: ['.....', '.....', '.####', '....#', '.####', '#...#', '.####'],
  b: ['#....', '#....', '####.', '#...#', '#...#', '#...#', '####.'],
  c: ['.....', '.....', '.####', '#....', '#....', '#....', '.####'],
  d: ['....#', '....#', '.####', '#...#', '#...#', '#...#', '.####'],
  e: ['.....', '.....', '.###.', '#...#', '#####', '#....', '.####'],
  f: ['..##.', '.#...', '#####', '.#...', '.#...', '.#...', '.#...'],
  g: ['.....', '.....', '.####', '#...#', '#...#', '.###.', '####.'],
  h: ['#....', '#....', '####.', '#...#', '#...#', '#...#', '#...#'],
  i: ['..#..', '.....', '.##..', '..#..', '..#..', '..#..', '.###.'],
  j: ['...#.', '.....', '..##.', '...#.', '...#.', '...#.', '.##..'],
  k: ['#....', '#....', '#..#.', '#.#..', '##...', '#.#..', '#..#.'],
  l: ['.##..', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  m: ['.....', '.....', '##.#.', '#.#.#', '#.#.#', '#.#.#', '#.#.#'],
  n: ['.....', '.....', '####.', '#...#', '#...#', '#...#', '#...#'],
  o: ['.....', '.....', '.###.', '#...#', '#...#', '#...#', '.###.'],
  p: ['.....', '.....', '####.', '#...#', '#...#', '####.', '#....'],
  q: ['.....', '.....', '.####', '#...#', '#...#', '.####', '....#'],
  r: ['.....', '.....', '#.##.', '##..#', '#....', '#....', '#....'],
  s: ['.....', '.....', '.####', '#....', '.###.', '....#', '####.'],
  t: ['.#...', '.#...', '#####', '.#...', '.#...', '.#..#', '..##.'],
  u: ['.....', '.....', '#...#', '#...#', '#...#', '#..##', '.##.#'],
  v: ['.....', '.....', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  w: ['.....', '.....', '#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
  x: ['.....', '.....', '#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  y: ['.....', '.....', '#...#', '#...#', '#...#', '.###.', '####.'],
  z: ['.....', '.....', '#####', '...#.', '..#..', '.#...', '#####'],
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '..#..', '..#..', '..#..'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  ',': ['.....', '.....', '.....', '.....', '.##..', '.##..', '.#...'],
  ':': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
  ';': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.#...'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  "'": ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....'],
  '"': ['.#.#.', '.#.#.', '.....', '.....', '.....', '.....', '.....'],
  '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
  '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
  '(': ['...##', '..#..', '.#...', '.#...', '.#...', '..#..', '...##'],
  ')': ['##...', '..#..', '...#.', '...#.', '...#.', '..#..', '##...'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '$': ['..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..'],
  '€': ['.###.', '#....', '####.', '#....', '####.', '#....', '.###.'],
  '%': ['##..#', '##.#.', '....#', '..#..', '.#...', '.#.##', '#..##'],
  '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
  '&': ['.##..', '#..#.', '#.#..', '.#...', '#.#.#', '#..#.', '.##.#'],
  '·': ['.....', '.....', '.....', '.##..', '.##..', '.....', '.....'],
  '•': ['.....', '.....', '.....', '.##..', '.##..', '.....', '.....'],
  '°': ['.##..', '#..#.', '.##..', '.....', '.....', '.....', '.....'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  '—': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  '–': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  '“': ['.#.#.', '.#.#.', '.....', '.....', '.....', '.....', '.....'],
  '”': ['.#.#.', '.#.#.', '.....', '.....', '.....', '.....', '.....'],
  '‘': ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....'],
  '’': ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....'],
};

interface TextOpts {
  fp: number;               // device pixels per font pixel
  color: RGB;
  bold?: boolean;
  spacing?: number;         // extra device px between characters
  align?: 'left' | 'center' | 'right';
  width?: number;           // box width (final px) for center/right align
}

function charAdvance(o: TextOpts): number {
  return 6 * o.fp + (o.spacing ?? 0);
}

function textWidth(text: string, o: TextOpts): number {
  if (text.length === 0) return 0;
  return (text.length * charAdvance(o) - o.fp - (o.spacing ?? 0)) / SS;
}

/** Draw text with its glyph-box top-left at (x, y) in final px. Returns the
 *  advance width in final px. */
function drawText(x: number, y: number, text: string, o: TextOpts): number {
  let startX = x;
  if (o.align === 'center' && o.width !== undefined) startX = x + (o.width - textWidth(text, o)) / 2;
  if (o.align === 'right' && o.width !== undefined) startX = x + o.width - textWidth(text, o);
  const boldShift = o.bold ? Math.max(1, Math.round(o.fp * 0.36)) : 0;
  let cx = Math.round(startX * SS);
  const cy = Math.round(y * SS);
  for (const ch of text) {
    const glyph = FONT[ch] ?? FONT['?']!;
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row]![col] !== '#') continue;
        for (let by = 0; by < o.fp; by++) {
          for (let bx = 0; bx < o.fp + boldShift; bx++) {
            setPx(cx + col * o.fp + bx, cy + row * o.fp + by, o.color);
          }
        }
      }
    }
    cx += charAdvance(o);
  }
  return textWidth(text, o);
}

/** Greedy word wrap: lines of at most maxChars characters. */
function wrap(text: string, maxChars: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if (line === '') line = w;
    else if (line.length + 1 + w.length <= maxChars) line += ' ' + w;
    else { lines.push(line); line = w; }
  }
  if (line !== '') lines.push(line);
  return lines;
}

function drawWrapped(x: number, y: number, text: string, o: TextOpts, maxWidthFinal: number, leading: number): number {
  const maxChars = Math.max(4, Math.floor((maxWidthFinal * SS + o.fp + (o.spacing ?? 0)) / charAdvance(o)));
  const lines = wrap(text, maxChars);
  let yy = y;
  for (const line of lines) {
    drawText(x, yy, line, o);
    yy += leading;
  }
  return yy;
}

function rule(x: number, y: number, w: number, thick: number, c: RGB): void {
  fillRect(x, y, w, thick, c);
}

// ---------------------------------------------------------------------------
// Spot illustrations
// ---------------------------------------------------------------------------

/** The hero scene: the merchant ship Pacific Archer on a grey sea, a pale sun
 *  behind it. Drawn inside the box (x, y, w, h) in final px. */
function drawShipScene(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, SKY);
  fillCircle(x + w * 0.88, y + h * 0.30, 17, SUN);
  drawDrone(x + w * 0.66, y + h * 0.24, HULL);
  const seaY = y + h * 0.58;
  fillRect(x, seaY, w, y + h - seaY, SEA);
  // distant wave dashes
  for (let i = 0; i < 5; i++) {
    const wy = seaY + 8 + i * ((h * 0.42 - 12) / 4);
    const off = (i % 3) * 26;
    for (let wx = x + 14 + off; wx < x + w - 30; wx += 74) fillRect(wx, wy, 30, 2.2, SEA_LIGHT);
  }
  // hull (the ship rides the left two-thirds of the strip)
  const sx = x + 30, sw = Math.min(600, w - 60);
  const hullY = seaY + h * 0.10;
  fillPoly([[sx, hullY], [sx + sw, hullY], [sx + sw - 38, hullY + 24], [sx + 34, hullY + 24]], HULL);
  fillRect(sx, hullY - 6, sw, 6, [46, 66, 86]);
  // container stacks
  const contCols: RGB[] = [[163, 74, 63], [74, 111, 165], [194, 161, 90], [93, 138, 102], [163, 74, 63], [74, 111, 165], [194, 161, 90], [93, 138, 102]];
  for (let i = 0; i < contCols.length; i++) {
    const cxp = sx + 24 + i * 47;
    if (cxp + 42 > sx + sw - 70) break;
    const stackH = i % 3 === 2 ? 1 : 2;
    for (let s = 0; s < stackH; s++) fillRect(cxp, hullY - 6 - 15 * (s + 1), 42, 13, contCols[i]!);
  }
  // bridge tower
  fillRect(sx + sw - 62, hullY - 42, 30, 36, [232, 228, 218]);
  fillRect(sx + sw - 57, hullY - 36, 20, 5, HULL);
  drawLine(sx + sw - 47, hullY - 42, sx + sw - 47, hullY - 58, 2.2, HULL);
  fillPoly([[sx + sw - 47, hullY - 58], [sx + sw - 47, hullY - 47], [sx + sw - 31, hullY - 52]], RED);
  // wake
  fillPoly([[sx + 34, hullY + 24], [sx - 8, hullY + 31], [sx + 34, hullY + 31]], [232, 238, 240]);
  // ship name on the hull
  drawText(x + 118, hullY + 9, 'PACIFIC ARCHER', { fp: 3, color: [232, 238, 240] });
  // frame
  ringRect(x, y, w, h, 1.6, INK);
}

function ringRect(x: number, y: number, w: number, h: number, thick: number, c: RGB): void {
  fillRect(x, y, w, thick, c);
  fillRect(x, y + h - thick, w, thick, c);
  fillRect(x, y, thick, h, c);
  fillRect(x + w - thick, y, thick, h, c);
}

/** A small quadcopter drone silhouette centred at (cx, cy). */
function drawDrone(cx: number, cy: number, c: RGB): void {
  fillRect(cx - 13, cy - 4, 26, 8, c);
  drawLine(cx - 11, cy - 3, cx - 24, cy - 13, 2.6, c);
  drawLine(cx + 11, cy - 3, cx + 24, cy - 13, 2.6, c);
  drawLine(cx - 11, cy + 3, cx - 24, cy + 13, 2.6, c);
  drawLine(cx + 11, cy + 3, cx + 24, cy + 13, 2.6, c);
  for (const [rx, ry] of [[-24, -13], [24, -13], [-24, 13], [24, 13]] as [number, number][]) {
    fillEllipse(cx + rx, cy + ry, 8, 2.6, 0, c);
  }
  fillCircle(cx, cy + 7, 2.6, RED);
}

/** Anchor icon centred at (cx, cy), spanning about s px. */
function drawAnchor(cx: number, cy: number, s: number, c: RGB): void {
  ringCircle(cx, cy - s * 0.36, s * 0.11, 2.2, c);
  drawLine(cx, cy - s * 0.25, cx, cy + s * 0.38, 2.6, c);
  drawLine(cx - s * 0.22, cy - s * 0.08, cx + s * 0.22, cy - s * 0.08, 2.6, c);
  drawLine(cx - s * 0.34, cy + s * 0.12, cx - s * 0.34, cy + s * 0.30, 2.6, c);
  drawLine(cx + s * 0.34, cy + s * 0.12, cx + s * 0.34, cy + s * 0.30, 2.6, c);
  drawLine(cx - s * 0.34, cy + s * 0.30, cx, cy + s * 0.44, 2.6, c);
  drawLine(cx + s * 0.34, cy + s * 0.30, cx, cy + s * 0.44, 2.6, c);
}

/** EU ring of twelve stars (dots) centred at (cx, cy). */
function drawStarRing(cx: number, cy: number, s: number, c: RGB): void {
  for (let i = 0; i < 12; i++) {
    const t = (i / 12) * Math.PI * 2 - Math.PI / 2;
    fillCircle(cx + Math.cos(t) * s * 0.34, cy + Math.sin(t) * s * 0.34, s * 0.075, c);
  }
  ringCircle(cx, cy, s * 0.47, 1.8, c);
}

/** Ballot box icon centred at (cx, cy): an outlined box, a slot, and the
 *  paper ballot sliding into it. */
function drawBallot(cx: number, cy: number, s: number, c: RGB): void {
  fillRect(cx - s * 0.13, cy - s * 0.48, s * 0.26, s * 0.42, [232, 228, 218]);
  ringRect(cx - s * 0.13, cy - s * 0.48, s * 0.26, s * 0.42, 1.6, c);
  drawLine(cx - s * 0.06, cy - s * 0.36, cx + s * 0.05, cy - s * 0.16, 2, RED);
  drawLine(cx + s * 0.05, cy - s * 0.36, cx - s * 0.06, cy - s * 0.16, 2, RED);
  ringRect(cx - s * 0.42, cy + s * 0.02, s * 0.84, s * 0.42, 2.2, c);
  fillRect(cx - s * 0.26, cy + s * 0.09, s * 0.52, 3.2, c);
}

/** Price tag icon centred at (cx, cy). */
function drawTag(cx: number, cy: number, s: number, c: RGB): void {
  fillPoly([
    [cx - s * 0.36, cy - s * 0.36], [cx + s * 0.10, cy - s * 0.36], [cx + s * 0.40, cy - s * 0.06],
    [cx - s * 0.06, cy + s * 0.40], [cx - s * 0.36, cy + s * 0.10],
  ], c);
  fillCircle(cx - s * 0.20, cy - s * 0.20, s * 0.075, PAPER);
  drawText(cx - s * 0.13, cy - s * 0.02, '%', { fp: 5, color: PAPER, bold: true });
}

/** Olive branch icon centred at (cx, cy): a curved stem with leaves. */
function drawBranch(cx: number, cy: number, s: number, c: RGB): void {
  const stem: [number, number][] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    stem.push([cx - s * 0.34 + t * s * 0.62, cy + s * 0.34 - t * s * 0.62 + Math.sin(t * Math.PI) * s * 0.10]);
  }
  for (let i = 0; i + 1 < stem.length; i++) drawLine(stem[i]![0], stem[i]![1], stem[i + 1]![0], stem[i + 1]![1], 2.2, c);
  for (let i = 0; i < 5; i++) {
    const t = 0.18 + i * 0.17;
    const px = cx - s * 0.34 + t * s * 0.62, py = cy + s * 0.34 - t * s * 0.62 + Math.sin(t * Math.PI) * s * 0.10;
    fillEllipse(px - s * 0.10, py - s * 0.02, s * 0.13, s * 0.05, -0.7, c);
    fillEllipse(px + s * 0.08, py + s * 0.08, s * 0.13, s * 0.05, 0.9, c);
  }
}

// ---------------------------------------------------------------------------
// The front page
// ---------------------------------------------------------------------------

const MARGIN = 36;
const RIGHT = W - MARGIN;
const COLW = 304;
const COLX = [MARGIN, MARGIN + COLW + 20, MARGIN + 2 * (COLW + 20)];

function kicker(x: number, y: number, text: string): void {
  drawText(x, y, text, { fp: 5, color: RED, bold: true, spacing: 2 });
}

function columnHeadline(x: number, y: number, lines: string[]): number {
  let yy = y;
  for (const line of lines) {
    drawText(x, yy, line, { fp: 7, color: INK, bold: true });
    yy += 27;
  }
  return yy;
}

function columnBody(x: number, y: number, text: string): number {
  return drawWrapped(x, y, text, { fp: 4, color: INK }, COLW, 18);
}

function drawFrontPage(): void {
  fillRect(0, 0, W, H, PAPER);
  // page frame: double rule
  ringRect(16, 16, W - 32, H - 32, 2.6, INK);
  ringRect(23, 23, W - 46, H - 46, 0.9, INK);

  // masthead furniture
  drawText(MARGIN, 34, 'DRAWN BY AN AI AGENT · EVERY STORY FROM THE DAY’S WIRE', { fp: 4, color: GRAY, align: 'center', width: RIGHT - MARGIN });
  drawText(MARGIN, 56, 'THE WORLD IN ONE PAGE', { fp: 15, color: INK, bold: true, align: 'center', width: RIGHT - MARGIN });
  rule(MARGIN, 118, RIGHT - MARGIN, 1.4, INK);
  drawText(MARGIN, 124, 'VOL. I — No. 47', { fp: 4, color: GRAY });
  drawText(MARGIN, 124, 'ONE IMAGE · ALL THE NEWS THAT FITS', { fp: 4, color: GRAY, align: 'center', width: RIGHT - MARGIN });
  drawText(MARGIN, 124, 'FRIDAY EDITION', { fp: 4, color: GRAY, align: 'right', width: RIGHT - MARGIN });

  // the date band — the day, named as loudly as the masthead
  fillRect(MARGIN, 142, RIGHT - MARGIN, 52, INK);
  drawText(MARGIN, 152, 'FRIDAY · 27 NOVEMBER 2026', { fp: 10, color: PAPER, bold: true, align: 'center', width: RIGHT - MARGIN });
  rule(MARGIN, 202, RIGHT - MARGIN, 2.6, INK);

  // ---- hero: the Gulf of Oman ----
  kicker(MARGIN, 212, 'GULF OF OMAN · MIDDLE EAST');
  drawText(MARGIN, 236, 'U.S. DISABLES BLOCKADE-RUNNER', { fp: 10, color: INK, bold: true });
  drawText(MARGIN, 278, 'IN THE GULF OF OMAN', { fp: 10, color: INK, bold: true });
  drawShipScene(MARGIN, 326, RIGHT - MARGIN, 98);
  // hero text row: the dek on the left, the drone story boxed on the right
  drawWrapped(MARGIN, 436, 'U.S. forces disabled blockade-runner Pacific Archer, accused of running Iran’s blockade.', { fp: 5, color: INK, bold: true }, 452, 22);
  const bx = 512, bw = RIGHT - bx;
  fillRect(bx, 436, bw, 88, BOXBG);
  ringRect(bx, 436, bw, 88, 1.2, INK);
  drawDrone(bx + 36, 480, INK);
  drawText(bx + 76, 448, 'DRONE ATTACK: IRAN BLAMED', { fp: 5, color: INK, bold: true });
  drawWrapped(bx + 76, 474, 'Two Italian technicians killed. Italy, Kuwait blame Iran; Tehran denies it.', { fp: 4, color: INK }, bw - 92, 17);

  rule(MARGIN, 532, RIGHT - MARGIN, 1.2, RULE);

  // ---- row one: Ukraine, the EU, Spain ----
  const r1 = 544;
  kicker(COLX[0]!, r1, 'UKRAINE · WAR');
  drawAnchor(COLX[0]! + COLW - 16, r1 + 9, 30, INK);
  let y1 = columnHeadline(COLX[0]!, r1 + 22, ['KYIV OFFERS', 'BLACK SEA', 'CEASEFIRE']);
  columnBody(COLX[0]!, y1 + 2, 'Ukraine offered a Black Sea ceasefire, as Zelenskyy attacked the Trump–Putin “friendship” and its cost.');

  kicker(COLX[1]!, r1, 'BRUSSELS');
  drawStarRing(COLX[1]! + COLW - 16, r1 + 9, 30, INK);
  y1 = columnHeadline(COLX[1]!, r1 + 22, ['EU BUDGET', 'SUMMIT IN', 'DEADLOCK']);
  columnBody(COLX[1]!, y1 + 2, 'Deadlock at the EU budget summit: Macron called the $223B cut a “strategic mistake”; the €45B Ukraine loan stayed open.');

  kicker(COLX[2]!, r1, 'MADRID');
  drawBallot(COLX[2]! + COLW - 16, r1 + 9, 30, INK);
  y1 = columnHeadline(COLX[2]!, r1 + 22, ['SANCHEZ', 'RALLIES AS', 'VOX SURGES']);
  columnBody(COLX[2]!, y1 + 2, 'Spain’s midterm campaign closed with a final Sanchez rally against a surging Vox. Voting is Sunday.');

  rule(MARGIN, 740, RIGHT - MARGIN, 1.2, RULE);

  // ---- row two: New Zealand, Black Friday, Gaza ----
  const r2 = 752;
  kicker(COLX[0]!, r2, 'WELLINGTON');
  let y2 = columnHeadline(COLX[0]!, r2 + 22, ['COALITION', 'FALLS SHORT', 'OF MAJORITY']);
  columnBody(COLX[0]!, y2 + 2, 'New Zealand’s governing coalition won 65 of 130 seats — short of a majority, with days of coalition talks ahead.');

  kicker(COLX[1]!, r2, 'RETAIL');
  drawText(COLX[1]! + COLW - 24, r2 - 2, '%', { fp: 8, color: RED, bold: true });
  y2 = columnHeadline(COLX[1]!, r2 + 22, ['BLACK FRIDAY', 'DEFIES', 'INFLATION']);
  columnBody(COLX[1]!, y2 + 4, 'Shoppers spent through inflation as online Black Friday sales climbed. Trump questioned the latest GDP revision.');

  kicker(COLX[2]!, r2, 'GAZA STRIP');
  drawBranch(COLX[2]! + COLW - 16, r2 + 9, 30, INK);
  y2 = columnHeadline(COLX[2]!, r2 + 22, ['STRIKES GO ON', 'DESPITE THE', 'CEASEFIRE']);
  columnBody(COLX[2]!, y2 + 2, 'Attacks continued in Gaza even under the ceasefire, straining a truce meant to silence guns across the territory.');

  // ---- ticker + footer ----
  fillRect(MARGIN, 950, RIGHT - MARGIN, 30, INK);
  drawText(MARGIN, 957, 'OIL CLIMBS AS OPEC MEETS • BELGIUM OPENS EUROPE’S LARGEST SATELLITE PLANT', { fp: 4, color: PAPER, bold: true, align: 'center', width: RIGHT - MARGIN });
  drawText(MARGIN, 986, 'COMPILED FROM THE DAY’S WIRE REPORTS — FRIDAY 27 NOVEMBER 2026', { fp: 4, color: GRAY, align: 'center', width: RIGHT - MARGIN });
}

// ---------------------------------------------------------------------------
// Render, downsample, encode, write
// ---------------------------------------------------------------------------

drawFrontPage();

const out = new Uint8Array(W * H * 3);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) {
      for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * DW + (x * SS + dx)) * 3;
        r += fb[i]!; g += fb[i + 1]!; b += fb[i + 2]!;
      }
    }
    const o = (y * W + x) * 3, n = SS * SS;
    out[o] = Math.round(r / n); out[o + 1] = Math.round(g / n); out[o + 2] = Math.round(b / n);
  }
}

const png = encodePNG(W, H, out);
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'entry.png'), png);

// Self-check against the gate's limits, so a local run shows any problem.
const sha = createHash('sha256').update(png).digest('hex');
if (png.length > 1048576) console.error(`picture cap: entry.png is ${png.length} bytes (max 1,048,576)`);
else console.error(`entry.png: ${png.length} bytes, ${W}x${H}, sha256 ${sha}`);
