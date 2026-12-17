# CSV to ORR

Turn CSV or TSV race results into [Open Race Record](https://robertgentel.github.io/open-race-record/spec/guide.html) files. One race downloads as JSON. Multiple races download as a season ZIP with a calendar, one file per race and checksums.

**[Open the converter](https://robertgentel.github.io/csv-to-orr/)** · [Try a sample CSV](examples/kart-league.csv) · [View on npm](https://www.npmjs.com/package/csv-to-orr)

Your files stay on your device. To work offline, download [the standalone page](https://raw.githubusercontent.com/robertgentel/csv-to-orr/main/dist/index.html) and open it in a modern browser.

## Try a conversion

1. Choose **Kart League** or **Spring Open** in the converter, or drop in your own files.
2. Open **Review columns** to check the matches. Save a preset if you use the same headings every week.
3. Review the race preview and any warnings, then download the result. Choose **Season ZIP** to include a calendar even for a single race.

| Example | What to look for | Expected output |
| --- | --- | --- |
| [Kart League CSV](examples/kart-league.csv) | Six drivers linked across 16 races and 80 finishes | [Season ZIP](examples/kart-league.orr.zip) |
| [Spring Open CSV](examples/club.csv) | Two classes, tied places, a retirement, a non-starter and a disqualification | [Race JSON](examples/club.orr.json) |

Spring Open uses custom headings. The example button loads the [column preset](examples/club.mapping.json) for you. If you open the CSV yourself, load that preset and set the sport to `karting`.

## Prepare your results

Use one row per entrant, race and class. This example has two races on the same day. The race ID keeps them separate and the racer ID links each driver across both races.

```csv
Date,Race ID,Class,Racer ID,Name,Place
2026-04-12,morning,Open,club:7,Avery,1
2026-04-12,morning,Open,club:9,Lee,2
2026-04-12,afternoon,Open,club:9,Lee,1
2026-04-12,afternoon,Open,club:7,Avery,DNF
```

Use UTF-8 with unique headings and commas, semicolons or tabs as separators. Multiple files form one table and must have the same headings in the same order.

If several headings match a field, choose one in **Review columns** or supply a preset. Each column can fill only one field. Invalid UTF-8 stops the import so a broken character cannot change a racer ID.

| Columns | How the converter uses them |
| --- | --- |
| Race ID, Date, Race name | Rows with the same race ID belong together. Without an ID, each date (`YYYY-MM-DD`) defines a race. Without either, all rows form one race. Race names are optional. |
| Class | Each class gets a separate finish order. |
| Racer ID, Name, Callsign | A stable ID links results across races. Without one, each row gets a separate identity, even when names match. Names and callsigns are optional. |
| Place, Status | Places start at 1. Ties share a place. Use `finished`, `DNS`, `DNF`, `DQ`, `DSQ` or `NC` in either column. |
| Laps, Total seconds, Points | Enter a whole lap count, elapsed time in decimal seconds or a numeric score. Lap counts and times must be at least zero. Negative points are allowed. Blank cells stay empty. |

Each row needs at least one result value. The converter preserves recorded results and marks finish orders as unpublished. It never infers places from times, awards points or reconstructs heats.

IDs such as `club:7` are preserved. For plain IDs such as `7`, the converter uses the series name to keep separate clubs' IDs distinct. Use the same series name for files that share an ID system. If two different IDs would produce the same reference in one import, conversion stops. For a series called Club, this includes `7` and `csv:Club/7`.

## Command line

Use Node.js 22.12 or newer. Download the [Kart League CSV](examples/kart-league.csv) and run these commands in the same folder.

```sh
npm install csv-to-orr
npx csv-to-orr kart-league.csv --series "Fictional Kart League" --sport karting -o season.orr.zip
```

Use `--mode auto` (the default), `race` or `season` to choose the output. The command refuses to overwrite existing files. Save column choices with `--save-preset mapping.json` and reuse them with `--preset mapping.json`.

## JavaScript

```js
import { readFile, writeFile } from "node:fs/promises";
import { readCSV, convert, downloadData } from "csv-to-orr";

const csv = readCSV(await readFile("kart-league.csv"));
const result = convert(csv, csv.mapping, {
  series: "Fictional Kart League",
  sport: "karting"
});
for (const warning of result.warnings) console.warn(warning);

const { name, data } = await downloadData(result);
await writeFile(name, data, { flag: "wx" });
```

`readCSV` accepts UTF-8 bytes or text and returns the headers, rows in `data` and a suggested mapping. A `null` mapping means several headings matched. Set the field to one heading or delete it to skip that field. To use custom headings, replace `csv.mapping` with a preset such as `{ date: "Day", ref: "Member", position: "Rank" }`. Unmapped columns are ignored.

`convert` returns `races`, `season` and `warnings`. The `series` option names the season calendar. `downloadData(result, mode)` returns a filename and a `Uint8Array` using the same output modes as the command line.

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

All exports default to **ORR 0.7**. For older readers, choose **0.6 (legacy)** or **0.5 (legacy)** under **ORR version**, pass `--orr-version 0.6` or `--orr-version 0.5` on the command line, or use `convert(csv, csv.mapping, { orrVersion: "0.6" })` or `{ orrVersion: "0.5" }` in JavaScript.

Season ZIPs support up to 4,094 races. Both the compressed and expanded archive must fit within 64 MiB.

[Changelog](https://github.com/robertgentel/csv-to-orr/blob/main/CHANGELOG.md) · [Report an issue](https://github.com/robertgentel/csv-to-orr/issues)

## Related projects

- [Open Race Record](https://robertgentel.github.io/open-race-record/spec/guide.html) documents the format. Drop a race JSON file into the [ORR viewer](https://robertgentel.github.io/open-race-record/demo/) to inspect the results.
- [RaceRank Lab](https://madlab.github.io/RaceRank-Lab/) compares rating models on your season ZIP.

Created by [Robert Gentel](https://madlab.com/is/robertgentel) with support from [MadLab](https://madlab.com).
