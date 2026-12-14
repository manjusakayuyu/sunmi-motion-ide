import {prepareEntry} from './browser-store.js';
await prepareEntry('distance');
import {coefficients} from "./core/physics.js";
import {resolve} from "./motion.js";
import {Canvas} from "./canvas.js";
import {$,call,element} from "./ui.js";
import {studyProject,results} from "./distance-study.js";

const pid=location.hash.slice(1), qa=new URLSearchParams(location.search).get("qa")==="1";
const clock=()=>performance.now()/1000;
const titles={position:"空间位移",geometry:"容器展开与收起",inertia:"惯性与吸附"};
const names={A:"固定频率",B:"轻度适应",C:"强化适应"};
const state=await call("project?pid="+encodeURIComponent(pid));
const study=state.project.distanceStudies?.trial;
if(!study){$("title").textContent="此工程未定义距离研究";throw Error("Missing distance study");}
const edge=study.scene==="inertia";
let plan, trace, origin, observing=false, pending=[], scriptRunning=false, saving=false, changing=false;
let blind=false, stored=false, picked=null, pollHistory=0, replay=null;
const actors=()=>[0,1,2].map(i=>canvas.entries.get("lane"+i));
const fmt=(v,n=2)=>v==null?"—":Number(v.toFixed(n)).toString();
const message=t=>{$("notice").textContent=t;};
function buttonState(){
  canvas.world.dataset.ready=String(!changing && !saving);
  const retryNeeded=!$("retry").hidden;
  for(const id of ["sync","blind","free","travel","speed","cap","openRound"])
    $(id).disabled=changing||saving||retryNeeded||scriptRunning||canvas.active.size>0;
  $("saveFree").disabled=!plan || plan.mode!=="free" || stored || !observing || canvas.active.size>0 || saving;
  $("choiceBox").hidden=!blind || !stored;
  $("reveal").disabled=saving||!$("choice").value;
  $("download").disabled=!stored || blind;
  $("replayRound").disabled=!stored;
}

