// Read any delimited results file into tables with the line each row came
// from. Nothing is converted yet and nothing is dropped without a record.
import {fieldOf,headingKey,isTotal,lapHeading,roundHeading} from "./headings.js";

export const sectionColumn = "(section title)";

function decode(input, encoding, report) {
  if (typeof input === "string") {
    if (!input.isWellFormed()) throw Error("Expected valid Unicode text.");
    return {text:input.replace(/^\ufeff/,""),encoding:"text"};
  }
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
  if (!(bytes instanceof Uint8Array)) throw Error("Expected text or bytes.");
  const as = name => new TextDecoder(name,{fatal:true}).decode(bytes);
  if (encoding) {
    try { return {text:as(encoding),encoding}; }
    catch { throw Error("The file does not read as " + encoding + "."); }
  }
  const [a,b] = bytes;
  if ((a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff)) {
    const name = a === 0xff ? "utf-16le" : "utf-16be";
    return {text:as(name),encoding:name};
  }
  const head = bytes.subarray(0,2000);
  const zeros = [0,1].map(side => head.filter((byte,i) => byte === 0 && i % 2 === side).length);
  if (Math.max(...zeros) > head.length / 5) {
    const name = zeros[1] > zeros[0] ? "utf-16le" : "utf-16be";
    return {text:as(name),encoding:name};
  }
  try { return {text:as("utf-8"),encoding:"utf-8"}; } catch { /* An older encoding. */ }
  // Several encodings can read these bytes. A wrong pick changes names and
  // IDs, so show the guess and wait for a person to confirm it.
  let guess = "windows-1252", text;
  try {
    const japanese = as("shift_jis");
    const kana = japanese.match(/[\u3040-\u30ff\u4e00-\u9fff]/g)?.length ?? 0;
    const halfwidth = japanese.match(/[\uff61-\uff9f]/g)?.length ?? 0;
    if (kana > 3 && kana > halfwidth * 2) { guess = "shift_jis"; text = japanese; }
  } catch { /* Not Japanese. */ }
  report("error","encoding","This file is not UTF-8. It is shown as " + guess + ". Check the names and choose the encoding.",{value:guess});
  return {text:text ?? as(guess),encoding:guess};
}

function split(text, mark, limit = Infinity) {
  const rows = [], broken = [], n = text.length;
  let i = 0, line = 1;
  while (i < n && rows.length < limit) {
    const cells = [], start = line;
    for (;;) {
      let cell = "";
      if (text[i] === '"') {
        i++;
        for (;;) {
          const end = text.indexOf('"',i);
          if (end < 0) { broken.push(start); cell += text.slice(i); i = n; break; }
          cell += text.slice(i,end);
          i = end + 1;
          if (text[i] !== '"') break;
          cell += '"';
          i++;
        }
        for (let at = cell.indexOf("\n"); at >= 0; at = cell.indexOf("\n",at + 1)) line++;
      }
      const from = i;
      while (i < n && text[i] !== mark && text[i] !== "\n" && text[i] !== "\r") i++;
      cells.push(cell + text.slice(from,i));
      if (text[i] !== mark || i >= n) break;
      i++;
    }
    if (text[i] === "\r") i++;
    if (text[i] === "\n") i++;
    rows.push({line:start,cells:cells.map(cell => cell.trim())});
    line++;
  }
  return {rows,broken};
}

// The right separator gives many rows the same number of cells.
function separator(text) {
  let best = [",",0];
  for (const mark of [",",";","\t","|"]) {
    const counts = new Map();
    for (const {cells} of split(text,mark,60).rows) if (cells.length > 1) counts.set(cells.length,(counts.get(cells.length) ?? 0) + 1);
    for (const [width,rows] of counts) {
      const score = rows * Math.log2(width + 1);
      if (score > best[1]) best = [mark,score];
    }
  }
  return best[0];
}

