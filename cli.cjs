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
  "",
  "  --dir PATH     Walk a folder recursively, skipping symbolic links",
  "  --start N      Expected first frame in each sequence",
  "  --end N        Inclusive upper bound",
  "  --step N       Frame increment, default 1",
  "  --format F     summary, gaps, csv or json",
  "  --strict       Exit 1 for a warning, ignored input or error",
  "  -              Read a name list from stdin. No image files are decoded."
].join("\n") + "\n";

function argumentsFor(argv) {
  const flags = { format: "summary", strict: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--strict") flags.strict = true;
    else if (["--format", "--dir", "--start", "--end", "--step"].includes(arg)) {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw Error("Missing argument for " + arg);
      flags[arg.slice(2)] = value;
    } else if (arg === "-" || !arg.startsWith("-")) {
      if (flags.file !== undefined) throw Error("Choose one input");
      flags.file = arg;
    } else throw Error("Unknown option " + arg);
  }
  if (flags.dir && flags.file !== undefined) throw Error("Choose a directory or a list");
  if (!["summary", "gaps", "csv", "json"].includes(flags.format)) throw Error("Unknown output format");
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
  const rows = opts.dir ? scan(opts.dir) : await readList(opts.file);
  if (!rows.length) throw Error("No input files");
  const result = F.analyze(rows, rules);
  const r = result.totals;
  let output;
  if (opts.format === "json") output = JSON.stringify(result) + "\n";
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
    output = lines.join("\n") + "\n";
  }
  process.stdout.write(output);
  if (opts.strict && !result.clean) process.exitCode = 1;
}
main(process.argv.slice(2)).catch(error => {
  console.error("FrameWeft: " + error.message);
  process.exitCode = 2;
});
