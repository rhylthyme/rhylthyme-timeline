'use strict';
// Dependency edges are always curved: _depEdgeCurve (the static renderer's
// geometry), the web player's crossTrackDepPath in player/template.html
// (exported from rhylthyme-server's web_visualizer.py, the same rule), and
// every arrow the renderer draws for the corpus.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const R = require('../src/index.js');

const curve = R._depEdgeCurve;
const TEMPLATE = fs.readFileSync(path.join(__dirname, '..', 'player', 'template.html'), 'utf8');

function extract(src, name) {
  const start = src.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' is in the template');
  let i = src.indexOf('{', start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) break;
  }
  return src.slice(start, i + 1);
}

function at(c, t) {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, e = 3 * u * t * t, f = t * t * t;
  return [a * c[0] + b * c[2] + e * c[4] + f * c[6], a * c[1] + b * c[3] + e * c[5] + f * c[7]];
}

/** Largest perpendicular distance of the cubic from its chord. */
function deviation(c) {
  const L = Math.hypot(c[6] - c[0], c[7] - c[1]) || 1;
  let m = 0;
  for (let i = 0; i <= 400; i++) {
    const [x, y] = at(c, i / 400);
    m = Math.max(m, Math.abs((c[6] - c[0]) * (c[1] - y) - (c[0] - x) * (c[7] - c[1])) / L);
  }
  return m;
}

/**
 * Angle in degrees between the end tangent (what orient="auto" turns the
 * arrowhead to) and the way the curve actually runs over its last `len`
 * pixels, the stretch the arrowhead covers. A curve that hooks back in its
 * last pixels has a large one, and Chrome then draws the arrowhead turned
 * sideways or backwards.
 */
function arrowTurn(c, len) {
  let t = 1, p;
  do { t -= 0.0005; p = at(c, t); } while (t > 0 && Math.hypot(c[6] - p[0], c[7] - p[1]) < len);
  const a = Math.atan2(c[7] - p[1], c[6] - p[0]), b = Math.atan2(c[7] - c[5], c[6] - c[4]);
  let d = Math.abs(a - b) * 180 / Math.PI;
  return d > 180 ? 360 - d : d;
}

function monotone(c, axis) {
  let up = false, down = false, prev = at(c, 0)[axis];
  for (let i = 1; i <= 400; i++) {
    const v = at(c, i / 400)[axis];
    if (v > prev + 1e-9) up = true;
    if (v < prev - 1e-9) down = true;
    prev = v;
  }
  return !(up && down);
}

const DXS = [-2000, -500, -150, -60, -10, 0, 10, 39, 40, 200, 2000];

