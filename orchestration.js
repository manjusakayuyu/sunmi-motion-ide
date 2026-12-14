import {newId as browserUUID} from "./browser-id.js";
import {prepareEntry} from './browser-store.js';
await prepareEntry('orchestration');
import {GroupMotion,CoordinatedReorder,CommercialRhythm} from "./orchestration-core.js";
import {Observations,metrics,ms,rounded} from "./orchestration-log.js";
import {resolve} from "./motion.js";
import {$,element,call,bindGrabPointer} from "./ui.js";

const pid=location.hash.slice(1),clock=()=>performance.now()/1000;
const state=await call("project?pid="+encodeURIComponent(pid)),p=state.project,spec=p.orchestrationStudies.trial,scene=spec.scene;
const group=p.spatialGroups?.[spec.group];
const ids=spec.members??group?.order??spec.catalog.map(c=>c.object);
const actorIds=scene==="pos"?[...ids,"@order","@hint"]:[...ids];
const objects=Object.fromEntries(ids.map(id=>[id,resolve(p,id)]));
const qa=new URLSearchParams(location.search).get("qa")==="1";
const titles={group:"群体运动",spatial:"空间协同",pos:"商业操作节奏"};
const names={sync:"同步启动",stagger:"固定间隔错峰",causal:"空间依赖驱动",full:"全组同步让位",local:"局部冲突协同",merge:"合并同类反馈",individual:"逐次重定向"};
const strategies={group:["sync","stagger","causal"],spatial:["full","local"],pos:["merge","individual"]}[scene];
const el=(tag,cls,text)=>element(tag,cls,text),label=id=>objects[id]?.name??({"@order":"订单合计","@hint":"辅助建议"})[id]??id;
const setText=(node,value)=>{const text=String(value);if(node.textContent!==text)node.textContent=text;};
const notice=s=>setText($("notice"),s);
let run,log,policy,channels,boxes=new Map(),ui={},lastSamples=new Map(),previousSigns={},dropped=[],script=null,scriptStart=0,source="free",held=null;
let inputs=0,lastFrame=null,recordKey=null,writeQueue=Promise.resolve(),loaded=null,replayToken=0,selectedArchive=0,historyTicket=0;
const send=e=>log.event(e);
function createBody(id){
  const o=objects[id],card=el("div","bodycard",o.text||o.name);
  card.dataset.id=id;card.setAttribute("aria-label",o.name);
  Object.assign(card.style,{background:o.color,width:o.width+"px",height:o.height+"px",borderRadius:o.radius+"px"});
  boxes.set(id,card);$("arena").append(card);return card;
}
function recordInput(id,action,t,e,planned){
  const task="i"+(++inputs),scripted=planned!=null;
  log.input(t,task,id,scripted?"script":"designer",scripted?t:(Number.isFinite(e?.timeStamp)?e.timeStamp/1000:t),
    previousSigns[id],e?.isTrusted===true,action,planned);
  return task;
}
function stopScript(t){
  if(!script)return;
  script=null;source="mixed";send({t,type:"script-interrupted",id:"@input"});
  if(held?.pointer===-1)endDrag(t,-1,true,null,ms(t-scriptStart));
}
function groupIntent(e,planned){
  const t=clock();if(planned==null)stopScript(t);
  const task=recordInput("@group","group-target",t,e,planned);
  run.request(t,task);$("go").textContent=run.forward?"返回起点":"向目标移动";paint(t,false);
}
function startDrag(id,t,pointer,position,e,planned){
  if(planned==null)stopScript(t);
  if(held)return false;
  const task=recordInput(id,"grab",t,e,planned),c=channels.get(id);
  if(!c.capture(t,pointer,position,lastSamples.get(id)))return false;
  held={id,pointer,position,task};run.begin(id,t);paint(t,false);return true;
}
function moveDrag(t,pointer,position,e,planned){
  if(!held||held.pointer!==pointer||position===held.position)return;
  const {id}=held,c=channels.get(id);
  const task=recordInput(id,"drag",t,e,planned);
  const at=Math.max(c.lastEvent,Math.min(t,e?.timeStamp/1000||t));
  c.follow(at,pointer,position);
  held.position=position;
  send({t,id,type:"direct-sample",task,pointer,coordinate:position,value:c.sample(t).x});
  const before=run.preview.indexOf(id);
  if(run.move(t))send({t,id,type:"slot-preview",task,from:before,to:run.preview.indexOf(id),order:[...run.preview]});
  paint(t,false);
}
function endDrag(t,pointer,cancel,e,planned){
  if(!held||pointer!==held.pointer)return;
  const {id}=held,task=recordInput(id,cancel?"cancel":"release",t,e,planned);
  const change=run.finish(t,cancel);
  channels.get(id).release(t,pointer,change.target,cancel);held=null;
  send({t,id,type:cancel?"order-restored":"order-committed",task,before:change.before,order:change.after,target:change.target});
  paint(t,false);
}
function orderIntent(id,delta,e,planned){
  const t=clock();if(planned==null)stopScript(t);
  const task=recordInput(id,delta>0?"add":"subtract",t,e,planned);
  run.apply(t,task,id,delta);paint(t,false);
}
function buildPOS(arena){
  const catalogue=el("div"),order=el("div");arena.append(catalogue,order);
  catalogue.append(el("h3","","商品选择"));const products=el("div","products");catalogue.append(products);
  order.append(el("h3","","当前订单"));
  ui.lines=new Map();
  for(const item of spec.catalog){
    const id=item.object,o=objects[id],btn=el("button","sku"),count=el("span");
    btn.dataset.id=id;btn.style.setProperty("--swatch",o.color);
    btn.append(el("strong","",o.name),el("span","","¥"+(item.priceCents/100).toFixed(2)),count);products.append(btn);
    btn.onclick=e=>orderIntent(id,1,e);boxes.set(id,btn);
    const row=el("div","line"),qty=el("output"),minus=el("button","","−"),plus=el("button","","+");
    minus.setAttribute("aria-label","减少"+o.name);plus.setAttribute("aria-label","增加"+o.name);
    minus.onclick=e=>orderIntent(id,-1,e);plus.onclick=e=>orderIntent(id,1,e);
    row.append(el("span","",o.name),minus,qty,plus);order.append(row);ui.lines.set(id,{count,row,qty,minus});
  }
  ui.total=el("div","amount");ui.hint=el("div","aside");ui.hint.setAttribute("aria-live","polite");
  order.append(ui.total,ui.hint);boxes.set("@order",ui.total);boxes.set("@hint",ui.hint);
}
function reset(policyId){
  if(held)return false;
  script=null;source="free";inputs=0;recordKey=null;lastFrame=null;ui={};
  for(const off of dropped)off();dropped=[];lastSamples=new Map();previousSigns={};
  log=new Observations(actorIds);policy=policyId;boxes=new Map();
  const arena=$("arena");arena.replaceChildren();arena.dataset.policy=policyId;arena.className=scene==="pos"?"pos":"";
  if(scene==="group"){
    run=new GroupMotion(spec,objects,policy,send);channels=run.channels;
    arena.style.minWidth=Math.max(...ids.map(id=>objects[id].x+objects[id].width+spec.travel+20))+"px";
    arena.style.minHeight=Math.max(145,...ids.map(id=>objects[id].y+objects[id].height+20))+"px";
    for(const id of ids){
      const o=objects[id],goal=el("div","goal");Object.assign(goal.style,{left:(o.x+spec.travel)+"px",top:o.y+"px",width:o.width+"px",height:o.height+"px",borderRadius:o.radius+"px"});arena.append(goal);createBody(id);
    }
    $("go").hidden=false;$("go").textContent="向目标移动";$("go").onclick=e=>groupIntent(e);
  }else if(scene==="spatial"){
    run=new CoordinatedReorder(spec.group,group,objects,policy,send);channels=run.controllers;
    const horizontal=group.axis==="x",dim=horizontal?"clientX":"clientY",o=objects[ids[0]];
    arena.style.minWidth=(group.x+o.width+(horizontal?run.limit:0)+20)+"px";
    arena.style.minHeight=Math.max(145,group.y+o.height+(horizontal?0:run.limit)+20)+"px";
    for(const id of ids){
      const card=createBody(id);card.dataset.grab="true";
      const move=e=>{for(const s of [...e.getCoalescedEvents?.()??[],e])moveDrag(clock(),e.pointerId,s[dim],s);};
      dropped.push(bindGrabPointer(card,{
        down:e=>startDrag(id,clock(),e.pointerId,e[dim],e),move,
        end:(e,cancel)=>{if(!cancel)move(e);endDrag(clock(),e.pointerId,cancel,e);},
        captureLost:e=>send({t:clock(),type:"capture-routing",id,pointer:e.pointerId})}));
    }
  }else{
    run=new CommercialRhythm(spec,objects,policy,send);channels=run.channels;buildPOS(arena);
  }
  paint(clock(),false);return true;
}
function paint(t,observe){
  const arena=$("arena"),root=arena.getBoundingClientRect(),rows=[],signs={},quantities=scene==="pos"?ids.map(k=>run.ledger.qty.get(k)):null;
  for(const id of actorIds){
    const c=channels.get(id),s=c.sample(t),b=boxes.get(id),o=objects[id];lastSamples.set(id,s);
    if(scene!=="pos"){
      const x=scene==="group"?s.x:group.x+(group.axis==="x"?s.x:0);
      const y=scene==="group"?o.y:group.y+(group.axis==="y"?s.x:0);
      b.style.transform="translate("+x+"px,"+y+"px)";b.classList.toggle("held",held?.id===id);
    }else if(o){
      const line=ui.lines.get(id),q=run.ledger.qty.get(id);
      setText(line.count,q?"已选 "+q:"加入订单");setText(line.qty,q);line.minus.disabled=q===0;
      b.classList.toggle("focused",run.focus===id);
      b.style.backgroundColor="rgb("+[48+68*s.x,54+34*s.x,57+12*s.x].map(Math.round).join(",")+")";
    }else if(id==="@order"){
      setText(b,"合计  ¥"+(run.ledger.total/100).toFixed(2));
      b.style.backgroundColor="rgba(249,155,92,"+(s.x*.20)+")";
    }else{
      setText(b,run.hintVisible?"辅助建议 · "+spec.hint:"");
      b.style.opacity=run.hintVisible?String(s.x):"0";
    }
    const r=b.getBoundingClientRect(),phase=c.owner!==null?"direct":c.segment.kind;
    b.dataset.phase=phase;
    const row=[r.left-root.left,r.top-root.top,r.width,r.height,s.x,s.v,s.target].map(rounded);
    row.push(c.owner!==null?(c.owner===-1?"script":"human"):phase==="hold"?"rest":"system",phase);rows.push(row);
    signs[id]=[row[0],row[1],scene==="pos"?b.textContent:"",b.className,scene==="pos"?b.style.backgroundColor:""].join("|");
  }
  signs["@group"]=rows.map(r=>Math.round(r[0]*devicePixelRatio)).join("/");
  const active=rows.some(r=>r[8]!=="hold") || !!run.pending?.size || run.hintDue!=null || !!script?.steps.length;
  const frame={rows};
  if(scene==="group")frame.pending=[...run.pending.keys()];
  if(scene==="spatial")Object.assign(frame,{order:[...run.order],preview:[...run.preview]});
  if(scene==="pos")Object.assign(frame,{qty:quantities,seq:run.ledger.sequence,totalCents:run.ledger.total,focus:run.focus,hint:run.hintVisible});
  if(observe){log.frame(t,frame,signs,active);previousSigns=signs;}
  else if(!Object.keys(previousSigns).length)previousSigns=signs;
  lastFrame=frame;
  setText($("live"),scene==="spatial"?"预览 "+run.preview.map(k=>objects[k].text).join(" · "):scene==="pos"?"已处理 "+run.ledger.sequence+" 笔操作":"运动中 "+rows.filter(r=>r[8]!=="hold").length+" / "+ids.length);
  $("reset").disabled=$("policy").disabled=$("standard").disabled=!!held&&held.pointer!==-1;
  $("save").disabled=!inputs;
  if(log.truncated)notice("本轮记录已达采样上限，交互继续运行。");
  return active;
}
function payload(){
  if(!log.frames.length||!inputs)return null;
  const frames=log.frames.slice();
  const lastEvent=log.events.length;
  if(!recordKey||recordKey.count!==lastEvent||recordKey.last!==log.frames.at(-1).t)recordKey={count:lastEvent,last:log.frames.at(-1).t,id:browserUUID(),payload:{
    pid,round:null,revision:state.revision,policy,source,purpose:qa?"QA":"research",actors:actorIds,events:log.events.slice(),frames,truncated:log.truncated}};
  recordKey.payload.round=recordKey.id;return recordKey.payload;
}
function persist(){
  const data=payload();if(!data)return Promise.resolve();
  const job=writeQueue.catch(()=>{}).then(async()=>{
    const receipt=await call("orchestration",data);
    await refreshHistory(receipt.id);
    notice("已保存 "+names[data.policy]+" 记录 · "+receipt.id.slice(0,8));
    return receipt;
  });
  writeQueue=job;job.catch(error=>notice("保存失败 · "+error.message));return job;
}
async function startNew(policyId){
  if(script)stopScript(clock());
  if(held)return false;
  if(inputs){await afterPaint(()=>{persist();});if(held)return false;}
  return reset(policyId);
}
function standard(){
  source="script";scriptStart=clock();const steps=[];
  const add=(at,fn)=>steps.push({at,fn});
  if(scene==="group")add(0,()=>groupIntent(null,0));
  if(scene==="spatial"){
    const p=run.pitch;
    const grab=(at,id)=>add(at,()=>startDrag(id,clock(),-1,lastSamples.get(id).x,null,at));
    const move=(at,n)=>add(at,()=>moveDrag(clock(),-1,n*p,null,at));
    const up=at=>add(at,()=>endDrag(clock(),-1,false,null,at));
    grab(0,ids[0]);move(45,.35);move(85,2.45);move(120,ids.length-1);move(155,1.15);up(185);
    grab(212,ids[1]);move(250,2.5);move(280,.1);up(310);
  }
  if(scene==="pos"){
    for(const [at,i,n] of [[0,0,1],[48,0,1],[80,1,1],[110,0,1],[145,1,-1],[190,1,1],[240,2%ids.length,1],[spec.quietMs+510,0,-1]])
      add(at,()=>orderIntent(ids[i],n,null,at));
  }
  script={steps};notice("标准输入运行中。手动操作可随时接管。");
}
function animate(){
  const t=clock();
  while(script?.steps.length && script.steps[0].at<=1000*(t-scriptStart))script.steps.shift().fn();
  const wall=clock();run.tick(wall);const active=paint(wall,true);
  if(script&&!script.steps.length&&!active){script=null;persist();}
  const jobs=frameJobs;frameJobs=[];for(const fn of jobs)fn();
  requestAnimationFrame(animate);
}
const getRecord=id=>call("orchestration?pid="+pid+"&id="+encodeURIComponent(id));
async function refreshHistory(selectId,compareId){
  const ticket=++historyTicket,items=await call("orchestration?pid="+pid);
  for(const id of new Set([selectId,compareId].filter(Boolean))){
    if(items.some(item=>item.id===id))continue;
    const r=await getRecord(id);
    items.push({id:r.round,created:r.created,policy:r.policy,source:r.source,purpose:r.purpose});
  }
  if(ticket!==historyTicket)return;
  for(const key of ["archive","against"]){
    const control=$(key),old=control.value;
    control.replaceChildren(new Option(key==="archive"?"选择已保存记录":"选择对比记录",""),...items.map(r=>new Option(
      new Date(r.created*1000).toLocaleTimeString()+" · "+names[r.policy]+" · "+({script:"标准",free:"自由",mixed:"接管"})[r.source]+(r.purpose==="QA"?" · QA":""),r.id)));
    control.value=(key==="archive"?selectId:compareId)||old;
  }
  await showRecord();
}
const nfmt=v=>v==null?"—":String(Math.round(v*10)/10);
async function showRecord(){
  const seq=++selectedArchive;replayToken++;const a=$("archive").value,b=$("against").value;
  const [first,other]=await Promise.all([a?getRecord(a):null,b?getRecord(b):null]);
  if(seq!==selectedArchive)return;
  const url=new URL(location.href);
  for(const [key,id] of [["round",a],["compare",b]])if(id)url.searchParams.set(key,id);else url.searchParams.delete(key);
  history.replaceState(null,"",url);
  populatePair();loaded=first;$("detail").hidden=!first;
  const table=el("table"),head=el("tr");
  for(const text of ["策略","输入","最大并行","首次输入至停驻 ms","可见反馈 P50 ms","合并 / 未观测","订单操作",scene==="spatial"?"检查 / 改派目标":scene==="group"?"依赖放行":"反馈合并 / 提示让位"])head.append(el("th","",text));
  table.append(head);
  for(const r of [first,other].filter(Boolean)){
    const m=metrics(r),row=el("tr");
    const work=scene==="spatial"?m.checked+" / "+m.reassigned:scene==="group"?m.cleared:m.shaped+" / "+m.yielded;
    for(const v of [names[r.policy],m.inputs,m.maxParallel,nfmt(m.completionMs),nfmt(m.p50ms),m.merged+" / "+m.unobserved,scene==="pos"?m.commits:"—",work])row.append(el("td","",String(v)));
    table.append(row);
  }
  $("comparison").replaceChildren(...(first||other?[table]:[]));
  if(!first)return;
  $("cursor").max=first.frames.length-1;$("cursor").value=first.frames.length-1;
  $("channels").replaceChildren(...metrics(first).channels.map(c=>{
    const tr=el("tr");for(const v of [label(c.id),nfmt(c.origin)+" → "+nfmt(c.target),nfmt(c.first)+" / "+nfmt(c.firstFrame),nfmt(c.end),c.takeovers+" / "+c.redirects])tr.append(el("td","",v));
    return tr;
  }));
  $("events").textContent=first.events.map(e=>JSON.stringify(e)).join("\n");drawReplay();
}
function drawReplay(){
  if(!loaded)return;
  const f=loaded.frames[+$("cursor").value],mini=$("mini");
  const space=loaded.frames.flatMap(v=>v.rows);
  const width=Math.max(1,...space.map(r=>r[0]+r[2]));
  const scale=Math.min(1,Math.max(260,$("stage").clientWidth)/width);
  mini.style.height=Math.max(95,...space.map(r=>(r[1]+r[3])*scale+6))+"px";
  mini.replaceChildren(...f.rows.map((r,i)=>{
    const id=loaded.actors[i],name=label(id);
    const content=scene!=="pos"?name:i<ids.length?name+" ×"+f.qty[i]:id==="@order"?"¥"+(f.totalCents/100).toFixed(2):f.hint?"辅助建议":"";
    const box=el("span","ghost",content);
    Object.assign(box.style,{left:r[0]*scale+"px",top:r[1]*scale+"px",width:r[2]*scale+"px",height:r[3]*scale+"px",outline:["human","script"].includes(r[7])||f.focus===id?"1px solid #ff9d65":""});return box;
  }));
  $("clock").textContent=nfmt(f.t)+" ms";
  $("frameState").textContent=scene==="spatial"?"提交 "+f.order.map(label).join(" → ")+"　预览 "+f.preview.map(label).join(" → "):scene==="pos"?"任务 "+f.seq+" · 总计 ¥"+(f.totalCents/100).toFixed(2):"并行运动 "+f.rows.filter(r=>r[8]!=="hold").length;
}
function guard(fn){return async(...args)=>{try{return await fn(...args);}catch(e){notice(e.message);}};}
$("play").onclick=()=>{if(!loaded)return;const token=++replayToken,start=clock(),frames=loaded.frames;let i=0;
  function advance(){if(token!==replayToken)return;const t=(clock()-start)*1000+frames[0].t;while(i+1<frames.length&&frames[i+1].t<=t)i++;$("cursor").value=i;drawReplay();if(i+1<frames.length)requestAnimationFrame(advance);}advance();};
