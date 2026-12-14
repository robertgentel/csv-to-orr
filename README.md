# CSV to ORR

[Try the converter](https://robertgentel.github.io/csv-to-orr/)

Convert a table of finish results to [Open Race Record](https://github.com/robertgentel/open-race-record) 0.4. Each row is one entrant's result in one class of one race.

## Install

Use Node 22.12 or newer. Install a local release tarball with `npm install ./csv-to-orr-0.1.0.tgz`. After a GitHub release, use `npm install github:robertgentel/csv-to-orr#v0.1.0`. The package exports a JavaScript API, an embeddable element, an offline HTML page and the `csv-to-orr` command.

## JavaScript

```js
import { readCSV, convert, downloadData } from "csv-to-orr";
import { readFile, writeFile } from "node:fs/promises";

const csv = readCSV(await readFile("results.csv", "utf8"));
const result = convert(csv, csv.mapping, {series: "Hill Cup", sport: "karting"});
for (const warning of result.warnings) console.warn(warning);
const {name, data} = await downloadData(result, "season");
await writeFile(name, data, {flag: "wx"});
```

`readCSV(text)` returns headers, rows in `data`, and a suggested mapping. Pass a preset instead of `csv.mapping` to override it. `convert` returns races, a season and warnings. `downloadData` returns a filename and a Uint8Array. Its optional output mode accepts `auto`, `race` or `season`.

## Browser

Open [dist/index.html](dist/index.html) from the downloaded project in a modern browser, or serve that folder over HTTPS or localhost. All processing happens locally. Try the included sample season, or select your files, review the matched columns and choose Download. Save a preset to reuse those column choices in either interface.

## Sample season

[Download the Fictional Kart League CSV](examples/kart-league.csv). The original RaceRank Lab season includes 80 finishes across 16 race days. The added racer_id column keeps all six drivers linked across rounds. [Expected ORR season](examples/kart-league.orr.zip).

[Club results](examples/club.csv) show two classes, tied finishes, a non-starter, a retirement, a disqualification and times in seconds. Use the [column preset](examples/club.mapping.json) and set sport to karting. [Expected ORR race](examples/club.orr.json).

## Command line

```sh
npx csv-to-orr examples/kart-league.csv --series "Fictional Kart League" --sport karting -o kart-league.orr.zip
npx csv-to-orr examples/club.csv --preset examples/club.mapping.json --sport karting -o club.orr.json
```

Run these from a checkout after `npm ci`, replacing `npx csv-to-orr` with `node cli.js`, or use the installed command with your own files. Use `--save-preset mapping.json` to save a mapping. Multiple files form one dataset. Use identical headers in the same order. Files alone do not define race boundaries. The CLI refuses to overwrite existing files. Use `--mode auto` (default), `race` or `season`. A single race exports as JSON by default. A season ZIP contains a collection manifest with SHA-256 checksums, a season and one file per race.

## Columns

Use UTF-8 comma, semicolon or tab separated files with unique headings. A preset maps field keys to exact headings, for example `{"date":"Day","ref":"Member","name":"Driver","position":"Rank"}`. Unmapped columns are ignored.

- `event` groups by race ID. Otherwise each distinct `date` (YYYY-MM-DD) defines a race. Without either column every row belongs to one race. Use explicit IDs for multiple races on a day. `title` supplies an optional event name.
- `group` separates classes. `ref` links entrants across events. Namespaced refs such as `club:47` are preserved. Other IDs use a CSV namespace scoped by series. Use a distinct series name for each independent ID system. Names and callsigns are optional. Without a ref, each row gets a distinct local ID.
- `position` starts at 1. Ties share a number. `status` accepts finished, DNS, DNF, DQ, DSQ and NC, also accepted in place of a number. `laps` is a count, `seconds` is total time in decimal seconds and `points` is numeric. Each row needs at least one result value. Blank cells stay absent.
- The converter builds finish classifications with `published: false`. It does not infer positions from times, calculate championship points or reconstruct heats. RaceRank Lab needs stable refs and two or more placed competitors per field. Model comparisons need five or more race days.
- The browser and CLI validate generated races and seasons against the bundled schemas. ORR 0.4.2 accepts ID-only events and participants. For ORR 0.4.1 compatibility include an event name, date and sport plus a name, callsign or ref for every participant. The converter warns if these are missing. See [ORR package](https://www.npmjs.com/package/open-race-record). Schema checks and import consistency checks cover the generated fields. The upstream Python validator provides additional checks.

## Embed the importer

Import `csv-to-orr/element` in your browser bundle or copy `dist/csv-to-orr.js` to your site. To locate the assets from Node, use `import.meta.resolve("csv-to-orr/element")` or `import.meta.resolve("csv-to-orr/standalone")`. It includes the parser, schema checks, sample data, styles and dependency notices. Each instance has its own shadow DOM. Serve over HTTPS or localhost for the Web Crypto checksums.

```html
<script defer src="./csv-to-orr.js"></script>
<csv-to-orr action-label="Use season" season-only></csv-to-orr>
<script>
  document.querySelector("csv-to-orr").addEventListener("orr-ready", event => {
    const file = event.detail.file;
    // Pass this File to the same loader as an ORR file selected from disk.
    console.log(file.name, file.type, file.size);
  });
</script>
```

Set attributes before mounting. Without `action-label` the component offers downloads only. With it, the extra button emits a bubbling `orr-ready` event with an ORR File. Use `season-only` with that button to always create a collection ZIP, even for one race. Otherwise the chosen output format determines whether the file is JSON or ZIP. No CSV data is sent to a server.

## Development

Run `npm ci`, `npm test` and `npm run build`. The generated files in `dist/` ship in the GitHub package so consumers can install from a tag without running a build. Refresh both assets after any source or schema change.

## Demo site

Run `npm ci`, `npm test` and `npm run build`. Serve `dist/` with
`python3 -m http.server 8080 --directory dist` and open http://localhost:8080/.
The standalone page and the embeddable element share the same importer. Choose
Kart League for a season or Spring Open for a race with custom headers. Spring
Open applies its preset when loaded from the example button. When importing the
downloaded CSV manually, use the linked club preset above.

The `open-race-record` npm dependency supplies validation, writing, season archives
and the preview viewer. Update its pinned version and rebuild both browser assets
together. The browser bundle works offline without fetching packages at runtime.
Season ZIPs have a 64 MiB limit on compressed and expanded sizes and allow up to
4,094 races plus the season and manifest.

Each push to `main` runs **Publish converter demo**. GitHub Actions tests and
builds the converter before deploying only `dist/` to GitHub Pages. You can
also run the workflow manually from `main`. npm releases are separate.