test('_depEdgeCurve: every hop curves visibly, without loops or overshoot', () => {
  // [row height, half bar + 1, inset, toCentre, row pitch]: the renderer's
  // default rows, compact rows, a barrier's fan-in line, and the player's
  // geometry (rows h apart plus 10px track spacing, bars h - 10 tall).
  for (const [h, half, inset, toCentre, p] of [[46, 17, 3, false, 46], [20, 4, 3, false, 20], [46, 17, 18, true, 46], [40, 15, 0, false, 50]]) {
    for (const dy of [p, 3 * p, 8 * p, -p, -4 * p]) {
      for (const dx of DXS) {
        const x1 = 500, y1 = 300, x2 = x1 + dx, y2 = y1 + dy;
        const c = curve(x1, y1, x2, y2, h, half, inset, toCentre);
        const where = `h=${h} inset=${inset} dx=${dx} dy=${dy}`;
        // Visibly curved: at least 3px off the chord (2.5 for a short
        // forward or downward hop between the renderer's 46px rows, whose
        // bars leave a 12px gap; a backward hop bows further, see below).
        const minDev = p === h && dx >= 0 ? 2.5 : 3;
        assert.ok(deviation(c) >= minDev, `${where}: ${deviation(c).toFixed(2)}px off the chord`);
        assert.ok(monotone(c, 1), `${where}: y doubles back`);
        // a run long enough for its 0.6 reach never doubles back in x; a
        // shorter one keeps the minimum reach and swings out as an S
        if (dx >= 0 && Math.abs(c[2] - c[0] - 0.6 * (c[6] - c[0])) < 1e-9) assert.ok(monotone(c, 0), `${where}: x doubles back`);
        const dir = Math.sign(dy);
        // ends: forward at the bar end / (target start - inset) on the centre
        // lines; backward the facing edges (or the barrier's point)
        assert.equal(c[0], x1);
        if (dx >= 0) {
          assert.deepEqual([c[1], c[6], c[7]], [y1, x2 - inset, y2]);
        } else {
          assert.equal(c[1], y1 + dir * half);
          assert.deepEqual([c[6], c[7]], toCentre ? [x2 - inset, y2] : [x2, y2 - dir * half]);
        }
        // the arrowhead follows the end tangent: a forward hop leaves level
        // to the right and arrives level from the left (an S), a backward
        // one heads straight down (up) into the target row, and the curve
        // runs that way under the arrowhead (8px) instead of hooking back
        const tx = c[6] - c[4], ty = c[7] - c[5];
        if (dx >= 0) {
          assert.ok(tx > 0 && ty === 0, `${where}: end tangent points right`);
          assert.ok(c[2] > c[0] && c[3] === c[1], `${where}: leaves level, to the right`);
        } else assert.ok(tx === 0 && ty * dir > 0, `${where}: end tangent heads into the target row`);
        assert.ok(arrowTurn(c, 8) < 85, `${where}: arrowhead turned ${arrowTurn(c, 8).toFixed(0)} degrees off the curve`);
        // an S swings past its ends by about 0.3 of its reach; a backward
        // edge stays within half a row of its ends
        const slack = dx >= 0 ? 0.3 * (c[2] - c[0]) : 0;
        for (let i = 0; i <= 100; i++) {
          const [x, y] = at(c, i / 100);
          assert.ok(y >= Math.min(c[1], c[7]) - 1e-6 && y <= Math.max(c[1], c[7]) + 1e-6, `${where}: y overshoots`);
          assert.ok(x >= Math.min(x1, c[6]) - (dx >= 0 ? slack : 0.5 * h) && x <= Math.max(x1, c[6]) + slack + 1e-6, `${where}: x overshoots`);
        }
      }
    }
  }
});

/** Signed distances of the curve from its chord: an arc keeps one sign. */
function signedOffsets(c) {
  const L = Math.hypot(c[6] - c[0], c[7] - c[1]) || 1;
  const out = [];
  for (let i = 1; i < 400; i++) {
    const [x, y] = at(c, i / 400);
    out.push(((c[6] - c[0]) * (c[1] - y) - (c[0] - x) * (c[7] - c[1])) / L);
  }
  return out;
}

test('_depEdgeCurve: a backward (negative offset) hop is an arc however long it is', () => {
  // The step starts before its reference ends, so the arrow runs back
  // through the gap between the two facing bar edges, the only free
  // corridor between adjacent rows. The old curve was a thin smoothstep
  // along the chord (2.6px off it in the renderer's 12px gap, 4.4px in
  // the player's 20px, at any length): a long dashed diagonal with a hook
  // at the arrowhead. Now a one-sided arc, under the source bar and down
  // into the target, about 0.45 of the gap off the chord at any length
  // (over a third of the gap, or of |dx| if less, across several rows). A
  // bow relative to the chord's length would have to cross the bars.
  for (const [h, half, inset, toCentre, p, old] of [[46, 17, 3, false, 46, 2.6], [40, 15, 0, false, 50, 4.4], [20, 4, 3, false, 20, 0], [46, 17, 18, true, 46, 0]]) {
    for (const rows of [1, -1, 3]) {
      for (const D of [80, 150, 450, 900, 2000, 5000]) {
        const c = curve(1000, 0, 1000 - D, rows * p, h, half, inset, toCentre);
        const where = `h=${h} p=${p} toCentre=${toCentre} rows=${rows} dx=-${D}`;
        const gap = Math.abs(c[7] - c[1]);
        const off = signedOffsets(c), sign = Math.sign(off[200]);
        assert.ok(off.every((v) => v * sign >= -1e-6), `${where}: bows to one side of the chord`);
        const dev = deviation(c);
        const min = Math.abs(rows) === 1 ? 0.42 * gap : 0.35 * Math.min(gap, D);
        assert.ok(dev >= Math.max(3, min), `${where}: ${dev.toFixed(2)}px off the chord, gap ${gap}`);
        if (Math.abs(rows) === 1 && old) assert.ok(dev >= 1.9 * old, `${where}: ${dev.toFixed(2)}px, was ${old}px`);
        for (let i = 0; i <= 200; i++) {
          const y = at(c, i / 200)[1];
          assert.ok(y >= Math.min(c[1], c[7]) - 1e-6 && y <= Math.max(c[1], c[7]) + 1e-6, `${where}: y leaves the gap`);
        }
        assert.ok(c[4] === c[6] && (c[7] - c[5]) * Math.sign(rows) > 0.5 * gap, `${where}: arrives straight into the target`);
      }
    }
  }
  // just behind dx = 0 it is the curl into the target's top edge
  const c1 = curve(300, 100, 299.999, 146, 46, 17, 3, false);
  assert.equal(c1[1], 117);
  assert.equal(c1[7], 129);
  assert.equal(c1[4], c1[6]);
});