$("cursor").oninput=()=>{replayToken++;drawReplay();};
$("download").onclick=()=>{if(!loaded)return;const url=URL.createObjectURL(new Blob([JSON.stringify({...loaded,metrics:metrics(loaded)},null,2)],{type:"application/json"})),a=el("a");a.href=url;a.download="orchestration-"+loaded.round+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),200);};
$("archive").onchange=$("against").onchange=guard(showRecord);
$("policy").replaceChildren(...strategies.map(s=>new Option(names[s],s)));
$("policy").onchange=guard(()=>startNew($("policy").value));
$("reset").onclick=guard(()=>startNew(policy));
$("standard").onclick=guard(async()=>{if(await startNew(policy))standard();});
$("save").onclick=guard(()=>afterPaint(()=>persist()));
$("title").textContent=titles[scene];$("studio").href="./?mode=live#"+pid;
$("intro").textContent={group:"向同一组目标平移。运动中可立即反向，比较同步、错峰和前方物质实际腾出空间后的启动顺序。",
  spatial:"拖动任一号牌跨槽、反向或重新抓取。两种策略共用 B2 的 30% 触发、20% 恢复和 24 rad/s 邻项弹簧。",
  pos:"点击商品加入订单，使用加减修改数量。观察连续操作时的局部反馈，以及辅助建议何时出现、何时让位。"}[scene];
