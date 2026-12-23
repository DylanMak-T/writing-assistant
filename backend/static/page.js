const $ = id => document.getElementById(id);
const labels = {name:"标题", audience:"目标读者", purpose:"写作目的", genre:"文体", length:"目标篇幅", style:"语言风格"};
const base = "/api/v1";
let report = null, draft = [], busy = false, dirty = false, timer, dragging;
const path = () => "/reports/"+report.id;
const show = (id,visible) => { $(id).hidden = !visible; };
function notice(text="",error=false) {
  $("notice").textContent=text;
  $("notice").classList.toggle("error",error);
  show("notice",!!text);
  if (error) $("notice").scrollIntoView({block:"nearest"});
}
async function api(route, body, method=body ? "POST":"GET", stream=false) {
  const response = await fetch(base+route,{method,headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined});
  if (!response.ok) {
    const data=await response.json();
    throw Error(data.error?.message||"操作失败，请重试。");
  }
  return stream ? response : response.json();
}
const guarded = fn => async (...args) => {
  try { await fn(...args); } catch(e) { notice(e.message||"请检查本机服务。",true); }
};
function facts() {
  return Object.fromEntries(Object.keys(labels).map(key=>[key,$("field-"+key).value.trim()]));
}
function length() { $("length").textContent=$("desc").value.length+" / 2000"; }
$("desc").oninput=length;
$("example").onclick=()=>{
  $("desc").value="标题：社区阅读需求调查，文体：报告，读者：志愿者，目的：改进选书方法，风格：客观，篇幅：4000 字。";
  length(); $("desc").focus();
};
async function historyList() {
  const options=(await api("/reports")).map(x=>new Option(x.name+" · "+x.updated_at.slice(5,16).replace("T"," "),x.id));
  $("history").replaceChildren(new Option("本机记录",""),...options);
  $("history").value=report?.id||"";
  return options;
}
function canLeave(){return !dirty||confirm("有未保存的修改，确定离开？");}
window.addEventListener("beforeunload",e=>{if(dirty){e.preventDefault();e.returnValue=true;}});
$("history").onchange=guarded(async ()=>{
  if(!$("history").value||!canLeave()){$("history").value=report?.id||"";return;}
  display(await api("/reports/"+$("history").value));
});
function reset(text=""){
  clearTimeout(timer);
  report=null;dirty=false;$("history").value="";
  $("desc").value=text;$("desc").rows=5;$("desc").readOnly=false;
  $("mode").value="mock";show("summary",false);
  length();notice();renderState();$("desc").focus();
}
$("new").onclick=()=>{if(canLeave())reset();};
$("revise").onclick=()=>{if(canLeave())reset(report.description);};
$("extract").onclick=guarded(async ()=>{
  const description=$("desc").value.trim();
  if(!description){$("desc").focus();throw Error("请先填写一句写作需求，或点「填入示例」。");}
  $("extract").disabled=true;
  try {
    display(await api("/reports",{description}));
    await historyList();
    $("field-name").focus();
  } finally {$("extract").disabled=false;}
});
function display(value){
  clearTimeout(timer);
  report=value;dirty=false;notice();
  draft=structuredClone(report.tree?.chapters||[]);
  $("desc").value=report.description;$("desc").readOnly=true;length();
  $("facts").replaceChildren();
  for (const [key,label] of Object.entries(labels)){
    const row=document.createElement("label");
    const field=document.createElement("input");
    field.id="field-"+key;field.value=report.facts[key]||"";field.maxLength=100;
    field.placeholder="待补充";field.oninput=()=>{dirty=true;renderButtons();updatePreview();};
    row.append(label,field);$("facts").append(row);
  }
  renderState();
  if(report.state==="generating"){
    const id=report.id;
    timer=setTimeout(guarded(async()=>{
      const v=await api("/reports/"+id);
      if(report?.id===id) display(v);
    }),800);
  }
  if(report.state==="failed")notice("上一次生成未完成（"+report.error+"）。可以重试，已有大纲会保留。",true);
}
function renderButtons(){
  const changedFacts=report&&Object.keys(labels).some(k=>facts()[k]!==report.facts[k]);
  const disabled=busy||report?.state==="generating";
  $("save").disabled=!dirty||changedFacts||disabled;
  $("confirm").disabled=dirty||disabled||!!report?.confirmed_at||!!report?.issues.length;
  $("confirm").textContent=report?.confirmed_at&&!dirty?"已确认":"确认大纲";
  $("download").setAttribute("aria-disabled",!!(dirty||disabled||report?.issues.length));
  if(report&&!dirty&&!disabled&&!report.issues.length)$("download").href=base+path()+"/outline.md";
  else $("download").removeAttribute("href");
  $("status").textContent=changedFacts?"写作信息已修改，请重新生成。":dirty?"修改尚未保存":report?.issues.length?
    "请修正第 "+report.issues.join("、")+" 章，每章需 3–5 项":report?.confirmed_at?"已确认 · 未生成正文":"待确认";
  $("status").className=dirty||report?.issues.length?"warn":"";
}
function renderState(){
  const pending=busy||report?.state==="generating", tree=!!report?.tree&&!pending;
  show("example",!report);show("extract",!report);show("tips",!report);show("review",!!report);
  show("result",tree);show("blank",!tree&&!pending);show("stream",pending);
  for(const id of ["new","history","generate","revise","mode"])$(id).disabled=pending;
  document.querySelectorAll("#facts input").forEach(el=>el.disabled=pending);
  [1,2,3].forEach(n=>$("step"+n).classList.toggle("active",n===(!report?1:tree||pending?3:2)));
  $("badge").textContent=pending?"生成中":tree?(report.mode==="mock"?"离线模拟 · 非真实模型":"真实模型 · "+report.model):report?"待生成":"等待输入";
  $("badge").className="badge "+(tree?report.mode:"");
  $("emptyTitle").textContent=report?"请核对提取结果":"从一句写作需求开始";
  $("emptyText").textContent=report?"生成后，九个章节将显示在这里。":"提取信息并核对后，即可预览九章大纲。";
  if(report) updatePreview();
  if(tree){
    $("name").textContent=report.name;
    $("stats").textContent="9 章 · "+draft.reduce((n,c)=>n+c.items.length,0)+" 个子标题　 /　版本 "+report.version+"　 /　未检索外部资料";
    draw(report.issues.map(i=>i-1));
  }
  renderButtons();
}
let previewSeq=0;
const updatePreview=guarded(async()=>{
  const n=++previewSeq,real=$("mode").value==="real";
  show("summary",real);
  $("generate").textContent=(draft.length?"重新生成":"生成")+(real?"真实大纲":"模拟大纲")+"　→";
  if(real){
    const v=await api("/preview",facts());
    if(n===previewSeq)$("summary").textContent="仅发送通用标签 · "+v.text;
  }
});
$("mode").onchange=updatePreview;
function el(tag, cls, text) {
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  if(text!==undefined)node.textContent=text;
  return node;
}
function opened(){return [...document.querySelectorAll("details")].flatMap((d,i)=>d.open?[i]:[]);}
function modified(){dirty=true;renderButtons();}
function input(value,label,change){
  const box=el("input");box.setAttribute("aria-label",label);box.value=value;box.maxLength=100;
  box.oninput=()=>{change(box.value);modified();};
  return box;
}
function button(text,label,disabled,action){
  const b=el("button","mini",text);b.title=label;b.setAttribute("aria-label",label);b.disabled=disabled;
  b.onclick=()=>{action();modified();draw(opened());};
  return b;
}
function draw(open=[]){
  const div=$("chapters");div.replaceChildren();
  draft.forEach((chapter,i)=>{
    const details=el("details"),summary=el("summary");
    details.open=open.includes(i);
    const title=el("strong","",chapter.title);
    summary.append(el("span","num",String(i+1).padStart(2,"0")),title,el("span","count",chapter.items.length+" 项"));
    const panel=el("div","editor");
    panel.append(input(chapter.title,"第"+(i+1)+"章标题",v=>{chapter.title=v;title.textContent=v;}));
    const list=chapter.items;
    const move=(from,to)=>{list.splice(to,0,...list.splice(from,1));};
    list.forEach((name,j)=>{
      const row=el("div","row"),handle=el("span","drag","⠿");
      handle.draggable=true;handle.title="拖动排序";
      handle.ondragstart=e=>{dragging={i,j};e.dataTransfer.setData("text/plain",String(j));};
      handle.ondragend=()=>{dragging=null;};
      row.ondragover=e=>{if(dragging?.i===i)e.preventDefault();};
      row.ondrop=e=>{
        e.preventDefault();
        if(dragging?.i===i){move(dragging.j,j);dragging=null;modified();draw(opened());}
      };
      row.append(handle,input(name,"第"+(i+1)+"章子标题"+(j+1),v=>list[j]=v),
        button("↑","上移",j===0,()=>move(j,j-1)),button("↓","下移",j===list.length-1,()=>move(j,j+1)),
        button("−","移除子标题",list.length<=3,()=>list.splice(j,1)));
      panel.append(row);
    });
    const add=button("＋ 添加子标题","添加子标题",list.length>=5,()=>list.push(""));
    add.className="link";panel.append(add);details.append(summary,panel);div.append(details);
  });
  $("expand").textContent=open.length===9?"收起全部":"展开全部";
}
$("expand").onclick=()=>draw(opened().length===9?[]:draft.map((_,i)=>i));
$("save").onclick=guarded(async()=>{
  if(draft.some(c=>!c.title.trim()||c.items.some(x=>!x.trim())||c.items.length<3||c.items.length>5))
    throw Error("每章需有标题和 3–5 个非空子标题。");
  if(!confirm("将修改保存为新版本？确认状态会重置，旧版仍保留。"))return;
  display(await api(path()+"/outline",{version:report.version,replace:true,chapters:draft},"PUT"));
  notice("已保存版本 "+report.version+"，请确认当前大纲。");await historyList();
});
$("confirm").onclick=guarded(async()=>{
  display(await api(path()+"/confirm",{version:report.version}));
  notice("大纲已确认，可下载文件。本轮不会生成正文。");
});
async function consume(response){
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer="",attempt=0;
  while(true){
    const {done,value}=await reader.read();
    if(done)throw Error("连接已断开，请重新查看本机记录。");
    buffer+=value;
    let end;
    while((end=buffer.indexOf("\n\n"))>=0){
      const [event,data]=buffer.slice(0,end).split("\n");
      buffer=buffer.slice(end+2);
      const v=JSON.parse(data.slice(6));
      if(event==="event: done")return v;
      if(event==="event: error")throw Error(v.error.message);
      if(event!=="event: chunk")continue;
      if(v.attempt!==attempt){$("stream").textContent="";attempt=v.attempt;}
      $("stream").textContent+=v.text;
      $("stream").scrollTop=$("stream").scrollHeight;
    }
  }
}
$("generate").onclick=guarded(async()=>{
  if(busy)return;
  const body={version:report.version,mode:$("mode").value,facts:facts(),replace:!!report.tree};
  if(body.replace&&!confirm("重新生成将使用新版本，未保存的修改会丢失。继续吗？"))return;
  busy=true;$("stream").textContent="";notice();renderState();
  try{
    if(body.mode==="real"){
      body.preview=(await api("/preview",body.facts)).text;
      body.approve=confirm("确认由获批模型处理以下通用摘要？仅限虚构样例。可能按用量付费，最多调用两次。\n\n"+body.preview);
      if(!body.approve)return;
    }
    const response=await api(path()+"/generate",body,"POST",true);
    const result=await consume(response);
    busy=false;display(result);await historyList();
    $("badge").scrollIntoView({block:"nearest"});
  }catch(e){
    busy=false;
    const original=report;
    try{
      const latest=await api(path());
      if(latest.updated_at!==original.updated_at)display(latest);
    }catch{}
    notice(e.message,true);
  }finally{busy=false;renderState();}
});
guarded(async()=>{
  const cfg=await api("/health");
  if(cfg.real_enabled)$("mode").add(new Option("真实模型 · "+cfg.name,"real"));
  const options=await historyList();
  if(options.length){display(await api("/reports/"+options[0].value));$("history").value=report.id;}
  else reset();
})();
