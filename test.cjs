"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { createHash } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const F = require("./core.js");
const list = frames => frames.map(n => "s." + n + ".exr");
const one = (frames, rules) => F.analyze(list(frames), rules).sequences[0];
const expand = spans => spans.flatMap(s => Array.from({ length: s.count }, (_, i) => s.first + i * s.step));
const codes = seq => seq.issues.map(i => i.code);
const cli = (args, input = "") => spawnSync(process.execPath, [path.join(__dirname, "cli.cjs"), ...args],
  { input, encoding: "utf8", timeout: 12000 });

test("parse the final digit run and keep version, suffix and Windows folder", () => {
  const p = F.parseFrameName("C:\\d10\\forest_v03.1001_hold.EXR");
  assert.deepEqual([p.frame, p.head, p.tail, p.padding, p.directory, p.ext],
    [1001, "forest_v03.", "_hold", 4, "C:/d10", "exr"]);
  assert.equal(F.parseFrameName("stills/hero.png").reason, "frame");
  assert.equal(F.parseFrameName("shot08/beauty.exr").reason, "frame");
  assert.equal(F.parseFrameName("movie.012.mov").reason, "extension");
});

test("separator hyphens and signed frames are distinct", () => {
  const read = n => F.parseFrameName(n + ".exr").frame;
  assert.deepEqual(["shot-001", "shot.-001", "shot--01", "-001", "s_001"].map(read), [1, -1, -1, -1, 1]);
  assert.equal(F.analyze(["shot.-001.exr", "shot.000.exr", "shot.001.exr"]).clean, true);
  assert.equal(F.formatRange([-2, -1, 0, 2]), "-2-0, 2");
  assert.equal(F.formatRange([1005, 1001, 1003, 1003], 2), "1001-1005x2");
});

test("group by literal directory, separator, suffix, stem case and format", () => {
  const r = F.analyze(["a/shot.1.exr", "a/shot.2.EXR", "a/Shot.2.exr", "a/shot.2.png", "b/shot.2.exr",
    "a/shot_2.exr", "a/shot.2_hold.exr", "a/shot.2_hold.png", "a/shot.3_hold.PNG"]);
  assert.equal(r.totals.sequences, 7);
  assert.equal(r.sequences.find(x => x.tail === "_hold" && x.ext === "png").count, 2);
  assert.equal(F.analyze(["a|b/q.1.exr", "a/b|q.1.exr", "a/b|q.2.exr"]).sequences.length, 2);
  assert.equal(F.analyze(["/shot.001.exr", "shot.002.exr"]).sequences.length, 2);
});

test("detect interior gaps without assuming frame one", () => {
  const q = one([1001, 1002, 1004, 1007]);
  assert.deepEqual(expand(q.gaps), [1003, 1005, 1006]);
  assert.equal(q.missing, 3);
  assert.equal(F.formatSpan(q.expected), "1001-1007");
  assert.equal(q.present + q.missing, q.expected.count);
});

test("explicit bounds expose missing first and last frames", () => {
  const q = one([1002, 1003, 1005], { start: 1001, end: 1007 });
  assert.deepEqual(expand(q.gaps), [1001, 1004, 1006, 1007]);
  assert.deepEqual(expand(one([3], { start: 1 }).gaps), [1, 2]);
  assert.deepEqual(expand(one([3], { end: 5 }).gaps), [4, 5]);
  assert.deepEqual(expand(one([3], { start: 7 }).gaps), [7]);
  assert.deepEqual(expand(one([7], { end: 3 }).gaps), [3]);
});

test("step is anchored to the first expected frame, with off-grid and outside evidence", () => {
  const q = one([-5, -3, 1, 2, 3, 4, 6], { start: -3, end: 4, step: 2 });
  assert.deepEqual(expand(q.gaps), [-1]);
  assert.deepEqual(q.offStep, [2, 4]);
  assert.deepEqual(q.outside, [-5, 6]);
  assert.equal(q.expected.last, 3);
  assert.equal(q.present, 3);
  assert.equal(one([1001, 1003, 1005], { step: 2 }).status, "ok");
});

