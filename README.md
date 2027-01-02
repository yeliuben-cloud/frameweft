# FrameWeft

FrameWeft checks image sequences before a render handoff. It runs locally, has no runtime dependencies, and ships as a browser app plus a Node.js CLI.

[Try the single-file app](https://github.com/yeliuben-cloud/frameweft/releases/latest/download/FrameWeft.html) · [Download the v0.6.0 release](https://github.com/yeliuben-cloud/frameweft/releases/tag/v0.6.0) · [中文说明](README.zh-CN.md)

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

Use the file chooser for a set of files, the folder chooser for relative paths, or the paste dialog for a one-name-per-line list. Selecting or dropping a single folder removes its top-level name, so passes stored in differently named root folders can be compared. Dropping several folders preserves their names. The visual timeline summarizes long ranges without enumerating an absent billion-frame span.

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

## Which frames have every layer?

Open **Layer coverage**. In the sample, all four sequences are checked together. 41 frames have a known nonempty file in each layer. Select the run at 1021 to find the empty lighting pass. Inspect 1026 for a duplicate. The longest ready run is 1001–1011.

~~~sh
node cli.cjs --dir shot --start 1001 --end 1100 --format coverage > coverage.csv
~~~

Import one shot at a time. Every recognized sequence is required, including those outside the search filter. An entirely absent layer has no filenames to identify it. The shared grid starts at the earliest observed frame unless specified. It advances by `step` through the last requested or observed frame, rounding down to a grid point. Pin both ends for a production check. This grid is independent of per-sequence automatic starts.

- `blocked` means at least one layer is missing or all its copies are empty.
- `review` means there is a duplicate or an unknown size, with no blocked layer. A pasted name has unknown size.
- `ready` requires exactly one known nonempty file per layer. File contents and image quality are unchecked.

CSV omits paths. Counts are affected layers per frame. Neighboring samples with identical counts share a row even if the affected layers differ. Inspect any frame to see the actual names. JSON adds `coverage` with the grid, totals, runs and earliest longest ready run. In `--format coverage`, `--strict` also exits 1 on any review or blocked frame. Run comparisons separately.

## Can this cut go to editorial?

Expand **Layer coverage** in the sample. **Cut and handles** starts on frames 1003–1009 with two extra samples at each end. Increase the handles to 3. The cut still passes, but the head now includes frame 1000 (outside the scan) and the tail needs 1012 (missing). Select **Inspect 1012** to locate the layer.

```sh
node cli.cjs examples/after.txt --cut 1002 1004 --handles 1 --format cut
node cli.cjs --dir shot --cut 1003 1009 --handles 2 --format json --strict
```

Use inclusive in and out points on the scan grid. Handles count samples per side, so `--step 2 --handles 3` adds six frame numbers on each side. The default CLI handle count is zero. The browser starts with up to two on either side of a cut inside the longest ready span.

CSV groups consecutive samples by `head`, `cut` or `tail` and by state. Name-only inputs cannot confirm sizes. Positions beyond the scan are `outside` even when the folder may contain those frames. Extend the scan to check them.

With `--cut`, `--strict` checks only the requested cut **and** handles. JSON keeps the whole scan plus `cut.cutReady` (edit alone) and `cut.ready` (including handles). Choose a single shot and verify the layer list first. A completely absent layer cannot be inferred. The check does not decode pixels.

## Plan the next render

Expand **Re-render plan** under the scan totals. The sample has five missing frame numbers, one all-empty frame and one duplicate to review. Set **Max frames per job** to 2 and export the plan. The gap 1012–1014 becomes two jobs, 1012–1013 and 1014.

```sh
node cli.cjs examples/after.txt --format plan
node cli.cjs --dir renders --start 1001 --end 1100 --step 2 --format plan --chunk 12 > plan.csv
```

| Action | Reason | Rule |
| --- | --- | --- |
| `render` | `missing` | No file has the expected frame number. |
| `render` | `empty` | Every copy of that number is known to be zero bytes. |
| `review` | `duplicate` | Multiple copies exist and at least one has a nonzero or unknown size. |

Only `render` rows count towards the re-render total. Filename lists cannot establish file size. Unknown sizes never trigger empty-file jobs. Off-step and out-of-range numbers remain in the scan report. The plan covers all sequences in the current scan, independent of search and issue filters. Check the scan report for other problems before handing off the CSV.

`first` and `last` are inclusive. `count` measures actual frames at the indicated `step`. The default keeps each run compact. `--chunk N` splits render runs only, keeps review rows intact and rejects plans above 20,000 split-output rows. Increase the batch size or omit `--chunk` for very long spans. `--format plan` works on one scan and preserves `--strict` behavior. No files are changed or submitted to a renderer.

## Did the re-render fix the shot?

The example has two passes of the same shot. Paste [before.txt](examples/before.txt) and then [after.txt](examples/after.txt) into the browser using **Paste list** twice. Use **Export changes CSV** to save the changed ranges. The command line produces the same rows.

```sh
node cli.cjs --compare examples/before.txt examples/after.txt
node cli.cjs --compare examples/before.txt examples/after.txt --format changes > changes.csv
node cli.cjs --compare pass1 --dir pass2 --start 1001 --end 1100 --format json
```

| Sequence | Recovered | Newly missing |
| --- | --- | --- |
| `city/glow.{frame}.exr` | 1002–1003 | 1005 |
| `city/matte.{frame}.png` | None | None |

The old list or folder follows `--compare`. Use `--dir` for two folders, matched relative to their roots. Only one list may read standard input with `-`. Set both bounds if edge frames may be missing. Both scans use the same step and bounds. Without explicit bounds, each sequence uses its own visible endpoints.

A changed frame grid, a new sequence or a removed sequence appears under `comparison.unmatched` in JSON. These do not count as gains or losses. The changes CSV has one row per changed range or unmatched sequence. Unchanged pairs produce no rows. The JSON `clean` flag describes the current scan. In comparison mode `--strict` also fails on unmatched sequences. A recovered number may still have an empty file, so check the current scan for size and duplicate issues. Use `--format csv` or `--format gaps` without `--compare` for a single scan.

## Can I recover a frame from the previous pass?

Select the old folder, then the current folder with **Choose folder**. Open **Recovery from prior pass** and check each path before copying anything yourself. The first eight rows are shown, with all rows in the CSV. For the CLI, run either example below.

```sh
node cli.cjs --compare old-pass --dir current-pass --start 1001 --end 1100 --format recovery
node cli.cjs --compare examples/before.txt examples/after.txt --format recovery
```

| Action | What to do |
| --- | --- |
| `candidate` | The current frame is missing or all copies are empty. Exactly one nonempty prior file exists. Check its version, pixels, naming and settings before reuse. |
| `render` | No prior file exists on that frame or every prior copy is empty. |
| `review` | A prior size is unknown, there are conflicting prior copies, or a current duplicate might already be usable. |
| `unpaired` | The sequence key or frame grid differs. These sequences stay out of frame totals. |

The list example marks 1005 as `review` because a name alone cannot establish size. A single current file of unknown size is treated as present. Report JSON in comparison mode includes `recovery` with frame counts, rows and skipped sequences. CSV paths are spreadsheet-escaped. Review paths before sharing, especially for pasted absolute paths. Nothing is copied or overwritten. The tool cannot detect corrupt pixels or incompatible renders.

## Development

~~~
node --test test.cjs recovery.test.cjs coverage.test.cjs cut.test.cjs
node build.cjs dist/FrameWeft.html
~~~

The test suite covers deterministic scans, seeded random comparisons, a 100,000-file input, CLI behavior and the reproducible single-file build.

## Naming rule

The last run of digits before the extension is the frame number. Directory, literal text before and after that run, and the lower-cased extension form the sequence key. This keeps forest_v03.1001.exr and forest_v03.1002.exr together while keeping forest_v04 separate. Paste a normalized list when a pipeline uses a different naming rule.

## Research notes

The scope was informed by [fileseq](https://github.com/justinfx/fileseq) and [DJV issue #489](https://github.com/grizzlypeak3d/DJV/issues/489). FrameWeft is a handoff check and does not replace a viewer or render manager.

## License

MIT
