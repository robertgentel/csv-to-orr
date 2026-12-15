import viewer from "open-race-record/viewer";
import styles from "open-race-record/viewer/orr-view.css" with {type:"text"};
import club from "./examples/club.csv" with {type:"text"};
import clubPreset from "./examples/club.mapping.json";
import {columns,readCSV,convert,downloadData,defaultOrrVersion,decodeUTF8} from "./convert.js";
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
  let csv,result,revision=0;
  function save(data,name) {
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([data]));
    link.download=name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  function mapping(){
    return Object.fromEntries([...$("mapping").querySelectorAll("select")].flatMap(s=>
      s.selectedOptions[0]?.disabled ? [[s.name,null]] : s.value ? [[s.name,s.value]] : []));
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
    $("error").textContent=$("result").textContent=$("warnings").textContent="";
    use.disabled=$("export").disabled=$("save").disabled=true;
  }
  function update(){
    clearResult();
    try {
      const converted=convert(csv,mapping(),options());
      const n=converted.races.length;
      if($("mode").value==="race" && n>1) throw Error("Multiple races found. Choose season output.");
      result=converted;
      const selected=$("race").selectedIndex;
      $("race").replaceChildren(...result.races.map(({event},i)=>
        new Option(event.name || event.id, String(i))));
      $("race").selectedIndex=selected>=0 && selected<n ? selected : 0;
      $("race").hidden=n===1;
      preview();
      $("output").hidden=false;
      $("result").textContent=n+" race"+(n===1?"":"s")+" · ORR "+result.season.orr+" validated";
      $("warnings").textContent=result.warnings.join(" ");
      $("export").textContent=n>1||$("mode").value==="season"?"Download season ZIP":"Download race JSON";
      use.disabled=$("export").disabled=$("save").disabled=false;
    } catch(e){clearResult();$("error").textContent=e.message;}
  }
  function mapFields(preset){
    const labels=Object.entries(columns).map(([field,names])=>{
      const label=document.createElement("label"), select=document.createElement("select");
      label.textContent=names[0];
      select.name=field;
      if (preset[field]===null) {
        const choose=new Option("Choose a column…","");
        choose.disabled=true;
        select.add(choose);
      }
      select.add(new Option("Skip",""));
      csv.headers.forEach(h=>select.add(new Option(h,h)));
      if (preset[field]===null) select.selectedIndex=0;
      else select.value=preset[field]??"";
      label.append(select);
      return label;
    });
    $("mapping").replaceChildren(...labels);
    update();
  }
  let previousSettings;
  async function open(files,example=false){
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
      const tables=await Promise.all(files.map(async f=>readCSV(new Uint8Array(await f.arrayBuffer()))));
      if(id!==revision) return;
      csv=tables[0];
      if(tables.some(t=>JSON.stringify(t.headers)!==JSON.stringify(csv.headers))) throw Error("All files need the same headers in the same order.");
      csv.data=tables.flatMap(t=>t.data);
      $("summary").textContent=files.length+(files.length===1?" file · ":" files · ")+csv.data.length+" results";
      const table=document.createElement("table");
      [csv.headers,...csv.data.slice(0,5)].forEach((row,i)=>{
        const tr=table.insertRow();
        for(const value of row){
          const cell=document.createElement(i?"td":"th");
          cell.textContent=value;
          tr.append(cell);
        }
      });
      $("preview").replaceChildren(table);
      $("editor").hidden=false;
      mapFields(example==="club"?clubPreset:csv.mapping);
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
      convert(csv,preset,options());
      mapFields(preset);
    }catch(err){if(id===revision) $("error").textContent=err.message;}
  };
  $("save").onclick=()=>save(JSON.stringify(mapping(),null,2),"mapping.json");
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