test("observed stride cannot suppress missing frames", () => {
  const q = one([1001, 1003, 1007]);
  assert.deepEqual(expand(q.gaps), [1002, 1004, 1005, 1006]);
  assert.equal(q.observedStep, 2);
  assert.equal(F.inferStep([5, 5]), null);
  assert.equal(F.inferStep([3, 6, 12, 18]), 3);
});

test("duplicate counts measure additional paths, including repeated lines", () => {
  const r = F.analyze(["a.1.exr", "a.01.exr", "a.001.exr", "a.2.exr", "a.2.exr"]);
  const q = r.sequences[0];
  assert.equal(q.duplicates.length, 2);
  assert.equal(q.extra, 3);
  assert.equal(r.totals.duplicates, 3);
  assert.equal(q.present, 2);
  assert.equal(q.missing, 0);
  assert.ok(codes(q).includes("PADDING"));
});

test("natural digit growth is not a padding issue", () => {
  for (const names of [["s.9.png", "s.10.png"], ["s.099.png", "s.100.png"], ["s.999.png", "s.1000.png"]])
    assert.ok(!codes(F.analyze(names).sequences[0]).includes("PADDING"));
  assert.ok(codes(F.analyze(["s.002.png", "s.03.png"]).sequences[0]).includes("PADDING"));
});

test("detect pasted order changes but allow arbitrary directory enumeration", () => {
  assert.equal(one([3, 1, 2]).order, 1);
  assert.equal(one([3, 1, 2], { checkOrder: false }).status, "ok");
});

test("zero bytes are counted separately from missing numbers", () => {
  const a = F.analyze([{ name: "a.1.png", size: 0 }, { name: "a.3.png", size: 2 }]);
  assert.equal(a.totals.empty, 1);
  assert.equal(a.totals.missing, 1);
  assert.equal(a.totals.present, 2);
  assert.deepEqual(a.sequences[0].zero, ["a.1.png"]);
  assert.equal(F.analyze(["a.1.png"]).totals.empty, 0);
});

test("file lists distinguish unknown sizes from verified non-empty frames", () => {
  const r = F.analyze(["a.1.png", { path: "a.2.png", size: 10 }, { path: "a.3.png", size: 0 },
    { name: "note.txt", size: 0 }]);
  assert.deepEqual(r.sequences[0].files.map(f => f.empty), [null, false, true]);
  assert.equal(r.totals.sizesChecked, 2);
  assert.equal(r.totals.empty, 1);
  assert.equal(F.analyze(["a.1.png"]).totals.sizesChecked, 0);
  assert.match(cli(["-"], "a.1.png\n").stdout, /sizes unavailable/);
});

test("the copied list keeps one label column even for tabs and formula-like names", () => {
  const r = F.analyze(["=shot\tA.1.png", "=shot\tA.3.png"]);
  assert.equal(F.missingList(r), "'=shot\\tA.{frame}.png\t2");
  assert.equal(r.sequences[0].files[0].path, "=shot\tA.1.png");
});

test("pure stills, ignored names, NULs and malformed paths are visible", () => {
  const r = F.analyze(["hero.exr", "a.txt", "s.9999999999999.png", "s.3\n4.png", "s.2\0.png"]);
  assert.equal(r.clean, false);
  assert.equal(r.totals.sequences, 0);
  assert.deepEqual(r.ignored.map(x => x.reason), ["frame", "extension", "number", "path", "path"]);
  assert.equal(F.analyze([]).clean, false);
  assert.equal(F.analyze(["a.001.png", "a.002.png"]).clean, true);
});

test("quoted Copy-as-path lists accept BOM, Unicode and mixed line endings", () => {
  assert.deepEqual(F.fromText('\uFEFF"C:\\镜头\\片 1.png"\r\n\r\n b.2.exr \rc.3.png\n'),
    ["C:\\镜头\\片 1.png", "b.2.exr", "c.3.png"]);
});

