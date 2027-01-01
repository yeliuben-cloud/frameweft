"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");
const F = require("./core.js");
const frame = (n, size, stem = "fx/shot.") => ({ path: stem + n + ".exr", size });
const plan = (before, now, rules = {}) => F.recoveryPlan(F.analyze(before, rules), F.analyze(now, rules));
const run = args => spawnSync(process.execPath, [path.join(__dirname, "cli.cjs"), ...args],
  { cwd: __dirname, encoding: "utf8", timeout: 12000 });

test("only a single file with known nonzero length is a candidate", () => {
  const old = [frame(1,1), frame("002",5), frame(3,1), frame(4,0), frame(5), frame(6,1), frame("06",0), frame(8,1)];
  const now = [frame(1,3), frame(3,0), frame(8,3)];
  const result = plan(old, now);
  assert.deepEqual(result.totals, {candidate:2, review:2, render:2});
  assert.deepEqual(result.rows.map(r => [r.first,r.current,r.previous,r.source]), [
    [2,"missing","nonempty","fx/shot.002.exr"], [3,"empty","nonempty","fx/shot.3.exr"],
    [4,"missing","empty",null], [5,"missing","size-unknown","fx/shot.5.exr"],
    [6,"missing","duplicate",null], [7,"missing","missing",null]
  ]);
});

test("a current duplicate with a possible good copy never suggests replacing it", () => {
  const now = [frame(1,0), frame("01",0), frame(2,0), frame("02",2), frame(3,0), frame("03"), frame(4)];
  const r = plan([1,2,3,4].map(n => frame(n,2)), now);
  assert.deepEqual(r.rows.map(x => [x.action,x.first,x.last,x.previous]), [
    ["candidate",1,1,"nonempty"],["review",2,3,"not-checked"]
  ]);
});

test("changed grids, directory case and unrelated sequences stay explicit in CSV", () => {
  const r = plan([frame(1,3),frame(4,2),frame(1,2,"a/b.")], [frame(1,3),frame(5,2),frame(1,2,"A/b.")]);
  assert.equal(r.compared, 0);
  assert.deepEqual(r.rows, []);
  assert.deepEqual(r.skipped.map(x=>x.reason).sort(),["grid-changed","new-sequence","removed-sequence"]);
  assert.equal(F.recoveryCsv(r).match(/,unpaired,/g).length, 3);
});

test("negative and off-grid frames separate only on-step candidates", () => {
  const r = plan([-6,-4,-3,-2,1,3,4].map(x=>frame(x,2)),[frame(-6,2),frame(6,3)],{ start:-6,end:6,step:3 });
  assert.deepEqual(r.rows.map(x=>[x.first,x.last,x.step,x.action]), [
    [-3,-3,3,"candidate"],[0,0,3,"render"],[3,3,3,"candidate"]
  ]);
});

test("huge gaps remain runs and never enumerate absent frames", () => {
  const r = plan([frame(50,4)], [frame(1,2)], { start:1,end:2147483647 });
  assert.deepEqual(r.totals,{candidate:1,review:0,render:2147483645});
  assert.equal(r.rows.length,3);
  assert.equal(r.rows[2].last,2147483647);
  assert.ok(F.recoveryCsv(r).length < 512);
});

test("CSV quotes punctuation and guards both formula-like paths and labels", () => {
  const files = [1,2,3].map(n=>frame(n,4,'=1,"a"/go.'));
  const r = plan(files,[files[2],files[0]]);
  const line=F.recoveryCsv(r).split("\r\n")[1];
  assert.equal(line.match(/'=/g).length,2);
  assert.ok(line.endsWith('"\'=1,""a""/go.2.exr"'));
  assert.equal(r.rows[0].source,files[1].path);
});

test("seeded oracle checks all actions and disjoint coverage for 120 small passes", () => {
  let seed = 7331;
  const rand = n => ((seed = (seed * 1664525 + 1013904223) >>> 0) >>> 8) % n;
  for (let i=0;i<120;i++) {
    const step=1+rand(5), old=[], now=[], expected=[];
    const draw = (files,f) => {
      const sizes=[[],[0],[4],[undefined],[0,9],[0,0],[undefined,0]][rand(7)];
      sizes.forEach(sz=>files.push(frame(f,sz)));
      return sizes;
    };
    for (let n=-12;n<=20;n++) {
      const a=draw(old,n), b=draw(now,n);
      if (n < -10 || n>17 || (n+10)%step) continue;
      if (b.length===1 && b[0]!==0) continue;
      let action;
      if (b.some(v=>v!==0)) action="review";
      else if (a.every(v=>v===0)) action="render";
      else if (a.length!==1 || a[0]===undefined) action="review";
      else action="candidate";
      expected.push([n,action]);
    }
    const r=plan(old,now,{start:-10,end:17,step});
    const actual=r.rows.flatMap(x=>Array.from({length:x.count},(_,j)=>[x.first+j*x.step,x.action]));
    assert.deepEqual(actual,expected);
    for (const [action,count] of Object.entries(r.totals))
      assert.equal(count,expected.filter(pair=>pair[1]===action).length);
  }
});

test("CLI reads nested pass folders, exposes relative sources only and writes nothing", t => {
  const base=fs.mkdtempSync(path.join(os.tmpdir(),"frameweft-pass-"));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const dirs=["old","new"].map(x=>path.join(base,x));
  dirs.forEach((dir,i)=>{
    fs.mkdirSync(path.join(dir,"fx"),{recursive:true});
    for (const n of (i ? [1,3,4] : [1,2,3,4])) fs.writeFileSync(path.join(dir,frame(n).path),i && n===3?"":"abc");
  });
  const args=["--compare",dirs[0],"--dir",dirs[1],"--format"];
  const j=run([...args,"json"]), csv=run([...args,"recovery"]);
  assert.equal(j.status,0,j.stderr);
  const recovery=JSON.parse(j.stdout).recovery;
  assert.equal(recovery.totals.candidate,2);
  assert.equal(csv.stdout,F.recoveryCsv(recovery));
  assert.ok(!csv.stdout.includes(path.basename(base)));
  assert.equal(fs.existsSync(path.join(dirs[1],frame(2).path)),false);
  assert.equal(fs.statSync(path.join(dirs[1],frame(3).path)).size,0);
});

test("name lists cannot verify file size and strict mode still checks the current scan", () => {
  const args=["--format","recovery","--compare","examples/before.txt","examples/after.txt"];
  const v=run(args);
  assert.match(v.stdout,/,review,missing,size-unknown,1005,/);
  assert.doesNotMatch(v.stdout,/,candidate,/);
  assert.equal(run([...args,"--strict"]).status,1);
  assert.equal(run(["--format","recovery","examples/after.txt"]).status,2);
});
