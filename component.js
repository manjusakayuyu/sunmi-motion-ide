import {prepareEntry} from './browser-store.js';
await prepareEntry('component');
import {$,call} from "./ui.js";
import {spatialLane,spatialScenes} from "./spatial-scenes.js";
import {createLane,policies,layouts} from "./component-samples.js";
const pid=location.hash.slice(1),params=new URLSearchParams(location.search);
const state=await call("project?pid="+encodeURIComponent(pid));
const spec=state.project.componentStudies.trial,kind=spec.component;
const colors=["#ac5221","#207984","#805b98"];
const scopes={
  segmented:"比较相邻与跨项移动。可在 Inspector 切换等宽和不等宽选项。",
  tabs:"横向采用 Tabs/md，侧边使用 SUNUI 导航行。切换时可读取该项目修订的实际内容。",
  accordion:"组合研究 · 使用 SUNUI 中号展开行与箭头。观察内容展开及下方两行的位置。",
  select:"比较透明度与锚点尺寸。展开中可再次点击关闭，或选择已完整显示的选项。"
};
const refinement=spec.kind==="morphContent.v1";
const spatial=spec.kind==="spatialTransition.v1"||refinement,definition=spatialScenes[kind];
const labels=refinement?{layers:"C · 原方案",unified:"C2 · 整层 Alpha"}:spatial?definition.policies:policies[kind];
if(spatial){
  document.body.classList.add("spatial-lab");document.querySelector("header span").textContent="Creation 004-C";
  document.querySelector("summary").textContent="输入、控制权与空间事件";
  Object.assign($("width"),{min:360,max:560,value:kind==="drawer"?520:360});
}
if(refinement){
  document.querySelector("header span").textContent="MC-REVIEW-004";
  $("contentLabel").hidden=false;$("alphaLabel").hidden=false;
  if(state.source){$("baselineLink").hidden=false;$("baselineLink").href="./component.html#"+state.source;}
}
const title=refinement?"Shared Element Morph · C2":spatial?definition.name:kind[0].toUpperCase()+kind.slice(1);
document.title=title+" · SUNUI 组件运动研究";$("title").textContent=title+" · 运动对照";
$("scope").textContent=refinement?"点击商品，在展开或收起途中再次点击。两组使用同一商品及几何轨迹。可切换文本量，或在详情中移动、移除原卡片。":spatial?definition.scope:scopes[kind];$("studio").href="./?mode=live#"+pid;
$("physics").textContent="ζ = 0.85 · 强化距离适应 ω = clamp(36 × √(96 / d), 24, 65) rad/s · 研究参数 Proposed";
const options=(select,entries)=>select.replaceChildren(...entries.map(([k,v])=>new Option(v,k)));
options($("layout"),Object.entries(spatial?definition.layouts:layouts[kind]));$("remoteLabel").hidden=kind!=="tabs";
const metrics=[[4,kind==="select"||kind==="accordion"?"实际展开高度 px":"实际指示器位置 px"],
  [5,kind==="accordion"?"相邻行位移 px":kind==="select"?"锚点方向":"指示器尺寸 px"],
  [6,"实际内容 / 面板透明度"],[1,kind==="select"?"展开进度速度 /s":"主通道速度 px/s"],[2,kind==="select"?"展开进度加速度 /s²":"主通道加速度 px/s²"],[3,kind==="select"?"展开进度目标 0–1":"主通道目标 px"]];
if(kind==="tabs")metrics.push([10,"选中内容偏移 px"]);
const spatialMetrics=[[4,({sheet:"实际显露高度 px",drawer:"抽屉显露宽度 px",dialog:"表面实际宽度 px",morph:"物质实际宽度 px"})[kind]],
 [5,({sheet:"摘要位置 Y px",drawer:"正文位置 X px",dialog:"原生模态权限 0/1",morph:"物质位置 X px"})[kind]],
 [6,"表面透明度"],[11,"表面左缘 px"],[12,"表面上缘 px"],[14,"表面高度 px"],[15,"圆角 px"],[16,"控制权 0 系统 / 1 手柄 / 2 模态"],
 [1,kind==="dialog"?"透明度速度 /s":"主通道速度 px/s"],[2,kind==="dialog"?"透明度加速度 /s²":"主通道加速度 px/s²"],[17,"目标锚点 X px"],[18,"目标锚点 Y px"],[21,"有效业务操作次数"]];
