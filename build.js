import {build} from "esbuild";
import {readFile,writeFile,mkdir} from "node:fs/promises";

const bundle=await build({entryPoints:["app.js"],bundle:true,minify:true,legalComments:"inline",write:false,metafile:true});
const packages=new Set(Object.keys(bundle.metafile.inputs)
  .filter(path=>path.startsWith("node_modules/")).map(path=>path.split("/")[1]));
const notices=[await readFile("NOTICE","utf8"),await readFile("schema/LICENSE","utf8")];
for (const name of [...packages].sort()) {
  const license=name==="require-from-string"?"license":"LICENSE";
  notices.push(name,await readFile("node_modules/"+name+"/"+license,"utf8"));
}
const script="/*! csv-to-orr · bundled licenses\n"+notices.join("\n").replaceAll("*/","* /")+"*/\n"+bundle.outputFiles[0].text;
const template=await readFile("index.in.html","utf8");
await mkdir("dist",{recursive:true});
await writeFile("dist/index.html",template.replace("/* bundle */",()=>script.replace(/<\/script/gi,"<\\/script")));
await writeFile("dist/csv-to-orr.js",script);