test('_depEdgeCurve: a short or vertical forward hop is an S, level at both ends', () => {
  // The source ends where (or just before) the dependent step starts, one
  // or more rows down or up: the edge still leaves the source's end to the
  // right and enters the target's start from the left on the centre lines,
  // swinging out between them, instead of dropping through the gap.
  for (const [dx, dy] of [[0, 46], [4, 46], [20, 46], [0, -46], [0, 138], [39, 92]]) {
    const c = curve(590, 83, 590 + dx, 83 + dy, 46, 17, 3, false);
    const where = `dx=${dx} dy=${dy}`;
    assert.deepEqual([c[0], c[1], c[6], c[7]], [590, 83, 590 + dx - 3, 83 + dy], `${where}: centre line to centre line`);
    assert.ok(c[3] === c[1] && c[5] === c[7], `${where}: both tangents level`);
    const reach = c[2] - c[0];
    assert.ok(reach >= 20 && Math.abs(reach - (c[6] - c[4])) < 1e-9, `${where}: reach ${reach} at both ends`);
    // an S: x runs right, back left, then right again into the target
    assert.ok(!monotone(c, 0) || dx >= 20, `${where}: no S`);
    assert.ok(monotone(c, 1), `${where}: y doubles back`);
  }
  // continuous across dx = 0 and into the long-hop reach of 0.6 dx
  const a = curve(300, 100, 300, 146, 46, 17, 3, false), b = curve(300, 100, 300.001, 146, 46, 17, 3, false);
  a.forEach((v, n) => assert.ok(Math.abs(v - b[n]) < 0.01, `control ${n}: ${v} vs ${b[n]}`));
  const long = curve(0, 0, 400, 46, 46, 17, 3, false);
  assert.ok(Math.abs(long[2] - 0.6 * 397) < 1e-9);
});

test('the legend\'s dependency key is the S, with its arrowhead at the far end', () => {
  const program = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'programs', 'breakfast_schedule.json'), 'utf8'));
  for (const style of ['web', 'publication', 'classic']) {
    const svg = R.renderTimelineSvg(program, { style, legend: style === 'classic' ? true : { items: ['dependency'] } });
    const key = style === 'classic'
      ? svg.slice(svg.lastIndexOf('<g transform="translate(', svg.indexOf('>dependency</text>')), svg.indexOf('>dependency</text>'))
      : (svg.match(/<g class="rt-legend-item" data-key="dependency">[\s\S]*?<\/text><\/g>/) || [''])[0];
    assert.ok(key.includes('d="M0,-4 C5.5,-4 3.5,3 9.5,3"'), `${style}: the key is the S`);
    assert.ok(key.includes('d="M8.5,0.5 L13,3 L8.5,5.5 z"'), `${style}: arrowhead at the bottom right, pointing right`);
    assert.ok(!key.includes('marker-end'), `${style}: no chart-sized marker on the key`);
  }
});

