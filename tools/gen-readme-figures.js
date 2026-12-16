#!/usr/bin/env node
'use strict';
// Writes the four timeline figures in README.md (docs/thanksgiving*.svg) from
// test/fixtures/programs/thanksgiving_one_oven.json and its recorded run.
// Rerun after any change to the drawing:  node tools/gen-readme-figures.js

const fs = require('fs');
const path = require('path');
const T = require('../src/index.js');

const ROOT = path.join(__dirname, '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const program = read('test/fixtures/programs/thanksgiving_one_oven.json');
const run = read('test/fixtures/runs/thanksgiving_one_oven.run.json');

const FIGURES = {
  'thanksgiving.svg': { legend: true },
  'thanksgiving-run.svg': { legend: true, run },
  'thanksgiving-web.svg': { style: 'web', legend: true },
  'thanksgiving-publication.svg': {
    style: 'publication',
    colorBy: 'task',
    palette: 'okabe-ito',
    legend: { position: 'right', title: 'Resources' },
  },
};

for (const [name, opts] of Object.entries(FIGURES)) {
  fs.writeFileSync(path.join(ROOT, 'docs', name), T.renderTimelineSvg(program, opts) + '\n');
  console.log(`wrote docs/${name}`);
}