class ResearchCanvas extends Canvas {
  draw(t,frame=false){
    if(frame && scriptRunning){
      while(pending.length && pending[0].at<=t) {
        const next=pending.shift();next.apply(next.at);
      }
    }
    super.draw(t,frame);
  }
}
const canvas=new ResearchCanvas($("world"),{select:()=>{}});
canvas.switch("live");
const obs={
  get recording(){return observing;},
  humanInput(){
    if(plan?.mode==="free" && !stored && !observing){
      origin=clock();observing=true;frame(origin);
    }
  },
  event(id,e){
    if(!observing || !/^lane[0-2]$/.test(id) || e.channel==="material" || e.type==="state")return;
    if(!edge && !e.property && !e.type.startsWith("input_") && e.type!=="script_input")return;
    const row={lane:Number(id.slice(-1)),type:e.type,t:e.wall-origin};
    for(const k of ["kind","reason","source","trusted","pointerType","buttons","clientX","clientY","rawV","effectiveV","projectedX","rawX","v","x","target","pointerId","inputOffset"])
      if(e[k]!=null)row[k]=e[k];
    if(e.after && ["start","release","cancel","decay_to_spring"].includes(e.type)){
      row.outV=e.after.v;row.outA=e.after.a;
    }
    if(e.type==="start"){row.x=e.before.x;row.v=e.before.v;row.target=e.after.target;row.kind=e.kind;}
    if(e.type==="decay_to_spring")row.x=e.after.x;
    if(trace.events.length<1200)trace.events.push(row);
  },
  frame(t){
    if(!observing)return;
    frame(t);
    const ended=scriptRunning && !pending.length && actors().every((e,i)=>
      trace.events.some(v=>v.lane===i && v.type==="settled") && phase(e)==="hold");
    if(ended || trace.frames.length>=700 || trace.events.length>=1190){
      finish(ended?"settled":"budget").catch(error=>message(error.message));
    }else if(trace.frames.length%8===0)buttonState();
  }
};
canvas.observer=obs;
function phase(e){
  return e.transition?[...e.transition.controllers.values()][0].segment.kind:e.el.dataset.phase;
}
function frame(t){
  const root=canvas.world.getBoundingClientRect();
  const rows=actors().map(e=>{
    const s=e.transition?[...e.transition.controllers.values()][0].sample(t):e.last;
    const box=e.el.getBoundingClientRect();
    return [s.x,s.v,Number.isFinite(s.a)?s.a:null,box.left-root.left,box.width,box.top-root.top,box.height,s.target??null,phase(e)];
  });
  trace.frames.push([Math.max(0,t-origin),...rows]);
}
function endReplay(){
  if(!replay)return;
  cancelAnimationFrame(replay.animation);
  replay.layer.remove();canvas.world.classList.remove("replaying");replay=null;
}
function replayRound(){
  if(!stored||!trace.frames.length)return;
  endReplay();
  const layer=element("div","observed-replay");
  const cards=actors().map(e=>{
    const el=e.el.cloneNode(true);el.removeAttribute("data-id");el.style.transform="none";
    layer.append(el);return el;
  });
  canvas.world.append(layer);canvas.world.classList.add("replaying");
  const start=clock(), frames=trace.frames;
  let i=0;replay={layer,animation:0};
  function draw(){
    const t=clock()-start;
    while(i+1<frames.length && frames[i+1][0]<=t)i++;
    cards.forEach((el,j)=>{
      const row=frames[i][j+1];
      Object.assign(el.style,{left:row[3]+"px",top:row[5]+"px",width:row[4]+"px",height:row[6]+"px"});
    });
    if(i+1<frames.length)replay.animation=requestAnimationFrame(draw);
  }
  draw();
}
$("replayRound").onclick=replayRound;
function laneNames(){
  const world=canvas.world;
  world.querySelectorAll(".laneTitle").forEach(el=>el.remove());
  plan.lanes.forEach((l,i)=>{
    const title=element("span","laneTitle",blind?"盲位 "+(i+1):
      (plan.mode==="blind"?"盲位 "+(i+1)+" · ":"")+l.strategy+" "+names[l.strategy]+" · "+fmt(l.omega)+" rad/s");
    title.style.top=(5+100*i)+"px";world.append(title);
  });
}
function configure(p,seed=state){
  plan=p;blind=p.mode==="blind";picked=null;stored=false;endReplay();observing=false;pending=[];scriptRunning=false;
  canvas.state=null; // Opening a round always reinstates its authored initial conditions.
  canvas.install(studyProject(seed,plan),true);
  const base=resolve(seed.project,p.object).physics;
  const press=coefficients(1,base.omega,base.zeta);
  for(const {m} of actors()){
    m.depth.physics=press;
    m.feedback.physics=press;
  }
  canvas.world.style.minWidth=(72+seed.project.objects[p.object].width+p.distance+18)+"px";
  canvas.world.classList.toggle("locked",p.mode!=="free");
  $("choice").value="";trace={source:"browser-rAF",frames:[],events:[],stop:"manual"};
  $("travel").value=p.distance;$("cap").checked=p.cap;$("speed").value=p.speed;
  laneNames();display();
}
function scheduled(t,fn){pending.push({at:t,apply:fn});}
function runSequence(){
  origin=clock();observing=true;scriptRunning=true;frame(origin);
  const start=origin+.02;
  if(!edge){
    scheduled(start,t=>actors().forEach(e=>{
      obs.event(e.id,{type:"script_input",source:"toggle",wall:t});
      e.transition.toggle(t);
    }));
  }else{
    const end=.20*plan.distance, duration=end/plan.speed, steps=Math.max(6,Math.ceil(duration/.012));
    scheduled(start,t=>actors().forEach(e=>{
      e.m.down(t,-1,0,0,{x:e.o.width/2,y:e.o.height/2},e.last);
      e.m.axis.recordInput(t);obs.event(e.id,{type:"script_input",source:"down",inputOffset:0,wall:t});
    }));
    for(let i=1;i<=steps;i++){
      const offset=end*i/steps;
      scheduled(start+duration*i/steps,t=>actors().forEach(e=>{
        e.m.move(t,-1,offset,0);e.m.axis.recordInput(t);
        obs.event(e.id,{type:"script_input",source:"move",inputOffset:offset,wall:t});
      }));
    }
    scheduled(start+duration,t=>actors().forEach(e=>{
      e.m.axis.endInputTime=t;
      obs.event(e.id,{type:"script_input",source:"up",inputOffset:end,wall:t});
      e.m.end(t,-1,false,true);
    }));
  }
  message(blind?"盲测运行中，保存选择后揭示策略。":"三路从静止开始，共用同一组输入时间与目标。");
}
async function finish(stop){
  if(!observing || saving)return;
  observing=false;scriptRunning=false;pending=[];trace.stop=stop;saving=true;buttonState();
  try{
    await call("distance/trace",{pid,round:plan.id,trace});
    stored=true;
    canvas.world.classList.add("locked");
    message(stop==="budget"?"已达到本轮采样上限，保存了已观测轨迹。":
      blind?"盲测轨迹已保存，请选择一个盲位或「无偏好」。":"浏览器轨迹已保存，可查看本轮数据。");
    display();await history();
  }catch(error){
    message("保存失败。"+error.message);$("retry").hidden=false;throw error;
  }finally{saving=false;buttonState();}
}
async function begin(mode){
  if(changing||saving||scriptRunning||canvas.active.size)return;
  const d=+$("travel").value,cap=edge && $("cap").checked,speed=+$("speed").value;
  if(observing)await finish("manual");
  changing=true;buttonState();
  try{
    const p=await call("distance/begin",{pid,revision:state.revision,mode,distance:d,cap,speed,purpose:qa?"QA":"research"});
    $("retry").hidden=true;configure(p);
    if(mode==="free")message(edge?"可独立拖动、抛掷或重新抓取任一物质。":"点击任一路物质可往返，运动中也可反向。");
    else runSequence();
    await history();
  }finally{changing=false;buttonState();}
}
const heads=["样本","ω rad/s","净变化 / 累计行程 px","峰速 px/s","峰加速度 px/s²","理论 T98 ms","实测 T98 ms","停驻 ms","过冲 px"];
if(edge)heads.push("原始 / 有效速度 px/s","候选上限 px/s","Decay 行程 px","目标 px","约束事件");
$("columns").replaceChildren(...heads.map(h=>element("th","",h)));
function display(){
  if(!plan)return;
  $("summary").textContent=(qa||plan.purpose==="QA"?"QA · ":"")+plan.distance+" px · ζ "+plan.lanes[0].zeta+
    (plan.distance===plan.reference?" · 参考距离，三路频率相同":" · 参考距离 "+plan.reference+" px")+
    (edge?" · 相邻锚距 "+plan.distance/2+" px · "+(plan.cap?"应用候选上限":"自由限速对照（无上限）"):"")+
    (picked?" · 已选"+(picked.slot==="tie"?"无偏好":"盲位 "+(picked.slot+1)):"");
  const report=trace.frames.length?results(plan,trace):[];
  const tbody=$("rows");
  tbody.replaceChildren(...plan.lanes.map((l,i)=>{
    const r=report[i]; const values=[blind?"盲位 "+(i+1):l.strategy+" "+names[l.strategy],fmt(l.omega),r?fmt(r.distance)+" / "+fmt(r.renderedPathLength):"—",fmt(r?.peakVelocity),
      fmt(r?.peakAcceleration),fmt(r?.theoryT98==null?null:1000*r.theoryT98,1),fmt(r?.t98==null?null:1000*r.t98,1),
      fmt(r?.settling==null?null:r.settling*1000,1),fmt(r?.overshoot,3)];
    if(edge)values.push(r?.releaseV==null?"—":fmt(r.releaseV)+" / "+fmt(r.effectiveV),l.cap==null?"无":fmt(l.cap),fmt(r?.inertia),fmt(r?.target),fmt(r?.constraints));
    const row=element("tr");row.append(...values.map((v,k)=>element("td","",blind&&k?"—":v)));return row;
  }));
}
async function history(){
  const n=++pollHistory;
  const list=await call("distance?pid="+pid);
  if(n!==pollHistory)return;
  $("history").replaceChildren(...list.filter(r=>r.recorded || r.mode==="blind").map(r=>new Option(
    new Date(r.created*1000).toLocaleTimeString()+" · "+r.distance+" px · "+({blind:"盲测",free:"自由",sync:"同步"})[r.mode]+
    (r.purpose==="QA"?" · QA":"")+(r.recorded?"":" · 尚无轨迹")+(r.mode==="blind"&&r.recorded&&!r.revealed?" · 待选择":""),r.id)));
  if(list.some(r=>r.id===plan?.id && r.recorded))$("history").value=plan.id;
}
const guard=fn=>async()=>{try{await fn();}catch(e){message(e.message);buttonState();}};
async function loadRound(id=$("history").value){
  if(!id || changing || saving || scriptRunning || canvas.active.size)return;
  if(observing)await finish("manual");
  const old=await call("distance?pid="+pid+"&id="+encodeURIComponent(id));
  configure(old.plan,old.seed??state);canvas.world.classList.add("locked");
  if(old.trace){trace=old.trace;stored=true;}
  picked=old.choice;blind=plan.mode==="blind" && !picked;
  laneNames();display();buttonState();
  message(stored?"已重开保存的轨迹与样本映射。画布显示该轮初始条件。":"本轮映射已归档，尚无实测轨迹。");
}
$("openRound").onclick=guard(loadRound);
$("reveal").onclick=guard(async()=>{
  if(!blind||!stored||!$("choice").value||saving)return;
  const slot=$("choice").value==="tie"?"tie":+$("choice").value;
  saving=true;buttonState();
  try{
    await call("distance/choice",{pid,round:plan.id,slot});
    picked={slot};blind=false;laneNames();display();await history();
    message("本轮盲位、参数与选择已归档。");
  }finally{saving=false;buttonState();}
});
$("choice").onchange=buttonState;
$("download").onclick=()=>{
  if(!stored||blind)return;
  const blob=new Blob([JSON.stringify({plan,trace,choice:picked,metrics:results(plan,trace)},null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob),a=element("a");a.href=url;a.download="distance-"+plan.id+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),200);
};
$("retry").onclick=guard(async()=>{if(stored || !trace.frames.length)return;observing=true;await finish(trace.stop);$("retry").hidden=true;});
for(const mode of ["free","sync","blind"])$(mode).onclick=guard(()=>begin(mode));
for(const id of ["travel","cap","speed"])$(id).onchange=guard(()=>begin("free"));
$("saveFree").onclick=guard(()=>finish("manual"));
$("title").textContent=titles[study.scene]+" · 距离适应";
$("studio").href="./?mode=live#"+pid;
$("hint").textContent=edge?"自由体验使用真实指针。同步实验以总行程的 20% 为释放位置，分别比较同一输入在开启与关闭候选限速时的结果。":"三路共用物质、质量、目标与起始状态。独立体验可反向；同步实验从静止发出同一目标。";
$("speedLabel").hidden=$("capLabel").hidden=!edge;
$("travel").replaceChildren(...study.distances.map(d=>new Option(d+" px",d)));$("travel").value=study.reference;
const query=new URLSearchParams(location.search);
const entryDistance=Number(query.get("distance"));
if(study.distances.includes(entryDistance))$("travel").value=entryDistance;
if(query.has("round")){
  await loadRound(query.get("round"));await history();
}else await begin("free");
