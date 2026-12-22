#!/usr/bin/env node
import {parseArgs} from "node:util";
import {readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {readTables,suggestPlan,previewImport,downloadData,defaultOrrVersion,orrVersions,decodeUTF8} from "./convert.js";

try {
  const {values,positionals}=parseArgs({allowPositionals:true,options:{
    output:{type:"string",short:"o"},preset:{type:"string"}, "save-preset":{type:"string"},
    sport:{type:"string"},series:{type:"string"},mode:{type:"string"},"orr-version":{type:"string"},
    encoding:{type:"string"},table:{type:"string"},check:{type:"boolean"},"match-names":{type:"boolean"},help:{type:"boolean",short:"h"}
  }});
  if(values.help || !positionals.length) {
    console.log("csv-to-orr FILE.csv [MORE.csv ...] [-o PATH] [--mode auto|race|season] [--orr-version 0.11|0.7|0.6|0.5] [--preset FILE] [--save-preset FILE] [--series NAME] [--sport SPORT] [--encoding NAME] [--table NUMBER] [--match-names] [--check]");
    console.log("--check reports problems without writing a file. Problems name the line and column.");
    console.log("Defaults to ORR "+defaultOrrVersion+". Use --orr-version 0.11 for the latest format, or 0.6 or 0.5 for older readers.");
    if(!values.help) process.exitCode=1;
  } else {
    const preset=values.preset ? JSON.parse(decodeUTF8(await readFile(values.preset))) : undefined;
    const version=values["orr-version"]??defaultOrrVersion;
    if(!orrVersions.includes(version)) throw Error("Choose ORR "+orrVersions.join(", ")+".");
    const opened=await Promise.all(positionals.map(async path=>readTables(await readFile(path),{name:path,encoding:values.encoding})));
    const known=table=>Object.values(suggestPlan(table).columns).filter(Boolean).length;
    const list=opened[0].tables;
    const chosen=values.table ? list[Number(values.table)-1] : list.toSorted((a,b)=>known(b)-known(a))[0];
    if(values.table && !chosen) throw Error("Choose a table from 1 to "+list.length+".");
    if(list.length>1) console.warn("Reading table "+(list.indexOf(chosen)+1)+" of "+list.length+" ("+(chosen.name||"untitled")+"). Use --table to choose another.");
    const tables=opened.map((item,i)=>i ? item.tables.find(table=>JSON.stringify(table.headers)===JSON.stringify(chosen?.headers)) ?? item.tables[0] : chosen);
    // Presets saved before 0.6 hold just the columns.
    const suggested=chosen && suggestPlan(chosen);
    const plan=preset===undefined ? suggested :
      {decimal:suggested?.decimal,dateOrder:suggested?.dateOrder,matchNames:suggested?.matchNames,...(preset?.columns ? preset : {columns:preset})};
    if(plan && values["match-names"]) plan.matchNames=true;
    const result=previewImport(tables.filter(Boolean),plan,{series:values.series,sport:values.sport,orrVersion:version});
    const problems=[...opened.flatMap(item=>item.diagnostics),...result.diagnostics];
    for(const {severity,message,file,line,column,value} of problems) if(severity!=="info" || values.check)
      console.warn([severity,[file,line].filter(Boolean).join(":"),column,value!==undefined && JSON.stringify(value)].filter(Boolean).join(" ")+": "+message);
    const errors=problems.filter(row=>row.severity==="error").length;
    if(errors) throw Error(errors+(errors===1?" problem":" problems")+" to fix. Nothing was written.");
    if(values.check) console.log("Ready. "+result.races.length+" race(s) found.");
    else {
      const {name,data}=await downloadData(result,values.mode);
      const path=values.output??name;
      if(values["save-preset"] && resolve(values["save-preset"])===resolve(path))
        throw Error("Choose different paths for the result and column preset.");
      const options={flag:"wx",mode:0o600};
      if(values["save-preset"]) await writeFile(values["save-preset"],JSON.stringify(plan,null,2)+"\n",options);
      await writeFile(path,data,options);
      console.log(result.races.length+" race(s) written to "+path);
    }
  }
} catch(e) {console.error(e.message);process.exitCode=1;}