$("workTitle").textContent=scene==="pos"?"点单工作区":"交互画布";
let pairItems=[],pairKey=null;
async function refreshPairs(){
  pairItems=await call("orchestration/pairs?pid="+pid);
  $("pairs").replaceChildren(new Option("选择已存对照",""),...pairItems.map(pair=>new Option(
    new Date(pair.created*1000).toLocaleString()+" · "+pair.samples.map(x=>names[x.policy]).join(" / ")+(pair.purpose==="QA"?" · QA":""),pair.id)));
}
function populatePair(){
  const a=$("archive").value,b=$("against").value;
  const selected=pairItems.find(pair=>pair.id===new URL(location.href).searchParams.get("pair")&&pair.samples[0].round===a&&pair.samples[1].round===b);
  const key=[a,b,selected?.id].join("/");
  $("pairForm").hidden=!a||!b||a===b;
  if(pairKey===key)return;
  pairKey=key;$("pairs").value=selected?.id??"";
  $("prefer").value=selected?.choice?(selected.choice===a?"left":"right"):"";
  $("note").value=selected?.note??"";
  if(!selected){const u=new URL(location.href);u.searchParams.delete("pair");history.replaceState(null,"",u);}
}
async function openPair(id){
  const pair=pairItems.find(p=>p.id===id);
  if(!pair)return;
  const u=new URL(location.href);u.searchParams.set("pair",id);history.replaceState(null,"",u);
  await refreshHistory(...pair.samples.map(s=>s.round));
}
$("pairs").onchange=guard(()=>openPair($("pairs").value));
let lastPair=null;
$("savePair").onclick=guard(async()=>{
  const left=$("archive").value,right=$("against").value,pref=$("prefer").value;
  if(!left||!right||left===right)return;
  const draft={pid,left,right,choice:pref==="left"?left:pref==="right"?right:null,note:$("note").value,purpose:qa?"QA":"research"};
  const signature=JSON.stringify(draft);
  if(lastPair?.signature!==signature)lastPair={signature,id:browserUUID()};
  const saved=await call("orchestration/pairs",{...draft,id:lastPair.id});
  await refreshPairs();await openPair(saved.id);notice("已保存对照 · "+saved.id.slice(0,8));
});
let frameJobs=[];
function afterPaint(fn){return new Promise((resolve,reject)=>frameJobs.push(()=>{try{resolve(fn());}catch(e){reject(e);}}));}
reset(strategies[0]);requestAnimationFrame(animate);
const query=new URLSearchParams(location.search);
await refreshPairs();
if(query.get("pair")&&pairItems.some(p=>p.id===query.get("pair")))await openPair(query.get("pair"));
else await refreshHistory(query.get("round"),query.get("compare"));
