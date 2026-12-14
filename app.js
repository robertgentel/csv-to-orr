import {columns,readCSV,convert,downloadData} from "./convert.js";
import sample from "./examples/kart-league.csv" with {type:"text"};
import template from "./importer.html" with {type:"text"};

function mount(host,root) {
  root.innerHTML=template;
  const $=id=>root.getElementById(id);
  const use=$("use");
  const action=host.getAttribute("action-label");
  if(action){
    use.hidden=false;
    use.textContent=action;
    $("export").classList.remove("primary");
    if(host.hasAttribute("season-only")){
      $("mode").value="season";
      $("mode").parentElement.hidden=true;
    }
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
    return Object.fromEntries([...$("mapping").querySelectorAll("select")].filter(s=>s.value).map(s=>[s.name,s.value]));
  }
  function update(){
    result=undefined;
    $("error").textContent=$("result").textContent=$("warnings").textContent="";
    use.disabled=$("export").disabled=true;
    try {
      const converted=convert(csv,mapping(),{series:$("series").value,sport:$("sport").value.trim()});
      const n=converted.races.length;
      if($("mode").value==="race" && n>1) throw Error("Multiple races found. Choose season output.");
      result=converted;
      $("result").textContent=n+" race"+(n===1?"":"s")+" · ORR schema checked";
      $("warnings").textContent=result.warnings.join(" ");
      $("export").textContent=n>1||$("mode").value==="season"?"Download season ZIP":"Download race JSON";
      use.disabled=$("export").disabled=false;
    } catch(e){$("error").textContent=e.message;}
  }
  function mapFields(preset){
    const labels=Object.entries(columns).map(([field,names])=>{
      const label=document.createElement("label"), select=document.createElement("select");
      label.textContent=names[0];
      select.name=field;
      select.add(new Option("Skip",""));
      csv.headers.forEach(h=>select.add(new Option(h,h)));
      select.value=preset[field]??"";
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
      $("series").value="Fictional Kart League";
      $("sport").value="karting";
      $("mode").value="season";
    }else if(previousSettings){
      settings.forEach((id,i)=>$(id).value=previousSettings[i]);
      previousSettings=undefined;
    }
    const id=++revision;
    $("editor").hidden=true;
    result=undefined;
    $("error").textContent="";
    try {
      const tables=await Promise.all(files.map(async f=>readCSV(await f.text())));
      if(id!==revision) return;
      csv=tables[0];
      if(tables.some(t=>JSON.stringify(t.headers)!==JSON.stringify(csv.headers))) throw Error("All files need the same headers in the same order.");
      csv.data=tables.flatMap(t=>t.data);
      $("summary").textContent=files.length+" file(s) · "+csv.data.length+" results";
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
      mapFields(csv.mapping);
    } catch(e){if(id===revision) $("error").textContent=e.message;}
  }
  $("choose").onclick=()=>$("files").click();
  $("files").onchange=e=>{if(e.target.files.length) open([...e.target.files]);e.target.value="";};
  $("sample").onclick=()=>open([new File([sample],"kart-league.csv")],true);
  $("sample-download").onclick=()=>save(sample,"kart-league.csv");
  $("drop").ondragover=e=>{e.preventDefault();$("drop").classList.add("active");};
  $("drop").ondragleave=()=>$("drop").classList.remove("active");
  $("drop").ondrop=e=>{e.preventDefault();$("drop").ondragleave();if(e.dataTransfer.files.length) open([...e.dataTransfer.files]);};
  $("editor").oninput=update;
  $("load").onclick=()=>$("preset").click();
  $("preset").onchange=async e=>{
    const file=e.target.files[0];
    e.target.value="";
    if(!file)return;
    try{
      const preset=JSON.parse(await file.text());
      convert(csv,preset);
      mapFields(preset);
    }catch(err){$("error").textContent=err.message;}
  };
  $("save").onclick=()=>save(JSON.stringify(mapping(),null,2),"mapping.json");
  $("export").onclick=async()=>{
    try{const {data,name}=await downloadData(result,$("mode").value);save(data,name);}
    catch(e){$("error").textContent=e.message;}
  };
  use.onclick=async()=>{
    const snapshot=result;
    use.disabled=true;
    try{
      const {data,name}=await downloadData(snapshot,$("mode").value);
      if(result!==snapshot || !host.isConnected) return;
      const file=new File([data],name,{type:name.endsWith(".zip")?"application/zip":"application/json"});
      host.dispatchEvent(new CustomEvent("orr-ready",{detail:{file},bubbles:true,composed:true}));
    }catch(e){$("error").textContent=e.message;}
    finally{if(result===snapshot) use.disabled=false;}
  };
}

class CsvToOrr extends HTMLElement {
  connectedCallback(){
    if(!this.shadowRoot) mount(this,this.attachShadow({mode:"open"}));
  }
}
if(!customElements.get("csv-to-orr")) customElements.define("csv-to-orr", CsvToOrr);
