# Changelog

## 0.6.0 · 2027-01-02

- Check head handles, inclusive cut and tail handles separately over the compact coverage grid. Report outside, review and blocked intervals explicitly.
- Export a path-free edit CSV and use a cut-scoped strict check with JSON or CSV.

## 0.5.0 — 2027-01-01

- Find shared ready runs across every recognized sequence, check individual frames and export compact coverage CSV or JSON.
- Distinguish all-empty layers from duplicates and unknown sizes. Use a shared step without expanding gaps. Add 150 seeded comparisons with a per-frame reference.

## 0.4.0 — 2027-01-01

- Compare an earlier render against missing, zero-byte and conflicting frames in the current pass. Preview candidates, needed renders and manual checks. Export recovery CSV or comparison JSON.
- Keep unmatched grids separate, preserve compact gaps and check old sizes before suggesting a source.
- Skip directory junctions during the CLI walk and verify the plan against a seeded frame-by-frame reference.

## 0.3.0 — 2027-01-01

- Preview and export missing, all-empty and review-only duplicate frame ranges. Split render jobs by frame count, with a bounded output size.
- Add `--format plan` and optional `--chunk` to the CLI. Keep explicitly stepped and very large ranges compact.
- Compare two single-folder selections by relative path in the browser, matching CLI behavior even when pass folders have different names.
- Add seeded per-frame reference checks, manual-review fixtures and CLI regression tests.

## 0.2.0

- Compare two frame lists or render folders in the CLI using `--compare`.
- Export changed frame ranges to CSV in both the browser and the CLI. JSON includes reasons and grids for unpaired sequences.
- Added a two-pass example and regression tests for signed frame numbers, missing shots and recovered empty files.

## 0.1.0

- Added an offline browser app and a dependency-free Node.js CLI.
- Added grouping by relative directory, literal prefix, suffix and extension.
- Added missing-frame, duplicate, empty-file, padding, ordering, cadence and bounds checks.
- Added a timeline that keeps very large ranges bounded in memory.
- Added CSV manifests, JSON reports and a missing-frame list.
- Added English and Simplified Chinese UI text.
- Added a single-file build with an explicit content security policy.
- Added a deterministic test suite with seeded random checks and a 100,000-file case.
