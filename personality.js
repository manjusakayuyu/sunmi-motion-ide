import {newId as browserUUID} from "./browser-id.js";
import { $, element, button, call } from "./ui.js";

const colors=["#ff985f","#8dd4c5","#a7b7ff","#f0ce83"];
const millis = seconds => seconds == null ? "—" : Math.round(seconds*1000)+" ms";
const units={x:"px",v:"px/s",a:"px/s²",target:"px"};
const letter=i=>String.fromCharCode(65+i);
const percent=v=>v==null?"—":v.toFixed(2)+"%";
const dampingName=z=>({"0.85":"Elastic","1":"Precision","1.15":"Restrained"})[z] ?? "";

function lanes(canvas) {
  const byKey=new Map();
  for(const p of canvas.entries.values()){
    if(!p.transition && !p.group) continue;
    const key=p.group?"group/"+p.group.id:"object/"+p.id;
    if(!byKey.has(key)) byKey.set(key,{key,x:p.o.x,y:p.o.y,entries:[]});
    byKey.get(key).entries.push(p);
  }
  return [...byKey.values()].sort((a,b)=>a.x-b.x || a.y-b.y || (a.key<b.key?-1:1));
}

function alignOrders(canvas) {
  const groups=lanes(canvas).map(l=>l.entries[0].group);
  if(groups.length<2 || !groups.every(Boolean)) return [];
  const role=id=>canvas.state.project.objects[id].text;
  const names=groups[0].order.map(role);
  if(new Set(names).size!==names.length) return [];
  const changes=[];
  for (const group of groups.slice(1)) {
    const members=new Map(group.order.map(id=>[role(id),id]));
    if(members.size!==names.length || !names.every(name=>members.has(name))) return [];
    const order=names.map(name=>members.get(name));
    if(order.some((id,i)=>id!==group.order[i])) changes.push({gid:group.id,order,expected:group.config});
  }
  return changes;
}
function graph(canvas,series,metric) {
  const w=Math.max(240,Math.floor(canvas.clientWidth)),h=112;
  const dpi=window.devicePixelRatio || 1;
  canvas.width=w*dpi;canvas.height=h*dpi;
  const ctx=canvas.getContext("2d");ctx.scale(dpi,dpi);
  const data=series.flatMap(r=>r?.samples ?? []);
  if(!data.length) return;
  const values=data.map(r=>r[metric]).filter(Number.isFinite);
  if(!values.length) return;
  const min=Math.min(0,...values),max=Math.max(min+1,...values),end=Math.max(.001,...data.map(s=>s.dt));
  const left=53,right=w-12,top=10,bottom=h-19;
  ctx.font="10px system-ui";ctx.fillStyle="#a5afb5";
  ctx.fillText(Math.round(max)+" "+units[metric],2,top+6);
  ctx.fillText(String(Math.round(min)),2,bottom);
  ctx.fillText("0 ms",left,h-3);ctx.fillText(Math.round(end*1000)+" ms",right-43,h-3);
  for(const y of [top,(top+bottom)/2,bottom]){
    ctx.strokeStyle="#363c40";ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();
  }
  series.forEach((run,i)=>{
    ctx.beginPath();ctx.strokeStyle=colors[i%colors.length];ctx.lineWidth=2;
    let start=true;
    for(const row of run?.samples ?? []){
      if(!Number.isFinite(row[metric])) {start=true;continue;}
      const x=left+row.dt/end*(right-left),y=bottom-(row[metric]-min)/(max-min)*(bottom-top);
      if(start)ctx.moveTo(x,y);else ctx.lineTo(x,y);start=false;
    }
    ctx.stroke();
  });
}
export class PersonalityPanel {
  constructor(canvas,inspect) {
    this.canvas=canvas;this.inspect=inspect;
    this.blind=false;
    $("syncResearch").onchange=()=>{
      const enabled=$("syncResearch").checked;
      if(enabled && (alignOrders(canvas).length || !canvas.switch("live"))) { $("syncResearch").checked=false; return; }
      canvas.synchronized=enabled;
    };
    $("alignResearch").onclick=async()=>{
      const changes=alignOrders(canvas);
      if(!changes.length || canvas.active.size || canvas.pendingOrders) return;
      $("alignResearch").disabled=true;
      await canvas.cb.reorder(canvas.state.id,changes,canvas.state.revision);
      this.draw();
    };
    $("blindResearch").onclick=()=>this.toggleBlind();
    $("exportResearch").onclick=()=>this.download();
    $("saveComparison").onclick=()=>this.saveComparison();
    $("savedComparisons").onchange=()=>this.openComparison();
    $("comparisonHistory").ontoggle=()=>{if($("comparisonHistory").open)this.openComparison();};
    $("archivedMetric").onchange=()=>this.drawComparison();
    $("researchProperty").onchange=()=>this.draw();
    $("researchMetric").onchange=()=>this.draw();
    this.timer=setInterval(()=>{if(!$("personality").hidden)this.draw();},125);
  }
  leave() {
    this.reset();
    for(const tag of this.canvas.world.querySelectorAll(".lane-tag")) tag.remove();
  }
  reset() {
    this.blind=false;this.project=null;
    this.round=null;this.notice="";this.receipts=[];this.archive=null;
    $("comparisonHistory").open=false;
    $("savedComparisons").replaceChildren();
    this.canvas.presentation=null;
    this.canvas.synchronized=false;
    $("syncResearch").checked=false;
    document.body.classList.remove("blind-research");
    $("blindResearch").textContent="开始盲测";
    for(const e of this.canvas.entries.values()){
      e.el.style.left=e.o.x+"px"; e.el.style.top=e.o.y+"px";
      e.el.setAttribute("aria-label",e.o.name);
    }
  }
  showReceipts(records) {
    this.receipts=records;
    $("revealRecords").replaceChildren(...records.map(r=>{
      const choice=r.chosen==null?"未选偏好":"选择盲位 "+letter(r.chosen);
      const positions=r.mapping.map(m=>"盲位 "+letter(m.slot)+" → 原样本 "+letter(m.canonical)+
        " ("+m.key+", "+m.omega+" rad/s, ζ "+m.zeta.toFixed(2)+")");
      return element("p","",new Date(r.time*1000).toLocaleString()+" · r"+r.base+"–r"+r.revision+" · "+choice+" · "+positions.join(" / "));
    }));
    if(!records.length) $("revealRecords").textContent="尚无揭示记录。";
  }
  async listComparisons(pid,selected) {
    const list=await call("comparisons?pid="+pid);
    if(this.project!==pid) return;
    const select=$("savedComparisons");
    select.replaceChildren(...list.map(r=>new Option(new Date(r.time*1000).toLocaleString()+
      " · "+r.property+" · r"+r.revision+" · "+r.id.slice(0,6),r.id)));
    if(selected)select.value=selected;
    if($("comparisonHistory").open) await this.openComparison();
  }
  async openComparison(){
    const pid=this.project,id=$("savedComparisons").value;
    try{
      const row=id ? await call("comparisons?pid="+pid+"&id="+id) : null;
      if(this.project===pid && $("savedComparisons").value===id){this.archive=row;this.drawComparison();}
    }catch(e){this.notice=e.message;}
  }
  drawComparison(){
    const row=this.archive, entries=row?.lanes ?? [];
    graph($("archivedCurve"),entries.map(l=>l.run),$("archivedMetric").value);
    const panel=$("archivedValues");
    panel.textContent=!row?"尚无已保存对照。":
      (row.commonInput?(row.equalInitialState?"同次输入 · 相同初态":"同次输入 · 各自继承状态"):"独立采样或同步输入证据不完整")+" · 浏览器 rAF";
    if(row) panel.append(...entries.map((l,i)=>{
        const r=l.run;
        return element("p","",(row.round?"盲位 "+letter(i)+" → ":"")+"样本 "+letter(l.canonical)+" ("+r.id+
          ", "+r.omega+" rad/s, ζ "+r.zeta.toFixed(2)+") · T98 理论 "+millis(r.theoreticalT98)+" / 实测 "+millis(r.observedT98)+
          " · 停驻 "+millis(r.settlingTime)+" · 零初速理论过冲 "+percent(r.zeroVelocityOvershootPct)+
          " / 实测 "+(r.observedOvershootPx==null?"—":r.observedOvershootPx.toFixed(3)+" px")+" ("+percent(r.observedOvershootPct)+")");
      }));
  }
  async saveComparison() {
    if(this.blind || this.writing || !this.measured?.length)return;
    this.writing=true;
    const c=this.canvas,pid=c.state.id, gestures=new Set(this.measured.map(l=>l.run.gesture).filter(Boolean));
    try{
      const row=await call("comparison",{pid,revision:c.state.revision,property:$("researchProperty").value,
        round:c.presentation ? this.receipts.find(r=>r.id===this.round?.id)?.id : undefined,
        lanes:this.measured,events:c.events.filter(e=>gestures.has(e.gesture))});
      if(this.project===pid){
        this.notice=row.commonInput && row.equalInitialState?"已保存同次输入、相同初态的对照。":"已保存运行对照。";
        await this.listComparisons(pid,row.id);
      }
    }catch(e){if(this.project===pid)this.notice=e.message;}finally{this.writing=false;this.draw();}
  }
  async toggleBlind() {
    const c=this.canvas;
    if(c.active.size || c.pendingOrders || c.mode!=="live") return;
    const all=lanes(c);
    if(!all.length) return;
    if(this.blind) {
      if(this.saving) return;
      this.saving=true;
      const req={pid:c.state.id,round:this.round.id,base:this.round.base,revision:c.state.revision,
        order:this.round.order,chosen:$("blindChoice").value===""?null:Number($("blindChoice").value)};
      try {
        const receipt=await call("reveal",req);
        if(this.round?.id!==req.round) return;
        this.showReceipts([receipt,...this.receipts.filter(r=>r.id!==receipt.id)].slice(0,40));
        this.notice="揭示已保存。";
      } catch(error){
        if(this.round?.id!==req.round) return;
        this.notice=error.message;
        if(!error.message.includes("重新开始") && !error.message.includes("sample set changed")) return;
        c.presentation=null;
      } finally { this.saving=false; }
      this.blind=false;
    } else {
      if(!c.switch("live")) return;
      const slots=all.map((_,i)=>i);
      for(let i=slots.length-1;i>0;i--){
        const j=Math.floor(crypto.getRandomValues(new Uint32Array(1))[0]/2**32*(i+1));
        [slots[i],slots[j]]=[slots[j],slots[i]];
      }
      c.presentation=new Map(all.map((p,i)=>[p.key,{dx:all[slots[i]].x-p.x,dy:all[slots[i]].y-p.y,slot:slots[i]}]));
      this.round={id:browserUUID(),base:c.state.revision,order:this.current().map(l=>l.key)};
      this.notice="";
      const options=["仅揭示，不选偏好",...all.map((_,i)=>"偏好盲位 "+letter(i))];
      $("blindChoice").replaceChildren(...options.map((title,i)=>new Option(title,i===0?"":String(i-1))));
      this.blind=true;
    }
    document.body.classList.toggle("blind-research",this.blind);
    $("blindResearch").textContent=this.blind?"揭示本轮参数":"重新随机盲测";
    c.draw(performance.now()/1000);
    this.draw();
  }
  current() {
    const c=this.canvas;
    return lanes(c).map((lane,i)=>{
      const pos=c.presentation?.get(lane.key) ?? {dx:0,dy:0,slot:i};
      return {...lane,pos,canonical:i};
    }).sort((a,b)=>a.pos.slot-b.pos.slot);
  }
  draw() {
    const c=this.canvas;
    if(!c.state) return;
    if(this.project!==c.state.id){
      this.reset();const pid=this.project=c.state.id;
      this.showReceipts([]);
      this.listComparisons(pid).catch(e=>{if(this.project===pid)this.notice=e.message;});
      call("reveals?pid="+pid).then(rows=>{if(this.project===pid && !this.receipts.length)this.showReceipts(rows);})
        .catch(e=>{if(this.project===pid)this.notice=e.message;});
    }
    const all=this.current(), selector=$("researchProperty");
    const channels=[...new Set(all.flatMap(l=>l.entries[0].group?["peer","direct"]:[...l.entries[0].transition.controllers.keys()]))];
    if([...selector.options].map(o=>o.value).join()!==channels.join()){
      selector.replaceChildren(...channels.map(k=>{
        const o=element("option","",({peer:"让位物质 · 位置",direct:"抓取物质 · 位置",x:"X 位移",y:"Y 位移",width:"宽度",height:"高度"})[k]);
        o.value=k;return o;
      }));
    }
    const live=c.mode==="live";
    const unaligned=alignOrders(c).length>0;
    $("alignResearch").hidden=!unaligned || this.blind;
    $("alignResearch").disabled=!live || c.active.size>0 || c.pendingOrders>0;
    $("blindChoice").hidden=!this.blind;
    $("revealHistory").hidden=this.blind;
    $("comparisonHistory").hidden=this.blind;
    $("blindResearch").disabled=this.saving || !live || !all.length || c.active.size>0 || c.pendingOrders>0;
    $("syncResearch").disabled=unaligned || !live || !all.some(l=>c.companions(l.entries[0],true).length) || c.active.size>0 || c.pendingOrders>0;
    $("researchModeHint").textContent=this.notice || (!live?"切换到体验模式以采样。":
      !all.length?"此项目尚未绑定属性转换或换位组。":this.blind?"盲测中，揭示后可查看本轮参数。":
      unaligned?"各组已提交顺序不同。对齐将保存排列，随后可开启同步对照。":
      all.some(l=>l.entries[0].group)?"拖动任一张卡片跨过相邻槽位。":"点击样本切换目标，运动中再次点击可反向。");
    const tags=c.world.querySelectorAll(".lane-tag");
    if(tags.length!==all.length){tags.forEach(t=>t.remove());all.forEach(()=>c.world.append(element("span","lane-tag")));}
    const traces=[], rows=[];
    for(const [i,l] of all.entries()){
      const first=l.entries[0], cfg=first.group?.config ?? first.transition;
      const name=(this.blind?"盲位 ":"样本 ")+letter(this.blind?i:l.canonical), tag=c.world.querySelectorAll(".lane-tag")[i];
      const caption=this.blind?name:(c.presentation?"盲位 "+letter(i)+" → ":"")+name+" · "+cfg.omega+" rad/s · ζ "+cfg.zeta.toFixed(2);
      const isDamping=all.some(l=>(l.entries[0].group?.config ?? l.entries[0].transition).zeta!==cfg.zeta);
      const mappedName=c.presentation?"盲位 "+letter(i)+" → "+letter(l.canonical):name;
      tag.textContent=this.blind?name:(isDamping?mappedName+" · ζ "+cfg.zeta.toFixed(2)+" "+dampingName(cfg.zeta):caption);
      tag.style.left=(l.x+l.pos.dx)+"px";tag.style.top=(l.y+l.pos.dy-27)+"px";
      for(const e of l.entries) e.el.setAttribute("aria-label",this.blind?name:e.o.name);
      const runs=l.entries.flatMap(e=>c.analytics.forObject(e.id));
      const key=selector.value;
      const matches=runs.filter(r=>r.omega===cfg.omega && r.zeta===cfg.zeta).filter(r=>key==="peer"?r.reason==="start" && r.property==="position":
        key==="direct"?r.property==="position" && r.reason!=="start":r.property===key);
      const run=matches.sort((a,b)=>b.start-a.start)[0];
      traces.push(run);
      const row=element("tr");
      const title=element("td");title.style.color=colors[i%colors.length];
      if(this.blind) title.textContent=name;
      else title.append(button(caption,()=>this.inspect(first.id,true)));
      row.append(title);
      const last=run?.samples.at(-1);
      const values=this.blind ? ["—","—","—","—","—",run?.owner==="spring"?"弹簧":"—"] :
        [millis(run?.theoreticalT98),millis(run?.observedT98),percent(run?.zeroVelocityOvershootPct),
          run?.observedOvershootPx==null?"—":run.observedOvershootPx.toFixed(3)+" px / "+percent(run.observedOvershootPct),millis(run?.settlingTime),
          !run?"—":(last?.owner==="spring"?"弹簧":"指针")+" · "+({running:"运动中",settled:"已停驻",interrupted:"已中断"})[run.status]];
      for(const value of values) row.append(element("td","",value));
      rows.push(row);
    }
    const tbody=$("researchRows");
    const signature=JSON.stringify([this.project,this.blind,...all.map(l=>l.key),...rows.map(row=>row.textContent)]);
    if(tbody.dataset.signature!==signature){
      tbody.replaceChildren(...rows);
      tbody.dataset.signature=signature;
    }
    graph($("researchCurve"),traces,$("researchMetric").value);
    this.measured=all.map((lane,i)=>({key:lane.key,run:traces[i]})).filter(entry=>entry.run?.samples.length);
    $("saveComparison").disabled=this.blind || this.writing || !this.measured.length || this.measured.length!==all.length;
    const visibleEvents=c.events.filter(e=>e.type.startsWith("input_") ||
      ((e.group || e.property) && ["slot_preview","start","release","capture","cancel"].includes(e.type)));
    $("researchEvents").textContent=this.blind?"":visibleEvents.slice(-5).map(e=>
      (e.wall*1000).toFixed(0)+" ms · "+e.id+" · "+(e.type==="start"?"retarget":e.type)+(e.property?" · "+e.property:"")).join("   ");
    $("exportResearch").disabled=this.blind || !traces.some(r=>r?.samples.length);
  }
  download(){
    if(this.blind)return;
    const c=this.canvas;
    const report={source:"Runtime · browser rAF",hardware:"Not Run",project:c.state.id,revision:c.state.revision,
      revealedRound:c.presentation ? this.receipts.find(r=>r.id===this.round?.id) ?? null : null,
      runs:[...c.analytics.runs.values()].flat(),events:c.events};
    const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="motion-runtime-"+c.state.id+".json";a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
}