test("reject bad ranges, steps, paths and input sizes", () => {
  for (const step of [0, 1.5, -1, NaN, 100001, "1e2", " 2", false])
    assert.throws(() => F.analyze([], { step }), /bad-step/);
  assert.throws(() => one([1], { start: 4, end: 1 }), /bad-range/);
  assert.throws(() => one([1], { start: -2147483648 }), /bad-range/);
  assert.throws(() => F.analyze(new Array(F.MAX_FILES + 1)), /too-many-files/);
  assert.throws(() => F.fromText("x".repeat(F.MAX_TEXT + 1)), /text-limit/);
  assert.throws(() => F.analyze(["x".repeat(4097)]), /path-limit/);
});

test("a billion-frame gap uses one interval, a bounded timeline and a compact CSV", () => {
  const r = F.analyze(list([1, 1000000000]));
  const q = r.sequences[0];
  assert.equal(q.missing, 999999998);
  assert.equal(q.gaps.length, 1);
  assert.equal(F.timeline(q, 64).length, 64);
  assert.equal(F.timeline(q).reduce((n, b) => n + b.missing, 0), q.missing);
  assert.match(F.manifest(r), /,2,,missing-range,999999999,1,999999998/);
  assert.equal(F.missingList(r), "s.{frame}.exr\t2-999999999");
  assert.equal(one([-F.MAX_FRAME, F.MAX_FRAME]).missing, 4294967293);
});

