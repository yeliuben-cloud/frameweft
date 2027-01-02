// Pure filename analysis shared by the browser, the command-line tool and the tests.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FrameWeft = factory();
})(this, function () {
  "use strict";

  const VERSION = "0.6.0";
  const MAX_FILES = 100000, MAX_FRAME = 2147483647, MAX_STEP = 100000;
  const MAX_PATH = 4096, MAX_TEXT = 8388608, MAX_CSV_ROWS = 10000;
  const formats = new Set("png jpg jpeg exr tif tiff webp bmp dpx cin hdr tga psd avif".split(" "));
  const compare = (a, b) => a === b ? 0 : a < b ? -1 : 1;
  const pathOf = value => typeof value === "string" ? value :
    value?.webkitRelativePath || value?.path || value?.name || "";

  function parseFrameName(input) {
    const raw = pathOf(input);
    if (typeof raw !== "string" || raw.length > MAX_PATH) throw Error("path-limit");
    const path = raw.replaceAll("\\", "/");
    const slash = path.lastIndexOf("/");
    const directory = slash === 0 ? "/" : path.slice(0, Math.max(slash, 0));
    const name = path.slice(slash + 1);
    const dot = name.lastIndexOf(".");
    const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
    const ignore = reason => ({ recognized: false, path, reason });
    if (!name || /[\0\r\n]/.test(path)) return ignore("path");
    if (!formats.has(ext)) return ignore("extension");
    // Search once from the right. Version numbers before the frame are literal.
    let end = dot;
    while (end > 0 && !/[0-9]/.test(name[end - 1])) end--;
    if (!end) return ignore("frame");
    let start = end;
    while (start > 0 && /[0-9]/.test(name[start - 1])) start--;
    const digits = name.slice(start, end);
    // shot-001 is a separator, shot.-001 and -001 start a signed token.
    if (name[start - 1] === "-" && (start === 1 || /[._\s-]/.test(name[start - 2]))) start--;
    const token = name.slice(start, end);
    const frame = Number(token) || 0;
    if (!Number.isSafeInteger(frame) || Math.abs(frame) > MAX_FRAME) return ignore("number");
    const head = name.slice(0, start), tail = name.slice(end, dot);
    // Keep literal separators in the key, including characters such as " | ".
    const key = JSON.stringify([path.slice(0, slash + 1), head, tail, ext]);
    const label = path.slice(0, slash + 1) + head + "{frame}" + tail + "." + ext;
    return {
      path, directory, name, ext, head, tail, label, key, frame, token,
      padding: digits.length, recognized: true,
      empty: Number.isFinite(input?.size) && input.size >= 0 ? input.size === 0 : null
    };
  }

  function gcd(x, y) {
    while (y) [x, y] = [y, x % y];
    return x;
  }

  function inferStep(frames) {
    if (frames.length < 2) return null;
    let divisor = 0;
    for (let i = 1; i < frames.length; i++) {
      divisor = gcd(divisor, Math.abs(frames[i] - frames[i - 1]));
      if (divisor === 1) break;
    }
    return divisor || null;
  }

  function option(value, min, max, fallback, code) {
    if (value === "" || value == null) return fallback;
    if (typeof value !== "number" && !(typeof value === "string" && /^-?\d+$/.test(value))) throw Error(code);
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n < min || n > max) throw Error(code);
    return n;
  }

  function settings(options = {}) {
    const start = option(options.start, -MAX_FRAME, MAX_FRAME, null, "bad-range");
    const end = option(options.end, -MAX_FRAME, MAX_FRAME, null, "bad-range");
    const step = option(options.step, 1, MAX_STEP, 1, "bad-step");
    if (end !== null && start !== null && start > end) throw Error("bad-range");
    return { step, start, end, checkOrder: options.checkOrder !== false };
  }

  function span(first, last, step) {
    return { first, last, step, count: (last - first) / step + 1 };
  }

  function formatSpan({ first, last, step }) {
    if (first === last) return String(first);
    return first + "-" + last + (step === 1 ? "" : "x" + step);
  }

  function runs(values, step) {
    const ranges = [];
    for (const frame of values) {
      const prior = ranges.at(-1);
      if (prior && frame - prior.last === step) {
        prior.last = frame;
        prior.count++;
      } else ranges.push(span(frame, frame, step));
    }
    return ranges;
  }

  function formatRange(frames, step = 1) {
    return runs([...new Set(frames)].sort((a, b) => a - b), step).map(formatSpan).join(", ") || "—";
  }

  function fromText(text) {
    if (typeof text !== "string" || text.length > MAX_TEXT) throw Error("text-limit");
    const names = [];
    for (const line of text.replace(/^\uFEFF/, "").matchAll(/[^\r\n]+/g)) {
      const name = line[0].trim();
      if (!name) continue;
      // Accept the quoted paths produced by Windows "Copy as path".
      names.push(name.length >= 2 && name.startsWith('"') && name.endsWith('"') ? name.slice(1, -1) : name);
      if (names.length > MAX_FILES) throw Error("too-many-files");
    }
    return names;
  }

  // Work is bounded by the supplied files, even for a billion-frame gap.
  function sequence(group, rules) {
    const { start, end, step, checkOrder } = rules;
    const { key, label, directory, head, tail, ext } = group[0];
    let order = 0, extra = 0;
    if (checkOrder) for (let i = 1; i < group.length; i++) {
      if (group[i].frame < group[i - 1].frame) order++;
    }
    group.sort((a, b) => a.frame - b.frame || compare(a.path, b.path));
    const frames = [], duplicates = [], zero = [], outside = [], offStep = [];
    const min = group[0].frame, max = group.at(-1).frame;
    // With one bound specified, an entirely disjoint sequence still has one
    // expected endpoint. The other observed files are reported as outside.
    const first = start ?? Math.min(min, end ?? min);
    const bound = end ?? Math.max(max, first);
    const last = first + Math.floor((bound - first) / step) * step;
    const expected = span(first, last, step);
    const gaps = [], widths = new Set();
    let cursor = first, missing = 0, present = 0;
    const addGap = until => {
      if (cursor > until) return;
      const gap = span(cursor, until, step);
      gaps.push(gap);
      missing += gap.count;
    };
    let pad = 0, shortWidth = Infinity;
    for (let i = 0; i < group.length; ) {
      const entry = group[i];
      const f = entry.frame;
      let j = i;
      while (j < group.length && group[j].frame === f) {
        const file = group[j++];
        widths.add(file.padding);
        shortWidth = Math.min(shortWidth, file.padding);
        if (file.padding > String(Math.abs(f)).length) pad = Math.max(pad, file.padding);
        if (file.empty) zero.push(file.path);
      }
      frames.push(f);
      if (j - i > 1) {
        duplicates.push({ frame: f, paths: group.slice(i, j).map(x => x.path) });
        extra += j - i - 1;
      }
      if (f < first || f > bound) outside.push(f);
      else if ((f - first) % step) offStep.push(f);
      else {
        addGap(f - step);
        cursor = f + step;
        present++;
      }
      i = j;
    }
    addGap(last);
    const padding = [...widths].sort((a, b) => a - b);
    const observedStep = inferStep(frames);
    const issues = [];
    function flag(code, value, severity = "warning") {
      if (value) issues.push({ code, value, severity });
    }
    flag("MISSING", missing, "error");
    flag("DUPLICATE", extra, "error");
    flag("EMPTY", zero.length, "error");
    flag("OFF_STEP", offStep.length);
    flag("OUTSIDE", outside.length);
    flag("PADDING", shortWidth < pad ? padding.join("/") : "");
    flag("ORDER", order);
    if (observedStep && observedStep !== step) flag("STEP", observedStep);
    const status = issues.some(i => i.severity === "error") ? "error" : issues.length ? "warning" : "ok";
    return {
      key, label, directory, head, tail, ext, min, max, count: group.length,
      unique: frames.length, expected, bound, present, observedStep, padding,
      missing, gaps, duplicates, extra, zero, offStep, outside, order, issues, status,
      files: group.map(f => ({ frame: f.frame, path: f.path, empty: f.empty }))
    };
  }

  function analyze(items, options = {}) {
    if (!Array.isArray(items)) throw Error("items");
    if (items.length > MAX_FILES) throw Error("too-many-files");
    const rules = settings(options);
    const grouped = new Map(), ignored = [];
    let length = 0, sizesChecked = 0;
    for (const input of items) {
      const item = parseFrameName(input);
      length += item.path.length;
      if (length > MAX_TEXT) throw Error("text-limit");
      if (!item.recognized) {
        ignored.push({ path: item.path, reason: item.reason });
        continue;
      }
      if (item.empty !== null) sizesChecked++;
      if (!grouped.has(item.key)) grouped.set(item.key, []);
      grouped.get(item.key).push(item);
    }
    const sequences = [];
    const totals = { files: items.length, recognized: items.length - ignored.length, ignored: ignored.length,
      sequences: grouped.size, missing: 0, duplicates: 0, empty: 0, sizesChecked,
      warnings: 0, errors: 0, expected: 0, present: 0 };
    for (const group of grouped.values()) {
      const seq = sequence(group, rules);
      sequences.push(seq);
      totals.missing += seq.missing;
      totals.duplicates += seq.extra;
      totals.empty += seq.zero.length;
      totals.expected += seq.expected.count;
      totals.present += seq.present;
      for (const issue of seq.issues) totals[issue.severity === "error" ? "errors" : "warnings"]++;
    }
    const rank = { error: 0, warning: 1, ok: 2 };
    sequences.sort((a, b) => rank[a.status] - rank[b.status] || compare(a.label, b.label) || compare(a.key, b.key));
    const clean = !!sequences.length && !(totals.errors || totals.warnings || ignored.length);
    return { tool: "FrameWeft", version: VERSION, rules, totals, clean, sequences, ignored };
  }

  // Quoting alone does not stop spreadsheet applications interpreting names
  // as formulas. Numeric fields remain numbers, even for negative frame IDs.
  function safeLabel(s) {
    return /^[\s\uFEFF]*[=+\-@＝＋－＠]|^[\t\r\n]/.test(s) ? "'" + s : s;
  }

  function csv(value) {
    if (typeof value === "number") return String(value);
    const s = safeLabel(String(value ?? ""));
    return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
  }

  function manifest(result) {
    const rows = ["sequence,frame,path,status,last,step,count"];
    const add = (...fields) => rows.push(fields.map(csv).join(","));
    const compact = result.totals.missing > MAX_CSV_ROWS;
    for (const q of result.sequences) {
      const { step } = q.expected;
      let g = 0;
      function gapsBefore(f) {
        while (g < q.gaps.length && q.gaps[g].first < f) {
          const gap = q.gaps[g++];
          if (compact && gap.count > 1) {
            add(q.label, gap.first, "", "missing-range", gap.last, step, gap.count);
          } else {
            for (let i = gap.first; i <= gap.last; i += step) add(q.label, i, "", "missing", i, step, 1);
          }
        }
      }
      let prev;
      for (const file of q.files) {
        const f = file.frame;
        gapsBefore(f);
        const status = [];
        if (f === prev) status.push("duplicate");
        if (file.empty) status.push("empty");
        if (f < q.expected.first || f > q.bound) status.push("outside");
        else if ((f - q.expected.first) % step) status.push("off-step");
        add(q.label, f, file.path, status.join("+") || "present", f, step, 1);
        prev = f;
      }
      gapsBefore(Infinity);
    }
    for (const it of result.ignored) add("", "", it.path, "ignored-" + it.reason, "", "", 1);
    return rows.join("\r\n") + "\r\n";
  }

  function missingList(result) {
    return result.sequences.filter(q => q.missing)
      .map(q => safeLabel(q.label.replaceAll("\t", "\\t")) + "\t" + q.gaps.map(formatSpan).join(", ")).join("\n");
  }

  // Summarize at most 'limit' columns without enumerating absent frames.
  function timeline(q, limit = 96) {
    const { first, count, step } = q.expected;
    const n = Math.min(count, Math.max(1, Math.min(512, Math.floor(limit) || 1)));
    const bins = Array.from({ length: n }, (_, i) => {
      const a = Math.floor(count * i / n), b = Math.floor(count * (i + 1) / n);
      return { first: first + a * step, last: first + (b - 1) * step, step,
        count: b - a, missing: b - a, duplicates: 0, empty: 0, paths: [] };
    });
    let i = 0, prev;
    for (const f of q.files) {
      if (f.frame < first || f.frame > q.expected.last || (f.frame - first) % step) continue;
      while (i + 1 < n && bins[i].last < f.frame) i++;
      const bin = bins[i];
      if (f.frame !== prev) bin.missing--;
      else bin.duplicates++;
      if (f.empty) bin.empty++;
      if (bin.paths.length < 3) bin.paths.push(f.path);
      prev = f.frame;
    }
    return bins;
  }

  // Two sorted lists of disjoint intervals on the same grid. Splitting at
  // boundaries keeps comparisons proportional to runs, not the frame span.
  function subtract(source, exclude) {
    let cursor = 0;
    const out = [];
    for (const part of source) {
      let start = part.first;
      while (cursor < exclude.length && exclude[cursor].last < start) cursor++;
      for (let j = cursor; j < exclude.length && exclude[j].first <= part.last; j++) {
        const other = exclude[j];
        if (other.first > start) out.push(span(start, other.first - part.step, part.step));
        start = Math.max(start, other.last + part.step);
        if (start > part.last) break;
      }
      if (start <= part.last) out.push(span(start, part.last, part.step));
    }
    return out;
  }

  function compareScans(before, after) {
    const prior = new Map(before.sequences.map(s => [s.key, s]));
    const changes = [], unmatched = [];
    let recovered = 0, lost = 0, compared = 0;
    const count = list => list.reduce((n, r) => n + r.count, 0);
    for (const current of after.sequences) {
      const previous = prior.get(current.key);
      prior.delete(current.key);
      if (!previous || ["first", "last", "step"].some(k => previous.expected[k] !== current.expected[k])) {
        unmatched.push({ key: current.key, label: current.label, reason: previous ? "grid-changed" : "new-sequence",
          before: previous?.expected ?? null, after: current.expected });
        continue;
      }
      compared++;
      const fixed = subtract(previous.gaps, current.gaps);
      const newGaps = subtract(current.gaps, previous.gaps);
      recovered += count(fixed);
      lost += count(newGaps);
      if (fixed.length || newGaps.length) {
        changes.push({ key: current.key, label: current.label, fixed, newGaps });
      }
    }
    for (const prev of prior.values()) {
      unmatched.push({ key: prev.key, label: prev.label, reason: "removed-sequence",
        before: prev.expected, after: null });
    }
    return { compared, unpaired: unmatched.length, recovered, lost, changes, unmatched };
  }

  // Only ranges with a shared frame grid can be labelled recovered or newly missing.
  function comparisonCsv(delta) {
    const rows = ["sequence,status,first,last,step,count,previousGrid,currentGrid"];
    const add = (...fields) => rows.push(fields.map(csv).join(","));
    for (const row of delta.changes) {
      for (const [status, ranges] of [["recovered", row.fixed], ["new-gap", row.newGaps]]) {
        for (const range of ranges) {
          add(row.label, status, range.first, range.last, range.step, range.count, "", "");
        }
      }
    }
    for (const item of delta.unmatched) {
      add(item.label, item.reason, "", "", "", "",
        item.before ? formatSpan(item.before) : "", item.after ? formatSpan(item.after) : "");
    }
    return rows.join("\r\n") + "\r\n";
  }

  // Keep missing spans compact. A frame number with several files is safe to
  // schedule as empty only when every one is known to be zero bytes.
  function renderPlan(report) {
    const rows = [];
    const totals = { missing: 0, empty: 0, review: 0, unknown: 0, render: 0 };
    for (const q of report.sequences) {
      const { first, last, step } = q.expected;
      const empty = [], review = [];
      for (let i = 0; i < q.files.length;) {
        const f = q.files[i].frame, start = i;
        let allEmpty = true, unknown = false;
        do {
          const state = q.files[i++].empty;
          if (state !== true) allEmpty = false;
          if (state == null) unknown = true;
        } while (i < q.files.length && q.files[i].frame === f);
        if (f < first || f > last || (f - first) % step) continue;
        if (unknown) totals.unknown++;
        if (allEmpty) empty.push(f);
        else if (i - start > 1) review.push(f);
      }
      totals.missing += q.missing;
      totals.empty += empty.length;
      totals.review += review.length;
      const parts = [];
      function add(ranges, action, reason) {
        for (const range of ranges) parts.push({ sequence: q.label, action, reason, ...range });
      }
      add(q.gaps, "render", "missing");
      add(runs(empty, step), "render", "empty");
      add(runs(review, step), "review", "duplicate");
      parts.sort((a, b) => a.first - b.first);
      for (const part of parts) rows.push(part);
    }
    totals.render = totals.missing + totals.empty;
    return { totals, rows };
  }

  // Confine reuse candidates to a shared sequence identity and an identical grid.
  // Sweep over actual old files, preserving unobserved runs as compact ranges.
  function recoveryPlan(before, after, delta = compareScans(before, after)) {
    const totals = { candidate: 0, render: 0, review: 0 };
    const rows = [], prior = new Map(before.sequences.map(q => [q.key, q]));
    const skipped = delta.unmatched.map(item => ({ ...item }));
    for (const q of after.sequences) {
      const old = prior.get(q.key);
      if (!old || ["first", "last", "step"].some(k => old.expected[k] !== q.expected[k])) continue;
      const planned = renderPlan({ sequences: [q] });
      let i = 0;
      const files = old.files;
      for (const job of planned.rows) {
        const { first, last, step } = job;
        function put(action, previous, a, b, source = null) {
          if (b < a) return;
          const range = span(a, b, step);
          totals[action] += range.count;
          rows.push({ sequence: q.label, action, current: job.reason, previous, source, ...range });
        }
        if (job.action === "review") {
          put("review", "not-checked", first, last);
          continue;
        }
        let cursor = first;
        while (i < files.length && files[i].frame < first) i++;
        while (i < files.length && files[i].frame <= last) {
          const start = i, frame = files[i].frame;
          let allEmpty = true;
          do {
            if (files[i++].empty !== true) allEmpty = false;
          } while (i < files.length && files[i].frame === frame);
          if ((frame - first) % step) continue;
          put("render", "missing", cursor, frame - step);
          if (allEmpty) put("render", "empty", frame, frame);
          else if (i - start > 1) put("review", "duplicate", frame, frame);
          else if (files[start].empty == null) put("review", "size-unknown", frame, frame, files[start].path);
          else put("candidate", "nonempty", frame, frame, files[start].path);
          cursor = frame + step;
        }
        put("render", "missing", cursor, last);
      }
    }
    return { compared: delta.compared, totals, rows, skipped };
  }

  function recoveryCsv(plan) {
    const columns = ["sequence", "action", "current", "previous", "first", "last", "step", "count", "source"];
    const lines = [columns.join(",")];
    for (const row of plan.rows) lines.push(columns.map(key => csv(row[key])).join(","));
    for (const item of plan.skipped) {
      lines.push([item.label, "unpaired", item.reason, "", "", "", "", "", ""].map(csv).join(","));
    }
    return lines.join("\r\n") + "\r\n";
  }

  const MAX_BATCH_ROWS = 20000;
  function splitPlan(plan, size) {
    const chunk = option(size, 1, MAX_FRAME, null, "bad-chunk");
    if (chunk == null) return plan;
    const length = plan.rows.reduce((n, row) => n + (row.action === "review" ? 1 : Math.ceil(row.count / chunk)), 0);
    if (length > MAX_BATCH_ROWS) throw Error("too-many-batches");
    const rows = [];
    for (const r of plan.rows) {
      if (r.action === "review" || r.count <= chunk) { rows.push(r); continue; }
      for (let f = r.first; f <= r.last; f += chunk * r.step) {
        const end = Math.min(r.last, f + (chunk - 1) * r.step);
        rows.push({ ...r, ...span(f, end, r.step) });
      }
    }
    return { totals: { ...plan.totals }, rows };
  }

  function planCsv(plan) {
    const columns = ["sequence", "action", "reason", "first", "last", "step", "count"];
    const lines = [columns.join(",")];
    for (const row of plan.rows) lines.push(columns.map(k => csv(row[k])).join(","));
    return lines.join("\r\n") + "\r\n";
  }

  // A single folder's root is the scan boundary. Preserve its subdirectories.
  function layerState(files, i, j) {
    if (i === j) return "missing";
    for (let k = i; k < j; k++) {
      if (files[k].empty !== true)
        return j - i > 1 ? "duplicate" : files[k].empty === null ? "unknown" : "ready";
    }
    return "empty";
  }

  // Build one shared grid. Visit observed frames and boundaries, never the empty
  // space between them. A per-sequence automatic start can have a different phase.
  function coverage(report) {
    const { sequences, rules: { start, end, step } } = report;
    const layers = sequences.length;
    const plan = { layers, grid: null, totals: { ready: 0, review: 0, blocked: 0 }, longest: null, rows: [] };
    if (!layers) return plan;
    let low = Infinity, high = -Infinity;
    for (const q of sequences) { low = Math.min(low, q.min); high = Math.max(high, q.max); }
    const first = start ?? Math.min(low, end ?? low);
    const last = first + Math.floor(((end ?? Math.max(high, first)) - first) / step) * step;
    plan.grid = span(first, last, step);
    const byFrame = new Map();
    const blank = () => ({ missing: layers, empty: 0, duplicate: 0, unknown: 0 });
    for (const { files } of sequences) {
      for (let i = 0, j; i < files.length; i = j) {
        const f = files[i].frame;
        j = i + 1;
        while (j < files.length && files[j].frame === f) j++;
        if (f < first || f > last || (f - first) % step) continue;
        if (!byFrame.has(f)) byFrame.set(f, blank());
        const group = byFrame.get(f);
        group.missing--;
        const state = layerState(files, i, j);
        if (state !== "ready") group[state]++;
      }
    }
    function add(a, b, c) {
      if (a > b) return;
      const state = c.missing || c.empty ? "blocked" : c.duplicate || c.unknown ? "review" : "ready";
      let row = plan.rows.at(-1);
      const run = span(a, b, step);
      if (row && row.missing === c.missing && row.empty === c.empty &&
          row.duplicate === c.duplicate && row.unknown === c.unknown) {
        row.last = b;
        row.count += run.count;
      } else {
        row = { ...run, state, ...c };
        plan.rows.push(row);
      }
      plan.totals[state] += run.count;
      if (state === "ready" && row.count > (plan.longest?.count || 0)) plan.longest = row;
    }
    let cursor = first;
    for (const f of [...byFrame.keys()].sort((a, b) => a - b)) {
      if (cursor < f) add(cursor, f - step, blank());
      add(f, f, byFrame.get(f));
      cursor = f + step;
    }
    if (cursor <= last) add(cursor, last, blank());
    return plan;
  }

  // Counts can stay the same while the layer names change. Inspect an exact frame.
  function coverageAt(report, plan, frame) {
    const g = plan.grid;
    if (!g || !Number.isSafeInteger(frame) || frame < g.first || frame > g.last ||
        (frame - g.first) % g.step) throw Error("off-grid");
    const issues = [];
    for (const { label, files } of report.sequences) {
      let lo = 0, hi = files.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (files[mid].frame < frame) lo = mid + 1;
        else hi = mid;
      }
      let j = lo;
      while (j < files.length && files[j].frame === frame) j++;
      const reason = layerState(files, lo, j);
      if (reason !== "ready") issues.push({ label, reason });
    }
    return issues;
  }

  function coverageCsv(plan) {
    const lines = ["state,first,last,step,count,layers,missing,empty,duplicate,unknown"];
    for (const row of plan.rows) {
      lines.push([row.state, row.first, row.last, row.step, row.count, plan.layers,
        row.missing, row.empty, row.duplicate, row.unknown].map(csv).join(","));
    }
    return lines.join("\r\n") + "\r\n";
  }

  // Partition compact coverage intervals. A handle counts sampled positions,
  // so one handle at step 2 spans two frame numbers. Never clip to the scan.
  function cutPlan(plan, start, end, handles = 0) {
    if (!plan?.grid) throw Error("no-grid");
    const g = plan.grid, step = g.step;
    const a = option(start,-MAX_FRAME,MAX_FRAME,null,"bad-cut");
    const b = option(end,-MAX_FRAME,MAX_FRAME,null,"bad-cut");
    const n = option(handles,0,MAX_FRAME,null,"bad-handles");
    if (a == null || b == null || a > b) throw Error("bad-cut");
    if (n == null) throw Error("bad-handles");
    if ((a-g.first)%step || (b-g.first)%step) throw Error("cut-phase");
    const rows = [], parts = [];
    function part(zone, first, last) {
      if (first > last) return;
      const summary = { zone, ...span(first,last,step), ready:0, blocked:0, review:0, outside:0, firstIssue:null };
      function emit(lo,hi,state) {
        if (lo>hi) return;
        const row = { zone, ...span(lo,hi,step), state };
        const prev = rows.at(-1);
        if (prev?.zone===zone && prev.state===state && prev.last+step===lo) {
          prev.last=hi; prev.count+=row.count;
        } else rows.push(row);
        if (state!=="ready" && summary.firstIssue===null) summary.firstIssue=lo;
        summary[state]+=row.count;
      }
      emit(first,Math.min(last,g.first-step),"outside");
      for (const run of plan.rows) {
        if (run.first>last) break;
        if (run.last>=first) emit(Math.max(first,run.first),Math.min(last,run.last),run.state);
      }
      emit(Math.max(first,g.last+step),last,"outside");
      parts.push(summary);
    }
    part("head",a-n*step,a-step);
    part("cut",a,b);
    part("tail",b+step,b+n*step);
    const cutReady = parts.find(p=>p.zone==="cut").firstIssue === null;
    return { first:a, last:b, step, handles:n, layers:plan.layers, cutReady,
      ready:parts.every(p=>p.firstIssue===null), parts, rows };
  }
  function cutCsv(plan) {
    const lines = ["zone,state,first,last,step,count,layers"];
    for (const row of plan.rows) lines.push([row.zone,row.state,row.first,row.last,
      row.step,row.count,plan.layers].map(csv).join(","));
    return lines.join("\r\n") + "\r\n";
  }

  function relativeFiles(files) {
    return files.map(item => {
      const name = pathOf(item).replaceAll("\\", "/");
      return { path: name.slice(name.indexOf("/") + 1), size: item.size };
    });
  }

  return { cutPlan, cutCsv, coverage, coverageAt, coverageCsv, recoveryPlan, recoveryCsv, renderPlan, splitPlan, planCsv, relativeFiles, MAX_BATCH_ROWS,
    VERSION, MAX_FILES, MAX_FRAME, MAX_STEP, MAX_TEXT, MAX_CSV_ROWS, compareScans, comparisonCsv,
    parseFrameName, inferStep, settings, fromText, formatRange, formatSpan, analyze,
    manifest, missingList, timeline };
});