test('_depEdgeCurve: a long hop has no straight middle; a same-row hop arches', () => {
  const c = curve(0, 0, 2000, 46, 46, 17, 3, false);
  // reach 0.6 of the run, uncapped (it used to stop at 120px)
  assert.ok(Math.abs(c[2] - 0.6 * 1997) < 1e-9 && Math.abs(c[4] - 0.4 * 1997) < 1e-9);
  // a point a quarter of the way along is well off the chord
  const [x, y] = at(c, 0.25);
  assert.ok(Math.abs(y - (46 * x) / 1997) > 5);
  // same row (an in-flight gate could be): an arch above the bars
  const a = curve(100, 50, 400, 50, 46, 17, 3, false);
  assert.ok(deviation(a) >= 12 && a[3] < 33 && a[5] < 33);
});

test('the player draws its cross-track arrows with the same geometry', () => {
  const crossTrackDepPath = new Function(extract(TEMPLATE, 'sCurveReach') + '\n' + extract(TEMPLATE, 'crossTrackDepPath') + '\nreturn crossTrackDepPath;')();
  for (const h of [24, 40, 80]) {
    for (const dy of [h + 10, 5 * h, -(h + 10)]) {
      for (const dx of DXS.concat([0.5, 79.9])) {
        // unbounded, and with the axis ending 20px past the later end
        for (const bounds of [[], [0, Math.max(100, 100 + dx) + 20]]) {
          const d = crossTrackDepPath(100, 200, 100 + dx, 200 + dy, h, ...bounds);
          const got = d.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g).map(Number);
          const want = curve(100, 200, 100 + dx, 200 + dy, h, Math.max(4, h / 2 - 5), 0, false, ...bounds);
          got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-9, `h=${h} dx=${dx} dy=${dy} bounds=${bounds}: ${d} vs ${want}`));
        }
      }
    }
  }
});

/** Leftmost and rightmost x of the cubic. */
function xExtent(c) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i <= 2000; i++) { const x = at(c, i / 2000)[0]; lo = Math.min(lo, x); hi = Math.max(hi, x); }
  return [lo, hi];
}