test("CSV quotes commas and embedded quotes, protects formula-like text and preserves numeric frames", () => {
  const r = F.analyze(['a,"x".1.png', 'a,"x".3.png', "=name.-2.png", " @file.txt", "d.1.png", "d.1.png"]);
  const m = F.manifest(r);
  assert.match(m, /"a,""x""\.1\.png"/);
  assert.match(m, /'=name\.\{frame\}\.png,-2,'=name\.-2\.png,present/);
  assert.match(m, /' @file\.txt,ignored-extension/);
  assert.match(m, /,2,,missing,2,1,1/);
  assert.match(m, /,duplicate,/);
  assert.ok(m.endsWith("\r\n"));
  assert.doesNotMatch(m, /(^|[^\r])\n/);
});

test("compare two deliveries without misidentifying a renamed folder or changed bounds", () => {
  const rules = { start: 1, end: 10 };
  const a = F.analyze(list([1, 8, 9]), rules), b = F.analyze(list([1, 3, 4, 5, 9, 10]), rules);
  const d = F.compareScans(a, b);
  assert.deepEqual([d.compared, d.recovered, d.lost], [1, 4, 1]);
  assert.deepEqual(expand(d.changes[0].fixed), [3, 4, 5, 10]);
  assert.deepEqual(expand(d.changes[0].newGaps), [8]);
  assert.equal(F.compareScans(a, F.analyze(["other.1.exr"], rules)).unpaired, 2);
  assert.equal(F.compareScans(a, F.analyze(list([1, 10]), { ...rules, step: 2 })).compared, 0);
  assert.equal(F.compareScans(a, F.analyze(list([1, 11]))).compared, 0);
});

test("timeline buckets preserve counts, duplicates and empty file flags", () => {
  const q = F.analyze(["a.1.exr", "a.4.exr", { name: "a.4.exr", size: 0 }, "a.7.exr"]).sequences[0];
  const bins = F.timeline(q, 3);
  assert.deepEqual(bins.map(b => b.missing), [1, 1, 2]);
  assert.equal(bins[1].duplicates, 1);
  assert.equal(bins[1].empty, 1);
  assert.equal(F.timeline(q, 1000).length, 7);
});

test("1,000 seeded scans and before/after pairs agree with independent enumeration", () => {
  let seed = 98371;
  const rnd = n => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
  for (let round = 0; round < 1000; round++) {
    const start = rnd(15) - 10, end = start + rnd(70), step = rnd(6) + 1;
    const rules = { start, end, step };
    const grid = [];
    for (let i = start; i <= end; i += step) grid.push(i);
    function scan() {
      const nums = Array.from({ length: rnd(40) + 1 }, () => rnd(90) - 15);
      const result = F.analyze(list(nums), rules);
      const q = result.sequences[0];
      const expected = grid.filter(n => !nums.includes(n));
      assert.deepEqual(expand(q.gaps), expected);
      assert.equal(q.missing, expected.length);
      assert.equal(q.extra, nums.length - new Set(nums).size);
      assert.equal(q.present + q.missing, grid.length);
      const bins = F.timeline(q, rnd(40) + 1);
      assert.equal(bins.reduce((n, b) => n + b.missing, 0), expected.length);
      assert.deepEqual(expand(bins), grid);
      for (const b of bins) {
        assert.equal(b.missing, expected.filter(n => n >= b.first && n <= b.last).length);
      }
      return { result, expected };
    }
    const a = scan(), b = scan(), changes = F.compareScans(a.result, b.result);
    const fixed = a.expected.filter(n => !b.expected.includes(n));
    const lost = b.expected.filter(n => !a.expected.includes(n));
    assert.deepEqual(expand(changes.changes[0]?.fixed || []), fixed);
    assert.deepEqual(expand(changes.changes[0]?.newGaps || []), lost);
    assert.deepEqual([changes.recovered, changes.lost], [fixed.length, lost.length]);
  }
});

test("100,000 numbered files fit the supported limit", () => {
  const names = Array.from({ length: F.MAX_FILES }, (_, i) => "demo." + String(i).padStart(6, "0") + ".exr");
  const r = F.analyze(names);
  assert.equal(r.totals.recognized, F.MAX_FILES);
  assert.equal(r.clean, true);
  assert.equal(r.sequences[0].files.length, F.MAX_FILES);
});

test("CLI reads UTF-8 stdin, respects --strict, reports invalid arguments separately", () => {
  const input = "猫.1.exr\n猫.3.exr\n";
  const x = cli(["--format", "gaps", "--strict", "-"], input);
  assert.equal(x.stdout, "猫.{frame}.exr\t2\n");
  assert.equal(x.status, 1);
  const y = cli(["--step", "2", "--format", "json", "--strict"], input);
  assert.equal(y.status, 0);
  assert.equal(JSON.parse(y.stdout).clean, true);
  const z = cli(["--step", "0"], input);
  assert.equal(z.status, 2);
  assert.equal(z.stdout, "");
  assert.equal(cli(["--format", "bogus"], input).status, 2);
  assert.equal(cli(["-"], Buffer.from([255, 250])).status, 2);
});

test("folder scan recurses, keeps paths relative and does not change originals", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "frameweft-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "plate"));
  fs.writeFileSync(path.join(dir, "plate", "fg.0001.exr"), "placeholder");
  fs.writeFileSync(path.join(dir, "plate", "fg.0003.exr"), "");
  const r = cli(["--dir", dir, "--format", "csv"]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /plate\/fg\.0001\.exr,present/);
  assert.match(r.stdout, /,2,,missing,/);
  assert.match(r.stdout, /plate\/fg\.0003\.exr,empty/);
  assert.ok(!r.stdout.includes(dir));
  assert.deepEqual(fs.readdirSync(path.join(dir, "plate")).sort(), ["fg.0001.exr", "fg.0003.exr"]);
});

