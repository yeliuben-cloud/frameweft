"use strict";

(() => {
  const F = window.FrameWeft;
  const $ = id => document.getElementById(id);
  let zh = /^zh\b/i.test(navigator.language);
  const t = (cn, en) => zh ? cn : en;
  const text = {
    local: ["本机处理", "Local only"], help: ["使用说明", "How it works"],
    title: ["渲染序列检查", "Render sequence check"],
    intro: ["交付前查出缺帧、重号、空文件和编号格式问题。只看名称和大小，无需上传素材。",
            "Catch gaps, duplicate numbers, empty files and naming issues before handoff. Images stay on your device."],
    demo: ["载入示例", "Try sample"], clear: ["清空", "Clear"],
    drop: ["拖入文件或文件夹", "Drop files or folders here"],
    files: ["选择文件", "Select files"], folder: ["选择文件夹", "Choose folder"],
    paste: ["粘贴清单", "Paste list"], start: ["起始帧", "Start"], end: ["结束帧", "End"],
    step: ["步长", "Step"], apply: ["应用范围", "Apply"], reset: ["恢复自动", "Reset"],
    autoNote: ["指定范围可查首尾缺帧。留空时使用每组已有的首尾帧。", "Set bounds to check missing ends. Blank uses each sequence’s first and last frame."],
    empty: ["选择文件，或粘贴一行一个的文件名", "Choose files or paste one path per line"],
    emptyDesc: ["可将带帧号的不同镜头一起检查。", "You can scan several numbered shots at once."],
    copy: ["复制缺帧", "Copy gaps"], csv: ["导出 CSV", "Export CSV"], json: ["导出 JSON", "Export JSON"],
    chunk: ["每批最多帧数", "Max frames per job"], jobCsv: ["导出补渲 CSV", "Export plan CSV"],
    diffCsv: ["导出变化 CSV", "Export changes CSV"],
    cutTitle: ["剪辑区间与预留帧","Cut and handles"], cutIn:["入点","In"], cutOut:["出点","Out"],
    handles:["每端预留帧数","Handles per side"], cutCsv:["导出剪辑区间 CSV","Export cut CSV"],
    cutHelp:["含入点、出点。每个预留帧按当前步长计算。扫描范围外的帧无法确认。","Both ends are inclusive. Each handle follows the scan step. Frames outside the scan are unverified."],
    coverageCsv: ["导出齐备区间 CSV", "Export coverage CSV"],
    checkFrame: ["检查帧号", "Inspect frame"], checkLayers: ["查看图层", "Show layers"],
    recoveryCsv: ["导出恢复清单 CSV", "Export recovery CSV"],
    only: ["仅问题", "Issues only"], cancel: ["取消", "Cancel"], close: ["关闭", "Close"],
    inspect: ["检查清单", "Check list"], manual: ["自动复制不可用，请复制选中的文本。", "Copy the selected text manually."],
    onePerLine: ["每行一个文件名或路径，保留重复行以检查重号。", "One filename or path per line. Repeated lines count as duplicates."],
    privacy: ["报告含输入路径，分享前请检查其中的个人信息。", "Reports include input paths. Check them for personal details before sharing."],
    foot: ["离线运行 · 不修改原文件", "Works offline · Originals stay untouched"]
  };
  const labels = {
    MISSING: ["缺帧", "Missing"], DUPLICATE: ["重号", "Duplicates"], EMPTY: ["零字节", "Empty files"],
    PADDING: ["补零位数不一致", "Mixed padding"], ORDER: ["输入顺序回退", "Backward steps in input"],
    STEP: ["编号差的最大公约数", "Common frame interval"], OUTSIDE: ["范围外", "Outside bounds"],
    OFF_STEP: ["偏离步长", "Off step"], path: ["路径无效", "Invalid path"],
    extension: ["格式未列入检查", "Excluded format"], frame: ["没有编号", "No frame number"],
    number: ["编号超出范围", "Frame out of range"],
    error: ["需处理", "Fix"], warning: ["待复核", "Check"], ok: ["通过", "Clear"]
  };
  const message = {
    "bad-range": ["帧号须为整数，起始帧不得晚于结束帧。", "Use whole frame numbers. Start must not exceed end."],
    "bad-step": ["步长应为 1 到 100,000 的整数。", "Use a whole step from 1 to 100,000."],
    "path-limit": ["单条路径超过 4,096 个字符。", "A path exceeds 4,096 characters."],
    "text-limit": ["清单超过长度上限，请分批处理。", "List too long. Split it into smaller batches."],
    "too-many-files": ["单次最多检查 100,000 个文件。", "Check up to 100,000 files per scan."],
    "empty": ["没有可检查的文件名。", "No names to inspect."],
    "folder": ["文件夹读取不完整。请改用“选择文件夹”，或粘贴清单。", "Could not read the whole folder. Use Choose folder or paste a list."],
    "wait": ["正在读取本地文件名…", "Reading local names…"]
  };
  const err = e => t(...(message[e.message] || message.folder));
  const L = code => t(...labels[code]);
  const num = n => n.toLocaleString("en-US");
  const el = (tag, value, cls) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (value !== undefined) e.textContent = value;
    return e;
  };
  const action = (value, fn, cls) => {
    const b = el("button", value, cls);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  };
  function notice(value, bad = false) {
    $("notice").hidden = !value;
    $("notice").className = bad ? "problem" : "";
    $("notice").textContent = value || "";
  }

  let coverage = null, plan = null, currentPlan = null, recovery = null;
  let report = null, source = "", data = [], delta = null;
  let filter = false, page = 0, selected = "", binIndex = 0, revision = 0, pending = false;
  const PAGE = 12;
  function strings() {
    document.documentElement.lang = zh ? "zh-CN" : "en";
    document.title = "FrameWeft · " + t(...text.title);
    $("lang").textContent = t("English", "简体中文");
    $("version").textContent = "v" + F.VERSION;
    document.querySelectorAll("[data-t]").forEach(e => { e.textContent = t(...text[e.dataset.t]); });
    document.querySelectorAll("[data-auto]").forEach(e => { e.placeholder = t("自动", "Auto"); });
    $("chunk").placeholder = t("不拆分", "No split");
    $("help").title = t(...text.help);
    $("help").setAttribute("aria-label", t(...text.help));
    $("search").placeholder = t("搜索序列", "Search sequences");
    $("search").setAttribute("aria-label", $("search").placeholder);
    $("guideText").replaceChildren(...[
      t("使用最后一段数字作为帧号，按目录、前后文字（含分隔符）和扩展名分组。单张图上的版本号也可能被当作帧号。",
        "The last digit run is the frame. Folder, literal prefix, suffix and extension define a group. A version number on a still may be read as a frame."),
      t("shot-001 表示第 1 帧，shot.-001 表示第 -1 帧。以起始帧为基准按步长检查，不会自动忽略隔帧渲染中的缺口。",
        "shot-001 means frame 1. shot.-001 means frame −1. The grid starts at Start and advances by Step. Cadence is never silently inferred."),
      t("再次载入同类型清单可比较缺帧变化。只比较同名且预期帧网格相同的序列。文件选择器不保留父路径，请用文件夹入口区分同名文件。",
        "Repeat the same import to compare gaps. Only identical names and frame grids are compared. Select a folder to distinguish identical names in subfolders."),
      t("对比后可导出变化 CSV。未配对的序列会标注为新增、移除或范围变化。路径可能包含个人信息。",
        "After two scans, export a changes CSV. Unmatched sequences are marked as new, removed or on a changed grid. Check paths before sharing."),
      t("补渲清单只安排缺帧、所有副本均为零字节的帧。其余重号用 review 标记。批次按帧数拆分，不会自动提交渲染。",
        "The plan schedules missing and all-empty frames. Other duplicates are marked for review. Job size counts frames. No jobs are submitted."),
      t("没有内容检测。零字节文件会单独标出，仍算作已有编号。粘贴的清单没有文件大小。重复帧指编号重复。",
        "No pixels are decoded. Zero-byte files count as present numbers and are flagged separately. Lists have no size information. Duplicates refer to numbers."),
      t("最多 100,000 个文件。缺帧超过 10,000 时 CSV 将连续缺帧合为区间。JSON 保留原始路径。CSV 会给可能被识别为公式的名称加单引号。",
        "Up to 100,000 files. Above 10,000 missing frames, CSV uses ranges. JSON keeps input paths. CSV prefixes formula-like names with an apostrophe.")
    ].map(v => el("p", v)));
  }

  function demo() {
    const files = [];
    for (let f = 1001; f <= 1048; f++) {
      if (![1012, 1013, 1014, 1035].includes(f)) files.push("S010/beauty." + f + ".exr");
      if (f === 1026) files.push("S010/beauty." + f + ".exr");
      if (f !== 1041) files.push("S010/matte." + f + ".png");
      files.push("S020/atmos." + f + ".exr");
      files.push("S020/light." + f + ".exr");
    }
    files.push("S010/render.log");
    resetFields();
    load(files.map(path => ({ path, size: path === "S020/light.1021.exr" ? 0 : 1024 })), "demo");
  }

  function resetFields() { $("first").value = $("last").value = ""; $("step").value = "1"; }
  function readRules(type) {
    return F.settings({ start: $("first").value.trim(), end: $("last").value.trim(),
      step: $("step").value.trim() || 0, checkOrder: type === "paste" });
  }
  function invalidate() {
    $("report").hidden = true;
    $("empty").hidden = !!data.length;
    notice(data.length ? t("范围有变化，应用后更新检查结果。", "Range changed. Apply to refresh the report.") : "");
  }
  function load(next, type, replacing = true) {
    revision++;
    pending = false;
    try {
      if (!next.length) throw Error("empty");
      const fresh = F.analyze(next, readRules(type));
      delta = replacing && report && source === type && type !== "demo" ? F.compareScans(report, fresh) : null;
      recovery = delta ? F.recoveryPlan(report, fresh, delta) : null;
      data = next; source = type; report = fresh;
      plan = F.renderPlan(report);
      coverage = F.coverage(report);
      resetCut();
      $("inspectFrame").value = coverage.grid ? String((coverage.rows.find(r => r.state !== "ready") || coverage.grid).first) : "";
      page = 0; filter = false; selected = ""; binIndex = 0;
      $("search").value = "";
      notice("");
      render();
      return true;
    } catch (e) {
      if (replacing) { plan = currentPlan = null; data = []; source = ""; report = null; coverage = recovery = delta = null; }
      $("report").hidden = true;
      $("empty").hidden = !!data.length;
      notice(err(e), true);
      return false;
    }
  }

  function render() {
    $("report").hidden = !report;
    $("empty").hidden = !!report;
    if (!report) return;
    const r = report.totals;
    $("source").textContent = {
      demo: t("示例项目", "Sample project"), files: t("本地文件", "Selected files"),
      folder: t("文件夹", "Folder"), paste: t("粘贴清单", "Pasted list")
    }[source];
    $("sourceInfo").textContent = t("已识别 " + num(r.recognized) + " / " + num(r.files) + " 个文件",
      num(r.recognized) + " of " + num(r.files) + " files recognized") +
      (r.recognized > r.sizesChecked ? t(" · 无文件大小信息", " · Sizes unavailable") : "");
    $("copy").disabled = r.missing === 0;
    $("stats").replaceChildren(...[
      [t("序列", "Sequences"), r.sequences, ""],
      [t("已到位帧号", "Present numbers"), r.present, "good"],
      [L("MISSING"), r.missing, r.missing ? "bad" : ""],
      [L("DUPLICATE"), r.duplicates, r.duplicates ? "warn" : ""],
      [L("EMPTY"), r.sizesChecked ? r.empty : "—", r.empty ? "bad" : ""],
      [t("已忽略", "Ignored"), r.ignored, ""]
    ].map(([label, value, cls]) => {
      const card = el("div", undefined, cls);
      card.append(el("span", label), el("b", num(value))); return card;
    }));
    $("diffCsv").hidden = !delta;
    $("delta").hidden = !delta;
    if (delta) $("delta").textContent = t(
      "与上次相比，匹配 " + num(delta.compared) + " 组，补回 " + num(delta.recovered) + " 个编号，新增缺帧 " + num(delta.lost) + "，未比较 " + num(delta.unpaired) + " 组。",
      "Last scan · " + num(delta.compared) + " matched · " + num(delta.recovered) + " recovered · " +
      num(delta.lost) + " newly missing · " + num(delta.unpaired) + " unmatched");
    drawRecovery();
    drawPlan();
    drawCoverage();
    $("board").hidden = !r.sequences;
    $("ignored").hidden = !r.ignored;
    $("ignored").open = r.ignored > 0 && !r.sequences;
    $("ignored").querySelector("summary").textContent = num(r.ignored) + t(" 个文件未纳入检查", " files excluded");
    $("skips").replaceChildren(...report.ignored.slice(0, 80).map(x => el("div", L(x.reason) + " · " + x.path)));
    if (r.ignored > 80) $("skips").append(el("p", t("仅展示前 80 条，完整列表在报告中。", "First 80 shown. Export for the full list.")));
    renderList();
  }

  const coverageLabels = () => ({
    ready: t("齐备", "Ready"), blocked: t("缺文件或空文件", "Blocked"), review: t("复查", "Review"),
    missing: t("缺失", "Missing"), empty: t("全为空文件", "All empty"),
    duplicate: t("重号", "Duplicate"), unknown: t("大小未知", "Size unknown")
  });
  function inspectFrame() {
    const output = $("layerStatus");
    output.replaceChildren();
    if (!coverage?.grid) return;
    const value = $("inspectFrame").value.trim();
    const frame = /^-?\d+$/.test(value) ? Number(value) : NaN;
    let issues;
    try { issues = F.coverageAt(report, coverage, frame); }
    catch { output.textContent = t("请填写范围内符合步长的帧号。", "Choose a frame on the shared grid."); return; }
    if (!issues.length) {
      output.textContent = t("第 " + frame + " 帧的全部图层齐备。", "All layers ready at frame " + frame + ".");
      return;
    }
    const reason = coverageLabels();
    output.append(el("b", frame + " · " + num(issues.length) + t(" 组需处理", " layers to check")));
    for (const item of issues.slice(0, 20)) output.append(el("div", reason[item.reason] + " · " + item.label));
    if (issues.length > 20) output.append(el("div", t("仅显示前 20 组。", "First 20 shown.")));
  }
  let cut = null;
  function resetCut() {
    cut = null;
    if (!coverage?.grid) return;
    const run = coverage.longest || coverage.grid;
    const n = coverage.longest ? Math.min(2,Math.floor((run.count-1)/2)) : 0;
    $("cutIn").value = String(run.first+n*run.step);
    $("cutOut").value = String(run.last-n*run.step);
    $("handles").value = String(n);
  }
  function drawCut() {
    cut = null;
    const info = $("cutInfo"), details = $("cutParts");
    $("cutCsv").disabled = true;
    details.replaceChildren();
    info.className = "cutFail";
    if (!coverage?.grid) return;
    try {
      cut = F.cutPlan(coverage,...["cutIn","cutOut","handles"].map(id=>$(id).value.trim()));
    } catch (e) {
      info.textContent = e.message === "bad-handles" ? t("预留帧数需为非负整数。","Enter a nonnegative handle count.") :
        e.message === "cut-phase" ? t("入点和出点需与扫描起点、步长对齐。","Align the cut to the scan origin and step.") :
        t("请按先后顺序输入有效的起止帧号。","Enter valid frame numbers in order.");
      return;
    }
    $("cutCsv").disabled = false;
    info.className = cut.ready ? "cutPass" : "cutFail";
    info.textContent = cut.ready ? t("所选区间全部齐备","Entire selection ready") :
      cut.cutReady ? t("正片齐备，预留帧需复查","Cut ready, check the handles") : t("正片未确认齐备","Check the cut");
    const labels = {...coverageLabels(), head:t("片头预留","Head"), cut:t("正片","Cut"), tail:t("片尾预留","Tail"),
      outside:t("扫描范围外","Outside scan")};
    for (const p of cut.parts) {
      const row = el("div");
      const counts = ["ready","review","blocked","outside"].filter(k=>p[k]).map(k=>labels[k]+" "+num(p[k]));
      row.append(el("b",labels[p.zone]+" · "+F.formatSpan(p)), el("span", counts.join(" · ")));
      const f = p.firstIssue;
      if (f !== null && f>=coverage.grid.first && f<=coverage.grid.last)
        row.append(action(t("检查 ","Inspect ")+f,()=>{
          $("inspectFrame").value = String(f); inspectFrame(); $("inspectFrame").focus();
        },"subtle"));
      details.append(row);
    }
  }
  function drawCoverage() {
    drawCut();
    $("coverage").hidden = !coverage.grid;
    $("coverageRows").replaceChildren();
    if (!coverage.grid) return;
    const { layers, totals: c, rows, longest } = coverage;
    const names = coverageLabels();
    $("coverageTitle").textContent = t("跨图层齐备区间", "Layer coverage") + " · " +
      Object.keys(c).map(k => names[k] + " " + num(c[k])).join(" · ");
    $("coverageHelp").textContent = t("将全部 " + num(layers) + " 组序列作为同一镜头的图层。每层恰有一份已知非空文件才算齐备，未检查图像内容。请选择同一镜头，搜索不会改变计算范围。",
      "All " + num(layers) + " sequences count as layers of one shot. Ready means one known nonempty file per layer. Pixels are unchecked. Import one shot at a time. Search has no effect.");
    $("coverageBest").textContent = longest ? t("最长齐备区间 ", "Longest ready run ") +
      F.formatSpan(longest) + " · " + num(longest.count) + t(" 帧", " frames") : t("暂无齐备区间", "No ready run");
    for (const row of rows.slice(0, 12)) {
      const node = el("div", undefined, row.state);
      const counts = ["missing", "empty", "duplicate", "unknown"].filter(k => row[k])
        .map(k => names[k] + " " + row[k]).join(" · ");
      const jump = action(F.formatSpan(row), () => {
        $("inspectFrame").value = String(row.first);
        inspectFrame();
        $("inspectFrame").focus();
      }, "subtle");
      jump.title = t("检查首帧", "Inspect first frame");
      node.append(el("b", names[row.state]), el("span", counts || num(row.count) + t(" 帧", " frames")), jump);
      $("coverageRows").append(node);
    }
    $("coverageInfo").textContent = t("每段显示每帧的问题图层数。点区间检查首帧，或输入任意帧号。", "Counts are layers per frame. Click a run to inspect its first frame or enter a frame below.") +
      (rows.length > 12 ? t(" 仅预览前 12 段，CSV 含全部区间。", " First 12 shown. CSV includes all runs.") : "");
    inspectFrame();
  }

  function drawRecovery() {
    $("recovery").hidden = !recovery;
    $("recoveryRows").replaceChildren();
    if (!recovery) { $("recovery").open = false; return; }
    const { totals, rows, skipped } = recovery;
    $("recoveryTitle").textContent = t("从上次渲染恢复", "Recovery from prior pass") + "  ·  " +
      t(num(totals.candidate) + " 帧候选，" + num(totals.render) + " 帧重渲，" + num(totals.review) + " 帧复核",
        num(totals.candidate) + " candidates · " + num(totals.render) + " render · " + num(totals.review) + " review");
    $("recoveryHelp").textContent = t(
      "仅比较路径和帧范围一致的序列。旧版中唯一且非空的文件可作为候选。复制前须核对镜头版本、内容和文件名。工具不会复制或覆盖文件。",
      "Only identical sequence keys and grids are compared. A single nonempty earlier file is a candidate. Check version, pixels and naming before using it. No files are copied.");
    $("recoveryCount").textContent = t("已比较 " + num(recovery.compared) + " 组，排除 " + num(skipped.length) + " 组。",
      num(recovery.compared) + " compared · " + num(skipped.length) + " excluded");
    const names = { candidate:t("候选","Candidate"), review:t("复核","Review"), render:t("重渲","Render"),
      unpaired:t("未比较","Unpaired"), missing:t("缺失","Missing"), empty:t("空文件","Empty"),
      duplicate:t("重号","Duplicate"), nonempty:t("非空","Nonempty"), "not-checked":t("未检查","Unchecked"),
      "size-unknown":t("大小未知","Size unknown"), "new-sequence":t("新增序列","New sequence"),
      "removed-sequence":t("移除序列","Removed sequence"), "grid-changed":t("范围不同","Different grid") };
    function append(row) {
      const node = el("div", undefined, row.action);
      const path = el("code", row.source || row.sequence);
      const state = row.action === "unpaired" ? names[row.current] :
        t("当前 ", "Now ") + names[row.current] + t(" · 上次 ", " · Prior ") + names[row.previous];
      path.append(el("small", state));
      node.append(el("b", names[row.action]), path, el("span", row.count ? F.formatSpan(row) : "—"));
      $("recoveryRows").append(node);
    }
    rows.slice(0,8).forEach(append);
    for (const r of skipped.slice(0, Math.max(0,8-rows.length)))
      append({ sequence:r.label, action:"unpaired", current:r.reason });
    const count = rows.length + skipped.length;
    $("recoveryCsv").disabled = !count;
    $("recoveryMore").textContent = !count ? t("没有需要处理的帧。","No frames need attention.") :
      (count > 8 ? t("预览前 8 行，CSV 导出全部 " + num(count) + " 行。", "Showing 8 of " + num(count) + " rows. CSV includes all.") : "") +
      t("导出含相对路径，分享前请核对。", " Exports include paths. Check before sharing.");
  }

  function drawPlan() {
    $("jobs").hidden = !report?.sequences.length;
    if ($("jobs").hidden) return;
    const { totals: c } = plan;
    $("jobSummary").textContent = t("补渲清单", "Re-render plan") + "  ·  " +
      t(num(c.render) + " 帧待补渲，" + num(c.review) + " 帧需复核",
        num(c.render) + " to render · " + num(c.review) + " to review");
    $("jobSummary").ariaLabel = $("jobSummary").textContent;
    $("jobHelp").textContent = t(
      "缺失 " + num(c.missing) + " 帧，全部副本为零字节 " + num(c.empty) + " 帧。其余重号只需复核。此清单包含当前范围内的所有序列。",
      num(c.missing) + " missing · " + num(c.empty) + " with only empty copies. Other duplicates need review. Includes all sequences in the current scan.") +
      (c.unknown ? t(" 有 " + num(c.unknown) + " 个帧号缺少大小信息。", " Size data incomplete for " + num(c.unknown) + " frame numbers.") : "");
    $("jobRows").replaceChildren();
    $("jobCsv").disabled = true;
    currentPlan = null;
    try {
      currentPlan = F.splitPlan(plan, $("chunk").value.trim());
    } catch (error) {
      $("jobInfo").className = "jobError";
      $("jobInfo").textContent = error.message === "too-many-batches"
        ? t("拆分后超过 20,000 行，请增大批次或留空。", "Over 20,000 rows. Increase the batch size or clear it.")
        : t("每批帧数应为 1 至 2147483647 的整数。", "Enter an integer from 1 to 2147483647.");
      return;
    }
    const rows = currentPlan.rows;
    $("jobCsv").disabled = !rows.length;
    const messages = {
      missing: t("补渲 · 缺失", "Render · missing"),
      empty: t("补渲 · 空文件", "Render · empty"),
      duplicate: t("复核 · 重号", "Review · duplicate")
    };
    for (const row of rows.slice(0, 8)) {
      const item = el("div", undefined, row.action);
      item.append(el("b", messages[row.reason]), el("code", row.sequence),
        el("span", F.formatSpan(row) + "  ·  " + num(row.count) + t(" 帧", row.count === 1 ? " frame" : " frames")));
      $("jobRows").append(item);
    }
    $("jobInfo").className = "";
    $("jobInfo").textContent = !rows.length ? t("当前没有补渲或复核条目。", "No render or review jobs.") :
      t("共 " + num(rows.length) + " 行", num(rows.length) + (rows.length === 1 ? " row" : " rows")) +
      (rows.length > 8 ? t("，预览前 8 行，导出包含全部。", " · previewing 8, export includes all.") : "");
  }

  function renderList() {
    if (!report) return;
    const search = $("search").value.toLowerCase().trim();
    const matches = report.sequences.filter(s => (!filter || s.status !== "ok") &&
      (!search || s.label.toLowerCase().includes(search)));
    $("only").setAttribute("aria-pressed", String(filter));
    const end = Math.ceil(matches.length / PAGE);
    page = Math.max(0, Math.min(page, end - 1));
    const list = matches.slice(page * PAGE, (page + 1) * PAGE);
    const active = list.find(q => q.key === selected) || list[0];
    const seq = $("sequences");
    seq.replaceChildren();
    $("pages").replaceChildren();
    $("pages").hidden = end <= 1;
    if (!active) {
      $("detail").replaceChildren(el("p", t("没有匹配的序列。", "No matching sequences."), "muted"));
      return;
    }
    if (active.key !== selected) { selected = active.key; binIndex = -1; }
    for (const q of list) {
      const b = action("", () => {
        selected = q.key;
        binIndex = -1;
        for (const item of seq.children) item.setAttribute("aria-pressed", String(item === b));
        renderDetail(q);
      }, "seq");
      b.setAttribute("aria-pressed", String(active === q));
      const name = el("div");
      const prefix = q.head + "{frame}" + q.tail + "." + q.ext;
      name.append(el("b", prefix), el("small", (q.directory ? q.directory + " · " : "") + num(q.count) + t(" 个文件", " files")));
      b.append(name, el("span", q.missing ? t("缺 " + num(q.missing), num(q.missing) + " missing") : L(q.status), "badge " + q.status));
      b.title = q.label;
      seq.append(b);
    }
    if (end > 1) {
      const turn = n => { page += n; renderList(); };
      const back = action("←", () => turn(-1)), next = action("→", () => turn(1));
      back.disabled = page === 0; next.disabled = page + 1 === end;
      back.setAttribute("aria-label", t("上一页", "Previous"));
      next.setAttribute("aria-label", t("下一页", "Next"));
      $("pages").append(back, el("span", (page + 1) + " / " + end), next);
    }
    renderDetail(active);
  }

  function renderDetail(q) {
    const detail = $("detail");
    const head = el("div", undefined, "detailHead");
    const name = el("h2", q.label);
    head.append(name, el("span", L(q.status), "badge " + q.status));
    const line = el("p", t("预期 ", "Expected ") + F.formatSpan(q.expected) +
      "   ·   " + num(q.present) + " / " + num(q.expected.count) + t(" 帧号到位", " present"), "muted");
    detail.replaceChildren(head, line);

    const tray = el("div", undefined, "tray");
    const rail = el("div", undefined, "rail");
    const bins = F.timeline(q, 64);
    const kind = b => b.missing ? "missing" : b.duplicates || b.empty ? "duplicate" : "present";
    const info = el("div", undefined, "binInfo");
    info.setAttribute("aria-live", "polite");
    const pick = i => {
      binIndex = i;
      const b = bins[i];
      for (let j = 0; j < rail.children.length; j++) {
        const tick = rail.children[j];
        tick.setAttribute("aria-pressed", String(i === j));
        tick.tabIndex = i === j ? 0 : -1;
      }
      let s = F.formatSpan(b) + "  ·  ";
      s += b.missing || b.duplicates || b.empty ?
        [b.missing && L("MISSING") + " " + num(b.missing),
         b.duplicates && L("DUPLICATE") + " " + num(b.duplicates),
         b.empty && L("EMPTY") + " " + num(b.empty)].filter(Boolean).join("  ·  ") :
        num(b.count) + t(" 个编号到位", " present");
      info.textContent = s + (b.paths.length ? "  ·  " + b.paths[0] : "");
    };
    const legend = el("div", undefined, "legend");
    for (const [cls, value] of [
      ["present", t("到位", "Present")], ["missing", L("MISSING")],
      ["duplicate", t("重号或空文件", "Duplicate or empty")]
    ]) legend.append(el("span", value, cls));
    const axes = el("div", undefined, "axes");
    axes.append(el("span", q.expected.first));
    if (bins.length > 1) axes.append(el("span", q.expected.last));
    bins.forEach((b, i) => {
      const label = t("帧 ", "Frame ") + F.formatSpan(b) + " · " +
        (b.missing ? L("MISSING") + " " + b.missing : b.empty || b.duplicates ? t("需处理", "Fix") : L("ok"));
      const tick = action("", () => pick(i), "tick " + kind(b));
      tick.title = label;
      tick.setAttribute("aria-label", label);
      tick.addEventListener("keydown", e => {
        const j = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: bins.length - 1 }[e.key];
        if (j === undefined) return;
        e.preventDefault();
        const to = Math.max(0, Math.min(bins.length - 1, j));
        pick(to);
        rail.children[to].focus();
      });
      rail.append(tick);
    });
    tray.append(legend, rail, axes, info);
    detail.append(tray);
    if (binIndex < 0 || !bins[binIndex]) binIndex = Math.max(0, bins.findIndex(b => kind(b) !== "present"));
    pick(binIndex);

    const shown = values => values.slice(0, 20).join(", ") + (values.length > 20 ? " …" : "");
    const deltaItem = delta?.changes.find(row => row.key === q.key);
    if (deltaItem) for (const [list, title] of [
      [deltaItem.fixed, t("已补回", "Recovered")], [deltaItem.newGaps, t("新增缺帧", "New gaps")]
    ]) if (list.length) detail.append(el("p", title + "  " + shown(list.slice(0, 21).map(F.formatSpan)), "change"));

    for (const issue of q.issues) {
      let value;
      if (issue.code === "MISSING") value = shown(q.gaps.slice(0, 21).map(F.formatSpan));
      if (issue.code === "DUPLICATE") value = shown(q.duplicates.slice(0, 21).map(d => d.frame + " × " + d.paths.length));
      if (issue.code === "EMPTY") value = shown(q.zero);
      if (issue.code === "OUTSIDE") value = shown(q.outside);
      if (issue.code === "OFF_STEP") value = shown(q.offStep);
      if (issue.code === "PADDING") value = t("检查文件名位数", "Check number widths");
      if (issue.code === "ORDER") value = t("检查粘贴顺序", "Check pasted order");
      if (issue.code === "STEP") value = t("指定步长为 ", "Expected step ") + q.expected.step;
      const line = el("div", undefined, "issue " + issue.severity);
      line.append(el("b", L(issue.code) + " · " + issue.value), el("code", value));
      if (issue.code === "MISSING") {
        line.append(action(t("复制帧号", "Copy frames"), () => copy(q.gaps.map(F.formatSpan).join(", ")), "bare"));
      }
      detail.append(line);
    }
    if (!q.issues.length) {
      detail.append(el("p", t("当前范围内编号齐全，没有重号。", "Frame numbers are complete within the selected range."), "okText"));
    }
    if (q.duplicates.length) {
      const list = el("details");
      list.append(el("summary", t("查看重号文件", "Show duplicate names")));
      for (const item of q.duplicates.slice(0, 20)) {
        list.append(el("p", item.frame + " · " + item.paths.slice(0, 12).join(" / ") + (item.paths.length > 12 ? " …" : "")));
      }
      detail.append(list);
    }
    if (q.issues.some(i => typeof i.value === "number" && i.value > 20))
      detail.append(el("small", t("较长的明细仅预览前 20 项，导出可获取全部。", "Long lists preview the first 20 entries. Export for the full report.")));
  }


  function download(name, contents, mime) {
    const url = URL.createObjectURL(new Blob([contents], { type: mime + ";charset=utf-8" }));
    const link = el("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  async function copy(value) {
    try {
      await navigator.clipboard.writeText(value);
      notice(t("缺帧清单已复制。", "Missing ranges copied."));
    } catch {
      $("copyText").value = value;
      $("copyDialog").showModal();
      $("copyText").select();
    }
  }

  // Read every directory batch, as a single readEntries call may return only
  // the first part of a large folder. Capture drag items before the first await.
  async function dropFiles(transfer) {
    const token = ++revision;
    pending = true;
    $("report").hidden = true;
    notice(t(...message.wait));
    const files = [];
    let size = 0, folders = 0;
    const push = (file, path) => {
      if (files.length >= F.MAX_FILES) throw Error("too-many-files");
      size += path.length;
      if (size > F.MAX_TEXT) throw Error("text-limit");
      files.push({ path, size: file.size });
    };
    const walk = async (entry, prefix = "", depth = 0) => {
      if (token !== revision) return;
      if (entry.isFile) {
        const file = await new Promise((ok, fail) => entry.file(ok, fail));
        push(file, prefix + entry.name);
      } else if (entry.isDirectory) {
        if (depth > 96 || ++folders > F.MAX_FILES) throw Error("folder");
        const reader = entry.createReader();
        while (token === revision) {
          const batch = await new Promise((ok, fail) => reader.readEntries(ok, fail));
          if (!batch.length) break;
          for (const child of batch) await walk(child, prefix + entry.name + "/", depth + 1);
        }
      } else throw Error("folder");
    };
    try {
      const raw = [...transfer.files];
      const entries = [...(transfer.items || [])].filter(it => it.kind === "file").map(it => it.webkitGetAsEntry?.());
      if (entries.length && entries.every(Boolean) && entries.some(e => e.isDirectory)) {
        for (const item of entries) await walk(item);
      } else {
        if (entries.some(e => e?.isDirectory)) throw Error("folder");
        for (const file of raw) push(file, file.webkitRelativePath || file.name);
      }
      const singleRoot = entries.length === 1 && entries[0]?.isDirectory;
      if (token === revision) load(singleRoot ? F.relativeFiles(files) : files, folders ? "folder" : "files");
    } catch (e) {
      if (token !== revision) return;
      clear();
      notice(err(e), true);
    }
  }

  function clear() {
    revision++; pending = false;
    source = ""; data = []; report = delta = recovery = plan = currentPlan = null;
    drawRecovery();
    $("chunk").value = "";
    coverage = cut = null;
    $("coverage").open = false;
    $("coverageRows").replaceChildren();
    $("layerStatus").replaceChildren();
    $("jobs").open = false;
    $("jobRows").replaceChildren();
    for (const id of ["names", "search", "copyText", "fileInput", "folderInput"]) $(id).value = "";
    for (const id of ["detail", "skips", "stats", "sequences", "delta", "pages", "sourceInfo", "source"]) $(id).replaceChildren();
    filter = false; selected = "";
    resetFields(); notice(""); render();
  }
  function apply() {
    if (pending) return;
    if (data.length) load(data, source, false);
    else {
      try { readRules(""); notice(t("范围已设置，请选择文件。", "Range set. Choose files.")); }
      catch (e) { notice(err(e), true); }
    }
  }
  $("rules").onsubmit = e => { e.preventDefault(); apply(); };
  $("reset").onclick = () => { resetFields(); apply(); };
  for (const id of ["first", "last", "step"]) $(id).oninput = invalidate;
  $("demo").onclick = demo;
  $("clear").onclick = clear;
  $("lang").onclick = () => {
    const visible = !$("report").hidden;
    zh = !zh; strings();
    if (visible) render();
    else if (data.length && !pending) invalidate();
  };
  $("help").onclick = () => $("guide").showModal();
  $("paste").onclick = () => {
    $("names").value = source === "paste" ? data.join("\n") : "";
    $("pasteError").textContent = "";
    $("editor").showModal(); $("names").focus();
  };
  $("pasteForm").onsubmit = e => {
    e.preventDefault();
    try {
      const names = F.fromText($("names").value);
      if (!names.length) throw Error("empty");
      readRules("paste");
      if (load(names, "paste")) $("editor").close();
      else $("pasteError").textContent = $("notice").textContent;
    } catch (errObj) { $("pasteError").textContent = err(errObj); }
  };
  for (const b of document.querySelectorAll("[data-close]")) b.onclick = () => b.closest("dialog").close();
  for (const [id, chooser, type] of [["fileInput", "chooseFiles", "files"], ["folderInput", "chooseFolder", "folder"]]) {
    const input = $(id);
    if (type === "folder" && !("webkitdirectory" in input)) { $(chooser).hidden = true; continue; }
    $(chooser).onclick = () => input.click();
    input.onchange = () => {
      const selected = input.files;
      if (!selected.length) return;
      if (selected.length > F.MAX_FILES) { clear(); notice(t(...message["too-many-files"]), true); return; }
      const list = Array.from(selected, f => ({ path: f.webkitRelativePath || f.name, size: f.size }));
      input.value = "";
      load(type === "folder" ? F.relativeFiles(list) : list, type);
    };
  }
  const isFiles = e => Array.from(e.dataTransfer?.types || []).includes("Files");
  for (const event of ["dragover", "drop"]) {
    window.addEventListener(event, e => { if (isFiles(e)) e.preventDefault(); });
  }
  $("zone").ondragover = e => {
    if (isFiles(e)) { e.preventDefault(); $("zone").classList.add("drag"); }
  };
  $("zone").ondragleave = () => $("zone").classList.remove("drag");
  $("zone").ondrop = e => {
    e.preventDefault();
    $("zone").classList.remove("drag");
    if (isFiles(e)) dropFiles(e.dataTransfer);
  };
  $("search").oninput = () => { page = 0; renderList(); };
  $("only").onclick = () => { filter = !filter; page = 0; renderList(); };
  $("copy").onclick = () => copy(F.missingList(report));
  $("csv").onclick = () => download("FrameWeft-manifest.csv", "\uFEFF" + F.manifest(report), "text/csv");
  $("chunk").oninput = drawPlan;
  $("inspect").onsubmit = e => { e.preventDefault(); inspectFrame(); };
  $("inspectFrame").oninput = () => $("layerStatus").replaceChildren();
  for (const id of ["cutIn","cutOut","handles"]) $(id).oninput = drawCut;
  $("cutCsv").onclick = () => {
    drawCut();
    if (cut && !$("report").hidden) download("FrameWeft-cut.csv","\uFEFF"+F.cutCsv(cut),"text/csv");
  };
  $("coverageCsv").onclick = () => {
    if (coverage?.grid) download("FrameWeft-coverage.csv", "\uFEFF" + F.coverageCsv(coverage), "text/csv");
  };
  $("jobCsv").onclick = () => {
    if (currentPlan?.rows.length) download("FrameWeft-plan.csv", "\uFEFF" + F.planCsv(currentPlan), "text/csv");
  };
  $("recoveryCsv").onclick = () => {
    if (recovery) download("FrameWeft-recovery.csv", "\uFEFF" + F.recoveryCsv(recovery), "text/csv");
  };
  $("diffCsv").onclick = () => {
    if (delta) download("FrameWeft-changes.csv", "\uFEFF" + F.comparisonCsv(delta), "text/csv");
  };
  $("json").onclick = () => download("FrameWeft-report.json", JSON.stringify({ ...report, source, comparison: delta, recovery, coverage }) + "\n", "application/json");
  strings();
  demo();
})();
