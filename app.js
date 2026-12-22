import viewer from "open-race-record/viewer";
import styles from "open-race-record/viewer/orr-view.css" with {type:"text"};
import club from "./examples/club.csv" with {type:"text"};
import clubPreset from "./examples/club.mapping.json";
import {fields,readTables,suggestPlan,previewImport,downloadData,defaultOrrVersion,decodeUTF8} from "./convert.js";
import sample from "./examples/kart-league.csv" with {type:"text"};
import template from "./importer.html" with {type:"text"};

function mount(host,root) {
  root.innerHTML=template;
  const style=document.createElement("style");
  style.textContent=styles;
  root.prepend(style);
  const $=id=>root.getElementById(id);
  $("version").value=defaultOrrVersion;
  const use=$("use");
  const action=host.getAttribute("action-label");
  if(action){
    use.hidden=false;
    use.textContent=action;
    $("export").classList.remove("primary");
  }
  if(host.hasAttribute("season-only")){
    $("mode").value="season";
    $("mode").parentElement.hidden=true;
  }
  let files=[],opened=[],tables=[],plan,result,revision=0;
  function save(data,name) {
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([data]));
    link.download=name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  // The controls hold every choice, so a saved preset is the whole plan.
  function readPlan(){
    const next={columns:{}};
    for(const select of $("mapping").querySelectorAll("select[data-field]")){
      if(select.selectedOptions[0]?.disabled) next.columns[select.name]=null;
      else if(select.value) next.columns[select.name]=select.value;
    }
    next.decimal=$("decimal").value || null;
    if(!$("dates").parentElement.hidden) next.dateOrder=$("dates").value || null;
    if(plan.keep?.length) next.keep=plan.keep.filter(header=>!Object.values(next.columns).includes(header));
    if(plan.lapColumns?.length && $("laps").checked) next.lapColumns=plan.lapColumns;
    if(plan.rounds && $("rounds").value!=="skip") next.rounds={columns:plan.rounds.columns,value:$("rounds").value || null};
    if(!$("names").parentElement.hidden) next.matchNames=$("names").value===""?null:$("names").value==="yes";
    if(next.columns.lapTime) next.lapTimes=$("elapsed").checked?"elapsed":"lap";
    return next;
  }
  function options(){
    return {series:$("series").value,sport:$("sport").value.trim(),orrVersion:$("version").value};
  }
  function preview(){
    const race=result.races[$("race").selectedIndex];
    $("render").innerHTML=viewer.renderHTML(race);
    viewer.enhance($("render"));
  }
  $("race").onchange=preview;
  function clearResult(){
    $("output").hidden=true;
    result=undefined;
    $("error").textContent=$("result").textContent="";
    $("problems").replaceChildren();
    use.disabled=$("export").disabled=true;
  }
  function showProblems(list){
    const order={error:0,warning:1,info:2}, limit=50;
    const rows=list.slice().sort((a,b)=>order[a.severity]-order[b.severity]);
    $("problems").replaceChildren(...rows.slice(0,limit).map(({severity,message,file,line,column,value})=>{
      const item=document.createElement("li"), where=document.createElement("small");
      item.className=severity;
      const label=document.createElement("strong");
      label.textContent={error:"Fix",warning:"Check",info:"Note"}[severity]+" ";
      where.textContent=[files.length>1 && file,line && "line "+line,column && line && column,value!==undefined && "“"+value+"”"].filter(Boolean).join(" · ");
      item.append(label,message+" ",where);
      return item;
    }));
    if(rows.length>limit){
      const more=document.createElement("li");
      more.textContent="And "+(rows.length-limit)+" more.";
      $("problems").append(more);
    }
  }
  function update(){
    clearResult();
    const converted=previewImport(tables,readPlan(),options());
    const reading=opened.flatMap(item=>item.diagnostics);
    const n=converted.races.length;
    if($("mode").value==="race" && n>1) converted.diagnostics.push({severity:"error",code:"many-races",message:"There are "+n+" races. Choose season output."});
    showProblems([...reading,...converted.diagnostics]);
    const ready=n>0 && ![...reading,...converted.diagnostics].some(row=>row.severity==="error");
    if(!n) return;
    result=converted;
    const selected=$("race").selectedIndex;
    $("race").replaceChildren(...result.races.map(({event},i)=>
      new Option(event.name || event.id, String(i))));
    $("race").selectedIndex=selected>=0 && selected<n ? selected : 0;
    $("race").hidden=n===1;
    // Rows with a problem are missing from the preview until they are fixed.
    try{preview();$("output").hidden=false;}catch{$("output").hidden=true;}
    $("result").textContent=ready ? n+" race"+(n===1?"":"s")+" · ORR "+result.season.orr+" validated" : "Not ready to save";
    $("export").textContent=n>1||$("mode").value==="season"?"Download season ZIP":"Download race JSON";
    use.disabled=$("export").disabled=!ready;
  }
  function mapFields(next){
    plan=next;
    const {headers,rows}=tables[0];
    const labels=Object.entries(fields).map(([field,text])=>{
      const label=document.createElement("label"), select=document.createElement("select");
      label.textContent=text;
      select.name=field;
      select.dataset.field="";
      const chosen=plan.columns?.[field];
      if (chosen===null) {
        const choose=new Option("Choose a column…","");
        choose.disabled=true;
        select.add(choose);
      }
      select.add(new Option("Skip",""));
      headers.forEach(h=>select.add(new Option(h,h)));
      if (chosen===null) select.selectedIndex=0;
      else select.value=chosen??"";
      label.append(select);
      return label;
    });
    $("mapping").replaceChildren(...labels);
    $("decimal").value=plan.decimal===null ? "" : plan.decimal ?? ".";
    $("dates").parentElement.hidden=plan.dateOrder===undefined;
    $("dates").value=plan.dateOrder ?? "";
    $("laps").parentElement.hidden=!plan.lapColumns?.length;
    $("laps").checked=true;
    $("rounds").parentElement.hidden=!plan.rounds;
    $("rounds").value=plan.rounds?.value ?? "";
    $("rounds-label").textContent=(plan.rounds?.columns.join(", ") ?? "")+" hold";
    $("names").parentElement.hidden=plan.matchNames===undefined;
    $("names").value=plan.matchNames===true?"yes":plan.matchNames===false?"no":"";
    $("elapsed").parentElement.hidden=!headers.length || !plan.columns?.lapTime;
    $("elapsed").checked=plan.lapTimes==="elapsed";
    const table=document.createElement("table");
    [headers,...rows.slice(0,5).map(row=>row.cells)].forEach((row,i)=>{
      const tr=table.insertRow();
      for(const value of row){
        const cell=document.createElement(i?"td":"th");
        cell.textContent=value;
        tr.append(cell);
      }
    });
    $("preview").replaceChildren(table);
    update();
  }
  let previousSettings;
  // Some programs put several tables in one file. Start with the fullest one.
  const known=table=>Object.values(suggestPlan(table).columns).filter(Boolean).length;
  function choose(index){
    const first=opened[0].tables[index], headings=JSON.stringify(first.headers);
    tables=opened.map((item,i)=>i ? item.tables.find(table=>JSON.stringify(table.headers)===headings) : first);
    if(tables.some(table=>!table)) throw Error("All files need the same headings in the same order.");
    $("summary").textContent=files.length+(files.length===1?" file · ":" files · ")+tables.reduce((n,{rows})=>n+rows.length,0)+" rows";
  }
  async function open(chosen,example=false,encoding){
    const settings=["series","sport","mode"];
    if(example){
      previousSettings ??= settings.map(id=>$(id).value);
      $("series").value=example==="club"?"Spring Open":"Fictional Kart League";
      $("sport").value="karting";
      $("mode").value=example==="club" && !host.hasAttribute("season-only")?"auto":"season";
    }else if(previousSettings){
      settings.forEach((id,i)=>$(id).value=previousSettings[i]);
      previousSettings=undefined;
    }
    const id=++revision;
    clearResult();
    $("editor").hidden=true;
    $("race").replaceChildren();
    $("render").replaceChildren();
    try {
      files=chosen;
      const read=await Promise.all(chosen.map(async file=>readTables(new Uint8Array(await file.arrayBuffer()),{name:file.name,encoding})));
      if(id!==revision) return;
      opened=read;
      const empty=read.find(item=>!item.tables.length);
      if(empty) throw Error((chosen.length>1?empty.name+". ":"")+empty.diagnostics.at(-1).message);
      const list=read[0].tables, best=list.reduce((top,table,i)=>known(table)>known(list[top])?i:top,0);
      $("table").replaceChildren(...list.map((table,i)=>new Option((table.name||"Table "+(i+1))+" · "+table.rows.length+" rows",String(i))));
      $("table").selectedIndex=best;
      $("table").parentElement.hidden=list.length<2;
      const guess=read.find(item=>item.diagnostics.some(row=>row.code==="encoding"));
      $("encoding").parentElement.hidden=!guess && !encoding;
      $("encoding").value=encoding ?? "";
      choose(best);
      $("editor").hidden=false;
      mapFields(example==="club"?{columns:clubPreset}:suggestPlan(tables[0]));
      $("fields").open=!example || !result;
      $("editor").scrollIntoView({block:"start"});
    } catch(e){if(id===revision) $("error").textContent=e.message;}
  }
  $("choose").onclick=()=>$("files").click();
  $("files").onchange=e=>{if(e.target.files.length) open([...e.target.files]);e.target.value="";};
  for(const [key,text] of [["sample",sample],["club",club]]){
    $(key+"-rows").textContent=text.split(/\r?\n/).slice(0,4).join("\n");
  }
  $("club").onclick=()=>open([new File([club],"club.csv")],"club");
  $("club-download").onclick=()=>save(club,"club.csv");
  $("sample").onclick=()=>open([new File([sample],"kart-league.csv")],true);
  $("sample-download").onclick=()=>save(sample,"kart-league.csv");
  $("drop").ondragover=e=>{e.preventDefault();$("drop").classList.add("active");};
  $("drop").ondragleave=()=>$("drop").classList.remove("active");
  $("drop").ondrop=e=>{e.preventDefault();$("drop").ondragleave();if(e.dataTransfer.files.length) open([...e.dataTransfer.files]);};
  $("editor").oninput=e=>{
    if(e.target===$("preset")) return;
    revision++;
    if(e.target===$("encoding")) return void open(files,false,$("encoding").value);
    if(e.target===$("table")){
      try{choose($("table").selectedIndex);mapFields(suggestPlan(tables[0]));}
      catch(err){clearResult();$("error").textContent=err.message;}
      return;
    }
    // Matching a heat, an ID or a number can raise or settle the question of names.
    if(["heat","lapTime","ref","number","name"].includes(e.target.name)){
      const asked=previewImport(tables,{...readPlan(),matchNames:undefined},options()).diagnostics.some(row=>row.code==="choose-same-racer");
      if($("names").parentElement.hidden && asked) $("names").value="";
      $("names").parentElement.hidden=!asked;
    }
    if(e.target.name==="lapTime") $("elapsed").parentElement.hidden=!e.target.value;
    if(e.target.name==="date"){
      // A new date column may need its own day and month order.
      const {dateOrder}=suggestPlan({...tables[0],headers:tables[0].headers.map(h=>h===e.target.value?"Date":h)});
      $("dates").parentElement.hidden=!e.target.value || dateOrder===undefined;
      $("dates").value=dateOrder ?? "";
    }
    update();
  };
  $("load").onclick=()=>$("preset").click();
  $("preset").onchange=async e=>{
    const file=e.target.files[0];
    e.target.value="";
    if(!file)return;
    const id=++revision;
    clearResult();
    try{
      const preset=JSON.parse(decodeUTF8(new Uint8Array(await file.arrayBuffer())));
      if(id!==revision) return;
      if(!preset || typeof preset!=="object" || Array.isArray(preset)) throw Error("That file is not a column preset.");
      // Presets saved before 0.6 hold just the columns.
      const saved=preset.columns ? preset : {columns:preset};
      const wrong=Object.entries(saved.columns).find(([field,header])=>!Object.hasOwn(fields,field) || (header!==null && !tables[0].headers.includes(header)));
      if(wrong) throw Error("The preset names "+wrong[1]+" for "+wrong[0]+", which this file does not have.");
      mapFields({decimal:plan.decimal,dateOrder:plan.dateOrder,matchNames:plan.matchNames,...saved});
    }catch(err){if(id===revision) $("error").textContent=err.message;}
  };
  $("save").onclick=()=>save(JSON.stringify(readPlan(),null,2),"mapping.json");
  async function deliver(button){
    const snapshot=result;
    if(!snapshot) return;
    button.disabled=true;
    try{
      const {data,name}=await downloadData(snapshot,$("mode").value);
      if(result!==snapshot || !host.isConnected) return;
      if(button===$("export")) return save(data,name);
      const file=new File([data],name,{type:name.endsWith(".zip")?"application/zip":"application/json"});
      host.dispatchEvent(new CustomEvent("orr-ready",{detail:{file},bubbles:true,composed:true}));
    }catch(e){if(result===snapshot) $("error").textContent=e.message;}
    finally{if(result===snapshot) button.disabled=false;}
  }
  $("export").onclick=()=>deliver($("export"));
  use.onclick=()=>deliver(use);
}

class CsvToOrr extends HTMLElement {
  connectedCallback(){
    if(!this.shadowRoot) mount(this,this.attachShadow({mode:"open"}));
  }
}
if(!customElements.get("csv-to-orr")) customElements.define("csv-to-orr", CsvToOrr);
