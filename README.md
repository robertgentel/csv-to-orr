# CSV to ORR

Turn CSV or TSV race results into [Open Race Record](https://robertgentel.github.io/open-race-record/spec/guide.html) files. One race downloads as JSON. Multiple races download as a season ZIP with a calendar, one file per race and checksums.

**[Open the converter](https://robertgentel.github.io/csv-to-orr/)** · [Try a sample CSV](examples/kart-league.csv) · [View on npm](https://www.npmjs.com/package/csv-to-orr)

Your files stay on your device. To work offline, download [the standalone page](https://raw.githubusercontent.com/robertgentel/csv-to-orr/main/dist/index.html) and open it in a modern browser.

## Try a conversion

1. Choose **Kart League** or **Spring Open** in the converter, or drop in your own files.
2. Open **Review columns** to check the matches. Save a preset if you use the same headings every week.
3. Work through anything marked **Fix** or **Check**, review the race preview, then download the result. Choose **Season ZIP** to include a calendar even for a single race.

| Example | What to look for | Expected output |
| --- | --- | --- |
| [Kart League CSV](examples/kart-league.csv) | Six drivers linked across 16 races and 80 finishes | [Season ZIP](examples/kart-league.orr.zip) |
| [Spring Open CSV](examples/club.csv) | Two classes, tied places, a retirement, a non-starter and a disqualification | [Race JSON](examples/club.orr.json) |

Spring Open uses custom headings. The example button loads the [column preset](examples/club.mapping.json) for you. If you open the CSV yourself, load that preset and set the sport to `karting`.

## What it reads

Open an export from a timing program or a spreadsheet. The converter suggests what each
column holds. You confirm it, and nothing is saved while something still needs a decision.

| In the file | How it is read |
| --- | --- |
| Commas, semicolons, tabs, pipes or a `sep=` line | Detected |
| UTF-8 and UTF-16 | Detected |
| Windows-1252, Shift JIS and other older encodings | Shown with a guess. You choose the encoding before saving, because a wrong one changes names. |
| Headings in English, German, French, Spanish, Italian, Portuguese, Dutch or Japanese | Matched. Any other heading can be matched by hand. |
| Title lines, repeated headings, section titles, totals and notes | Kept out of the results. A section title becomes the class. |
| Several tables in one file | Choose one |
| `1st`, `T2`, `=2`, `2.`, `P1` | Places. Ties share a place. |
| `DNF`, `DNS`, `DSQ`, `NC`, `Ret` and similar words, in the place, time or status column | Status. `DNQ` and `WD` have no exact ORR status, so they become `nc` and keep the printed word. |
| `1:23.456`, `1:02:03.4`, `83,456`, `01'23"456`, `3/43.130` | Times, with laps where given |
| `+1.234`, `+1 Lap` | Worked out from the winner’s result. The printed cell is kept too. |
| `12.4.2026`, `April 12, 2026`, `2026-04-12T18:30Z` | Dates. For `04/05/2026` you choose the order unless another row settles it. |
| One row per heat or per lap, lap columns such as `Lap 1`, round columns such as `R1` | Heats and laps. Say whether round columns hold places, points, times or laps. |
| First and last name columns, car numbers such as `007`, teams with members | Kept as printed |

Every column with values that is left out is listed, so a result never goes missing quietly.
The converter also warns about signs of a wrong match, such as places that start again from 1
or a lower place with a shorter time. It never infers places from times or awards points.

Racers are never joined because they share a name. Each racer ID links one person across races, and
without one each race lists its own racers. When a file has one row per heat or lap and neither an ID nor
a car number, you say whether the same name is one racer in that race. For plain IDs such as `7`, the series name keeps separate clubs apart, so use the
same series name for files that share an ID system. IDs such as `club:7` are kept as they are.

Without a race ID, each date is one race. Without either, the whole file is one race. Multiple
files form one table and need the same headings in the same order.

Heading names for common timing programs are partly from memory. If an export from yours doesn’t
match, [open an issue](https://github.com/robertgentel/csv-to-orr/issues) with its heading row and a made-up result.

## Command line

Use Node.js 22.12 or newer. Download the [Kart League CSV](examples/kart-league.csv) and run these commands in the same folder.

```sh
npm install csv-to-orr
npx csv-to-orr kart-league.csv --series "Fictional Kart League" --sport karting -o season.orr.zip
```

Use `--mode auto` (the default), `race` or `season` to choose the output. The command refuses to overwrite existing files. Save column choices with `--save-preset mapping.json` and reuse them with `--preset mapping.json`.

Add `--check` to list problems without writing anything. Each one names its file, line and column.
If one name is one racer across heats, add `--match-names`. Use `--encoding windows-1252` for an older file and `--table 2` to choose another table.

## JavaScript

Use the same three steps in your own importer. Nothing touches the file system, network or page,
and every step returns plain data that can cross to a worker.

```js
import { readFile, writeFile } from "node:fs/promises";
import { readTables, suggestPlan, previewImport, downloadData } from "csv-to-orr";

const file = readTables(await readFile("kart-league.csv"), { name: "kart-league.csv" });
const [table] = file.tables;
const plan = suggestPlan(table);
const preview = previewImport(table, plan, { series: "Fictional Kart League", sport: "karting" });

for (const { severity, message, line, column } of [...file.diagnostics, ...preview.diagnostics])
  console.log(severity, line ?? "", column ?? "", message);
if (preview.ok && !file.diagnostics.some(row => row.severity === "error")) {
  const { name, data } = await downloadData(preview);
  await writeFile(name, data, { flag: "wx" });
}
```

1. **`readTables(input, options)`** takes text or bytes. It returns the `encoding`, `delimiter`,
   `tables`, `skipped` lines with reasons, and `diagnostics`. Set `encoding`, `delimiter` or `headerLine` to
   override what it found.
2. **`suggestPlan(table)`** returns a plan you can show, edit and save as JSON. `null` marks a choice
   for a person, such as two columns that could both be the place.
3. **`previewImport(tables, plan, options)`** returns `races`, `season`, all `diagnostics` and `ok`. Rows with
   an error are left out of the preview and block `ok`. `sources` links each result to its lines in the file.

A plan holds `columns` (a heading for each of the [`fields`](convert.d.ts)), `decimal`, `dateOrder`, `lapColumns`,
`rounds`, `lapTimes`, `matchNames` and `keep`. Use `keep` for columns to store as printed. A diagnostic has a `severity`, a
stable `code`, an English `message`, and where they apply a `file`, `line`, `column`, `field` and `value`. To translate
a message, use the `code` with `reason`, which names why a cell was refused, and `values`, which holds any count, status or racer it mentions.

50,000 rows take about two seconds, so run a large import in a worker. Validation builds code at run
time, so a page with a strict content security policy needs `unsafe-eval` for it. To avoid that, bundle the
JavaScript API yourself and alias `open-race-record/data` to `open-race-record/data/precompiled`. The bundle is
about 160 KB larger compressed.

### Strict conversion

`readCSV` and `convert` remain for files you prepare yourself. They accept UTF-8 and one row per
racer, race and class, and throw at the first problem.

```js
import { readCSV, convert } from "csv-to-orr";

const csv = readCSV("Name,Place\nAvery,1\nLee,DNF");
const { races, season, warnings } = convert(csv, csv.mapping, { series: "Club" });
```

A `null` mapping means several headings matched. Set the field to one heading or delete it to
skip that field. Places start at 1, dates use `YYYY-MM-DD` and times are decimal seconds.

## Embed the converter

Import `csv-to-orr/element` in your browser bundle or copy [csv-to-orr.js](dist/csv-to-orr.js) to your site. Serve it over HTTPS or localhost so the browser can calculate season checksums.

```html
<script defer src="./csv-to-orr.js"></script>
<csv-to-orr action-label="Use season" season-only></csv-to-orr>
<script>
  document.querySelector("csv-to-orr").addEventListener("orr-ready", event => {
    const file = event.detail.file;
    console.log(file.name, file.type, file.size);
  });
</script>
```

By default the element offers downloads. Set `action-label` to add a button that sends the converted `File` to your app in a bubbling `orr-ready` event. Add `season-only` to always deliver a ZIP, including when the element offers downloads alone. Set the attributes before mounting the element.

## Format compatibility

All exports default to **ORR 0.7**, which every reader from 0.7 on accepts. For the latest format choose **0.11**, once every program that reads the files supports it. For older readers, choose **0.6 (legacy)** or **0.5 (legacy)** under **ORR version**, pass `--orr-version 0.11`, `0.6` or `0.5` on the command line, or set `orrVersion: "0.6"` in the options of `previewImport` or `convert`.

Season ZIPs support up to 4,094 races. Both the compressed and expanded archive must fit within 64 MiB.

[Changelog](https://github.com/robertgentel/csv-to-orr/blob/main/CHANGELOG.md) · [Report an issue](https://github.com/robertgentel/csv-to-orr/issues)

## Related projects

- [Open Race Record](https://robertgentel.github.io/open-race-record/spec/guide.html) documents the format. Drop a race JSON file into the [ORR viewer](https://robertgentel.github.io/open-race-record/demo/) to inspect the results.
- [RaceRank Lab](https://madlab.github.io/RaceRank-Lab/) compares rating models on your season ZIP.

Created by [Robert Gentel](https://madlab.com/is/robertgentel) with support from [MadLab](https://madlab.com).