if(kind==="drawer")spatialMetrics.push([10,"正文真实排版宽度 px"]);
if(kind==="sheet")spatialMetrics.push([23,"正文滚动距离 px"]);
if(kind==="morph")spatialMetrics.push([24,"详情内容透明度"]);
if(refinement)spatialMetrics.push([25,"转场物理进度"],[26,"生命周期阶段"],[27,"转场编号"],[28,"新增内容语义可用"],[29,"新增文字排版宽度 px"],[31,"焦点归属"],[32,"新增内容有效透明度"]);
options($("metric"),spatial?spatialMetrics:metrics);
if(refinement)$("metric").value="24";
let plan,trial,lanes=[],cards=[],trace,choice,locked=false,busy=false,origin=null,sequence=[],roundKey=0,dirty=false,recordFrame=0;
let sharedRequests=new Map(),loads=new Set(),dispatchTime=null;
const now=()=>performance.now()/1000;
const tip=s=>{$("notice").textContent=s;};
function guard(fn){return async()=>{if(busy)return;busy=true;try{await fn();}catch(e){tip(e.message);}finally{busy=false;controls();}};}
function relative(t){origin??=t;return +((t-origin)*1000).toFixed(3);}
function log(i,type,t,data){
  if(locked||trace.truncated)return;
  if(trace.events.length>=500){trace.truncated=true;return;}
  trace.events.push({lane:i,type,ms:Math.max(trace.events.at(-1)?.ms??0,relative(t)),...data});dirty=true;
}
function contentLoad(lane,index,gen){
  const key=roundKey,requestKey=plan.revision+"/"+index;
  let request=sharedRequests.get(requestKey);
  if(!request){
    request=call("component/content?pid="+pid+"&revision="+plan.revision+"&index="+index);
    sharedRequests.set(requestKey,request);
    const drop=()=>{if(sharedRequests.get(requestKey)===request)sharedRequests.delete(requestKey);};request.then(drop,drop);
  }
  const p=request.then(r=>complete("loaded",r.body),()=>complete("load-error"));
  function complete(type,body){
    if(key!==roundKey||locked)return;
    if(gen!==lane.generation)type="load-discarded";
    else lane.pageStatus(index,type==="loaded"?"ready":"error",body);
    log(lanes.indexOf(lane),type,now(),{index,gen});
  }
  loads.add(p);p.finally(()=>loads.delete(p));
}
function action(i,op,index,source,t){
  const lane=lanes[i];dispatchTime=t;
  let accepted;try{accepted=lane.input(op,index,t,source);}finally{dispatchTime=null;}
  if(!accepted)return;
  log(i,"input",t,{action:op,index,source,selected:lane.selected,open:lane.open,...(spatial?{business:lane.business}:{})});
}
function interact(i,op,index,source){
  if(locked||busy)return;
  sequence=[];const t=now();
  const desired=op==="toggle"?!lanes[i].open:null;
  const directRelease=op==="releaseDrag"||op==="cancelDrag";
  const targets=$("sync").checked&&!directRelease?lanes.map((_,j)=>j):[i];
  for(const j of targets){
    if(op==="toggle"&&lanes[j].open===desired)continue;
    action(j,op,index,source,t);
  }
  if(kind==="dialog"&&targets.length>1){
    const lane=lanes[i];(lane.open?lane.cancel:lane.trigger).focus({preventScroll:true});
  }
  capture(t,true);controls();
}
function controls(){
  if(!plan)return;
  const mask=plan.blind&&!choice;
  cards.forEach((c,i)=>{c.textContent=mask?"样本 "+(i+1):labels[plan.lanes[i]];c.style.color=colors[i];});
  $("sync").disabled=locked||busy;$("save").disabled=locked||busy||!trace.events.length;
  $("standard").disabled=locked||busy||!!sequence.length;
  $("voteGroup").hidden=!plan.blind||!!choice;
  $("reveal").disabled=busy||!$("vote").value||trace.truncated||!lanes.every((_,i)=>trace.events.some(e=>e.type==="input"&&e.lane===i));
  $("result").textContent=choice?"已保存选择 · "+(choice.slot==="tie"?"无可辨差异":"样本 "+(choice.slot+1)+" · "+labels[choice.selected]):"";
}
function capture(t,force=false){
  const moving=lanes.some(l=>l.active()),rows=lanes.map(l=>l.render(t));
  if(origin===null||trace.truncated||!(dirty||moving||force))return;
  trace.frames.push([relative(t),...rows]);dirty=false;
  if(trace.frames.length>=640){trace.truncated=true;tip("已达到本轮记录上限，可保存并开启下一轮。");}
  recordFrame=trace.frames.length-1;chart();
}
function chart(){
  const g=$("chart").getContext("2d"),w=g.canvas.width,h=g.canvas.height,k=+$("metric").value;
  g.clearRect(0,0,w,h);
  if(!trace.frames.length){$("reading").textContent="操作组件后显示实际运行曲线。";return;}
  const rows=trace.frames,values=rows.flatMap(f=>f.slice(1).map(r=>r[k]));
  const lo=Math.min(0,...values),hi=Math.max(lo+.001,...values),y=n=>12+(hi-n)/(hi-lo)*(h-36);
  const t0=rows[0][0],end=rows.at(-1)[0],x=ms=>54+(w-68)*(ms-t0)/Math.max(1,end-t0);
  g.strokeStyle="#cad3d0";g.beginPath();g.moveTo(54,y(0));g.lineTo(w-12,y(0));g.stroke();
  g.fillStyle="#445357";g.font="12px system-ui";g.fillText(hi.toFixed(2),3,16);g.fillText(lo.toFixed(2),3,h-22);g.fillText(Math.round(end)+" ms",w-77,h-3);
  lanes.forEach((_,i)=>{g.strokeStyle=colors[i];g.lineWidth=2;g.beginPath();rows.forEach((f,j)=>{g[j?"lineTo":"moveTo"](x(f[0]),y(f[i+1][k]));});g.stroke();});
  const f=rows[recordFrame];if(locked){g.strokeStyle="#445357";g.beginPath();g.moveTo(x(f[0]),5);g.lineTo(x(f[0]),h-15);g.stroke();}
  $("reading").textContent=rows.length+" 帧 · 浏览器 rAF / DOM · ζ 0.85"+(plan.blind&&!choice?"":" · 本帧主通道 "+f.slice(1).map(r=>r[7].toFixed(1)).join(" / ")+" rad/s");
  if(refinement){
    const annotation={24:"新增内容整层 Alpha",26:"0 列表，1 展开中，2 详情，3 收起中，4 原位缺失",
      28:"0 隐藏语义，1 可读",31:"0 样本外，1 共有内容，2 补充说明，3 研究控件",32:"整层 Alpha × 物质表面 Alpha"}[k];
    if(annotation)$("reading").textContent+=" · "+annotation;
  }
}
function reviewFrame(i){
  recordFrame=i;const frame=trace.frames[i];
  lanes.forEach((l,j)=>{
    if(plan.remote){
      for(let k=0;k<trial.items.length;k++)l.pageStatus(k,k?"unloaded":"ready");
      let selected=0;
      for(const e of trace.events){
        if(e.ms>frame[0])break;if(e.lane!==j)continue;
        if(e.type==="input"){if(l.status[selected]==="loading")l.pageStatus(selected,"unloaded");selected=e.index;l.pageStatus(e.index,"loading");}
        if(e.type==="loaded"||e.type==="load-error")l.pageStatus(e.index,e.type==="loaded"?"ready":"error");
      }
    }
    l.restore(frame[j+1]);
  });
  $("scrub").value=i;$("frame").textContent=Math.round(frame[0])+" ms";chart();
}
function install(next,project,record){
  for(const lane of lanes)lane.dispose?.();
  roundKey++;sharedRequests=new Map();loads=new Set();sequence=[];origin=null;dirty=false;plan=next;trial=project.componentStudies.trial;
  trace=record?.trace??{measurement:"browser-rAF/DOM",events:[],frames:[],truncated:false,...(spatial?{round:plan.id}:{})};
  choice=record?.choice??null;locked=!!record?.trace;
  $("lanes").replaceChildren();lanes=[];cards=[];recordFrame=0;
  next.lanes.forEach((policy,i)=>{
    const card=document.createElement("article");card.className="lane";const heading=document.createElement("h3"),stage=document.createElement("div");stage.className="stage";stage.style.width=(plan.width??336)+"px";
    card.append(heading,stage);$("lanes").append(card);cards.push(heading);
    const act=(op,j,source)=>interact(i,op,j,source);
    const bound=spatial?{...trial,material:project.objects[trial.object]}:trial;
    if(plan.contract==="morphContent.v1"){
      bound.additional=plan.content==="source"?trial.details.slice(0,2):trial.contentSets[plan.content];
    }
    lanes.push(spatial?spatialLane(stage,bound,plan,policy,act,(type,info)=>log(i,type,dispatchTime??now(),info)):createLane(stage,trial,plan,policy,act,contentLoad));
    stage.inert=locked;
  });
  $("width").value=next.width??336;$("layout").value=next.layout;$("remote").checked=next.remote;$("blind").checked=next.blind;
  if(plan.contract==="morphContent.v1"){
    $("content").value=plan.content;$("alphaExponent").value=String(plan.alphaExponent);
  }
  options($("vote"),[["","请选择"],...lanes.map((_,i)=>[i,"样本 "+(i+1)]),["tie","无可辨差异"]]);
  $("scrubLabel").hidden=!locked;
  if(locked){$("scrub").max=trace.frames.length-1;reviewFrame(trace.frames.length-1);}
  else chart();
  $("events").textContent=locked?trace.events.map(e=>JSON.stringify(e)).join("\n"):"";
  controls();
}
function setAddress(id){const u=new URL(location.href);if(id)u.searchParams.set("round",id);else u.searchParams.delete("round");history.replaceState(null,"",u);}
async function historyList(){
  const rows=await call("component?pid="+pid);
  options($("history"),rows.map(r=>[r.id,new Date(r.created*1000).toLocaleString()+" · "+r.purpose+" · "+r.id.slice(0,5)]));if(locked)$("history").value=plan.id;
}
async function save(){
  if(!plan||locked||!trace.events.length)return;
  sequence=[];await Promise.all([...loads]);
  const end=now();
  lanes.forEach((lane,i)=>{
    const index=lane.cancelPending?.(end);
    if(index!=null)action(i,"cancelDrag",index,"sync",end);
  });
  capture(end,true);
  const r=await call("component/trace",{pid,round:plan.id,trace});
  locked=true;lanes.forEach(l=>l.stage.inert=true);
  $("events").textContent=trace.events.map(e=>JSON.stringify(e)).join("\n");
  $("scrubLabel").hidden=false;$("scrub").max=trace.frames.length-1;reviewFrame(trace.frames.length-1);
  setAddress(r.id);await historyList();tip("本轮轨迹和业务状态已保存。");
}
async function begin(){
  if(!$("width").reportValidity())return;
  const settings={width:Number($("width").value),layout:$("layout").value,remote:$("remote").checked,blind:$("blind").checked};
  if(refinement)Object.assign(settings,{content:$("content").value,alphaExponent:Number($("alphaExponent").value)});
  if(plan)await save();
  const next=await call("component/start",{pid,revision:state.revision,purpose:params.get("qa")==="1"?"QA":"research",...settings});
  install(next,state.project,null);setAddress(null);tip("本轮已开始。");await historyList();
}
async function reopen(id){if(!id)return;await save();const r=await call("component?pid="+pid+"&id="+id);
  if(!r.trace)throw Error("该轮尚未保存轨迹");install(r.plan,r.project,r);setAddress(id);await historyList();tip("已恢复本轮实际轨迹、条件与业务状态。");}
