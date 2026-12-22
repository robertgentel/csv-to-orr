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
  assert.equal(race.orr,"0.7");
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
  assert.equal(manifest.orr,"0.7");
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

test("UTF-8 bytes preserve IDs and malformed data fails before conversion",()=>{
  const text="Racer ID,Place\nCafé,1";
  assert.deepEqual(readCSV(new TextEncoder().encode("\uFEFF"+text)),readCSV(text));
  assert.throws(()=>readCSV(Uint8Array.of(0xff)),/utf-8/i);
  assert.throws(()=>readCSV("Name,Place\n\ud800,1"),/Unicode/);
});

test("invalid numeric results are caught before rounding can change the result",()=>{
  for (const [field,value] of [
    ["Laps","1.0000000000000001"], ["Place","1.5"], ["Points","9007199254740993"],
    ["Total seconds","-2"], ["Total seconds","0."+"0".repeat(325)+"1"]
  ]) {
    const csv=readCSV("Name,"+field+"\nSky,"+value);
    assert.throws(()=>convert(csv),/Record 2:/);
  }
  const csv=readCSV("Name,Place,Laps,Total seconds,Points\nSky,1.0,2.00,9.2,-1.25");
  const [row]=convert(csv).races[0].classifications[0].entries;
  assert.deepEqual([row.position,row.lap_count,row.total_time,row.points],[1,2,9.2,-1.25]);
});

test("calendar keeps same-day and undated races in input order after sorting by date",()=>{
  const csv=readCSV("Race ID,Date,Place\nfirst,,1\nlate,9999-12-31,1\ntwo,2025-05-07,1\none,2025-05-07,1\nlast,,1");
  const result=convert(csv);
  assert.deepEqual(result.season.rounds.map(round=>round.event),["two","one","late","first","last"]);
});

test("ambiguous header aliases and repeated column assignments require review",()=>{
  const csv=readCSV("Date,Driver ID,Name,Place,Rank\n2026-01-01,1,A,1,2\n2026-01-01,2,B,2,1");
  assert.equal(csv.mapping.position,null);
  assert.throws(()=>convert(csv),/Multiple matching/);
  assert.throws(()=>convert(csv,{ref:"Place",position:"Place"}),/more than once/);
  const [race]=convert(csv,{...csv.mapping,position:"Rank"}).races;
  assert.equal(race.classifications[0].entries[0].participant,"p2");
});

test("a generated ref and a supplied ref cannot silently join two different IDs across races",()=>{
  for (const [a,b] of [["1","csv:Club/1"],["csv:Club/1","1"]]) {
    const csv=readCSV("Date,Driver ID,Name,Place\n2026-01-01,"+a+",A,1\n2026-01-02,"+b+",B,1");
    assert.throws(()=>convert(csv,csv.mapping,{series:"Club"}),/same reference/);
  }
});

test("default 0.7 and explicit 0.6 and 0.5 seasons preserve all race links and results",async()=>{
  const {default:orr}=await import("open-race-record");
  const csv=readCSV("Date,Place,Name\n2026-01-01,1,Jay\n2026-02-01,1,Hen");
  const current=convert(csv);
  const legacy=convert(csv,csv.mapping,{orrVersion:"0.6"});
  const oldest=convert(csv,csv.mapping,{orrVersion:"0.5"});
  assert.deepEqual(current,convert(csv,csv.mapping,{orrVersion:"0.7"}));
  assert.throws(()=>convert(csv,csv.mapping,{orrVersion:"9.9"}), /Choose ORR/);
  const latest=await orr.readSeason((await downloadData(convert(csv,csv.mapping,{orrVersion:"0.11"}))).data);
  assert.ok([latest.season,...latest.races].every(doc=>doc.orr==="0.11" && orr.validate(doc).valid));
  const [a,b,c]=await Promise.all([current,legacy,oldest].map(async result=>
    orr.readSeason((await downloadData(result)).data)));
  assert.equal(a.season.orr,"0.7");
  assert.equal(b.season.orr,"0.6");
  assert.equal(c.season.orr,"0.5");
  assert.equal(a.season.calendar.id,b.season.calendar.id);
  assert.deepEqual(a.season.rounds.map(r=>r.event),a.races.map(r=>r.event.id));
  assert.ok(a.races.every(r=>r.orr==="0.7"));
  assert.ok(b.races.every(r=>r.orr==="0.6"));
  assert.ok(c.races.every(r=>r.orr==="0.5"));
  assert.deepEqual(a.season,{...b.season,orr:"0.7"});
  assert.deepEqual(a.races,b.races.map(r=>({...r,orr:"0.7"})));
  assert.deepEqual(b.season,{...c.season,orr:"0.6"});
  assert.deepEqual(b.races,c.races.map(r=>({...r,orr:"0.6"})));
});
