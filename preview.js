// Turn tables into ORR records without saving anything. Every problem is
// collected with its place in the file, and every result keeps its source line.
import {validate} from "open-race-record/data";
import {fields as allFields,fieldOf,keptFields,lapHeading,roundHeading,headingKey} from "./headings.js";
import {readPlace,readStatus,readNumber,readCount,readLaps,readTime,readDate} from "./values.js";
import {sectionColumn} from "./table.js";

export const fields = Object.fromEntries(Object.entries(allFields)
  .filter(([field]) => !keptFields.includes(field)).map(([field,{label}]) => [field,label]));
const resultFields = ["position","classPosition","status","laps","seconds","bestLap","points","lapTime"];
const roundValues = ["position","points","time","laps"];
const statusOnly = /^[-–—]+$/;
// The reason a cell was refused, as a stable name an application can translate.
const reasonOf = message => message.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const encode = text => encodeURIComponent(text);
const attempt = read => { try { return read(); } catch { return null; } };

function decimalOf(table, points) {
  let dots = 0, commas = 0, dotGroups = 0, commaGroups = 0;
  for (const {cells} of table.rows) for (const [i,cell] of cells.entries()) {
    const match = /^\+?(?:\d+[:'])*\d+([.,])(\d+)$/.exec(cell);
    if (!match) continue;
    const grouped = i === points && match[2].length === 3;
    if (match[1] === ".") grouped ? dotGroups++ : dots++;
    else grouped ? commaGroups++ : commas++;
  }
  if (commas && !dots) return ",";
  if (dots || !(dotGroups || commaGroups)) return ".";
  // "1.250" points alone could be 1250 or one and a quarter.
  return null;
}

// Does the column hold what its heading suggests? "Finish" can be a time.
function plausible(field, values, rows, decimal, heading) {
  if (!values.length) return false;
  const share = test => values.filter(value => attempt(() => test(value)) != null).length / values.length >= .5;
  switch (field) {
    case "start": return share(value => readPlace(value)?.position);
    case "position": case "classPosition": {
      if (!share(readPlace)) return false;
      const places = values.map(value => attempt(() => readPlace(value))?.position).filter(Boolean);
      return !places.length || places.includes(1) || Math.max(...places) <= Math.max(rows,3) * 3;
    }
    case "number": return share(value => /^[a-z]{0,2}\d{1,5}[a-z]?$/i.test(value) || null);
    case "date": return share(value => readDate(value));
    case "laps": return share(value => readLaps(value,decimal));
    case "lapNumber": return share(value => readCount(value,decimal));
    case "points": return share(value => readNumber(value,decimal));
    case "seconds": return share(value => readTime(value,decimal)) &&
      (headingKey(heading) !== "total" || values.some(value => /[:.,']/.test(value)));
    case "bestLap": case "lapTime": return share(value => readTime(value,decimal));
    default: return true;
  }
}

// With one row per heat or lap, something has to say which rows are one racer.
// An ID or a car number does. A name alone does not, so a person decides.
function namesDecide({columns = {}}, headers) {
  const has = field => headers.includes(columns[field]);
  return (has("heat") || has("lapTime")) && !has("ref") && !has("number");
}
function repeatsNames({columns}, tables) {
  const seen = new Set();
  for (const {headers,rows} of tables) {
    const at = ["event","date","group","name","firstName","lastName","callsign","team"].map(field => headers.indexOf(columns[field]));
    for (const {cells} of rows) {
      const key = JSON.stringify(at.map(i => cells[i]));
      if (seen.has(key)) return true;
      seen.add(key);
    }
  }
  return false;
}

export function suggestPlan(table) {
  const {headers,rows} = table;
  const column = header => rows.map(row => row.cells[headers.indexOf(header)]).filter(Boolean);
  const candidates = new Map(), lapColumns = [], roundColumns = [], keep = [];
  for (const header of headers) {
    const field = fieldOf(header.replace(/ \(\d+\)$/,""));
    if (field && keptFields.includes(field)) keep.push(header);
    else if (field) candidates.set(field,[...(candidates.get(field) ?? []),header]);
    else if (lapHeading(header)) lapColumns.push(header);
    else if (roundHeading(header)) roundColumns.push(header);
  }
  const points = candidates.get("points");
  const decimal = decimalOf(table,points?.length === 1 ? headers.indexOf(points[0]) : -1);
  const columns = {};
  for (const [field,found] of candidates) {
    const fit = found.filter(header => plausible(field,column(header),rows.length,decimal ?? ".",header));
    // Several columns fit. null asks for a choice.
    if (fit.length) columns[field] = fit.length === 1 ? fit[0] : null;
  }
  // Beside a first name, a "Name" column holds the family name.
  if (columns.firstName && columns.name && columns.lastName === undefined) {
    columns.lastName = columns.name;
    delete columns.name;
  }
  if (headers.includes(sectionColumn)) {
    const titles = column(sectionColumn);
    const field = titles.length && titles.every(title => roundHeading(title)) ? "heat" : "group";
    if (columns[field] === undefined) columns[field] = sectionColumn;
  }
  const plan = {columns,decimal};
  if (keep.length) plan.keep = keep;
  if (lapColumns.length) plan.lapColumns = lapColumns;
  if (roundColumns.length) plan.rounds = {columns:roundColumns,value:null};
  if (columns.date && column(columns.date).some(value => attempt(() => readDate(value))?.unclear)) {
    // One date with a day above 12 settles the rest of the column.
    const orders = new Set(column(columns.date).map(value => /^(\d{1,2})[-/](\d{1,2})[-/]\d/.exec(value))
      .filter(Boolean).map(([,a,b]) => Number(a) > 12 ? "dmy" : Number(b) > 12 ? "mdy" : null).filter(Boolean));
    plan.dateOrder = orders.size === 1 ? [...orders][0] : null;
  }
  if (namesDecide(plan,headers) && repeatsNames(plan,[table])) plan.matchNames = null;
  if (columns.lapTime && columns.lapNumber) {
    const times = new Map();
    const who = columns.ref ?? columns.name ?? columns.callsign ?? columns.number;
    const at = header => header ? headers.indexOf(header) : -1;
    for (const {cells} of rows) {
      const seconds = attempt(() => readTime(cells[at(columns.lapTime)],decimal ?? "."))?.seconds;
      const key = JSON.stringify([cells[at(who)],cells[at(columns.heat)],cells[at(columns.event)]]);
      if (seconds != null) times.set(key,[...(times.get(key) ?? []),seconds]);
    }
    const runs = [...times.values()].filter(run => run.length > 1);
    plan.lapTimes = runs.length && runs.every(run => run.every((time,i) => !i || time > run[i - 1]) && run[1] > run[0] * 1.6) ? "elapsed" : "lap";
  }
  return plan;
}

function checkPlan(plan, headers, report) {
  const problem = (code,message,where) => report("error",code,message,where);
  const used = new Map(), index = {};
  function use(header, field) {
    if (!headers.includes(header)) return problem("unknown-column","The plan names a column that is not in this file.",{column:String(header)});
    if (used.has(header)) return problem("column-used-twice","A column can fill only one field.",{column:header});
    used.set(header,field);
    return headers.indexOf(header);
  }
  for (const [field,header] of Object.entries(plan.columns ?? {})) {
    if (header === undefined || header === "") continue;
    if (!Object.hasOwn(fields,field)) problem("unknown-field","The plan names a field that does not exist.",{value:field});
    else if (header === null) problem("choose-column","Several columns could be " + fields[field] + ". Choose one or skip it.",{field});
    else index[field] = use(header,field);
  }
  const lapColumns = (plan.lapColumns ?? []).map(header => ({header,at:use(header,"lapColumns"),lap:Number(lapHeading(header)) || undefined}));
  const rounds = plan.rounds ? plan.rounds.columns.map(header => ({header,at:use(header,"rounds")})) : [];
  if (rounds.length && !roundValues.includes(plan.rounds.value))
    problem("choose-rounds","Say whether " + plan.rounds.columns.join(", ") + " hold places, points, times or laps, or leave them out.",{column:plan.rounds.columns[0]});
  const keep = (plan.keep ?? []).map(header => ({header,at:use(header,"keep")}));
  if (plan.decimal === null) problem("choose-decimal","A number such as 1.250 could be 1250. Choose the decimal mark.");
  if (plan.dateOrder === null) problem("choose-date-order","A date such as 04/05/2026 could be April or May. Choose the order.",{column:plan.columns.date});
  if (!resultFields.some(field => index[field] !== undefined || plan.columns?.[field] === null) && !lapColumns.length && !rounds.length)
    problem("no-result-column","Match at least one column that holds a result.");
  return {index,used,lapColumns,rounds,keep};
}

const round = value => Math.round(value * 1e6) / 1e6;

export function previewImport(input, plan, {series = "CSV import",sport = "",orrVersion = "0.7"} = {}) {
  const tables = Array.isArray(input) ? input : [input];
  const diagnostics = [], sources = [];
  const report = (severity,code,message,where = {}) => {
    const {file,...rest} = where;
    diagnostics.push({severity,code,message,...(file !== undefined && {file}),...rest});
  };
  const finish = (races = [],season) => ({ok:!diagnostics.some(row => row.severity === "error"),races,season,diagnostics,sources,
    warnings:diagnostics.filter(row => row.severity === "warning").map(row => row.message)});
  if (!tables.length || !tables[0]) { report("error","empty","There are no results to import."); return finish(); }
  const {headers} = tables[0];
  plan ??= suggestPlan(tables[0]);
  for (const table of tables) if (JSON.stringify(table.headers) !== JSON.stringify(headers))
    report("error","different-headings","Files imported together need the same headings in the same order.",{file:table.file});
  const seriesId = encode(series.trim());
  if (!seriesId) report("error","series","Enter a series name.");
  if (sport && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(sport)) report("error","sport","Sport must use lowercase letters, digits and hyphens.",{value:sport});
  const {index,used,lapColumns,rounds,keep} = checkPlan(plan,headers,report);
  if (diagnostics.length) return finish();

  const byName = namesDecide(plan,headers);
  if (byName && plan.matchNames !== true && (plan.matchNames !== false || index.lapTime !== undefined) && repeatsNames(plan,tables)) {
    report("error","choose-same-racer","The same name is in several rows and there is no racer ID or number. Say whether one name is one racer, or match an ID.",
      {field:"name",column:plan.columns.name ?? plan.columns.callsign});
    return finish();
  }

  headers.forEach((header,at) => {
    if (used.has(header)) return;
    const count = tables.reduce((sum,{rows}) => sum + rows.filter(row => row.cells[at]).length,0);
    if (count) report("warning","unmatched-column","The column " + header + " is left out. " + count + (count === 1 ? " cell has a value." : " cells have values."),{column:header,values:{count}});
  });

  const decimal = plan.decimal ?? ".", events = new Map(), rawRefs = new Map();
  const lapRows = index.lapTime !== undefined;
  const byHeat = index.heat !== undefined || lapRows;
  // "10" beside "1L" could mean one lap or one lap behind.
  const mixedLaps = index.laps !== undefined && tables.some(({rows}) => rows.some(row => /^\d+$/.test(row.cells[index.laps])));
  let kept = 0, computed = 0;

  for (const table of tables) for (const row of table.rows) {
    const place = {...(table.file !== undefined && {file:table.file}),line:row.line};
    let bad = false;
    function fail(code, message, field, value, reason) {
      bad = true;
      report("error",code,message,{...place,...(field && {field,column:headers[index[field]]}),...(value !== undefined && {value}),...(reason && {reason})});
    }
    const get = field => index[field] === undefined ? "" : row.cells[index[field]];
    function read(field, parse) {
      const value = get(field);
      if (!value) return;
      try { return parse(value); }
      catch (error) { fail("bad-" + field,error.message + ".",field,value,reasonOf(error.message)); }
    }
    if (row.width > row.expected) { fail("extra-cells","This row has more cells than headings. A name containing the separator needs quotes."); continue; }
    if (row.width < row.expected) report("warning","missing-cells","This row has fewer cells than headings.",place);

    const printed = {};
    for (const {header,at} of keep) if (row.cells[at]) { printed[header] = row.cells[at]; kept++; }
    const date = read("date",value => {
      const result = readDate(value,plan.dateOrder);
      if (result?.unclear) throw Error("Choose whether the day or the month comes first");
      return result?.date;
    });
    const event = get("event"), title = get("title"), group = get("group"), heat = get("heat");
    for (const field of ["event","group","heat"]) if (index[field] !== undefined && !get(field)) fail("missing-" + field,"This row has no " + fields[field].toLowerCase() + ".",field);
    if (index.event === undefined && index.date !== undefined && !get("date")) fail("missing-date","This row has no date. Match a race ID to group undated results.","date");

    // Who
    const number = get("number"), callsign = get("callsign"), team = get("team");
    let name = get("name") || [get("firstName"),get("lastName")].filter(Boolean).join(" ");
    const members = get("members").split(/\s*[/;,&+|]\s*|\s+-\s+/).filter(Boolean);
    const teamEntry = Boolean(team && !name && !callsign);
    if (teamEntry) name = team;
    const raw = get("ref");
    const ref = raw ? (/^[a-z0-9_-]+:.+/.test(raw) ? raw : "csv:" + seriesId + "/" + encode(raw)) : undefined;
    if (ref) {
      if (rawRefs.has(ref) && rawRefs.get(ref) !== raw) fail("racer-id","Two racer IDs would become the same reference. Use one ID format.","ref",raw);
      else rawRefs.set(ref,raw);
    }
    const identity = ref ?? (byHeat && (!byName || plan.matchNames) ? JSON.stringify([number,name,callsign]) : Symbol());
    if (byHeat && !ref && !name && !callsign && !number) fail("no-racer","This row names no racer.");

    // What
    const result = {}, statuses = new Set();
    function status(found, field) {
      statuses.add(found.status);
      if (!found.printed) return;
      printed[headers[index[field]]] = found.printed;
      report("warning","near-status",found.printed + " has no exact status in ORR. It is stored as " + found.status.toUpperCase() + " with the printed word.",
        {...place,field,column:headers[index[field]],value:found.printed,values:{status:found.status}});
    }
    const useClass = index.classPosition !== undefined && index.group !== undefined;
    const placeField = useClass || index.position === undefined ? "classPosition" : "position";
    const found = read(placeField,readPlace);
    if (found?.position) result.position = found.position;
    if (found?.status) status(found,placeField);
    if (useClass && get("position")) printed[headers[index.position]] = get("position");
    const state = read("status",value => {
      const code = readStatus(value) ?? (statusOnly.test(value) ? undefined : null);
      if (code === null) throw Error("Not a known status");
      return code;
    });
    if (state) status(state,"status");
    let gap, down;
    const laps = read("laps",value => {
      const lap = readLaps(value,decimal);
      if (lap.worded && mixedLaps) throw Error("Write a plain lap count, or +1 for one lap behind");
      if (lap.down === undefined) return lap.laps;
      down = lap.down;
      printed[headers[index.laps]] = value;
    });
    if (laps !== undefined) result.lap_count = laps;
    const time = read("seconds",value => readTime(value,decimal));
    if (time?.status) status(time,"seconds");
    if (time?.seconds !== undefined) result.total_time = time.seconds;
    if (time?.laps !== undefined) {
      if (result.lap_count !== undefined && result.lap_count !== time.laps) fail("lap-count","The lap counts in this row differ.","seconds",get("seconds"));
      result.lap_count = time.laps;
    }
    if (time?.gap !== undefined || time?.down !== undefined) {
      gap = time.gap;
      down ??= time.down;
      printed[headers[index.seconds]] = get("seconds");
    }
    const start = read("start",readPlace);
    if (start?.position) result.start = start.position;
    const best = read("bestLap",value => readTime(value,decimal));
    if (best?.seconds !== undefined) result.marks = {best_lap:best.seconds};
    const points = read("points",value => readNumber(value,decimal));
    if (points !== undefined) result.points = points;
    if (statuses.size > 1) fail("two-statuses","This row has two different statuses: " + [...statuses].join(" and ").toUpperCase() + ".",undefined,[...statuses].join(" "));
    if (statuses.size) result.status = [...statuses][0];
    const lapTimes = [];
    for (const {header,at,lap} of lapColumns) {
      const value = row.cells[at];
      if (!value) continue;
      try {
        const {seconds} = readTime(value,decimal) ?? {};
        if (seconds !== undefined) lapTimes.push({lap,time:seconds});
      } catch (error) { bad = true; report("error","bad-lap",error.message + ".",{...place,column:header,value,reason:reasonOf(error.message)}); }
    }
    if (lapRows) {
      const seconds = read("lapTime",value => readTime(value,decimal))?.seconds;
      const lap = read("lapNumber",value => readCount(value,decimal));
      if (seconds !== undefined) lapTimes.push({lap,time:seconds});
    }
    const roundResults = [];
    for (const {header,at} of rounds) {
      const value = row.cells[at];
      if (!value) continue;
      try {
        const kind = plan.rounds.value;
        const read = kind === "position" ? readPlace(value) : kind === "time" ? readTime(value,decimal) :
          readStatus(value) ?? (kind === "points" ? {points:readNumber(value,decimal)} : {lap_count:readCount(value,decimal)});
        if (!read) continue;
        const {position,status,seconds,points,lap_count} = read;
        const cell = Object.fromEntries(Object.entries({position,status,total_time:seconds,points,lap_count}).filter(([,item]) => item !== undefined));
        if (Object.keys(cell).length) roundResults.push([header,cell]);
      } catch (error) { bad = true; report("error","bad-round",error.message + ".",{...place,column:header,value,reason:reasonOf(error.message)}); }
    }
    const hasResult = Object.keys(result).some(key => key !== "start") || gap !== undefined || down !== undefined;
    if (!bad && !hasResult && !lapTimes.length && !roundResults.length) fail("no-result","This row has no result in the matched columns.");
    if (bad) continue;

    // Where
    const id = encode(event || date || "race");
    if (!events.has(id)) events.set(id,{event:{id},people:new Map(),tables:new Map(),heats:new Map()});
    const race = events.get(id);
    for (const [key,value] of Object.entries({name:title,date,sport})) {
      if (!value) continue;
      if (race.event[key] && race.event[key] !== value) fail("race-details","One race has two values for its " + key + ". Use distinct race IDs.",key === "name" ? "title" : key,value);
      else race.event[key] = value;
    }
    if (!race.people.has(identity)) race.people.set(identity,{id:"p" + (race.people.size + 1),ref});
    const person = race.people.get(identity);
    const details = {name,callsign,number,...(team && !teamEntry && {team})};
    for (const [key,value] of Object.entries(details)) {
      if (!value) continue;
      if (person[key] && person[key] !== value) fail("racer-details","One racer ID has two values for " + key + ".",key,value);
      else person[key] = value;
    }
    if (teamEntry && members.length) { person.type = "team"; person.crew = members; }
    if (Object.keys(printed).length) result.as_published = printed;
    const entry = {...result,...(gap !== undefined && {gap}),...(down !== undefined && {down})};
    const source = {...place,race:id,...(group && {class:group}),participant:person.id};
    function put(store, key, value, extra) {
      if (!store.has(key)) store.set(key,{group,...extra,entries:new Map()});
      const {entries} = store.get(key), old = entries.get(identity);
      if (!old) {
        const trace = {...source,...(extra?.name && {heat:extra.name}),lines:[row.line]};
        sources.push(trace);
        entries.set(identity,{participant:person.id,...value,trace});
        return entries.get(identity);
      }
      if (!lapRows) { fail("repeated-racer","This racer already has a result here. Match a heat or race column to keep both.",ref ? "ref" : "name",raw || name); return old; }
      old.trace.lines.push(row.line);
      for (const [field,item] of Object.entries(value)) {
        if (old[field] !== undefined && JSON.stringify(old[field]) !== JSON.stringify(item) && field !== "as_published")
          fail("lap-row-result","The rows for one racer give two values for " + field.replace("_"," ") + ".");
        else old[field] ??= item;
      }
      return old;
    }
    const heatKey = JSON.stringify([group,heat]);
    if (byHeat) {
      const stored = put(race.heats,heatKey,entry,{name:heat,kind:heat ? "heats" : "race"});
      if (lapTimes.length) (stored.laps ??= []).push(...lapTimes);
    } else {
      if (hasResult) put(race.tables,group,entry);
      if (lapTimes.length) put(race.heats,heatKey,{laps:lapTimes},{name:"",kind:"race"});
      for (const [header,cell] of roundResults) put(race.heats,JSON.stringify([group,header]),cell,{name:header,kind:"rounds"});
    }
  }

  const races = [];
  for (const {event,people,tables:results,heats} of events.values()) {
    const where = {race:event.id};
    const participants = [...people.values()].map(({crew,...person}) => person);
    for (const {id,crew} of people.values()) for (const name of crew ?? []) {
      const member = {id:id + "-m" + ((participants.find(row => row.id === id).members?.length ?? 0) + 1),name};
      participants.push(member);
      (participants.find(row => row.id === id).members ??= []).push(member.id);
    }
    const byId = new Map(participants.map(person => [person.id,person]));
    const label = id => byId.get(id).name ?? byId.get(id).callsign ?? byId.get(id).number ?? id;

    // Settle gaps against the winner, then look for signs of a wrong match.
    function settle({entries,group,name}) {
      const rows = [...entries.values()], scope = {...where,...(group && {class:group}),...(name && {heat:name})};
      const leader = rows.find(row => row.position === 1 && row.total_time !== undefined) ?? (rows[0]?.total_time !== undefined ? rows[0] : undefined);
      const most = rows.find(row => row.position === 1)?.lap_count;
      for (const row of rows) {
        const {gap,down,trace} = row;
        delete row.gap; delete row.down; delete row.trace;
        if (gap !== undefined && leader) { row.total_time = round(leader.total_time + gap); computed++; }
        else if (gap !== undefined) report("warning","gap-only","A gap has no winning time to add to. It is kept as printed.",{...scope,file:trace.file,line:trace.line});
        if (down !== undefined && row.lap_count === undefined && most >= down) { row.lap_count = most - down; computed++; }
        row.line = trace.line;
        row.file = trace.file;
      }
      const placed = rows.filter(row => row.position);
      const restart = placed.findIndex((row,i) => i && row.position === 1 && placed[i - 1].position > 1 && placed.slice(0,i).some(old => old.position === 1));
      if (restart > 0) report("warning","places-restart","Places start again from 1 on line " + placed[restart].line + ". Match a class, heat or race column if these are separate results.",{...scope,file:placed[restart].file,line:placed[restart].line});
      const ordered = placed.slice().sort((a,b) => a.position - b.position);
      const odd = ordered.find((row,i) => i && row.position > ordered[i - 1].position && row.total_time !== undefined && ordered[i - 1].total_time !== undefined &&
        row.lap_count === ordered[i - 1].lap_count && row.total_time < ordered[i - 1].total_time);
      if (odd) report("warning","time-order",label(odd.participant) + " has a lower place and a shorter time than the racer ahead. Check that the column holds total times, not gaps.",{...scope,file:odd.file,line:odd.line,values:{racer:label(odd.participant)}});
      const names = new Map();
      for (const row of rows) {
        const {ref,name:text,callsign,number} = byId.get(row.participant);
        const key = !ref && (text || callsign) && JSON.stringify([text,callsign,number]);
        if (key && names.has(key)) report("warning","repeated-name",label(row.participant) + " appears twice. Each row is kept as a separate racer.",{...scope,file:row.file,line:row.line,values:{racer:label(row.participant)}});
        else if (key) names.set(key,row);
      }
      for (const row of rows) { delete row.line; delete row.file; }
      return rows.sort((a,b) => (a.position ?? Infinity) - (b.position ?? Infinity));
    }

    const names = new Set([...results.values(),...heats.values()].map(item => item.group));
    const classes = [...names].filter(Boolean).map(name => ({id:encode(name),name}));
    const inClass = group => group ? {class:encode(group)} : {};
    const classifications = [...results.values()].map((item,i) => ({id:"finish-" + (i + 1),kind:"finish",published:false,
      ...inClass(item.group),entries:settle(item)}));
    const sessions = [];
    for (const item of heats.values()) {
      const {group,name,kind} = item;
      let session = sessions.find(row => row.group === group && row.type === kind);
      if (!session) sessions.push(session = {type:kind,group,heats:[]});
      const entries = settle(item);
      for (const entry of entries) if (entry.laps) entry.laps = lapList(entry.laps,plan.lapTimes === "elapsed",label(entry.participant));
      session.heats.push({id:"h" + (session.heats.length + 1),...(name && {name}),entries});
    }
    function lapList(laps, elapsed, who) {
      const numbered = laps.every(({lap}) => lap !== undefined);
      const list = numbered ? laps.slice().sort((a,b) => a.lap - b.lap) : laps;
      if (numbered && list.some(({lap},i) => i && lap === list[i - 1].lap)) report("error","repeated-lap",who + " has the same lap number twice.",{...where,values:{racer:who}});
      let before = 0;
      const times = list.map(({time}) => {
        const own = elapsed ? round(time - before) : time;
        if (elapsed) before = time;
        if (own < 0) report("error","elapsed-laps",who + " has elapsed lap times that go backwards.",{...where,values:{racer:who}});
        return Math.max(own,0);
      });
      return numbered && list.some(({lap},i) => lap !== i + 1) ? list.map(({lap},i) => ({lap,time:times[i]})) : times;
    }
    const race = {orr:orrVersion,kind:"race",event,participants,classes,classifications};
    if (sessions.length) race.sessions = sessions.map(({type,group,heats},i) => ({
      id:type + (sessions.length > 1 ? "-" + (i + 1) : ""),kind:type === "race" ? "race" : "heat-round",
      ...(type !== "race" && {name:type === "rounds" ? "Rounds" : "Heats"}),...inClass(group),heats}));
    const clean = JSON.parse(JSON.stringify(race));
    const {valid,errors} = validate(clean);
    if (!valid) for (const message of errors) report("error","format","The result would not be a valid record: " + message,where);
    races.push(clean);
  }

  races.sort(({event:a},{event:b}) => !a.date ? (b.date ? 1 : 0) : b.date ? a.date.localeCompare(b.date) : -1);
  if (!races.length) { if (!diagnostics.some(row => row.severity === "error")) report("error","empty","There are no results to import."); return finish(); }
  const people = races.flatMap(race => race.participants.filter(person => !/-m\d+$/.test(person.id)));
  const count = (n,one,many) => n + " " + (n === 1 ? one : many);
  const unnamed = people.filter(person => !person.name && !person.callsign).length;
  const loose = people.filter(person => !person.ref).length;
  if (unnamed) report("warning","unnamed",count(unnamed,"racer has","racers have") + " no name.",{values:{count:unnamed}});
  if (loose) report("info","no-racer-id",count(loose,"racer has","racers have") + " no racer ID, so results in different races are not linked.",{values:{count:loose}});
  if (races.some(race => !race.event.date)) report("info","undated","Races without a date can't be placed on a calendar.");
  if (computed) report("info","computed",count(computed,"time or lap count was","times or lap counts were") + " worked out from the winner's result. The printed cells are kept.",{values:{count:computed}});
  if (kept) report("info","kept",count(kept,"cell is","cells are") + " kept as printed.",{values:{count:kept}});
  const season = {orr:orrVersion,kind:"season",calendar:{id:seriesId,name:series.trim()},season:{id:"season"},
    rounds:races.map(({event},i) => JSON.parse(JSON.stringify({id:"r" + (i + 1),event:event.id,date:event.date,status:"run"})))};
  const check = validate(season);
  if (!check.valid) for (const message of check.errors) report("error","format","The season would not be valid: " + message);
  return finish(races,season);
}