test("portable build is reproducible and both scripts are pinned", () => {
  const build = require("./build.cjs");
  const data = build();
  assert.equal(data, build());
  assert.equal(F.VERSION, require("./package.json").version);
  assert.doesNotMatch(data, /<script src=|<link rel="stylesheet"|unsafe-eval|<iframe|<img /);
  assert.match(data, /connect-src 'none'/);
  const scripts = [...data.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.equal(scripts.length, 2);
  for (const script of scripts) {
    const digest = createHash("sha256").update(script).digest("base64");
    assert.ok(data.includes("'sha256-" + digest + "'"));
    assert.doesNotThrow(() => new Function(script));
  }
});

const example = which => path.join(__dirname, "examples", which + ".txt");

test("comparison of two lists prints the exact recoveries and losses", () => {
  const args = ["--compare", example("before"), example("after")];
  const x = cli(args);
  assert.equal(x.status, 0, x.stderr);
  assert.match(x.stdout, /2 compared · 2 recovered · 1 newly missing · 0 unmatched/);
  assert.match(x.stdout, /RECOVERED\tcity\/glow\.\{frame\}\.exr\t1002-1003/);
  assert.match(x.stdout, /NEW-GAP\tcity\/glow\.\{frame\}\.exr\t1005/);
  const y = cli([...args, "--format", "json", "--strict"]);
  assert.equal(y.status, 1);
  const { comparison, totals } = JSON.parse(y.stdout);
  assert.equal(comparison.recovered, 2);
  assert.equal(totals.missing, 1);
  assert.equal(cli([...args, "--format", "changes"]).stdout, F.comparisonCsv(comparison));
});

test("a changed grid or an entire missing shot cannot masquerade as recovery", () => {
  const a = F.analyze(["shot.1.png", "shot.5.png", "old.1.png"]);
  const b = F.analyze(["shot.1.png", "shot.4.png", "new.1.png"]);
  const d = F.compareScans(a, b);
  assert.deepEqual([d.compared, d.unpaired, d.lost, d.recovered], [0, 3, 0, 0]);
  assert.deepEqual(d.unmatched.map(x => x.reason).sort(), ["grid-changed", "new-sequence", "removed-sequence"]);
  assert.match(F.comparisonCsv(d), /grid-changed,,,,,1-5,1-4/);
  assert.equal(cli(["--strict", "--compare", example("before"), "-"], "other.01.png").status, 1);
});

test("changes CSV is bounded, protects formulas and labels each signed range", () => {
  const f = n => "=cut,1/x." + n + ".exr";
  const opt = { start: -4, end: 2000000000, step: 2 };
  const d = F.compareScans(F.analyze([f(4)], opt), F.analyze([f(-4), f(-2), f(0)], opt));
  const csv = F.comparisonCsv(d);
  assert.ok(csv.length < 240);
  assert.match(csv, /"'=cut,1\/x\.\{frame\}\.exr",recovered,-4,0,2,3/);
  assert.match(csv, /new-gap,4,4,2,1/);
  assert.equal(F.comparisonCsv(F.compareScans(F.analyze(list([1])), F.analyze(list([1])))).trim().split("\n").length, 1);
});

test("both directory roots use relative paths and report recovered zero-byte files separately", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "frameweft-compare-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = path.join(dir, "a"), b = path.join(dir, "b");
  for (const root of [a, b]) {
    fs.mkdirSync(path.join(root, "nested"), { recursive: true });
    for (const n of [1, 3]) fs.writeFileSync(path.join(root, "nested", "clip." + n + ".exr"), "x");
  }
  const args = ["--compare", a, "--dir", b, "--strict", "--format", "json"];
  const filled = path.join(b, "nested", "clip.2.exr");
  fs.writeFileSync(filled, "");
  const x = cli(args);
  assert.equal(x.status, 1);
  const out = JSON.parse(x.stdout);
  assert.equal(out.comparison.recovered, 1);
  assert.equal(out.totals.empty, 1);
  assert.equal(out.comparison.changes[0].label, "nested/clip.{frame}.exr");
  assert.ok(!x.stdout.includes(dir));
  fs.writeFileSync(filled, "ok");
  assert.equal(cli(args).status, 0);
});

