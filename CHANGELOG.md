# Changelog

## Unreleased

- Export [ORR 0.11](README.md#format-compatibility) on request from the converter, command line and JavaScript API. The default stays ORR 0.7.
- Uses Open Race Record 0.11.0 for validation and the preview, with its viewer fixes.
- Explains how to bundle the API for [a page without `unsafe-eval`](README.md#javascript).

## 0.6.0

- Read exports from timing programs and spreadsheets. The [table of what it reads](README.md#what-it-reads) covers
  encodings, headings in eight languages, printed places, times and dates, title lines, several tables in one
  file, heats, lap and round columns, teams and car numbers.
- Added `readTables`, `suggestPlan` and `previewImport` for [importers](README.md#javascript). They report every
  problem with its line and column, before anything is saved, and trace each result to its rows. TypeScript declarations included.
- The converter page and command line use the new reader. `--check` lists problems without writing a file.
  Both now list every column with values that is left out.
- The command line and embedded element refuse to save while a problem needs fixing. They used to stop at the first one.
- `readCSV` and `convert` are unchanged, and presets saved by earlier versions still load.

## 0.5.0

- The browser converter, embedded importer, command line and JavaScript API now write ORR 0.7 by default. The sample race and season use the same format.
- For a reader that still needs ORR 0.6 or 0.5, select the version in the converter or set [the export version](README.md#format-compatibility) explicitly.

## 0.4.0

- Switched the default export to ORR 0.6 for single races and season collections.
- Added checks for ambiguous column mappings and conflicting output paths.

## 0.3.0

- Made ORR 0.5 the default for CSV exports.

## 0.2.0

- Added ORR 0.5 season calendars.

## 0.1.1

- Used the Open Race Record library for validation, ZIP archives and previews. Added sample CSV rows to the converter.

## 0.1.0

- Converted CSV and TSV results into race JSON files or season ZIPs.
