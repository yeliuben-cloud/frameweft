"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const F = require("./core.js");
const file = (layer, frame, size = 1) => ({ path: layer + "." + frame + ".exr", size });
const cli = (args, input) => spawnSync(process.execPath, ["cli.cjs", ...args],
  { input, cwd: __dirname, encoding: "utf8" });

test("coverage distinguishes all-empty groups, mixed duplicates and unknown size", () => {
  const files = [file("A", 1), file("A", 2, 0), file("A", 2, 0), file("A", 3, 0), file("A", 3),
    "A.4.exr", file("A", 5), file("A", 6), file("A", 7), file("A", 8)];
  for (const n of [1, 2, 3, 4, 6, 7, 8, 9]) files.push(file("B", n));
  const r = F.analyze(files), p = F.coverage(r);
  assert.deepEqual(p.totals, { ready: 4, review: 2, blocked: 3 });
  assert.equal(F.formatSpan(p.longest), "6-8");
  assert.deepEqual(p.rows.map(a => [a.first, a.last, a.state]), [[1, 1, "ready"], [2, 2, "blocked"],
    [3, 3, "review"], [4, 4, "review"], [5, 5, "blocked"], [6, 8, "ready"], [9, 9, "blocked"]]);
  assert.deepEqual([2, 3, 4, 5].map(n => F.coverageAt(r, p, n)[0].reason), ["empty", "duplicate", "unknown", "missing"]);
  assert.deepEqual(F.coverageAt(r, p, 8), []);
  assert.throws(() => F.coverageAt(r, p, 10), /off-grid/);
  assert.doesNotMatch(F.coverageCsv(p), /exr/);
});

test("same counts can describe different layers, exact lookup follows the requested frame", () => {
  const r = F.analyze([file("beauty", 1), file("mask", 2)]);
  const p = F.coverage(r);
  assert.equal(p.rows.length, 1);
  assert.match(F.coverageAt(r, p, 1)[0].label, /mask/);
  assert.match(F.coverageAt(r, p, 2)[0].label, /beauty/);
});

test("compact signed grid, automatic phase, clipped trailing bound and first longest tie", () => {
  const files = [-5, -3, 1, 3].flatMap(f => [file("a", f), file("b", f)]);
  files.push(file("a", 4));
  const r = F.analyze(files, { step: 2 }), p = F.coverage(r);
  assert.deepEqual(p.grid, { first: -5, last: 3, count: 5, step: 2 });
  assert.equal(p.longest.first, -5);
  assert.throws(() => F.coverageAt(r, p, 0), /off-grid/);
  assert.equal(F.coverage(F.analyze(files, { start: 9 })).totals.blocked, 1);
  assert.equal(F.coverage(F.analyze(files, { end: -9 })).totals.blocked, 1);
  assert.equal(F.coverage(F.analyze(["ignore.txt"])).grid, null);
  const wide = F.coverage(F.analyze([file("a", -F.MAX_FRAME), file("a", F.MAX_FRAME)]));
  assert.equal(wide.rows.length, 3);
  assert.equal(wide.totals.blocked, F.MAX_FRAME * 2 - 1);
});

test("150 seeded grids agree with a per-layer brute force scan", () => {
  let seed = 2133;
  const rand = n => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  for (let i = 0; i < 150; i++) {
    const files = [];
    const layers = 1 + rand(5), step = 1 + rand(4);
    for (let l = 0; l < layers; l++) {
      files.push(file("p" + l, -4));
      for (let j = -3; j <= 12; j++) {
        const n = rand(4);
        for (let k = 0; k < n; k++) files.push(file("p" + l, j, [0, 5, null, 5, 5][rand(5)]));
      }
    }
    const r = F.analyze(files, { start: -4, end: 12, step }), p = F.coverage(r);
    const fromPlan = p.rows.flatMap(row => Array.from({ length: row.count }, (_, k) => row.first + k * row.step));
    assert.equal(p.layers, layers);
    assert.equal(fromPlan.length, Math.floor(16 / step) + 1);
    for (let f = -4, idx = 0; f <= 12; f += step, idx++) {
      assert.equal(fromPlan[idx], f);
      const row = p.rows.find(v => v.first <= f && v.last >= f);
      const expected = { missing: 0, empty: 0, duplicate: 0, unknown: 0 };
      for (const q of r.sequences) {
        const group = q.files.filter(x => x.frame === f);
        if (!group.length) expected.missing++;
        else if (group.every(x => x.empty === true)) expected.empty++;
        else if (group.length > 1) expected.duplicate++;
        else if (group[0].empty === null) expected.unknown++;
      }
      for (const k of Object.keys(expected)) assert.equal(row[k], expected[k]);
      assert.equal(F.coverageAt(r, p, f).length, Object.values(expected).reduce((a, b) => a + b, 0));
    }
  }
});

test("coverage CSV has a stricter gate for unknown sizes, JSON includes the same ranges", () => {
  const input = "shot.1.png\nshot.2.png\n";
  const out = cli(["--strict", "--format", "coverage", "-"], input);
  assert.equal(out.status, 1);
  const json = cli(["--format", "json", "-"], input);
  assert.equal(json.status, 0);
  assert.equal(F.coverageCsv(JSON.parse(json.stdout).coverage), out.stdout);
  assert.match(out.stdout, /review,1,2,1,2,1,0,0,0,1/);
  assert.equal(cli(["--format", "coverage", "--compare", "x", "-"], input).status, 2);
  assert.equal(cli(["--format", "coverage", "-"], "note.txt").status, 2);
});
