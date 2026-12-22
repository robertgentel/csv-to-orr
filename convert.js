import Papa from "papaparse";
import {validate,write,writeSeason} from "open-race-record/data";

export const orrVersions = ["0.11","0.7","0.6","0.5"];
export const defaultOrrVersion = "0.7";
export {readTables} from "./table.js";
export {fields,suggestPlan,previewImport} from "./preview.js";

export const columns = {
  date:["Date","Race date","Event date"],
  event:["Race ID","Event ID","Round","Race"],
  title:["Race name","Event name"],
  group:["Class","Category","Division"],
  ref:["Racer ID","Pilot ID","Driver ID","Ref","Competitor ID"],
  name:["Name","Racer","Driver","Pilot","Competitor"],
  callsign:["Callsign","Alias"],
  position:["Position","Place","Finish","Rank","Pos"],
  status:["Status","Outcome"],
  laps:["Lap count","Laps"],
  seconds:["Total seconds","Total time (s)","Time (s)"],
  points:["Points","Score"]
};
const key = s => s.toLowerCase().replace(/[^a-z0-9]/g,"");
export function decodeUTF8(input) {
  if (input instanceof Uint8Array) return new TextDecoder("utf-8",{fatal:true}).decode(input);
  if (typeof input !== "string" || !input.isWellFormed()) throw Error("Expected UTF-8 bytes or valid Unicode text.");
  return input;
}
export function readCSV(input) {
  const text=decodeUTF8(input);
  const {data,errors} = Papa.parse(text, {skipEmptyLines:"greedy", delimitersToGuess:[",",";","\t"]});
  if (errors.length) throw Error("CSV: " + errors[0].message);
  const headers = (data.shift() ?? []).map(s=>s.trim());
  if (!data.length || headers.includes("") || new Set(headers).size !== headers.length)
    throw Error("Include unique column headings and at least one result.");
  const mapping = {};
  for (const [field,names] of Object.entries(columns)) {
    const aliases = new Set(names.map(key));
    const matches = headers.filter(header=>aliases.has(key(header)));
    if (matches.length) mapping[field]=matches.length===1 ? matches[0] : null;
  }
  return {headers,data,mapping};
}

function checkRecord(doc) {
  const {valid, errors}=validate(doc);
  if (!valid) throw Error("ORR validation failed at " + errors[0]);
}
function number(value,label,integer=false) {
  if (!value) return;
  const n=Number(value);
  // Check the source fraction too. Number("1.0000000000000001") rounds to 1.
  const fractional=/\.\d*[1-9]/.test(value);
  if (!/^-?\d+(\.\d+)?$/.test(value) || !Number.isFinite(n) ||
      Math.abs(n)>Number.MAX_SAFE_INTEGER || (fractional && Number.isInteger(n)) ||
      (integer && (n<0 || fractional))) throw Error("Invalid "+label+" "+value);
  return n;
}
const statusCode = s => s.toLowerCase()==="dsq" ? "dq" : s.toLowerCase();
const statuses = ["finished","dns","dnf","dq","nc"];
const encode = s=>encodeURIComponent(s);
const bytes = doc=>new TextEncoder().encode(write(doc));

