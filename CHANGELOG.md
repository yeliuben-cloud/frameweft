# Changelog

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
