import {test} from "node:test";
import assert from "node:assert/strict";
import {execFileSync,spawnSync} from "node:child_process";
import {mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {readCSV,convert,readTables,suggestPlan,previewImport,downloadData,fields} from "csv-to-orr";
import {readPlace,readNumber,readTime,readDate,readLaps} from "./values.js";

const open = name => readTables(readFileSync("fixtures/" + name),{name});
const preview = (text,change,options) => {
  const {tables:[table]} = readTables(text);
  return previewImport(table,{...suggestPlan(table),...change},options);
};
const codes = (result,severity) => result.diagnostics.filter(row => row.severity === severity).map(row => row.code);

// One line per result, so a fixture's meaning is easy to read and review.
function lines(races) {
  return races.flatMap(({event,participants,classifications,sessions = []}) => {
    const row = (place,entry) => {
      const {participant,...result} = entry, {name,callsign,number,team} = participants.find(person => person.id === participant);
      return [event.id,...place,number && "#" + number,name ?? callsign,team && "(" + team + ")",JSON.stringify(result)].filter(Boolean).join(" ");
    };
    return [...classifications.flatMap(table => table.entries.map(entry => row([table.class && decodeURIComponent(table.class)],entry))),
      ...sessions.flatMap(session => session.heats.flatMap(heat => heat.entries.map(entry =>
        row([session.class && decodeURIComponent(session.class),"heat:" + (heat.name ?? "-")],entry))))];
  });
}

const expected = JSON.parse(readFileSync("fixtures/expected.json","utf8"));
for (const name of readdirSync("fixtures").filter(name => name !== "expected.json")) test("fixture " + name,() => {
  const {encoding,tables,diagnostics} = open(name);
  const table = tables.at(-1), result = table && previewImport(table,suggestPlan(table));
  const problems = [...diagnostics,...result?.diagnostics ?? []].filter(row => row.severity !== "info")
    .map(({severity,code,line,column}) => [severity,code,line && "line " + line,column].filter(Boolean).join(" "));
  // Record the question about names, then answer it to see the results.
  const settled = result?.diagnostics.some(row => row.code === "choose-same-racer") ?
    previewImport(table,{...suggestPlan(table),matchNames:true}) : result;
  const actual = {encoding,problems,results:lines(settled?.races ?? [])};
  if (process.env.UPDATE_FIXTURES) {
    expected[name] = actual;
    writeFileSync("fixtures/expected.json",JSON.stringify(expected,null,2) + "\n");
  } else assert.deepEqual(actual,expected[name]);
});

test("the preview gives the same records as convert for prepared files",() => {
  for (const [file,preset,options] of [["kart-league.csv",undefined,{series:"Fictional Kart League",sport:"karting"}],
    ["league.csv",undefined,{}],["club.csv",JSON.parse(readFileSync("examples/club.mapping.json","utf8")),{sport:"karting"}]]) {
    const bytes = readFileSync("examples/" + file), csv = readCSV(bytes), [table] = readTables(bytes).tables;
    const strict = JSON.parse(JSON.stringify(convert(csv,preset ?? csv.mapping,options)));
    const result = previewImport(table,preset ? {columns:preset} : suggestPlan(table),options);
    assert.equal(result.ok,true);
    assert.deepEqual([result.races,result.season],[strict.races,strict.season],file);
  }
});

test("every problem is reported with its line, column and value",() => {
  const result = preview("Name,Place,Laps\n\nAda,first,3\n\"Bo\nFenn\",2,many\nCy,0,x\nDi,1,4\n");
  assert.deepEqual(result.diagnostics.filter(row => row.severity === "error").map(({code,line,column,value}) => [code,line,column,value]),[
    ["bad-position",3,"Place","first"],["bad-laps",4,"Laps","many"],["bad-position",6,"Place","0"],["bad-laps",6,"Laps","x"]]);
  assert.equal(result.ok,false);
  // Rows without a problem still show, so an editor has something to preview.
  assert.deepEqual(result.races[0].participants.map(person => person.name),["Di"]);
});

test("each result can be traced to its rows",() => {
  const {sources} = preview("Title line\nPilot,Heat,Lap,Lap time\nAda,A,1,20\nAda,A,2,21\nBo,A,1,22\n",{matchNames:true});
  assert.deepEqual(sources.map(({participant,heat,lines}) => [participant,heat,lines]),[["p1","A",[3,4]],["p2","A",[5]]]);
});

test("choices that change the result wait for a person",() => {
  const rounds = "Name,R1,R2\nAda,1,2\nBo,2,1\n";
  assert.deepEqual(codes(preview(rounds),"error"),["choose-rounds"]);
  const [race] = preview(rounds,{rounds:{columns:["R1","R2"],value:"position"}}).races;
  assert.deepEqual(race.sessions[0].heats.map(heat => [heat.name,heat.entries.map(entry => entry.participant)]),[["R1",["p1","p2"]],["R2",["p2","p1"]]]);
  assert.deepEqual(codes(preview(rounds + "",{rounds:undefined}),"error"),["no-result-column"]);

  const dates = "Date,Name,Pos\n04/05/2026,Ada,1\n";
  assert.deepEqual(codes(preview(dates),"error"),["choose-date-order"]);
  assert.equal(preview(dates,{dateOrder:"dmy"}).races[0].event.date,"2026-05-04");
  assert.equal(preview(dates,{dateOrder:"mdy"}).races[0].event.date,"2026-04-05");

  const points = "Pos;Name;Points\n1;Ada;1.250\n";
  assert.deepEqual(codes(preview(points),"error"),["choose-decimal"]);
  assert.equal(preview(points,{decimal:","}).races[0].classifications[0].entries[0].points,1250);
  assert.equal(preview(points,{decimal:"."}).races[0].classifications[0].entries[0].points,1.25);

  assert.deepEqual(codes(preview("Pos,Rank,Name\n1,2,Ada\n2,1,Bo\n"),"error"),["choose-column"]);
});

test("an older encoding is shown but not accepted until it is chosen",() => {
  const bytes = readFileSync("fixtures/cp1252.csv");
  const guess = readTables(bytes);
  assert.deepEqual([guess.encoding,guess.diagnostics.map(row => [row.severity,row.code])],["windows-1252",[["error","encoding"]]]);
  const chosen = readTables(bytes,{encoding:"windows-1252"});
  assert.deepEqual(chosen.diagnostics,[]);
  assert.deepEqual(chosen.tables,guess.tables);
  assert.throws(() => readTables(bytes,{encoding:"utf-8"}),/does not read as utf-8/);
});

test("nothing disappears without a word",() => {
  const result = preview("Pos,Name,Shoe size,Empty\n1,Ada,41,\n2,Bo,,\n");
  assert.deepEqual(result.diagnostics.filter(row => row.code === "unmatched-column").map(row => row.column),["Shoe size"]);
  const kept = preview("Pos,Name,Shoe size\n1,Ada,41\n",{keep:["Shoe size"]});
  assert.deepEqual(kept.races[0].classifications[0].entries[0].as_published,{"Shoe size":"41"});
  assert.deepEqual(codes(kept,"warning"),[]);
  const file = readTables("Club night\n\nPos,Name\n1,Ada\nTotal,1\nResults are provisional,\n");
  assert.deepEqual(file.skipped.map(({line,reason}) => [line,reason]),[[1,"before-headings"],[5,"total"]]);
});

test("racers are never joined because they share a name",() => {
  const heats = "Heat,Name,Pos\n1,Sam Reed,1\n2,Sam Reed,1\n";
  const asked = preview(heats);
  assert.deepEqual(codes(asked,"error"),["choose-same-racer"]);
  assert.deepEqual(asked.races,[]);
  assert.equal(suggestPlan(readTables(heats).tables[0]).matchNames,null);
  assert.equal(preview(heats,{matchNames:false}).races[0].participants.length,2);
  assert.equal(preview(heats,{matchNames:true}).races[0].participants.length,1);
  // Even then a name never links two races.
  const races = preview("Date,Heat,Name,Pos\n2026-04-12,1,Sam Reed,1\n2026-04-12,2,Sam Reed,1\n2026-04-13,1,Sam Reed,1\n",{matchNames:true}).races;
  assert.ok(races.length === 2 && races.every(race => race.participants.every(person => person.ref === undefined)));
  // Two rows in one table are two racers, whatever the names say.
  assert.equal(preview("Pos,Name\n1,Sam Reed\n2,Sam Reed\n").races[0].participants.length,2);
  const strict = readCSV("Pos,Name\n1,Sam Reed\n2,Sam Reed\n");
  assert.equal(convert(strict).races[0].participants.length,2);
  // An ID or a number settles it without asking.
  for (const text of ["Heat,Racer ID,Name,Pos\n1,7,Sam,1\n2,7,Sam,1\n","Heat,No,Name,Pos\n1,7,Sam,1\n2,7,Sam,1\n"])
    assert.equal(preview(text).races[0].participants.length,1);
  assert.equal(preview("Heat,No,Name,Pos\n1,7,Sam,1\n2,8,Sam,1\n").races[0].participants.length,2);
  assert.deepEqual(codes(preview("Heat,Name,Pos\n1,Ada,1\n2,Bo,1\n"),"error"),[]);
});

test("a message can be rebuilt in another language from its parts",() => {
  const {diagnostics} = preview("Name,Pos,Laps,Shoe\nAda,first,3,41\nBo,WD,x,\n");
  const parts = code => diagnostics.filter(row => row.code === code).map(({reason,value,values}) => ({reason,value,values}));
  assert.deepEqual(parts("bad-position"),[{reason:"not-a-place",value:"first",values:undefined}]);
  assert.deepEqual(parts("bad-laps"),[{reason:"not-a-number",value:"x",values:undefined}]);
  assert.deepEqual(parts("near-status"),[{reason:undefined,value:"WD",values:{status:"nc"}}]);
  assert.deepEqual(parts("unmatched-column"),[{reason:undefined,value:undefined,values:{count:1}}]);
});

test("teams, numbers and heats keep their identity",() => {
  const [race] = preview("Pos,No,Team,Members\n1,007,Night Owls,Ada / Bo\n2,7,Day Crew,Cy\n").races;
  assert.deepEqual(race.participants,[
    {id:"p1",name:"Night Owls",number:"007",type:"team",members:["p1-m1","p1-m2"]},{id:"p1-m1",name:"Ada"},{id:"p1-m2",name:"Bo"},
    {id:"p2",name:"Day Crew",number:"7",type:"team",members:["p2-m1"]},{id:"p2-m1",name:"Cy"}].sort((a,b) => race.participants.findIndex(p => p.id === a.id) - race.participants.findIndex(p => p.id === b.id)));
  const heats = preview("Heat,Name,Pos\n1,Ada,1\n1,Bo,2\n2,Ada,2\n2,Bo,1\n",{matchNames:true}).races[0];
  assert.equal(heats.participants.length,2);
  assert.deepEqual(heats.classifications,[]);
  assert.deepEqual(codes(preview("Heat,Name,Pos\n1,Ada,1\n1,Ada,2\n",{matchNames:true}),"error"),["repeated-racer"]);
});

test("printed values read the same way everywhere",() => {
  const time = text => readTime(text), seconds = text => readTime(text).seconds;
  for (const [text,value] of [["1:23.456",83.456],["1:02:03.4",3723.4],["83,456",83.456],["01'23\"456",83.456],["1h02m03s",3723],["2m03.5",123.5],["0.001",.001],["59.999",59.999]])
    assert.equal(seconds(text),value,text);
  assert.deepEqual([time("+1.234"),time("+1 Lap"),time("-2L"),time("3/43.130"),time("-"),time("DNF")],
    [{gap:1.234},{down:1},{down:2},{laps:3,seconds:43.13},undefined,{status:"dnf"}]);
  for (const text of ["1:75.0","fast","1.2.3","12:3x"]) assert.throws(() => time(text),/Not a time/,text);
  for (const text of ["1","1st","1.","P1","T1","=1","1=","1er","1º","1位"]) assert.equal(readPlace(text).position,1,text);
  assert.throws(() => readPlace("0"),/start at 1/);
  assert.equal(readNumber("1.234,5",","),1234.5);
  assert.equal(readNumber("1,234.5","."),1234.5);
  for (const text of ["9007199254740993","1.0000000000000001"]) assert.throws(() => readNumber(text),/Too many digits/);
  assert.deepEqual([readLaps("9 laps"),readLaps("+1 Lap")],[{laps:9,worded:true},{down:1}]);
  for (const [text,date] of [["2026-04-12","2026-04-12"],["12.4.2026","2026-04-12"],["25/04/2026","2026-04-25"],["04/25/2026","2026-04-25"],
    ["April 12, 2026","2026-04-12"],["12 avril 2026","2026-04-12"],["3 juillet 2026","2026-07-03"],["2026年4月12日","2026-04-12"],["Sunday, April 12, 2026","2026-04-12"]])
    assert.equal(readDate(text).date,date,text);
  for (const text of ["2026-02-30","31/04/2026","soon"]) assert.throws(() => readDate(text),/Not a/,text);
});

test("the library starts without a file system, network or page",() => {
  const script = `
    for (const name of ["fetch","XMLHttpRequest","document","window","localStorage"]) delete globalThis[name];
    const {readTables,suggestPlan,previewImport} = await import("csv-to-orr");
    const {tables:[table]} = readTables("Pos,Name\\n1,Ada");
    if (!previewImport(table,suggestPlan(table)).ok) throw Error("not ready");`;
  execFileSync(process.execPath,["--input-type=module","-e",script]);
  for (const file of ["convert.js","table.js","preview.js","headings.js","values.js"])
    assert.doesNotMatch(readFileSync(file,"utf8"),/from "node:|process\.|\bfetch\(|\bdocument\./,file);
});

test("the plan can be saved, reused and refused",async () => {
  const text = "Datum;Fahrer;Platz;Zeit\n12.04.2026;Ada;1;1:23,456\n", {tables:[table]} = readTables(text);
  const plan = JSON.parse(JSON.stringify(suggestPlan(table)));
  const result = previewImport(table,plan);
  assert.equal(result.ok,true);
  assert.equal((await downloadData(result)).name,"race.orr.json");
  assert.ok(Object.keys(plan.columns).every(field => Object.hasOwn(fields,field)));
  for (const [columns,code] of [[{position:"Missing"},"unknown-column"],[{size:"Platz",position:"Platz"},"unknown-field"],[{position:"Platz",laps:"Platz"},"column-used-twice"]])
    assert.ok(codes(previewImport(table,{columns}),"error").includes(code),code);
});

test("the command line checks a file, names each problem and writes nothing until it is fixed",t => {
  const dir = mkdtempSync(join(tmpdir(),"csv-to-orr-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const source = join(dir,"results.csv"), output = join(dir,"race.json");
  const run = (...args) => spawnSync(process.execPath,["cli.js",source,"-o",output,...args],{encoding:"utf8"});
  writeFileSync(source,"Pos,Name\n1,Ada\nlast,Bo\n");
  const failed = run();
  assert.equal(failed.status,1);
  assert.match(failed.stderr,/results\.csv:3 Pos "last": Not a place\./);
  assert.equal(existsSync(output),false);
  writeFileSync(source,"Pos,Name\n1,Ada\n2,Bo\n");
  assert.match(run("--check").stdout,/Ready\. 1 race/);
  assert.equal(existsSync(output),false);
  assert.equal(run().status,0);
  assert.equal(JSON.parse(readFileSync(output,"utf8")).participants.length,2);
});
