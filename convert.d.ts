import type { Race, DocumentRecord } from "open-race-record/data";

export type OrrVersion = "0.11" | "0.7" | "0.6" | "0.5";
export type Severity = "error" | "warning" | "info";
export type Field = "event" | "title" | "date" | "group" | "heat" | "ref" | "number" | "name" | "firstName" | "lastName" |
  "callsign" | "team" | "members" | "position" | "classPosition" | "start" | "status" | "laps" | "seconds" | "bestLap" |
  "points" | "lapNumber" | "lapTime";

/** One thing to fix, check or know, with its place in the file. */
export interface Diagnostic {
  severity: Severity;
  /** Stable name for this kind of problem, such as "bad-position". */
  code: string;
  /** Ready to show to a person. */
  message: string;
  file?: string;
  /** Line in the original file, counting from 1. */
  line?: number;
  column?: string;
  field?: Field;
  value?: string;
  /** Why a cell was refused, such as "not-a-place". */
  reason?: string;
  /** Other facts the message mentions. Translate from code, reason, value and these. */
  values?: {count?: number; status?: string; racer?: string};
  race?: string;
  class?: string;
  heat?: string;
}

export interface Row { line: number; cells: string[]; width?: number; expected?: number }
export interface Table { name: string; file?: string; headerLine: number; headers: string[]; rows: Row[] }
export interface OpenedFile {
  name?: string;
  encoding: string;
  delimiter: string;
  tables: Table[];
  /** Lines that are not results, and why they were left out. */
  skipped?: Array<Row & {reason: "before-headings" | "repeated-headings" | "section-title" | "total" | "note"}>;
  diagnostics: Diagnostic[];
}

/** What each column holds. Plain JSON, so it can be saved as a preset. null marks a choice for a person. */
export interface ImportPlan {
  columns: Partial<Record<Field, string | null>>;
  decimal?: "." | "," | null;
  dateOrder?: "dmy" | "mdy" | null;
  /** Columns that each hold one lap time. */
  lapColumns?: string[];
  /** Columns that each hold one round or heat, and what their cells mean. */
  rounds?: {columns: string[]; value: "position" | "points" | "time" | "laps" | null};
  /** Whether lap rows give each lap's own time or the time since the start. */
  lapTimes?: "lap" | "elapsed";
  /** For heat or lap rows without a racer ID or number: is one name one racer? null asks a person. */
  matchNames?: boolean | null;
  /** Columns to store as printed, without interpretation. */
  keep?: string[];
}

export interface ImportOptions { series?: string; sport?: string; orrVersion?: OrrVersion }
export interface SourceRow {
  file?: string; line: number; lines: number[]; race: string; class?: string; heat?: string; participant: string;
}
export interface ImportPreview {
  /** True when nothing needs fixing. Save only then. */
  ok: boolean;
  /** Races built from the rows without errors. */
  races: Race[];
  season?: DocumentRecord;
  diagnostics: Diagnostic[];
  /** The rows behind each result. */
  sources: SourceRow[];
  warnings: string[];
}

/** Every field a column can fill, with an English label. */
export const fields: Record<Field, string>;
export const orrVersions: OrrVersion[];
export const defaultOrrVersion: OrrVersion;
export function readTables(input: string | Uint8Array | ArrayBuffer,
  options?: {encoding?: string; delimiter?: string; headerLine?: number; name?: string}): OpenedFile;
export function suggestPlan(table: Table): ImportPlan;
export function previewImport(tables: Table | Table[], plan?: ImportPlan, options?: ImportOptions): ImportPreview;
export function downloadData(result: {races: object[]; season?: object}, mode?: "auto" | "race" | "season"):
  Promise<{name: string; data: Uint8Array}>;

export type ColumnMapping = Partial<Record<"date" | "event" | "title" | "group" | "ref" | "name" | "callsign" | "position" |
  "status" | "laps" | "seconds" | "points", string | null>>;
export interface ParsedCSV { headers: string[]; data: string[][]; mapping: ColumnMapping }
export const columns: Record<keyof ColumnMapping, string[]>;
export function decodeUTF8(input: string | Uint8Array): string;
/** Strict reader for a file prepared to the documented template. Throws on the first problem. */
export function readCSV(input: string | Uint8Array): ParsedCSV;
/** Strict converter for readCSV. Throws on the first problem. */
export function convert(csv: ParsedCSV, mapping?: ColumnMapping, options?: ImportOptions):
  {races: Race[]; season: DocumentRecord; warnings: string[]};
