#!/usr/bin/env node
import {parseArgs} from "node:util";
import {readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {readCSV,convert,downloadData,defaultOrrVersion,decodeUTF8} from "./convert.js";

try {
  const {values,positionals}=parseArgs({allowPositionals:true,options:{
    output:{type:"string",short:"o"},preset:{type:"string"}, "save-preset":{type:"string"},
    sport:{type:"string"},series:{type:"string"},mode:{type:"string"},"orr-version":{type:"string"},help:{type:"boolean",short:"h"}
  }});
  if(values.help || !positionals.length) {
    console.log("csv-to-orr FILE.csv [MORE.csv ...] [-o PATH] [--mode auto|race|season] [--orr-version 0.7|0.6|0.5] [--preset FILE] [--save-preset FILE] [--series NAME] [--sport SPORT]");
    console.log("Defaults to ORR "+defaultOrrVersion+". Use --orr-version 0.6 or 0.5 for older readers.");
    if(!values.help) process.exitCode=1;
  } else {
    const preset=values.preset ? JSON.parse(decodeUTF8(await readFile(values.preset))) : undefined;
    const tables=await Promise.all(positionals.map(async path=>readCSV(await readFile(path))));
    const first=tables[0];
    if(tables.some(t=>JSON.stringify(t.headers)!==JSON.stringify(first.headers))) throw Error("Use identical headers in the same order across files.");
    const mapping=preset===undefined ? first.mapping : preset;
    const result=convert({...first,data:tables.flatMap(t=>t.data)},mapping,{
      series:values.series,sport:values.sport,orrVersion:values["orr-version"]
    });
    const {name,data}=await downloadData(result,values.mode);
    const path=values.output??name;
    if(values["save-preset"] && resolve(values["save-preset"])===resolve(path))
      throw Error("Choose different paths for the result and column preset.");
    const options={flag:"wx",mode:0o600};
    if(values["save-preset"]) await writeFile(values["save-preset"],JSON.stringify(mapping,null,2)+"\n",options);
    await writeFile(path,data,options);
    console.log(result.races.length+" race(s) written to "+path);
    for(const warning of result.warnings) console.warn(warning);
  }
} catch(e) {console.error(e.message);process.exitCode=1;}