test('_depEdgeCurve: an S near the plot edge stays inside it', () => {
  // The source ends just before the end of the axis and its dependent
  // starts a few pixels later, rows down: unbounded, the S swings up to
  // 0.29 of its 120px reach past the axis end, off the drawing. Only the
  // departure handle is cut there, so the arrival keeps its level run into
  // the arrowhead (cutting both made the stroke under the arrowhead come
  // in at up to 88 degrees to it).
  for (const [h, half, inset, toCentre] of [[46, 17, 3, false], [46, 17, 18, true], [40, 15, 0, false], [80, 35, 0, false]]) {
    for (const dy of [46, 138, -92, 230]) {
      for (const [x1, dx, x0, xEnd] of [[780, 15, 150, 802], [790, 0, 150, 802], [600, 40, 150, 640], [160, 30, 150, 800], [500, 300, 150, 802], [795, 2, 150, 802], [797, 3, 150, 800], [800, 0, 150, 800]]) {
        const free = curve(x1, 0, x1 + dx, dy, h, half, inset, toCentre);
        const c = curve(x1, 0, x1 + dx, dy, h, half, inset, toCentre, x0, xEnd);
        const where = `h=${h} inset=${inset} x1=${x1} dx=${dx} dy=${dy} plot=[${x0}, ${xEnd}]`;
        const [lo, hi] = xExtent(c);
        const r1 = c[2] - c[0], r2 = c[6] - c[4];
        // the 10px departure floor may leave the plot by a pixel or two,
        // the 30px arrival floor by up to ~5px at its left edge
        const slack = r2 <= 30 + 1e-9 ? 6 : r1 <= 10 + 1e-9 ? 2 : 0.05;
        assert.ok(hi <= xEnd + slack && lo >= x0 - slack, `${where}: x runs ${lo.toFixed(2)}..${hi.toFixed(2)}`);
        // same ends and level tangents; handles only ever cut, and only as
        // far as the plot needs
        assert.deepEqual([c[0], c[1], c[6], c[7]], [free[0], free[1], free[6], free[7]]);
        assert.ok(c[3] === c[1] && c[5] === c[7] && r1 > 0 && r2 > 0, `${where}: level tangents`);
        // the right edge cuts only the departure handle (the arrival keeps
        // its level run into the arrowhead), the left only the arrival;
        // each just as far as needed, or to its floor (10px, 30px)
        const [flo, fhi] = xExtent(free);
        const fr1 = free[2] - free[0], fr2 = free[6] - free[4];
        assert.ok(r1 <= fr1 + 1e-9 && r2 <= fr2 + 1e-9, `${where}: a handle grew`);
        if (fhi <= xEnd && flo >= x0) assert.deepEqual(c, free, `${where}: cut though it fitted`);
        if (flo >= x0) assert.equal(r2, fr2, `${where}: arrival handle cut`);
        if (fhi <= xEnd) assert.equal(r1, fr1, `${where}: departure handle cut`);
        if (fhi > xEnd) assert.ok(hi > xEnd - 1 || r1 === 10, `${where}: departure ${r1} cut more than needed`);
        if (flo < x0) assert.ok(lo < x0 + 1 || r2 === 30, `${where}: arrival ${r2} cut more than needed`);
        // the stroke under the arrowhead runs along it, and the S is visible
        for (const len of [8, 12]) assert.ok(arrowTurn(c, len) < 30, `${where}: arrowhead turned ${arrowTurn(c, len).toFixed(0)} degrees off the curve`);
        assert.ok(deviation(c) >= 2.5, `${where}: ${deviation(c).toFixed(2)}px off the chord`);
        assert.ok(monotone(c, 1), `${where}: y doubles back`);
      }
    }
  }
  // the 10px floor: a source ending on the axis end, its dependent starting there
  const f = curve(800, 0, 800, 46, 46, 17, 0, false, 150, 800);
  assert.equal(f[2] - f[0], 10);
  assert.deepEqual(R._sReach(800, 800, 46, 150, 800), [10, 46]);
  assert.ok(xExtent(f)[1] <= 802, `floor overshoot ${xExtent(f)[1]}`);
  // nothing cut without bounds
  assert.deepEqual(R._sReach(800, 800, 46), [46, 46]);
  // a plot too narrow for the full arrival (both edges within a handle's
  // swing): both handles give way and the curve still stays inside
  for (const [x1, xe, lo, hi] of [[400, 410, 398, 412], [400, 400, 390, 410], [400, 400, 395, 405]]) {
    const [r1, r2] = R._sReach(x1, xe, 46, lo, hi);
    assert.ok(r1 >= 10 && r1 < 46 && r2 >= 30 && r2 < 46, `narrow [${lo}, ${hi}]: handles ${r1}, ${r2}`);
    const [cl, ch] = xExtent(curve(x1, 0, xe, 46, 46, 17, 0, false, lo, hi));
    assert.ok(cl >= lo - 6 && ch <= hi + 2, `narrow [${lo}, ${hi}]: x runs ${cl.toFixed(2)}..${ch.toFixed(2)}`);
  }
  // a target near the start of the plot: the arrival is cut to keep the
  // curve inside; within a few pixels of the start it stops at 30px and
  // dips a little left of the plot rather than turn the arrowhead off it
  const near = curve(150, 0, 160, 46, 46, 17, 0, false, 150, 800);
  assert.ok(xExtent(near)[0] >= 150 - 0.05 && near[6] - near[4] < 46 && arrowTurn(near, 8) < 20, `near the start: ${near}`);
  const start = curve(150, 0, 152, 46, 46, 17, 0, false, 150, 800);
  assert.equal(start[6] - start[4], 30);
  assert.ok(xExtent(start)[0] >= 150 - 6 && arrowTurn(start, 8) < 45, `at the start: ${xExtent(start)[0]}, ${arrowTurn(start, 8)}`);
  // a backward edge: its departure's control point stops at the plot's left
  // edge; elsewhere it is unchanged
  for (const [x1, x2] of [[170, 160], [300, 155], [200, 150]]) {
    const c = curve(x1, 0, x2, 46, 46, 17, 3, false, 150, 800);
    assert.ok(xExtent(c)[0] >= 150 - 1e-9, `backward ${x1}->${x2}: x runs from ${xExtent(c)[0].toFixed(2)}`);
    assert.ok(monotone(c, 1) && c[4] === c[6], `backward ${x1}->${x2}: still arrives straight into the target`);
  }
  assert.deepEqual(curve(500, 0, 400, 46, 46, 17, 3, false, 150, 520), curve(500, 0, 400, 46, 46, 17, 3, false));
  // a same-row arch stays between its ends: unchanged
  assert.deepEqual(curve(500, 0, 700, 0, 46, 17, 3, false, 150, 710), curve(500, 0, 700, 0, 46, 17, 3, false));
});