test("CLI rejects invalid comparisons without polluting stdout", () => {
  for (const args of [["--compare", "-", "-"], ["--format", "changes"],
    ["--compare", example("before"), "--format", "gaps"], ["--compare", "-", "--dir", "."],
    ["--compare", "a", "--compare", "b"], ["--compare", "-", example("after")]]) {
    const res = cli(args, "readme.txt\n");
    assert.equal(res.status, 2, res.stderr);
    assert.equal(res.stdout, "");
  }
  const z = cli(["--compare", "-", example("after"), "--format", "changes"], fs.readFileSync(example("before")));
  assert.equal(z.status, 0, z.stderr);
  assert.match(z.stdout, /recovered,1002,1003,1,2/);
});

const sampleFile = (frame, size, prefix = "s.") => ({ path: prefix + frame + ".exr", size });
test("render plan distinguishes gaps, empty frames and duplicate numbers on the expected grid", () => {
  const files = [sampleFile(-2, 0), sampleFile(0, 0), sampleFile(0, 0), sampleFile(1, 0),
    sampleFile(2, 1), sampleFile(2, 0), sampleFile(4), sampleFile(4, 0), sampleFile(8, 1), sampleFile(10, 0)];
  const report = F.analyze(files, { start: 0, end: 9, step: 2 });
  const plan = F.renderPlan(report);
  assert.deepEqual(plan.totals, { missing: 1, empty: 1, review: 2, unknown: 1, render: 2 });
  assert.deepEqual(plan.rows.map(x => [x.action, x.reason, x.first, x.last]), [
    ["render", "empty", 0, 0], ["review", "duplicate", 2, 4], ["render", "missing", 6, 6]
  ]);
  assert.equal(report.totals.empty, 7);
});
test("lists with unknown sizes do not become empty frames", () => {
  const p = F.renderPlan(F.analyze(list([1, 1, 2, 4])));
  assert.deepEqual(p.totals, { missing: 1, empty: 0, review: 1, unknown: 3, render: 1 });
  assert.equal(p.rows[0].action, "review");
  assert.equal(p.rows[1].first, 3);
});
test("a compact multi-billion-frame gap stays bounded and rejects excessive batches", () => {
  const p = F.renderPlan(F.analyze(list([-F.MAX_FRAME, F.MAX_FRAME])));
  assert.equal(p.rows.length, 1);
  assert.equal(p.totals.render, F.MAX_FRAME * 2 - 1);
  assert.throws(() => F.splitPlan(p, 1), /too-many-batches/);
  const big = F.splitPlan(p, F.MAX_FRAME);
  assert.equal(big.rows.length, 2);
  assert.equal(big.rows[1].last, F.MAX_FRAME - 1);
  assert.ok(F.planCsv(p).length < 200);
});
test("chunk size counts actual frames and never splits manual reviews", () => {
  const p = F.renderPlan(F.analyze(list([-8, 4, 4, 6, 6]), { step: 2 }));
  const snapshot = JSON.stringify(p);
  const split = F.splitPlan(p, "2");
  assert.deepEqual(split.rows.map(r => [r.first, r.last, r.count]), [[-6, -4, 2], [-2, 0, 2], [2, 2, 1], [4, 6, 2]]);
  assert.equal(F.splitPlan(p, 1).rows.at(-1).count, 2);
  assert.equal(JSON.stringify(p), snapshot);
  assert.equal(F.splitPlan(p, ""), p);
  for (const v of ["-1", 0, "2.5", "1e2", "hello", F.MAX_FRAME + 1]) assert.throws(() => F.splitPlan(p, v), /bad-chunk/);
});
test("different folder names preserve relative sequence keys including nested shots", () => {
  const a = F.relativeFiles([{ webkitRelativePath: "pass-1/shot/beauty.1.exr", size: 9 }, { path: "pass-1/shot/beauty.3.exr", size: 1 }]);
  const b = F.relativeFiles([1, 2, 3].map(n => sampleFile(n, 3, "pass-2\\shot\\beauty.")));
  assert.deepEqual(a[0], { path: "shot/beauty.1.exr", size: 9 });
  assert.equal(F.compareScans(F.analyze(a), F.analyze(b)).recovered, 1);
  assert.deepEqual(F.relativeFiles([{ name: "root.1.png", size: 0 }]), [{ path: "root.1.png", size: 0 }]);
});
test("plan CSV quotes spreadsheet-like names and has just the header for a complete render", () => {
  const csv = F.planCsv(F.renderPlan(F.analyze([sampleFile(1, 0, '=one,"bad".')])));
  assert.match(csv, /"'=one,""bad""\.\{frame\}\.exr",render,empty,1,1,1,1\r\n/);
  const header = F.planCsv(F.renderPlan(F.analyze([sampleFile(1, 2)])));
  assert.equal(header, "sequence,action,reason,first,last,step,count\r\n");
});
test("seeded plan check against a direct per-frame reference", () => {
  let state = 4815;
  const next = n => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) >>> 6) % n;
  for (let round = 0; round < 250; round++) {
    const step = 1 + next(6), start = -25, end = 27;
    const files = [sampleFile(-31, 3)], expected = [];
    for (let frame = -29; frame <= 28; frame++) {
      const sizes = Array.from({ length: next(4) }, () => [undefined, 0, 3][next(3)]);
      for (const size of sizes) files.push(sampleFile(frame, size));
      if (frame < start || frame > end || (frame - start) % step) continue;
      const code = sizes.length === 0 ? "missing" :
        sizes.every(x => x === 0) ? "empty" : sizes.length > 1 ? "duplicate" : "";
      if (code) expected.push([frame, code]);
    }
    const report = F.analyze(files, { start, end, step });
    const plan = F.splitPlan(F.renderPlan(report), 1 + next(5));
    const actual = plan.rows.flatMap(row => expand([row]).map(n => [n, row.reason]));
    assert.deepEqual(actual, expected);
    assert.equal(plan.totals.render, expected.filter(row => row[1] !== "duplicate").length);
  }
});
test("CLI plan output is identical to the core and strict retains scan failures", () => {
  const text = fs.readFileSync(example("after"), "utf8");
  const p = F.renderPlan(F.analyze(F.fromText(text)));
  const x = cli(["--format", "plan", "--strict", "--chunk", "2", "-"], text);
  assert.equal(x.status, 1, x.stderr);
  assert.equal(x.stdout, F.planCsv(F.splitPlan(p, 2)));
  assert.match(x.stdout, /render,missing,1005,1005,1,1/);
});
test("CLI detects zero-byte frames without counting empty duplicates twice", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "weft-plan-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, bytes] of [["s.01.png",""],["s.1.png",""],["s.03.png",""],["s.3.png","x"]]) fs.writeFileSync(path.join(root, name), bytes);
  const x = cli(["--format", "plan", "--dir", root]);
  assert.equal(x.status, 0, x.stderr);
  assert.match(x.stdout, /render,empty,1,1,1,1/);
  assert.match(x.stdout, /render,missing,2,2,1,1/);
  assert.match(x.stdout, /review,duplicate,3,3,1,1/);
  assert.equal(x.stdout.trim().split(/\r?\n/).length, 4);
});
test("invalid plans fail without printing partial CSV", () => {
  for (const args of [["--chunk", "1"], ["--format", "plan", "--chunk", "0"],
    ["--format", "plan", "--chunk", "1"], ["--format", "plan", "--compare", example("before")],
    ["--format", "plan", "--format", "json"], ["--strict", "--strict"]]) {
    const x = cli([...args, "-"], "x.0.png\nx.40000.png");
    assert.equal(x.status, 2); assert.equal(x.stdout, "");
  }
  const noSequence = cli(["--format", "plan", "-"], "readme.txt");
  assert.equal(noSequence.status, 2); assert.equal(noSequence.stdout, "");
});
