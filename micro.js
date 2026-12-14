import {prepareEntry} from './browser-store.js';
await prepareEntry('micro');
import {$,call,bindGrabPointer} from "./ui.js";
import {MicroLane} from "./micro-core.js";
import {paintMaterial} from "./material.js";
import {pressNames,projectPress,readFace} from "./stepper-press.js";
import {resolve} from "./motion.js";

const pid=location.hash.slice(1), state=await call("project?pid="+encodeURIComponent(pid));
let spec,kind,obj,bounds;
let pendingPress=new Map(),inputSerial=0;
const qa=new URLSearchParams(location.search).get("qa")==="1", now=()=>performance.now()/1000;

const descriptions={button:"按住、松开或移出后松开。观察表面与轮廓、标签位置，以及有效操作次数。",
  stepper:"点按或长按加减。数量在每次有效操作时更新，底部短线呈现局部反馈。",
  switch:"点击改变设置，也可拖动滑块。观察快速反向、取消和实际提交的开关值。",
  checkbox:"逐项选择或操作全选。部分选中由子项汇总，批量操作同时为变更项下达目标。"};
const names={reference:"固定参考",strong:"强化距离适应","S1-frequency":"固定 65","DF-0":"精密刚性","DF-1":"均匀微弹性"};
const colors=["#c25620","#287786","#845ca2"];
const choiceName=i=>"样本 "+(i+1);
const setText=(node,text)=>{if(node.textContent!==String(text))node.textContent=String(text);};
function el(tag,cls,text=""){const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;}
function notice(s){setText($("notice"),s);}
function guard(fn){return async(...a)=>{try{await fn(...a);}catch(e){notice(e.message);}};}
let plan,trace,choice,lanes=[],views=[],origin=null,locked=false,busy=false,off=[],sequence=[],wasActive=false,dirty=false;
function emit(lane,t,type,info){
  if(locked||trace.truncated)return;
  origin??=t;dirty=true;
  if(trace.events.length>=1190){trace.truncated=true;return;}
  trace.events.push({lane,ms:Math.max(0,+(1000*(t-origin)).toFixed(3)),type,...info});
}
function clearSequence(t){
  if(!sequence.length)return;
  sequence=[];
  lanes.forEach(l=>{if(l.held?.pointer===-1)l.end(t,-1,true,"script-interrupted");});
}
function attach(btn,i,j){
  const lane=lanes[i];
  const within=e=>{const box=btn.getBoundingClientRect();return e.clientX>=box.left&&e.clientX<=box.right&&e.clientY>=box.top&&e.clientY<=box.bottom;};
  const finish=(e,cancel)=>{
    const t=now();if(lane.held?.pointer===e.pointerId)emit(i,t,"browser-input",{action:cancel?"cancel":"up",trusted:e.isTrusted===true});if(!cancel&&kind==="switch")lane.move(t,e.pointerId,e.clientX);
    lane.end(t,e.pointerId,cancel||(!within(e)&&kind!=="switch"),"pointer");
    drawLane(i,t);
  };
  off.push(bindGrabPointer(btn,{
    down:e=>{if(locked||busy)return false;const t=now();clearSequence(t);
      const before=lane.pressSurface?readFace(btn,views[i].effects[j]):null;
      const ok=lane.down(t,j,e.pointerId,e.clientX,views[i].last?.[j],"pointer");
      if(ok){
        const input=++inputSerial;
        if(lane.pressSurface)$("channel").value=String(j);
        emit(i,t,"browser-input",{action:"down",channel:j,input,trusted:e.isTrusted===true});
        drawLane(i,t);
        if(before){
          const visible=readFace(btn,views[i].effects[j]),applied=now();
          emit(i,applied,"press-applied",{input,channel:j,depth:visible.inset,light:visible.light,
            fromEventMs:+((applied-e.timeStamp/1000)*1000).toFixed(3)});
          const key=i+"/"+j,old=pendingPress.get(key);
          if(old)emit(i,t,"press-response",{input:old.input,channel:j,status:"coalesced"});
          pendingPress.set(key,{i,j,input,stamp:e.timeStamp/1000,before});
        }
      }return ok;},
    move:e=>{const t=now();if(kind!=="switch"&&!within(e)){lane.end(t,e.pointerId,true);drawLane(i,t);return;}
      for(const s of [...e.getCoalescedEvents?.()??[],e])lane.move(Math.max(lane.channels[j].lastEvent,Math.min(t,s.timeStamp/1000)),e.pointerId,s.clientX);
      drawLane(i,t);},
    end:finish,captureLost:()=>{}
  }));
  btn.onclick=e=>{
    if(e.detail!==0||locked||busy||!lane.allowed(j))return;
    const t=now();clearSequence(t);
    if(lane.down(t,j,-2,0,null,"keyboard"))lane.end(t,-2,false,"keyboard");drawLane(i,t);
  };
}
function makeView(i){
  const lane=lanes[i],v={buttons:[],effects:[],last:[]};views.push(v);
  const card=el("article","lane");card.dataset.slot=i;
  v.title=el("h3","");v.ui=el("div","demo");v.value=el("output","value");
  card.append(v.title,v.ui,v.value);$("lanes").append(card);
  function button(cls,text,action,role){
    const b=el("button","control "+cls,text);b.type="button";b.dataset.action=action;
    if(role)b.setAttribute("role",role);v.buttons.push(b);v.ui.append(b);return b;
  }
  if(kind==="button"){
    const b=button("action","","activate"),face=el("span","face"),label=el("span","label",spec.label);
    Object.assign(b.style,{width:obj.width+"px",height:obj.height+"px",borderRadius:obj.radius+"px"});
    face.style.background=obj.color;b.append(face,label);v.effects.push(face);
  }else if(kind==="stepper"){
    if(lane.pressSurface)v.ui.classList.add("press-stepper");
    for(const [k,sign] of ["−","+"].entries()){
      if(k){v.amount=el("output","amount");v.ui.append(v.amount);}
      const b=button("step",sign,k?"plus":"minus");b.setAttribute("aria-label",(k?"增加":"减少")+spec.label);
      if(lane.pressSurface){
        const face=el("span","press-face"),glyph=el("span","press-glyph");
        face.setAttribute("aria-hidden","true");glyph.setAttribute("aria-hidden","true");
        b.replaceChildren(face,glyph);v.effects.push(face);
      }else{
        const line=el("span","bar");b.append(line);v.effects.push(line);
      }
    }
  }else if(kind==="switch"){
    v.ui.append(el("span","",spec.label));
    const b=button("toggle","","toggle","switch");b.setAttribute("aria-label",spec.label);
    b.style.width=(28+plan.distance)+"px";const knob=el("span","knob");b.append(knob);v.effects.push(knob);
  }else{
    v.ui.classList.add("choices");
    for(const [j,name] of ["全选",...spec.items].entries()){
      const b=button("item","",j===0?"all":"item"+j,"checkbox"),mark=el("span","mark"),ink=el("span","ink");
      mark.style.width=Math.max(20,plan.distance+4)+"px";ink.setAttribute("aria-hidden","true");
      mark.append(ink);b.append(mark,el("span","",name));v.effects.push(ink);
    }
  }
  v.buttons.forEach((b,j)=>attach(b,i,j));
}
function visibility(){
  const masked=plan.blind&&!choice;
  views.forEach((v,i)=>{const s=plan.lanes[i];setText(v.title,plan.axis==="press"?pressNames[s.policy]:masked?choiceName(i):choiceName(i)+" · "+names[s.policy]+" · "+s.omega.toFixed(1)+" rad/s");});
  $("voteLabel").hidden=$("reveal").hidden=!plan.blind||!!choice;
  $("reveal").disabled=busy||$("vote").value===""||trace.truncated||!lanes.every((_,i)=>trace.events.some(e=>e.type==="commit"&&e.lane===i));
  const equivalence=plan.axis==="frequency"&&new Set(plan.lanes.map(s=>s.omega)).size<plan.lanes.length;
  setText($("result"),choice?"已揭示 · "+(choice.slot==="tie"?"无可辨差异":choiceName(choice.slot)+" · "+names[choice.selected.policy]):"");
  setText($("condition"),"本轮 "+plan.distance+" px · ζ "+plan.zeta+" · "+(plan.blind?"随机盲测":"明示对照")+
    (kind==="button"?" · 刚性样本几何行程为 0，使用共同按压输入幅度。":"")+
    (!masked&&equivalence?" · 部分策略产生相同频率，可选择无可辨差异。":"")+" 参数为 Proposed。");
  if(plan.axis==="press")setText($("condition"),"Fill / md · 65 rad/s · ζ 0.85 · 单侧目标深度 "+plan.distance+" px · Proposed");
  $("standard").disabled=locked||busy;$("save").disabled=locked||busy||!trace.events.length;
  $("disabled").disabled=locked||busy;
}
function displayValue(v){
  if(Array.isArray(v))return !v.some(Boolean)?"未选":v.every(Boolean)?"全选":"部分选中 · "+v.filter(Boolean).length+"/"+v.length;
  if(kind==="switch")return v?"已开启":"已关闭";return (kind==="button"?"有效激活次数 ":"当前数量 ")+v;
}
function drawLane(i,t){
  const l=lanes[i],v=views[i],samples=l.channels.map(c=>c.sample(t));v.last=samples;
  if(kind==="stepper")setText(v.amount,l.value);
  setText(v.value,displayValue(l.value)+(l.pressSurface?" · 有效操作 "+l.seq+" 次":""));v.value.dataset.seq=l.seq;
  const rows=[];
  for(const [j,s] of samples.entries()){
    const fx=v.effects[j],b=v.buttons[j],c=l.channels[j];let rendered,light=0;
    const keepingCapture=l.pressSurface ? l.held?.i===j : !!l.held;
    b.disabled=l.disabled||(!l.allowed(j)&&!keepingCapture);
    b.setAttribute("aria-disabled",String(locked||b.disabled));
    if(kind==="button"){
      const body=b.getBoundingClientRect(),material={...obj,width:body.width||obj.width,height:body.height||obj.height,material:{...obj.material,permit:l.sample.material,budget:l.sample.material==="DF-1"?plan.distance:0}};
      const f=paintMaterial(material,s.x,s.x/plan.distance,null,t,c.physics);
      fx.style.transform="scale("+f.scale+")";fx.style.filter="brightness("+(1-f.light)+")";
      rendered=(body.height-fx.getBoundingClientRect().height)/2;
      light=1-Number(getComputedStyle(fx).filter.match(/[\d.]+/)?.[0]??1);
    }else if(l.pressSurface){
      const box=b.getBoundingClientRect();
      const saved=locked?trace.frames.at(-1)?.lanes[i].channels[j]:null;
      const f=projectPress(l.sample.policy,s.x,plan.distance,l.pressSurface.level(j,t),box);
      if(saved){f.scale=1-2*saved[4]/box.height;f.light=saved[6];}
      fx.style.transform="scale("+f.scale+")";fx.style.filter="brightness("+(1-f.light)+")";
      const observed=readFace(b,fx,box);rendered=observed.inset;light=observed.light;
    }else if(kind==="switch"){
      b.setAttribute("aria-checked",String(l.value));fx.style.transform="translateX("+s.x+"px)";
      rendered=fx.getBoundingClientRect().left-b.getBoundingClientRect().left-3;
    }else{
      fx.style.width=s.x+"px";
      if(kind==="checkbox"){
        const checked=j?String(l.value[j-1]):l.value.every(Boolean)?"true":l.value.some(Boolean)?"mixed":"false";
        b.setAttribute("aria-checked",checked);
        setText(fx,checked==="mixed"?"−":checked==="true"?"✓":fx.textContent||"✓");
      }
      rendered=fx.getBoundingClientRect().width;
    }
    rows.push([s.x,s.v,s.a,s.target,rendered,c.owner==null?c.segment.kind:"direct",light].map(x=>typeof x==="number"?+x.toFixed(4):x));
  }
  return {value:l.value,channels:rows};
}
function snap(t,force=false){
  for(const l of lanes)l.tick(t);
  const rows=lanes.map((_,i)=>drawLane(i,t));
  for(const [key,p] of pendingPress){
    const row=rows[p.i].channels[p.j];
    const changed=Math.abs(row[4]-p.before.inset)>=.015||Math.abs(row[6]-p.before.light)>=1/255;
    if(!force&&!changed&&t-p.stamp<.35)continue;
    emit(p.i,t,"press-response",{input:p.input,channel:p.j,status:!force&&changed?"observed":"unobserved",
      latencyMs:!force&&changed?+((t-p.stamp)*1000).toFixed(3):null,depth:row[4],light:row[6]});
    pendingPress.delete(key);
  }
  const active=pendingPress.size>0||lanes.some(l=>l.held||l.pressSurface?.active()||l.channels.some(c=>c.segment.kind!=="hold"));
  if(origin!==null&&!trace.truncated&&(force||active||wasActive||dirty)){
    trace.frames.push({ms:Math.max(0,+(1000*(t-origin)).toFixed(3)),lanes:rows});
    if(trace.frames.length>=450){trace.truncated=true;notice("达到记录上限，请保存本轮并开启下一轮。");}
    chart();
  }
  wasActive=active;dirty=false;
}
function chart(){
  const canvas=$("chart"),g=canvas.getContext("2d"),k=+$("metric").value,j=+$("channel").value||0;
  const w=canvas.width,h=canvas.height;
  g.clearRect(0,0,w,h);if(!trace.frames.length){setText($("legend"),"操作组件后显示浏览器实际采样。");return;}
  const start=trace.frames[0].ms,end=trace.frames.at(-1).ms;
  function measured(f,i){
    const row=f.lanes[i].channels[j];
    if(!row)return null;
    if(row.length===6&&kind==="button"&&plan.lanes[i].material==="DF-0"){
      if(k===6)return row[4];if(k===4)return null;
    }
    return row[k];
  }
  const vals=trace.frames.flatMap(f=>f.lanes.map((_,i)=>measured(f,i))).filter(Number.isFinite);
  const lo=Math.min(0,...vals),hi=Math.max(.001,...vals);
  const y=n=>8+(hi-n)/(hi-lo)*(h-28);
  g.strokeStyle="#c6cecc";g.beginPath();g.moveTo(50,y(0));g.lineTo(w-8,y(0));g.stroke();
  g.font="12px system-ui";g.fillStyle="#465454";g.fillText(hi.toFixed(1),2,15);g.fillText(lo.toFixed(1),2,h-18);
  g.fillText(Math.round(start)+" ms",50,h-3);g.fillText(Math.round(end)+" ms",w-70,h-3);
  plan.lanes.forEach((_,i)=>{g.strokeStyle=colors[i];g.lineWidth=2;g.beginPath();let first=true;
    for(const f of trace.frames){const v=measured(f,i);if(v==null){first=true;continue;}
      const x=50+(f.ms-start)/Math.max(1,end-start)*(w-60);if(first)g.moveTo(x,y(v));else g.lineTo(x,y(v));first=false;}g.stroke();});
  if(plan.axis==="press"){setText($("legend"),trace.frames.length+" 帧 · 浏览器 rAF / DOM · 位置与实际内缩以 CSS px 计，表面亮度为比例。");return;}
  setText($("legend"),"橙 · 样本 1　青 · 样本 2"+(plan.lanes.length===3?"　紫 · 样本 3":"")+"　"+trace.frames.length+" 帧 · 浏览器 rAF；位置为 CSS px，速度为 px/s，加速度为 px/s²，亮度使用独立的比例轴。");
}
function install(next,record=null){
  for(const f of off)f();off=[];pendingPress.clear();inputSerial=0;sequence=[];origin=null;dirty=false;wasActive=false;plan=next;choice=record?.choice??null;
  trace=record?.trace??{measurement:"browser-rAF/DOM",truncated:false,frames:[],events:[]};locked=!!record?.trace;
  lanes=plan.lanes.map((s,i)=>new MicroLane(spec,plan,s,(t,type,info)=>emit(i,t,type,info)));views=[];$("lanes").replaceChildren();
  plan.lanes.forEach((_,i)=>makeView(i));$("disabled").checked=false;
  $("vote").replaceChildren(new Option("请选择",""),...plan.lanes.map((_,i)=>new Option(choiceName(i),i)),new Option("无可辨差异","tie"));
  $("channel").replaceChildren(...(kind==="checkbox"?["全选",...spec.items]:kind==="stepper"?["减少","增加"]:[spec.label]).map((c,i)=>new Option(c,i)));
  if(locked){
    const last=trace.frames.at(-1);last.lanes.forEach((sample,i)=>{
      const l=lanes[i];l.disabled=trace.events.filter(e=>e.lane===i&&e.type==="disabled").at(-1)?.value??false;
      l.value=sample.value;l.seq=trace.events.filter(e=>e.lane===i&&e.type==="commit").length;
      l.channels.forEach((c,j)=>{const x=sample.channels[j][0];c.segment={kind:"hold",x,v:0,target:x,at:0};});
    });
  }
  lanes.forEach((_,i)=>drawLane(i,now()));chart();visibility();
  setText($("events"),locked?trace.events.map(e=>JSON.stringify(e)).join("\n"):"");
  const u=new URL(location.href);if(locked)u.searchParams.set("round",plan.id);else u.searchParams.delete("round");history.replaceState(null,"",u);
}
async function refresh(){
  const items=await call("micro?pid="+pid);
  $("history").replaceChildren(...items.map(r=>new Option(new Date(r.created*1000).toLocaleString()+" · "+(r.blind?"盲测":"明示")+(r.purpose==="QA"?" · QA":"")+" · "+r.id.slice(0,6),r.id)));
  if(locked)$("history").value=plan.id;
}
async function finish(){
  if(locked)return true;
  if(!trace.events.length)return false;
  const t=now();clearSequence(t);lanes.forEach(l=>{if(l.held)l.end(t,l.held.pointer,true,"end-round");});
  snap(t,true);locked=true;
  try{await call("micro/trace",{pid,round:plan.id,trace});}catch(e){locked=false;throw e;}
  lanes.forEach((_,i)=>drawLane(i,now()));visibility();await refresh();
  const u=new URL(location.href);u.searchParams.set("round",plan.id);history.replaceState(null,"",u);
  setText($("events"),trace.events.map(e=>JSON.stringify(e)).join("\n"));notice("本轮已保存，可在研究记录中重开。");return true;
}
async function begin(){
  if(kind!==state.project.microStudies.trial.component)configure(state.project,true);
  const req={pid,revision:state.revision,blind:$("blind").checked,axis:$("axis").value,distance:+$("distance").value,
    reference:+$("reference").value,material:spec.pressFeedback?.variant??(kind==="button"?$("material").value:"DF-0"),purpose:qa?"QA":"research"};
  if(req.distance<bounds[0]||req.distance>bounds[1]||req.reference<18||req.reference>65)throw Error("请输入 Inspector 标明范围内的数值。");
  if(plan&&!locked&&trace.events.length)await finish();
  configure(state.project,false);install(await call("micro/start",req));notice("本轮已开始。");await refresh();
}
function exclusive(fn){return guard(async()=>{if(busy)return;busy=true;try{await fn();}finally{busy=false;if(plan)visibility();}});}
function standard(){
  if(locked||busy||sequence.length||lanes.some(l=>l.held))return;
  if(trace.events.length){notice("请应用并开始新轮，以相同初态运行同步输入。");return;}
  const start=now();
  for(const [ms,op,j] of [[0,"down",kind==="stepper"||kind==="checkbox"?1:0],[100,"end",0],[145,"down",0],[205,"end",0],[245,"down",kind==="stepper"?1:0],[325,"end",0]])
    sequence.push({at:start+ms/1000,op,j,ms});
}
function loop(){
  if(plan&&!locked&&!busy){
    const t=now();
    while(sequence.length&&sequence[0].at<=t){
      const {op,j,ms}=sequence.shift();lanes.forEach((l,i)=>{
        emit(i,t,"standard-input",{op,plannedMs:ms});if(op==="down")l.down(t,j,-1,0,null,"script");else l.end(t,-1,false,"script");
      });
    }
    if(dirty||wasActive||lanes.some(l=>l.held)||sequence.length)snap(t);
    visibility();
  }
  requestAnimationFrame(loop);
}
function configure(project,defaults){
  spec=project.microStudies.trial;kind=spec.component;obj=resolve(project,spec.object);
  bounds={button:[1,3],stepper:[4,30],switch:[8,48],checkbox:[8,24]}[kind];
  $("title").textContent=kind[0].toUpperCase()+kind.slice(1)+" · 微交互研究";$("intro").textContent=descriptions[kind];
  $("studio").href="./?mode=live#"+pid;$("distance").min=bounds[0];$("distance").max=bounds[1];
  if(defaults){$("distance").value=spec.distance;$("axis").value=kind==="button"?"material":"frequency";}
  $("distLabel").firstChild.textContent=(kind==="button"?"按压深度":kind==="stepper"?"反馈线行程":kind==="checkbox"?"选择标记揭示行程":"滑块行程")+" px ("+bounds.join("–")+")";
  $("axis").querySelector('[value="material"]').disabled=kind!=="button";
  $("matLabel").hidden=kind!=="button"||$("axis").value==="material";
  const press=spec.pressFeedback;
  setText($("standard"),press?"标准输入":"同步输入");
  $("axis").closest("label").hidden=!!press;
  $("blind").closest("label").hidden=!!press;
  $("reference").disabled=!!press;
  $("distance").step=press?".05":"1";
  $("distance").disabled=press?.variant==="precision";
  let opt=$("axis").querySelector('[value="press"]');
  if(press){
    if(!opt){opt=new Option("按压材质","press");$("axis").add(opt);}
    $("axis").value="press";$("blind").checked=false;$("reference").value=press.omega;
    bounds=press.variant==="precision"?[0,0]:[.05,1.5];
    [$("distance").min,$("distance").max]=bounds;
    if(defaults)$("distance").value=press.depth;
    $("distLabel").firstChild.textContent="单侧压缩深度 px ";
    $("title").textContent="Stepper · "+pressNames[press.variant];
    $("intro").textContent=({precision:"按住加减按钮观察表面明暗，释放后恢复。",micro:"按住加减按钮观察白色按钮面均匀微压缩，释放后恢复。",hybrid:"比较同一次按压中的即时明暗反馈与克制的边界微压缩。"})[press.variant];
    $("metric").value=press.variant==="precision"?"6":"4";
  }else if(opt){opt.remove();$("axis").value="frequency";}

}
configure(state.project,true);
$("axis").onchange=()=>{$("matLabel").hidden=kind!=="button"||$("axis").value==="material";};
$("vote").onchange=visibility;
$("begin").onclick=exclusive(begin);$("save").onclick=exclusive(finish);$("standard").onclick=standard;
$("disabled").onchange=()=>{const t=now();clearSequence(t);lanes.forEach((l,i)=>{if(l.held)l.end(t,l.held.pointer,true,"disable");l.disabled=$("disabled").checked;emit(i,t,"disabled",{value:l.disabled});drawLane(i,t);});};
$("channel").onchange=$("metric").onchange=chart;
async function reopen(id){
  if(!id)return;if(!locked&&trace?.events.length)await finish();
  const r=await call("micro?pid="+pid+"&id="+id);
  if(!r.trace)throw Error("本轮尚无已保存的运行轨迹。");
  configure(r.project,false);$("distance").value=r.plan.distance;$("reference").value=r.plan.reference;
  $("blind").checked=r.plan.blind;$("axis").value=r.plan.axis;
  if(kind==="button" && r.plan.axis==="frequency")$("material").value=r.plan.lanes[0].material;
  $("matLabel").hidden=kind!=="button"||r.plan.axis==="material";install(r.plan,r);$("history").value=id;notice("已恢复本轮轨迹、业务结果和参数。");
}
$("reopen").onclick=exclusive(()=>reopen($("history").value));
$("reveal").onclick=exclusive(async()=>{await finish();const v=$("vote").value;
  await call("micro/choice",{pid,round:plan.id,slot:v==="tie"?v:+v});await reopen(plan.id);});
const saved=new URLSearchParams(location.search).get("round");if(saved){await refresh();await reopen(saved);}else await begin();requestAnimationFrame(loop);
