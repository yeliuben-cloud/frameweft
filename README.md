# FrameWeft

FrameWeft checks image sequences before a render handoff. It runs locally, has no runtime dependencies, and ships as a browser app plus a Node.js CLI.

[Try the single-file app](https://github.com/yeliuben-cloud/frameweft/releases/latest/download/FrameWeft.html) · [Download the v0.1.0 release](https://github.com/yeliuben-cloud/frameweft/releases/tag/v0.1.0) · [中文说明](README.zh-CN.md)

![FrameWeft sequence coverage preview](preview.svg)

## What it checks

- Missing frame ranges, including explicit first and last bounds
- Duplicate frame numbers and empty files
- Mixed zero-padding and backward steps in a pasted list
- Unexpected cadence and numbers outside the selected range
- Several shots in one folder, grouped by directory, literal prefix, suffix and extension
- CSV manifests, JSON reports and a compact missing-frame list

The default frame step is 1. Set it to 2 for an every-other-frame render. The report keeps the observed cadence visible, so a sparse sequence is not silently treated as complete.

## Privacy

FrameWeft reads file names, relative paths and file sizes supplied by the browser. It never decodes pixels, uploads media, contacts a network service or changes the original files. A pasted list has no file-size information, so the empty-file count is shown as a dash. Review paths before sharing an exported report.

## Browser app

Open index.html or the released FrameWeft.html in a browser. The released file embeds the CSS and JavaScript and can run offline.

Use the file chooser for a set of files, the folder chooser for relative paths, or the paste dialog for a one-name-per-line list. The visual timeline summarizes long ranges without enumerating an absent billion-frame span.

## Node.js CLI

Node.js 20 or newer is supported.

~~~
node cli.cjs --dir renders --start 1001 --end 1100 --step 1
node cli.cjs --format gaps names.txt
node cli.cjs --format csv names.txt > manifest.csv
node cli.cjs --format json -
node cli.cjs --strict --dir renders
~~~

The --strict flag exits with status 1 when the report contains a warning, an ignored name or an error. Invalid arguments and unreadable UTF-8 input exit with status 2.

## Development

~~~
node --test test.cjs
node build.cjs dist/FrameWeft.html
~~~

The test suite covers deterministic scans, seeded random comparisons, a 100,000-file input, CLI behavior and the reproducible single-file build.

## Naming rule

The last run of digits before the extension is the frame number. Directory, literal text before and after that run, and the lower-cased extension form the sequence key. This keeps forest_v03.1001.exr and forest_v03.1002.exr together while keeping forest_v04 separate. Paste a normalized list when a pipeline uses a different naming rule.

## Research notes

The scope was informed by [fileseq](https://github.com/justinfx/fileseq) and [DJV issue #489](https://github.com/grizzlypeak3d/DJV/issues/489). FrameWeft is a handoff check and does not replace a viewer or render manager.

## License

MIT
