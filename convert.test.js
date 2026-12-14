import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {unzipSync} from "fflate";
import {readCSV,convert,downloadData} from "./convert.js";

test("quoted names, ties, missing identities, zeroes and status codes",async()=>{
  const csv=readCSV('Name,Place,Points,Laps\n"Lee, J",1,0,2\n,1,,2\nJo,DSQ,,0');
  const result=convert(csv);
  const {data,name}=await downloadData(result);
  const race=JSON.parse(new TextDecoder().decode(data));
  assert.equal(name,"race.orr.json");
  assert.equal(race.orr,"0.5");
  assert.equal(race.participants[0].name,"Lee, J");
  assert.deepEqual(race.participants[1],{id:"p2"});
  assert.deepEqual(race.classifications[0].entries,[
    {participant:"p1",position:1,points:0,lap_count:2},
    {participant:"p2",position:1,lap_count:2},
    {participant:"p3",status:"dq",lap_count:0}
  ]);
  assert.deepEqual(result.warnings.map(w=>w.split(" ")[0]),["1","3","Undated"]);
});

test("season links, stable refs and checksums",async()=>{
  const result=convert(readCSV(await readFile(new URL("./examples/league.csv",import.meta.url),"utf8")));
  assert.equal(result.races.length,6);
  assert.deepEqual(result.warnings,[]);
  assert.equal(result.races[0].participants[0].ref,result.races[1].participants[1].ref);
  const zip=unzipSync((await downloadData(result)).data);
  const manifest=JSON.parse(new TextDecoder().decode(zip["collection.orr.json"]));
  assert.equal(manifest.orr,"0.5");
  assert.equal(manifest.files.length,7);
  for(const file of manifest.files){
    const hash=await crypto.subtle.digest("SHA-256",zip[file.path]);
    assert.equal(Buffer.from(hash).toString("hex"),file.sha256);
  }
  await assert.rejects(downloadData(result,"race"),/Multiple/);
});

test("custom presets work across classes without joining equal names",()=>{
  const csv=readCSV("Who;Cat;No;Result\nLee;A;club:7;1\nLee;B;club:7;2\nLee;B;club:8;1");
  const [race]=convert(csv,{name:"Who",group:"Cat",ref:"No",position:"Result"}).races;
  assert.equal(race.participants.length,2);
  assert.equal(race.participants[0].ref,"club:7");
  assert.equal(race.classifications.length,2);
  assert.throws(()=>convert(csv,{position:"Missing"}),/Unknown mapping/);
});

test("refuses ambiguous or malformed records",()=>{
  for(const [csv,pattern] of [
    ["Date,Place\n2026-02-30,1",/real YYYY/],
    ["Racer ID,Place\nx,1\nx,2",/Repeated/],
    ["Name,Place\na,0",/start at 1/],
    ["Name,Place\na,one",/Invalid/],
    ["Name,Place\na,1,2",/Column count/],
    ["Name,Place\na,",/No result/]
  ]) assert.throws(()=>convert(readCSV(csv)),pattern);
});

test("default 0.5 and explicit 0.4 seasons preserve all race links and results",async()=>{
  const {default:orr}=await import("open-race-record");
  const csv=readCSV("Date,Place,Name\n2026-01-01,1,Jay\n2026-02-01,1,Hen");
  const current=convert(csv);
  const legacy=convert(csv,csv.mapping,{orrVersion:"0.4"});
  assert.deepEqual(current,convert(csv,csv.mapping,{orrVersion:"0.5"}));
  assert.throws(()=>convert(csv,csv.mapping,{orrVersion:"0.6"}), /Choose ORR/);
  assert.match(legacy.warnings.at(-1),/0\.4\.1/);
  const [a,b]=await Promise.all([current,legacy].map(async result=>
    orr.readSeason((await downloadData(result)).data)));
  assert.equal(a.season.orr,"0.5");
  assert.equal(b.season.orr,"0.4");
  assert.equal(a.season.calendar.id,b.season.series.id);
  assert.deepEqual(a.season.rounds.map(r=>r.event),a.races.map(r=>r.event.id));
  assert.ok(a.races.every(r=>r.orr==="0.5"));
  assert.ok(b.races.every(r=>r.orr==="0.4"));
  assert.deepEqual(a.season,orr.upgrade(b.season));
  assert.deepEqual(a.races,b.races.map(orr.upgrade));
});
