import Papa from "papaparse";
import {zipSync} from "fflate";
import Ajv from "ajv/dist/2020.js";
import formats from "ajv-formats";
import raceSchema from "./schema/race.schema.json" with {type:"json"};
import seasonSchema from "./schema/season.schema.json" with {type:"json"};

const ajv = formats(new Ajv({strict:false}));
const checkRace = ajv.compile(raceSchema);
const checkSeason = ajv.compile(seasonSchema);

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
export function readCSV(text) {
  const {data,errors} = Papa.parse(text, {skipEmptyLines:"greedy", delimitersToGuess:[",",";","\t"]});
  if (errors.length) throw Error("CSV: " + errors[0].message);
  const headers = (data.shift() ?? []).map(s=>s.trim());
  if (!data.length || headers.includes("") || new Set(headers).size !== headers.length)
    throw Error("Include unique column headings and at least one result.");
  const mapping = {};
  for (const [field,names] of Object.entries(columns)) {
    const match = names.map(n=>headers.find(h=>key(h)===key(n))).find(Boolean);
    if (match) mapping[field]=match;
  }
  return {headers,data,mapping};
}

function validate(check,doc) {
  if (!check(doc)) {
    const e=check.errors[0];
    throw Error("ORR validation failed at " + e.instancePath + " " + e.message);
  }
}
function number(value,label,integer=false) {
  if (!value) return;
  const n=Number(value);
  if (!/^-?\d+(\.\d+)?$/.test(value) || !Number.isFinite(n) ||
      (integer && (!Number.isSafeInteger(n) || n<0))) throw Error("Invalid "+label+" "+value);
  return n;
}
const statusCode = s => s.toLowerCase()==="dsq" ? "dq" : s.toLowerCase();
const statuses = ["finished","dns","dnf","dq","nc"];
const encode = s=>encodeURIComponent(s);
const bytes = doc=>new TextEncoder().encode(JSON.stringify(doc,null,2)+"\n");

export function convert(csv, mapping=csv.mapping, {series="CSV import", sport=""}={}) {
  if (!mapping || typeof mapping!=="object" || Array.isArray(mapping)) throw Error("Expected a column mapping object.");
  const indexes = {};
  for (const [field,header] of Object.entries(mapping)) {
    if (!Object.hasOwn(columns,field) || !csv.headers.includes(header)) throw Error("Unknown mapping: "+field+" → "+header);
    indexes[field]=csv.headers.indexOf(header);
  }
  if (!["position","status","laps","points","seconds"].some(f=>f in indexes))
    throw Error("Map at least one result column.");
  const events=new Map(), warnings=[];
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
    const race={orr:"0.4",kind:"race",event,participants,classes,classifications};
    validate(checkRace,race);
    races.push(race);
  }
  races.sort((a,b)=>(a.event.date??"9999").localeCompare(b.event.date??"9999"));
  if(unnamed) warnings.push(unnamed+" unnamed participants retained.");
  if(missingRefs) warnings.push(missingRefs+" participants have no stable ID. Map a racer ID for cross-race comparisons.");
  if(races.some(r=>!r.event.date)) warnings.push("Undated races cannot be benchmarked in RaceRank Lab.");
  if(races.some(r=>!r.event.name || !r.event.date || !r.event.sport ||
       r.participants.some(p=>!p.name && !p.callsign && !p.ref))) {
    warnings.push("ORR 0.4.1 requires an event name, date and sport plus a name, callsign or ref for each participant. This file uses the incomplete-record draft.");
  }
  const season={orr:"0.4",kind:"season",series:{id:seriesId,name:series.trim()},season:{id:"season"},
    rounds:races.map(({event},i)=>({id:"r"+(i+1),event:event.id,date:event.date,status:"run"}))};
  validate(checkSeason,season);
  return {races,season,warnings};
}

export async function downloadData({races,season},mode="auto") {
  if(!["auto","race","season"].includes(mode)) throw Error("Use auto, race or season.");
  if(mode==="race" && races.length!==1) throw Error("Multiple races found. Choose season output.");
  if(mode!=="season" && races.length===1) return {name:"race.orr.json",data:bytes(races[0])};
  if(!globalThis.crypto?.subtle) throw Error("Season ZIPs require Web Crypto. Use HTTPS or localhost.");
  const files={}, manifest={orr:"0.4",kind:"collection",id:season.series.id,name:season.series.name,files:[]};
  async function add(path,doc,id) {
    const data=bytes(doc);
    files[path]=data;
    const digest=await crypto.subtle.digest("SHA-256",data);
    manifest.files.push({path,kind:doc.kind,id,sha256:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("")});
  }
  await add("season.orr.json",season,season.series.id+"/"+season.season.id);
  for(const [i,race] of races.entries()) await add("races/"+(i+1)+".orr.json",race,race.event.id);
  files["collection.orr.json"]=bytes(manifest);
  return {name:"season.orr.zip",data:zipSync(files,{mtime:new Date(2000,0,1)})};
}
