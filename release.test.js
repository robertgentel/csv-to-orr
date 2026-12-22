import test from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync, mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {execFileSync} from "node:child_process";
import {readCSV, convert, downloadData} from "csv-to-orr";
import {unzipSync} from "fflate";

const text = file => readFileSync(file, "utf8");
test("packaged JS API reproduces the kart season", async () => {
  const csv = readCSV(text("examples/kart-league.csv"));
  const result = convert(csv, csv.mapping, {series:"Fictional Kart League",sport:"karting"});
  assert.deepEqual(result.warnings, []);
  assert.equal(result.races.length,16);
  assert.equal(new Set(result.races.flatMap(r=>r.participants.map(p=>p.ref))).size,6);
  const {data} = await downloadData(result);
  assert.deepEqual(unzipSync(data),unzipSync(readFileSync("examples/kart-league.orr.zip")));
});

test("custom headers preserve both classes and special results",async()=>{
  const csv = readCSV(text("examples/club.csv"));
  const result = convert(csv,JSON.parse(text("examples/club.mapping.json")),{sport:"karting"});
  assert.deepEqual(result.warnings,[]);
  const race=JSON.parse(new TextDecoder().decode((await downloadData(result)).data));
  assert.deepEqual(race,JSON.parse(text("examples/club.orr.json")));
  assert.deepEqual(race.classifications[0].entries.map(e=>e.position),[1,1,undefined]);
  assert.deepEqual(race.classifications[1].entries.map(e=>e.status),[undefined,"dns","dq"]);
});

test("batch CLI processes tab and semicolon files and refuses overwrite", t=>{
  const dir=mkdtempSync(join(tmpdir(),"csv-to-orr-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const inputs=[";","\t"].map((delimiter,i)=>{
    const path=join(dir,i+".csv");
    writeFileSync(path,("\ufeffDate,Name,Place\n2026-02-0"+(i+1)+",Ann,1").replaceAll(",",delimiter));
    return path;
  });
  const path=join(dir,"out.zip");
  const run=()=>execFileSync(process.execPath,["cli.js",...inputs,"-o",path],{stdio:"pipe"});
  run();
  const original=readFileSync(path);
  const files=Object.values(unzipSync(original));
  assert.equal(files.length,4);
  for(const file of files) assert.equal(JSON.parse(new TextDecoder().decode(file)).orr,"0.7");
  assert.throws(run,/EEXIST/);
  assert.deepEqual(original,readFileSync(path));
});

test("CLI exports a single race in 0.7 by default and legacy versions on request", t=>{
  const dir=mkdtempSync(join(tmpdir(),"csv-to-orr-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const version of ["0.11","0.7","0.6","0.5"]){
    const output=join(dir,version+".json");
    const flags=version==="0.7"?[]:["--orr-version",version];
    execFileSync(process.execPath,["cli.js","examples/club.csv","--preset","examples/club.mapping.json",
      "--sport","karting","-o",output,...flags],{stdio:"pipe"});
    assert.deepEqual(JSON.parse(text(output)),{...JSON.parse(text("examples/club.orr.json")),orr:version});
  }
});

test("ambiguous grouping fails explicitly",()=>{
  assert.throws(()=>convert(readCSV("Date,Place\n2026-01-01,1\n,2")),/dates are missing/);
});

test("overlapping result and preset paths fail without leaving a misleading output file",t=>{
  const dir=mkdtempSync(join(tmpdir(),"csv-to-orr-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const output=join(dir,"results.zip");
  assert.throws(()=>execFileSync(process.execPath,["cli.js","examples/kart-league.csv",
    "--save-preset",output,"-o",output],{stdio:"pipe"}),e=>/different paths/.test(e.stderr));
  assert.equal(existsSync(output),false);
});

test("the CLI rejects invalid UTF-8 in the table or its mapping",t=>{
  const dir=mkdtempSync(join(tmpdir(),"csv-to-orr-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const source=join(dir,"source.csv"), preset=join(dir,"mapping.json");
  const bad=Buffer.from([255]);
  writeFileSync(source,Buffer.concat([Buffer.from("Driver ID,Place\n"),bad,Buffer.from(",1")]));
  writeFileSync(preset,Buffer.concat([Buffer.from('{"position":"'),bad,Buffer.from('"}')]));
  for (const args of [[source],["examples/club.csv","--preset",preset]]) {
    assert.throws(()=>execFileSync(process.execPath,["cli.js",...args,"-o",join(dir,"race.json")],
      {stdio:"pipe"}),e=>/utf-8/i.test(e.stderr));
  }
});