test('every dependency arrow the renderer draws stays within the plot', () => {
  // The plot is the axis baseline, the horizontal line from labelWidth
  // (150) to the plot's right edge, which a right-hand legend pulls in.
  const dir = path.join(__dirname, 'fixtures', 'programs');
  let edges = 0, legendRight = 0;
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    const program = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const opts of [{}, { style: 'web' }, { style: 'publication', legend: { position: 'right' } }, { style: 'web', legend: { position: 'right' } }]) {
      const svg = R.renderTimelineSvg(program, Object.assign({ labelWidth: 150 }, opts));
      const ends = [...svg.matchAll(/<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/g)]
        .filter((m) => m[2] === m[4] && +m[1] === 150).map((m) => +m[3]);
      assert.ok(ends.length, `${f}: an axis baseline`);
      const x1 = Math.max(...ends);
      if (/data-position="right"/.test(svg)) { assert.ok(x1 < +svg.match(/width="([\d.]+)"/)[1] - 40, `${f}: the legend narrows the plot`); legendRight++; }
      for (const m of svg.matchAll(/<path class="(rt-edge[^"]*|rt-inflight-edge)" d="([^"]+)"/g)) {
        const c = m[2].match(/-?\d+(?:\.\d+)?/g).map(Number);
        const [lo, hi] = xExtent(c);
        const where = `${f} ${JSON.stringify(opts)}: ${m[2]} runs ${lo.toFixed(1)}..${hi.toFixed(1)}`;
        assert.ok(hi <= x1 + 1, `${where}, plot ends at ${x1}`);
        assert.ok(lo >= 150 - 6, `${where}, plot starts at 150`);
        edges++;
      }
    }
  }
  assert.ok(edges > 400 && legendRight > 50, `the corpus has arrows (${edges}, ${legendRight} drawings with a legend on the right)`);
});

test('the player draws DAG edges as curves, not straight lines', () => {
  assert.ok(TEMPLATE.includes('function dagEdgeGeometry('));
  assert.ok(!/\.selectAll\("line"\)\s*\.data\(edges\)/.test(TEMPLATE), 'DAG links are <line>s again');
});

test('every dependency arrow the renderer draws for the corpus is curved', () => {
  const dir = path.join(__dirname, 'fixtures', 'programs');
  let edges = 0;
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    const svg = R.renderTimelineSvg(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
    for (const m of svg.matchAll(/<path class="(rt-edge[^"]*|rt-inflight-edge)" d="([^"]+)"/g)) {
      const c = m[2].match(/-?\d+(?:\.\d+)?/g).map(Number);
      assert.equal(c.length, 8, `${f}: one cubic: ${m[2]}`);
      assert.ok(deviation(c) >= 3, `${f} ${m[1]} ${m[2]}: ${deviation(c).toFixed(2)}px off the chord`);
      if (m[1] !== 'rt-edge rt-fanin') assert.ok(arrowTurn(c, 8) < 85, `${f} ${m[2]}: arrowhead turned off the curve`);
      assert.ok(monotone(c, 1) || monotone(c, 0), `${f} ${m[2]}: loops`);
      edges++;
    }
  }
  assert.ok(edges > 100, `the corpus has arrows (${edges})`);
});