function standard(){
  if(trace.events.length){tip("请应用并开始新轮，以相同初态运行同序列对照。");return;}
  if(spatial){
    const inputs={
      sheet:[[0,"stop",1],[.11,"stop",2],[.19,"stop",0],[.27,"stop",1]],
      drawer:[[0,"toggle"],[.13,"close"],[.21,"toggle"]],
      dialog:[[0,"open"],[.13,"cancel"],[.21,"open"],[.55,"confirm"]],
      morph:[[0,"open"],[.14,"close"],[.32,"open"],[.52,"close"]]};
    const t=now();sequence=inputs[kind].map(([dt,op,index=0])=>({at:t+dt,op,index}));controls();return;
  }
  const start=now(),nav=kind==="tabs"||kind==="segmented";
  const script=nav?[[0,1],[.08,trial.items.length-1],[.13,0],[.21,1]]:
    kind==="accordion"?[[0,0],[.08,0],[.145,0]]:[[0,0],[.055,0],[.12,0]];
  sequence=script.map(([dt,index])=>({at:start+dt,op:nav?"select":"toggle",index}));controls();
}
function loop(){
  if(plan&&!locked&&!busy){
    const t=now();let ran=false;
    while(sequence.length&&t>=sequence[0].at){const s=sequence.shift();lanes.forEach((_,i)=>action(i,s.op,s.index,"sync",t));ran=true;}
    if(ran||dirty||lanes.some(l=>l.active())){capture(t,ran);controls();}
  }
  requestAnimationFrame(loop);
}
$("metric").onchange=chart;$("begin").onclick=guard(begin);$("save").onclick=guard(save);
$("standard").onclick=standard;$("scrub").oninput=()=>reviewFrame(+$("scrub").value);
$("vote").onchange=controls;$("reopen").onclick=guard(()=>reopen($("history").value));
$("reveal").onclick=guard(async()=>{await save();const v=$("vote").value;choice=await call("component/choice",{pid,round:plan.id,slot:v==="tie"?v:+v});chart();tip("已记录本轮盲位与实际策略。");});
try{if(params.has("round"))await reopen(params.get("round"));else await begin();requestAnimationFrame(loop);}catch(e){tip(e.message);}
