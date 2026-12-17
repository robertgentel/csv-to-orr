# Changelog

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