export function convert(csv, mapping=csv.mapping, {series="CSV import", sport="", orrVersion=defaultOrrVersion}={}) {
  if(!orrVersions.includes(orrVersion)) throw Error("Choose ORR 0.11, 0.7, 0.6 or 0.5.");
  if (!mapping || typeof mapping!=="object" || Array.isArray(mapping)) throw Error("Expected a column mapping object.");
  const indexes = {};
  const used = new Set();
  for (const [field,header] of Object.entries(mapping)) {
    if (header===null) throw Error("Multiple matching columns for "+field+". Choose a column or skip this field.");
    if (!Object.hasOwn(columns,field) || !csv.headers.includes(header)) throw Error("Unknown mapping: "+field+" → "+header);
    if (used.has(header)) throw Error("Column mapped more than once: "+header);
    used.add(header);
    indexes[field]=csv.headers.indexOf(header);
  }
  if (!["position","status","laps","points","seconds"].some(f=>f in indexes))
    throw Error("Map at least one result column.");
  const events=new Map(), warnings=[], rawRefs=new Map();
  if (!("event" in indexes) && ("date" in indexes) && csv.data.some(row=>!row[indexes.date]?.trim()) &&
      csv.data.some(row=>row[indexes.date]?.trim())) throw Error("Some dates are missing. Map a race ID to group undated results.");
  const seriesId=encode(series.trim());
  if (!seriesId) throw Error("Enter a series name.");
  if(sport && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(sport)) throw Error("Sport must use lowercase letters, digits and hyphens.");
  let missingRefs=0, unnamed=0;
  for (const [i,row] of csv.data.entries()) {
    try {
      if (row.length!==csv.headers.length) throw Error("Column count differs from the header.");
      const get=f=>row[indexes[f]]?.trim() || "";
      const date=get("date"), event=get("event"), title=get("title"), group=get("group");
      for(const f of ["event","group"]) if(f in indexes && !get(f)) throw Error("Missing "+columns[f][0]);
      if(date && (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
         new Date(date).toISOString().slice(0,10)!==date)) throw Error("Use a real YYYY-MM-DD date.");
      const id=encode(event || date || "race");
      if(!events.has(id)) events.set(id,{event:{id},people:new Map(),groups:new Map()});
      const race=events.get(id);
      for(const [k,v] of Object.entries({name:title,date,sport})) {
        if(!v) continue;
        if(race.event[k] && race.event[k]!==v) throw Error("Conflicting "+k+" for "+id+". Use distinct race IDs.");
        race.event[k]=v;
      }
      if(!race.groups.has(group)) race.groups.set(group,new Map());
      const entries=race.groups.get(group);
      const raw=get("ref");
      const ref=raw ? (/^[a-z0-9_-]+:.+/.test(raw) ? raw : "csv:"+seriesId+"/"+encode(raw)) : undefined;
      if (ref) {
        if (rawRefs.has(ref) && rawRefs.get(ref)!==raw) throw Error("Different racer IDs resolve to the same reference. Use one ID format.");
        rawRefs.set(ref,raw);
      }
      const identity=ref ?? Symbol();
      if(entries.has(identity)) throw Error("Repeated racer ID in the same race and class. Check your race IDs.");
      if(!race.people.has(identity)) race.people.set(identity,{id:"p"+(race.people.size+1),ref});
      const person=race.people.get(identity);
      for(const f of ["name","callsign"]) if(get(f)) {
        if(person[f] && person[f]!==get(f)) throw Error("Conflicting "+f+" for the same racer.");
        person[f]=get(f);
      }
      let place=get("position"),status=statusCode(get("status"));
      if(statuses.includes(statusCode(place))) {
        if(status && status!==statusCode(place)) throw Error("Conflicting statuses.");
        status=statusCode(place);
        place="";
      }
      if(status && !statuses.includes(status)) throw Error("Invalid status "+status);
      const position=number(place,"position",true);
      if(position===0) throw Error("Positions start at 1.");
      const result={position,status:status||undefined,lap_count:number(get("laps"),"lap count",true),
        total_time:number(get("seconds"),"seconds"),points:number(get("points"),"points")};
      if(result.total_time<0) throw Error("Total seconds must be zero or more.");
      if(Object.values(result).every(v=>v===undefined)) throw Error("No result data in mapped columns.");
      entries.set(identity,{participant:person.id,...result});
    } catch(e) {throw Error("Record "+(i+2)+": "+e.message);}
  }
  const races=[];
  for(const {event,people,groups} of events.values()) {
    const participants=[...people.values()];
    unnamed+=participants.filter(p=>!p.name&&!p.callsign).length;
    missingRefs+=participants.filter(p=>!p.ref).length;
    const classes=[],classifications=[];
    for(const [name,entries] of groups) {
      if(name) classes.push({id:encode(name),name});
      classifications.push({id:"finish-"+(classifications.length+1),kind:"finish",published:false,
        class:name?encode(name):undefined,entries:[...entries.values()].sort((a,b)=>(a.position??Infinity)-(b.position??Infinity))});
    }
    const race={orr:orrVersion,kind:"race",event,participants,classes,classifications};
    checkRecord(race);
    races.push(race);
  }
  races.sort(({event:a},{event:b})=>{
    if (!a.date) return b.date ? 1 : 0;
    return b.date ? a.date.localeCompare(b.date) : -1;
  });
  if(unnamed) warnings.push(unnamed+" unnamed participant"+(unnamed===1?"":"s")+" retained.");
  if(missingRefs) warnings.push(missingRefs+(missingRefs===1?" participant has":" participants have")+" no stable ID. Map a racer ID for cross-race comparisons.");
  if(races.some(r=>!r.event.date)) warnings.push("Undated races need dates for time-based comparisons.");
  const season={orr:orrVersion,kind:"season",calendar:{id:seriesId,name:series.trim()},season:{id:"season"},
    rounds:races.map(({event},i)=>({id:"r"+(i+1),event:event.id,date:event.date,status:"run"}))};
  checkRecord(season);
  return {races,season,warnings};
}

export async function downloadData({races,season},mode="auto") {
  if(!["auto","race","season"].includes(mode)) throw Error("Use auto, race or season.");
  if(mode==="race" && races.length!==1) throw Error("Multiple races found. Choose season output.");
  if(mode!=="season" && races.length===1) return {name:"race.orr.json",data:bytes(races[0])};
  if(!globalThis.crypto?.subtle) throw Error("Season ZIPs require Web Crypto. Use HTTPS or localhost.");
  const data=await writeSeason({season,races},{collectionId:(season.calendar ?? season.series).id});
  return {name:"season.orr.zip",data};
}
