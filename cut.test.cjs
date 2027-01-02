"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {spawnSync} = require("node:child_process");
const path = require("node:path"), fs=require("node:fs"), os=require("node:os");
const F=require("./core.js");
const file=(n,size=1)=>({path:"layer."+n+".exr",size});
const scan=(rows,options)=>F.coverage(F.analyze(rows,options));
const run=(args,input)=>spawnSync(process.execPath,["cli.cjs",...args],{cwd:__dirname,encoding:"utf8",input});
test("cut ready but handles extend beyond input or into a gap",()=>{
  const p=scan([1,2,3,4,5,6,7,9].map(v=>file(v)));
  const c=F.cutPlan(p,"3","5","3");
  assert.ok(c.cutReady && !c.ready);
  assert.deepEqual(c.parts.map(x=>[x.zone,x.ready,x.firstIssue]),[["head",2,0],["cut",3,null],["tail",2,8]]);
  assert.equal(c.parts[0].outside,1);
  assert.equal(c.parts[2].blocked,1);
  assert.doesNotMatch(F.cutCsv(c),/layer\./);
  assert.equal(F.cutPlan(p,3,5,2).ready,true);
});
test("signed frame grid, non-unit handles, exact edges and empty handle groups",()=>{
  const p=scan([-3,-1,1,3,5].map(n=>file(n)),{step:2});
  assert.equal(F.cutPlan(p,-1,3,1).ready,true);
  assert.deepEqual(F.cutPlan(p,-3,-3).rows.map(r=>r.zone),["cut"]);
  assert.throws(()=>F.cutPlan(p,-2,4),/cut-phase/);
  assert.throws(()=>F.cutPlan(p,3,1),/bad-cut/);
  for(const n of ["","-1","1e1",0.1,Infinity])assert.throws(()=>F.cutPlan(p,1,1,n),/bad-handles/);
  assert.throws(()=>F.cutPlan(scan([]),0,0),/no-grid/);
});
test("a single outside frame does not disappear at either boundary",()=>{
  const p=scan([file(0)]);
  for (const [a,b] of [[-9,-4],[2,3]]) {
    const c=F.cutPlan(p,a,b,1);
    assert.equal(c.ready,false);
    assert.ok(c.parts.every(q=>q.outside===q.count));
  }
  const touching=F.cutPlan(p,1,3,1);
  assert.deepEqual(touching.parts.map(q=>q.outside),[0,3,1]);
  assert.equal(touching.parts[0].ready,1);
});
test("huge spans stay compressed even with maximum handles",()=>{
  const c=F.cutPlan(scan([file(0)]),-F.MAX_FRAME,F.MAX_FRAME,F.MAX_FRAME);
  assert.equal(c.rows.length,5);
  assert.equal(c.parts[1].outside,2*F.MAX_FRAME);
  assert.equal(c.parts[0].count,F.MAX_FRAME);
});
test("unknown and duplicate files cannot certify a cut",()=>{
  const p=scan(["a.1.exr","a.2.exr","a.2.exr","a.3.exr"]);
  const c=F.cutPlan(p,1,3);
  assert.equal(c.cutReady,false);
  assert.equal(c.parts[0].review,3);
  assert.equal(c.rows.length,1);
});
test("180 random handle windows agree with simple frame-by-frame enumeration",()=>{
  let seed=734;
  const next=mod=>(seed=Math.imul(seed,1664525)+1013904223>>>0)%mod;
  for(let k=0;k<180;k++){
    const step=1+next(5), a=next(28)-6, b=a+next(18), n=next(8);
    const files=[file(0)], status=["ready"];
    for(let i=1;i<=24;i++){
      const t=next(4), f=i*step;
      status.push(["ready","blocked","blocked","review"][t]);
      if(t!==1)files.push(t===3?"layer."+f+".exr":file(f,Number(t===0)));
    }
    const p=scan(files,{start:0,end:step*24,step});
    const plan=F.cutPlan(p,a*step,b*step,n);
    const expected=[];
    for(let i=a-n;i<=b+n;i++)expected.push([i<a?"head":i>b?"tail":"cut",status[i]||"outside",i*step]);
    const actual=plan.rows.flatMap(r=>Array.from({length:r.count},(_,i)=>[r.zone,r.state,r.first+i*step]));
    assert.deepEqual(actual,expected);
    for(const part of plan.parts){
      const group=expected.filter(x=>x[0]===part.zone);
      for(const key of ["ready","blocked","review","outside"])assert.equal(part[key],group.filter(x=>x[1]===key).length);
      assert.equal(part.firstIssue,group.find(x=>x[1]!=="ready")?.[2]??null);
    }
  }
});
test("strict cut mode scopes issues to this selection and emits JSON or CSV",t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"frameweft-cut-"));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for(const n of [1,2,3,4,6])fs.writeFileSync(path.join(root,"clip."+n+".png"),"bytes");
  const args=["--dir",root,"--cut","2","3","--strict"];
  const q=run([...args,"--handles","1","--format","json"]);
  assert.equal(q.status,0,q.stderr);
  const report=JSON.parse(q.stdout);
  assert.equal(report.cut.ready,true);
  assert.equal(report.clean,false);
  const csv=run([...args,"--handles","1","--format","cut"]);
  assert.equal(csv.stdout,F.cutCsv(report.cut));
  assert.equal(run([...args,"--handles","2","--format","cut"]).status,1);
  assert.equal(run(["--cut","1","3","--format","cut","--strict","-"],"a.1.exr\na.2.exr\na.3.exr\n").status,1);
});
test("reject partial, mixed and duplicate CLI flags with no output",()=>{
  for(const args of [["--format","cut"],["--cut","1","3"],["--handles","2"],["--cut","2"],["--cut","2","3","--cut","2","3","--format","cut"],
    ["--format","json","--compare","x","--cut","1","1"]]){
    const out=run([...args,"-"],"a.1.exr");
    assert.equal(out.status,2);
    assert.equal(out.stdout,"");
  }
});
