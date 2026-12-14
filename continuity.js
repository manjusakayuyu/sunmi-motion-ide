import {newId as browserUUID} from "./browser-id.js";
import {$,button,call} from "./ui.js";
import {rounded,traceEvent,metrics} from "./continuity-trace.js";

const clock=()=>performance.now()/1000;
const colors=["#ff985e","#78baff","#8fcdb1","#cf9ee4","#eccd70"];
const caption=message=>{$("continuityStatus").textContent=message;};
const option=(value,label)=>new Option(label,value);
export class ContinuityPanel {
  constructor(canvas) {
    this.canvas=canvas;
    this.timers=[];
    this.playToken=0;
    $("ctAuto").onclick=()=>{
      if(this.auto){this.stopAuto();return;}
      if(this.canvas.mode!=="live" || this.canvas.paused || this.canvas.active.size)return;
      this.clearTimers();
      this.auto={next:clock()+.4};
      $("ctAuto").textContent="停止自动往返";
    };
    $("ctReverse").onclick=e=>{
      const m=this.items()[0]?.m;
      if(m){const a=m.anchors;this.target(a.targets[(a.targets.indexOf(a.committed)+1)%a.targets.length],e);}
    };
    $("ctBlind").onclick=()=>this.beginBlind();
    $("ctRecord").onclick=()=>this.start("free");
    $("ctStop").onclick=()=>this.stop();
    $("ctScript").onclick=()=>this.script();
    $("ctSave").onclick=()=>this.save().catch(e=>caption(e.message));
    $("ctArchive").onchange=()=>this.load().catch(e=>caption(e.message));
    $("ctCursor").oninput=()=>{this.playToken++;this.render();};
    $("ctMetric").onchange=()=>this.render();
    $("ctPlay").onclick=()=>this.play();
  }
  items() {
    return [...this.canvas.entries.values()].filter(e=>e.o.behavior.targetMotion || e.group)
      .sort((a,b)=>a.o.y-b.o.y || a.o.x-b.o.x || a.id.localeCompare(b.id));
  }
  ordered() {
    const items=this.items();
    return this.blindOrder ? this.blindOrder.map(id=>items.find(e=>e.id===id)) : items;
  }
  beginBlind(){
    const c=this.canvas, lanes=this.items();
    if(lanes.length!==2 || this.recording || c.active.size || c.pendingOrders || c.paused || c.mode!=="live"){
      caption("请先结束当前录制或手势。");return;
    }
    const ids=lanes.map(e=>e.id);
    if(crypto.getRandomValues(new Uint8Array(1))[0]%2) ids.reverse();
    this.blindOrder=ids;
    c.presentation=new Map(ids.map((id,i)=>{
      const o=c.entries.get(id).o;
      return ["object/"+id,{dx:lanes[i].o.x-o.x,dy:lanes[i].o.y-o.y}];
    }));
    document.body.classList.add("ct-blind");
    this.script();
    this.ordered().forEach((e,i)=>e.el.setAttribute("aria-label","盲位 "+(i+1)));
  }
  endBlind(){
    if(!this.blindOrder)return;
    this.blindOrder=null;this.canvas.presentation=null;
    document.body.classList.remove("ct-blind");
    for(const e of this.items()){
      e.el.style.left=e.o.x+"px";e.el.style.top=e.o.y+"px";e.el.setAttribute("aria-label",e.o.name);
    }
    this.options();
  }
  open() {
    this.canvas.observer=this;
    this.bind();
  }
  bind() {
    const c=this.canvas;
    if(c.observer!==this || !c.state) return;
    const items=this.items(), key=c.state.id+"|"+items.map(e=>[e.id,e.o.behavior.targetMotion?.policy,e.o.space.anchors]).join("/");
    if(this.key===key)return;
    this.leave(); this.canvas.observer=this; this.key=key;
    this.trace=null;this.review=null;
    const anchors=items.filter(e=>e.o.behavior.targetMotion);
    const targets=anchors[0]?.o.space.anchors.filter(v=>anchors.every(e=>e.o.space.anchors.includes(v)))??[];
    const group=items[0]?.group;
    $("ctHint").textContent=group?"拖动卡片跨槽、折返或重新抓取。录制后可逐帧对照预览与提交槽位。":
      anchors.length>1?"上轨与下轨共享同一次目标输入。固定序列从静止起点开始，可在记录后对照轨迹。":
      anchors[0]?.o.behavior.targetMotion.kind==="edgeInertia.v1"?"慢拖越过相邻锚点的中线后松手可贴边。短距离快抛可沿惯性贴边；运动中可再次抓取。":
      anchors[0]?.o.behavior.targetMotion.grab?"点击「自动往返」，将指针移到路径上抓住卡片。抓取会结束自动输入，松手吸附至最近合法目标。":
      "点击卡片或目标可随时反向。固定序列覆盖早期、中段、近停驻及连续反向。";
    $("ctTargets").replaceChildren(...targets.map((v,i)=>{
      const b=button("目标 "+(i+1)+" · "+v+" px",e=>this.target(v,e));b.dataset.target=v;return b;
    }));
    $("ctScript").hidden=!targets.length;
    $("ctReverse").hidden=anchors.length!==1 || targets.length!==2;
    $("ctAuto").hidden=anchors.length!==1 || !anchors[0].o.behavior.targetMotion.grab;
    $("ctBlind").hidden=anchors.length!==2 || anchors[0].o.y===anchors[1]?.o.y || anchors.some(e=>e.o.space.axis!=="x") || !targets.length;
    $("ctRecord").disabled=!items.length||items.length>8;
    this.options();
    $("ctPlot").getContext("2d").clearRect(0,0,720,130);
    $("ctDetails").textContent="";$("ctPreview").replaceChildren();
    this.archives().catch(e=>caption(e.message));
    caption(items.length?"可自由体验，或录制一次输入。":"当前工程没有可记录的空间行为。");
  }
  options(){
    $("ctChoice").replaceChildren(option("","尚未选择"),...this.ordered().map((e,i)=>option(e.id,this.blindOrder?"盲位 "+(i+1):"样本 "+(i+1)+" · "+e.o.name)));
  }
  clearTimers(){for(const timer of this.timers) clearTimeout(timer);this.timers=[];}
  stopAuto(){this.auto=null;$("ctAuto").textContent="自动往返 · 待抓取";}
  leave(){
    this.stopAuto();this.endBlind();this.clearTimers();this.playToken++;this.recording=false;this.key=null;
    if(this.canvas.observer===this)this.canvas.observer=null;
  }
  humanInput(){
    this.stopAuto();
    if(this.timers.length && this.recording){this.clearTimers();this.trace.mode="sequence+free";}
  }
  start(mode){
    const c=this.canvas, items=this.ordered();
    if(c.mode!=="live" || c.paused || c.active.size || c.pendingOrders || !items.length || items.length>8){
      caption("切换到体验模式并结束当前手势后可录制 1–8 个样本。");return false;
    }
    this.clearTimers();this.playToken++;this.startTime=clock();
    this.trace={round:browserUUID(),base:c.state.revision,end:c.state.revision,mode,order:items.map(e=>e.id),
      blind:Boolean(this.blindOrder),choice:null,frames:[],events:[]};
    this.review=this.trace;this.recording=true;this.options();
    $("ctArchive").value="";caption("正在录制 · 浏览器实际呈现帧");return true;
  }
  event(id,e){
    if(!this.recording || !this.trace.order.includes(id))return;
    const row=traceEvent(id,e,this.startTime);
    if(row)this.trace.events.push(row);
    if(this.trace.events.length>=1200)this.stop();
  }
  frame(t){
    if(this.auto){
      const e=this.items()[0];
      if(!e || e.m.axis.owner!=null)this.stopAuto();
      else if(e.m.axis.segment.kind!=="hold")this.auto.next=null;
      else {
        this.auto.next??=t+.35;
        if(t>=this.auto.next){
          const a=e.m.anchors.targets;
          this.target(e.m.anchors.committed===a.at(-1)?a[0]:a.at(-1),null,null,"auto");
          this.auto.next=null;
        }
      }
    }
    if(!this.recording)return;
    const c=this.canvas, tr=this.trace, origin=c.world.getBoundingClientRect();
    const rows=[];
    for(const id of tr.order){
      const e=c.entries.get(id);if(!e){this.stop();return;}
      const s=e.last, r=e.el.getBoundingClientRect();
      rows.push([s.x,s.v,s.owner==null?s.a:null,s.owner==null?s.target:null,r.x-origin.x,r.y-origin.y,r.width,r.height].map(rounded)
        .concat([s.owner!=null?"human":e.m.axis.segment.kind==="hold"?"hold":"system",e.group?Number(e.el.dataset.slot):null,e.group?Number(e.el.dataset.previewSlot):null]));
    }
    const frame={t:rounded(t-this.startTime),rows};
    if(tr.order.some(id=>c.entries.get(id).o.behavior.targetMotion?.kind==="edgeInertia.v1"))
      frame.phases=tr.order.map(id=>c.entries.get(id).el.dataset.phase);
    tr.frames.push(frame);
    tr.end=c.state.revision;
    if(tr.frames.length>=900 || t-this.startTime>=12)this.stop();
  }
  stop(){
    this.clearTimers();this.recording=false;
    if(!this.trace)return;
    this.trace.end=this.canvas.state.revision;this.review=this.trace;
    this.showTrace();caption("录制结束 · "+this.trace.frames.length+" 帧");
  }
  target(v,event=null,plannedMs=null,source="script"){
    if(this.canvas.mode!=="live" || this.canvas.paused){caption("请切换至体验模式并继续运行。");return;}
    if(event)this.humanInput();
    const t=clock();
    for(const e of this.items().filter(e=>e.o.behavior.targetMotion)){
      this.event(e.id,{type:"target_request",wall:t,source:event?.type??source,trusted:event?.isTrusted,
        sampleTime:event?.timeStamp/1000,target:v,policy:e.o.behavior.targetMotion.policy,plannedMs});
      e.m.requestTarget(t,v);
    }
    this.canvas.draw(t);
  }
  script(){
    if(this.canvas.active.size || this.canvas.pendingOrders || this.canvas.mode!=="live" || this.canvas.paused){
      caption("结束当前手势后可运行固定序列。");return;
    }
    this.clearTimers();
    this.stopAuto();this.canvas.switch("live"); // reset only transient controllers to versioned initial conditions
    if(!this.start("sequence"))return;
    const anchors=this.items()[0].o.space.anchors, end=anchors.at(-1), mid=anchors[Math.floor(anchors.length/2)];
    const steps=[[35,end],[47,0],[420,end],[475,0],[870,end],[1050,0],[1450,end],[1470,0],[1490,mid],[1510,0],[1540,end]];
    const schedule=index=>{
      if(index===steps.length){this.timers=[setTimeout(()=>this.stop(),610)];return;}
      const [ms,v]=steps[index], delay=ms-(steps[index-1]?.[0]??0);
      this.timers=[setTimeout(()=>{
        this.target(v,null,ms);
        if(this.recording)schedule(index+1);
      },delay)];
    };
    schedule(0);
  }
  async save(){
    if(this.recording)this.stop();
    if(!this.trace?.frames.length || this.review!==this.trace){caption("请先录制本轮体验。");return;}
    const trace=this.trace, pid=this.canvas.state.id;
    if(this.canvas.pendingOrders){caption("排列正在提交，请稍后保存。");return;}
    if (trace.saved) {caption("本轮已经保存，可从历史轨迹回放。");return;}
    trace.choice=$("ctChoice").value||null;
    if(trace.blind && !trace.choice){caption("请选择本轮偏好的盲位，再保存揭示。");return;}
    const {id}=await call("continuity",{pid,trace});
    if(pid===this.canvas.state.id){
      const receipt=await call("continuity?pid="+pid+"&id="+id);
      if(pid!==this.canvas.state.id)return;
      trace.saved=true;this.endBlind();this.review=receipt;await this.archives(id);this.showTrace();
      caption(this.receiptLabel(receipt));
    }
  }
  receiptLabel(receipt){
    const mapping=receipt.order.map((id,i)=>{
      const p=receipt.parameters[id];
      return (receipt.blind?"盲位 ":"样本 ")+(i+1)+" "+p.policy+" · "+p.omega+" rad/s · ζ "+p.zeta+(id===receipt.choice?"（已选）":"");
    });
    return "已存研究 · "+receipt.frames.length+" 帧 · "+mapping.join(" / ")+(receipt.choice?"":" · 尚未选择");
  }
  async archives(selected=""){
    const pid=this.canvas.state.id, list=await call("continuity?pid="+pid);
    if(pid!==this.canvas.state.id)return;
    $("ctArchive").replaceChildren(option("","已存轨迹（选择回放）"),...list.map(r=>option(r.id,new Date(r.time*1000).toLocaleTimeString()+" · "+r.frames+" 帧")));
    $("ctArchive").value=selected;
  }
  async load(){
    const id=$("ctArchive").value,pid=this.canvas.state.id;
    if(!id)return;
    if(this.recording)this.stop();
    const receipt=await call("continuity?pid="+pid+"&id="+id);
    if(pid!==this.canvas.state.id || $("ctArchive").value!==id)return;
    this.review=receipt;this.playToken++;this.showTrace();
    caption(this.receiptLabel(receipt));
  }
  showTrace(){
    $("ctCursor").max=Math.max(0,this.review.frames.length-1);$("ctCursor").value=$("ctCursor").max;this.render();
  }
  play(){
    const tr=this.review;if(!tr?.frames.length)return;
    const token=++this.playToken;
    let i=Number($("ctCursor").value);
    if(i===tr.frames.length-1)i=0;
    const start=performance.now()-tr.frames[i].t*1000;
    const tick=()=>{
      if(this.playToken!==token)return;
      while(i+1<tr.frames.length && tr.frames[i+1].t*1000<=performance.now()-start)i++;
      $("ctCursor").value=i;this.render();
      if(i+1<tr.frames.length)requestAnimationFrame(tick);
    };tick();
  }
  render(){
    const tr=this.review;if(!tr?.frames.length)return;
    const i=Math.min(+$("ctCursor").value,tr.frames.length-1), f=tr.frames[i];
    const plot=$("ctPlot"), ctx=plot.getContext("2d"), w=plot.width,h=plot.height,k=Number($("ctMetric").value);
    const vals=tr.frames.flatMap(f=>f.rows.map(r=>r[k])).filter(Number.isFinite);
    const lo=Math.min(0,...vals),hi=Math.max(lo+1,...vals),end=tr.frames.at(-1).t||1;
    const left=48,right=w-6,top=16,base=h-19;
    ctx.clearRect(0,0,w,h);
    ctx.fillStyle="#bcc4cf";ctx.font="13px system-ui";
    ctx.fillText(String(Math.round(hi)),3,top);ctx.fillText(String(Math.round(lo)),3,base);
    ctx.fillText("0 ms",left,h-2);ctx.fillText(Math.round(end*1000)+" ms",right-64,h-2);
    for(const [j] of tr.order.entries()){
      ctx.beginPath();ctx.strokeStyle=colors[j%colors.length];let first=true;
      for(const p of tr.frames){
        const v=p.rows[j][k];if(v==null){first=true;continue;}
        const x=left+p.t/end*(right-left),y=base-(v-lo)/(hi-lo)*(base-top);
        if(first)ctx.moveTo(x,y);else ctx.lineTo(x,y);first=false;
      }
      ctx.stroke();
    }
    ctx.fillStyle="#aaa";ctx.fillRect(left+(right-left)*f.t/end,top,1,base-top);
    const preview=$("ctPreview");
    const maxX=Math.max(...tr.frames.flatMap(f=>f.rows.map(r=>r[4]+r[6]))),maxY=Math.max(...tr.frames.flatMap(f=>f.rows.map(r=>r[5]+r[7])));
    const scale=Math.min(.8,(preview.clientWidth||350)/Math.max(1,maxX),100/Math.max(1,maxY));
    preview.replaceChildren(...f.rows.map((r,j)=>{
      const el=document.createElement("span");el.textContent=String(j+1);el.style.cssText="left:"+r[4]*scale+"px;top:"+r[5]*scale+"px;width:"+r[6]*scale+"px;height:"+r[7]*scale+"px;background:"+colors[j%colors.length];return el;
    }));
    if(this.measurement?.trace!==tr || this.measurement.count!==tr.frames.length)
      this.measurement={trace:tr,count:tr.frames.length,segments:metrics(tr)};
    const segs=this.measurement.segments,recent=tr.events.filter(e=>e.t<=f.t).slice(-5);
    $("ctDetails").textContent=f.t.toFixed(3)+" s · "+tr.order.map((id,j)=>{const r=f.rows[j];const num=v=>v==null?"—":v.toFixed(1);
      return (j+1)+" "+id+" · x "+num(r[0])+" px · v "+num(r[1])+" px/s · a "+num(r[2])+" px/s² · 目标 "+num(r[3])+" · "+r[8]+(f.phases?" · "+f.phases[j]:"")+(r[9]!=null?" · 槽 "+(r[9]+1)+" → "+(r[10]+1):"");}).join("　")+"\n"+
      segs.slice(-tr.order.length).map(s=>s.id+" 过冲 "+(s.overshootPx??"—")+" px · 停驻 "+(s.settlingMs?.toFixed(1)??"—")+" ms").join("　")+"\n"+
      recent.map(e=>e.type+" "+e.id+(e.velocityJump!=null?" Δx "+e.positionJump+" · Δv "+e.velocityJump:
        e.velocityCorrection!=null?" 边界限速 "+e.rawV.toFixed(1)+" → 0":
        e.inputVelocityChange!=null?" 操控 Δv "+e.inputVelocityChange.toFixed(1):"")).join(" / ");
  }
}
