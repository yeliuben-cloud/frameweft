#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const F = require("./core.js");

const usage = [
  "FrameWeft · check a folder or a UTF-8 list of filenames",
  "  node cli.cjs --dir renders --start 1001 --end 1100 --step 1",
  "  node cli.cjs --format csv names.txt > manifest.csv",
  "  node cli.cjs --format gaps -",
  "  node cli.cjs --compare before.txt after.txt --format changes",
  "  node cli.cjs --compare first-pass --dir second-pass --start 1 --end 120",
  "",
  "  --dir PATH     Walk a folder recursively, skipping symbolic links",
  "  --compare OLD  Compare a prior list (folder when --dir is used) with this scan",
  "  --start N      Expected first frame in each sequence",
  "  --end N        Inclusive upper bound",
  "  --step N       Frame increment, default 1",
  "  --format F     summary, gaps, csv, json or changes (CSV of differences)",
  "  --strict       Exit 1 for a current issue, ignored name or unmatched sequence",
  "  -              Read a name list from stdin. No image files are decoded."
].join("\n") + "\n";

function argumentsFor(argv) {
  const flags = { format: "summary", strict: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--strict") flags.strict = true;
    else if (["--format", "--dir", "--start", "--end", "--step", "--compare"].includes(arg)) {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw Error("Missing argument for " + arg);
      if (arg === "--compare" && flags.compare) throw Error("Choose one baseline");
      flags[arg.slice(2)] = value;
    } else if (arg === "-" || !arg.startsWith("-")) {
      if (flags.file !== undefined) throw Error("Choose one input");
      flags.file = arg;
    } else throw Error("Unknown option " + arg);
  }
  if (flags.dir && flags.file !== undefined) throw Error("Choose a directory or a list");
  if (!["summary", "gaps", "csv", "json", "changes"].includes(flags.format)) throw Error("Unknown output format");
  if (flags.format === "changes" && !flags.compare) throw Error("Use --compare with --format changes");
  if (flags.compare && ["csv", "gaps"].includes(flags.format)) throw Error("Choose summary, json or changes to compare");
  if (flags.compare === "-" && (flags.dir || !flags.file || flags.file === "-"))
    throw Error("Only one list can use stdin");
  return flags;
}

function scan(root) {
  if (!fs.lstatSync(root).isDirectory()) throw Error("Expected a directory");
  const stack = [""], rows = [];
  let length = 0;
  while (stack.length) {
    const relative = stack.pop();
    const dir = fs.opendirSync(path.join(root, relative));
    try {
      let item;
      while ((item = dir.readSync())) {
        const name = path.join(relative, item.name);
        if (item.isSymbolicLink()) continue;
        if (item.isDirectory()) { stack.push(name); continue; }
        if (!item.isFile()) continue;
        const stat = fs.lstatSync(path.join(root, name));
        if (!stat.isFile()) continue;
        if (rows.length >= F.MAX_FILES) throw Error("too-many-files");
        length += name.length;
        if (length > F.MAX_TEXT) throw Error("text-limit");
        rows.push({ path: name, size: stat.size });
      }
    } finally { dir.closeSync(); }
  }
  return rows;
}

async function readList(file) {
  const stream = !file || file === "-" ? process.stdin : fs.createReadStream(file);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  for await (const chunk of stream) {
    text += decoder.decode(chunk, { stream: true });
    if (text.length > F.MAX_TEXT) throw Error("text-limit");
  }
  return F.fromText(text + decoder.decode());
}

async function main(argv) {
  if (argv.includes("--help") || argv.includes("-h") || (!argv.length && process.stdin.isTTY))
    return process.stdout.write(usage);
  const opts = argumentsFor(argv);
  const rules = F.settings({ ...opts, checkOrder: !opts.dir });
  if (!opts.dir && !opts.file && process.stdin.isTTY) throw Error("Supply --dir, a list or -");
  let baseline;
  if (opts.compare) {
    const previous = opts.dir ? scan(opts.compare) : await readList(opts.compare);
    if (!previous.length) throw Error("No input files in baseline");
    const report = F.analyze(previous, rules);
    if (!report.sequences.length) throw Error("No numbered sequences in baseline");
    // Drop file-level details before loading another large render pass.
    baseline = { sequences: report.sequences.map(({ key, label, expected, gaps }) => ({ key, label, expected, gaps })) };
  }
  const rows = opts.dir ? scan(opts.dir) : await readList(opts.file);
  if (!rows.length) throw Error("No input files");
  const result = F.analyze(rows, rules);
  const delta = baseline && F.compareScans(baseline, result);
  if (delta) result.comparison = delta;
  const r = result.totals;
  let output;
  if (opts.format === "json") output = JSON.stringify(result) + "\n";
  else if (opts.format === "changes") output = F.comparisonCsv(delta);
  else if (opts.format === "csv") output = F.manifest(result);
  else if (opts.format === "gaps") {
    output = F.missingList(result);
    if (output) output += "\n";
  } else {
    const lines = [r.files + " files · " + r.sequences + " sequences · " +
      r.missing + " missing · " + r.duplicates + " duplicate · " +
      (r.sizesChecked ? r.empty + " empty" : "sizes unavailable") + " · " + r.ignored + " ignored"];
    for (const s of result.sequences) {
      const issues = s.issues.map(x => x.code + "=" + x.value).join(" ");
      lines.push([s.status.toUpperCase(), s.label, F.formatSpan(s.expected), issues].filter(Boolean).join("\t"));
    }
    if (delta) {
      lines.push(delta.compared + " compared · " + delta.recovered + " recovered · " +
        delta.lost + " newly missing · " + delta.unpaired + " unmatched");
      for (const { label, fixed, newGaps } of delta.changes) {
        if (fixed.length) lines.push("RECOVERED\t" + label + "\t" + fixed.map(F.formatSpan).join(", "));
        if (newGaps.length) lines.push("NEW-GAP\t" + label + "\t" + newGaps.map(F.formatSpan).join(", "));
      }
      for (const { label, reason } of delta.unmatched) lines.push(reason.toUpperCase() + "\t" + label);
    }
    output = lines.join("\n") + "\n";
  }
  process.stdout.write(output);
  if (opts.strict && (!result.clean || delta?.unpaired)) process.exitCode = 1;
}
main(process.argv.slice(2)).catch(error => {
  console.error("FrameWeft: " + error.message);
  process.exitCode = 2;
});