const filled = cells => cells.filter(Boolean).length;
const numeric = cell => /^[+\-]?\d[\d.,:'"]*$/.test(cell);
const known = cell => Boolean(cell) && Boolean(fieldOf(cell) || lapHeading(cell) || roundHeading(cell));
const score = cells => new Set(cells.filter(known).map(headingKey)).size;
const isHeading = cells => score(cells) >= 2 && !cells.some(numeric);

function headingRow(rows, line, report) {
  if (line !== undefined) {
    const at = rows.findIndex(row => row.line === line);
    if (at < 0) throw Error("No row starts on line " + line + ".");
    return at;
  }
  const first = rows.findIndex(row => isHeading(row.cells));
  if (first >= 0 && first < 40) return first;
  // No familiar wording. Take the first row as wide as most of the table.
  const widths = new Map();
  for (const {cells} of rows) widths.set(filled(cells),(widths.get(filled(cells)) ?? 0) + 1);
  const usual = [...widths].sort((a,b) => b[1] - a[1] || b[0] - a[0])[0][0];
  const at = Math.max(0,rows.findIndex(row => filled(row.cells) >= usual));
  if (rows[at].cells.some(numeric))
    report("error","headings","Line " + rows[at].line + " looks like results, not column headings. Choose the heading line.",{line:rows[at].line});
  return at;
}

function makeHeaders(cells, body, report, line) {
  const used = new Set(), headers = [], width = Math.max(cells.length,...body.map(row => row.cells.length));
  for (let i = 0; i < width; i++) {
    const text = cells[i] ?? "";
    // A trailing separator adds a column with no heading and no values.
    if (!text && !body.some(row => row.cells[i])) { headers.push(null); continue; }
    let name = text || "Column " + (i + 1);
    for (let n = 2; used.has(name); n++) name = (text || "Column " + (i + 1)) + " (" + n + ")";
    if (text && name !== text) report("warning","repeated-heading","Two columns are headed " + text + ". The later one is shown as " + name + ".",{line,column:name});
    used.add(name);
    headers.push(name);
  }
  return headers;
}

export function readTables(input, {encoding,delimiter,headerLine,name} = {}) {
  const diagnostics = [];
  const report = (severity,code,message,where = {}) => diagnostics.push({severity,code,message,...(name !== undefined && {file:name}),...where});
  let {text,encoding:used} = decode(input,encoding,report);
  let offset = 0;
  const hint = /^"?sep=(.)"?[^\S\n]*\r?\n/i.exec(text);
  if (hint) { text = text.slice(hint[0].length); offset = 1; delimiter ??= hint[1]; }
  const mark = delimiter ?? separator(text);
  const {rows:all,broken} = split(text,mark);
  for (const row of all) row.line += offset;
  for (const line of broken) report("error","quote","A quoted cell that starts here never ends.",{line:line + offset});
  const rows = all.filter(row => filled(row.cells));
  const result = {name,encoding:used,delimiter:mark,tables:[],diagnostics};
  if (!rows.length) { report("error","empty","The file has no rows."); return result; }

  const start = headingRow(rows,headerLine,report);
  const skipped = rows.slice(0,start).map(row => ({...row,reason:"before-headings"}));
  const blocks = [];
  let block, title;
  // A single cell on its own line, not under the headings, titles what follows.
  if (start && filled(rows[start - 1].cells) === 1) title = rows[start - 1].cells.find(Boolean);
  function open(row) {
    const same = blocks.find(item => item.key === JSON.stringify(row.cells));
    if (same) { block = same; skipped.push({...row,reason:"repeated-headings"}); }
    else blocks.push(block = {key:JSON.stringify(row.cells),line:row.line,cells:row.cells,title,body:[]});
  }
  open(rows[start]);
  const wide = filled(rows[start].cells) >= 3;
  let pending;
  for (const row of rows.slice(start + 1)) {
    if (JSON.stringify(row.cells) === block.key || (headerLine === undefined && isHeading(row.cells))) {
      if (pending) { title = pending.cells.find(Boolean); skipped.push({...pending,reason:"section-title"}); pending = undefined; }
      open(row);
    } else if (wide && filled(row.cells) === 1 && !numeric(row.cells.find(Boolean))) {
      if (pending) skipped.push({...pending,reason:"note"});
      pending = row;
    } else if (isTotal(row.cells.find(Boolean))) {
      skipped.push({...row,reason:"total"});
      report("warning","total-row","Line " + row.line + " looks like a total and is left out.",{line:row.line});
    } else {
      if (pending) { title = pending.cells.find(Boolean); skipped.push({...pending,reason:"section-title"}); pending = undefined; }
      block.body.push({...row,title});
    }
  }
  if (pending) skipped.push({...pending,reason:"note"});

  for (const {line,cells,title:heading,body} of blocks) {
    const headers = makeHeaders(cells,body,report,line);
    const keep = headers.flatMap((header,i) => header === null ? [] : [i]);
    // Section titles inside one table separate its classes or heats.
    const sections = new Set(body.map(row => row.title));
    const titled = sections.size > 1;
    result.tables.push({
      name:heading ?? name ?? "", ...(name !== undefined && {file:name}), headerLine:line,
      headers:[...keep.map(i => headers[i]),...(titled ? [sectionColumn] : [])],
      rows:body.map(row => ({line:row.line,cells:[...keep.map(i => row.cells[i] ?? ""),...(titled ? [row.title ?? ""] : [])],
        ...(row.cells.length !== cells.length && {width:row.cells.length,expected:cells.length})}))
    });
  }
  result.tables = result.tables.filter(table => table.rows.length);
  if (!result.tables.length) report("error","empty","There are column headings but no results.");
  result.skipped = skipped.sort((a,b) => a.line - b.line);
  return result;
}
