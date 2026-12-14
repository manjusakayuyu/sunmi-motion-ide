import {Scene,el,button,now,clamp,coefficients,strongFrequency,channel,aim,tick,rect} from "./spatial-transition-core.js";
import {Anchors} from "./core/spatial.js";
import {EdgeSnapController} from "./edge-snap.js";
import {bindGrabPointer} from "./ui.js";

class MultiStop extends EdgeSnapController{
  releaseTarget(x){return this.anchors.preview(x);}
  inertialTarget(x){return this.releaseTarget(x);}
}

export class Sheet extends Scene{
  mount(){
    this.full=this.world.clientHeight-40;
    const stops=[0,Math.round(this.full*(this.plan.layout==="low"?.35:.5)),this.full];
    this.anchors=new Anchors({targets:stops});
    this.main=new MultiStop({x:0,limits:[0,this.full],onEvent:e=>{
      if(e.type==="release"||e.type==="cancel")this.event("handoff",{phase:e.kind,raw:e.rawV,effective:e.effectiveV,projection:e.projectedX,target:e.target});
      if(e.type==="decay_to_spring"||e.type==="constraint")this.event(e.type,{x:e.x??e.after.x,reason:e.reason??"boundary"});
    }},{decayRate:this.plan.parameters.decayRate,speedLimit:null},this.anchors);
    ["关闭","中间态","完全展开"].forEach((v,j)=>this.command(this.controls,"stop",v,"stop",j));
    el(this.world,"h4","world-title",this.spec.items[0]);el(this.world,"p","intro-line",this.spec.details[0]);
    this.summary=el(this.world,"div","order-summary",this.spec.items[1]);this.summaryBase=Math.round(this.world.clientHeight*.54);
    this.panel=el(this.world,"section","sheet-panel");this.panel.style.height=this.full+"px";
    this.handle=el(this.panel,"div","sheet-handle");this.handle.setAttribute("aria-label","拖动面板手柄");el(this.handle,"i","handle-line");
    el(this.panel,"h4","sheet-title",this.spec.items[2]);
    this.content=el(this.panel,"div","sheet-content");this.content.tabIndex=0;
    for(let j=0;j<15;j++)el(this.content,"p","",this.spec.details[j%3]+" · "+(j+1));
    this.content.onscroll=()=>{if(this.recording!==false){this.event("scroll",{offset:this.content.scrollTop,owner:"content"});}};
    this.edgeGrip=el(this.world,"div","sheet-edge-grip");this.edgeGrip.setAttribute("aria-label","向上拖动打开面板");el(this.edgeGrip,"i","handle-line");
    const pointerHandlers={
      down:e=>{
        if(this.main.owner!==null)return false;
        const t=now(),shown=clamp(this.world.getBoundingClientRect().bottom-this.panel.getBoundingClientRect().top,0,this.full);
        const last=this.main.sample(t),fromPhase=this.main.segment.kind;
        if(!this.main.capture(t,e.pointerId,-e.clientY,{x:shown,v:last.v}))return false;
        this.main.recordInput(e.timeStamp/1000);this.owner=1;
        this.event("ownership",{to:"handle",fromPhase,position:shown,velocity:last.v,offset:this.main.offset,pointerId:e.pointerId});
        return true;
      },
      move:e=>{this.follow(e);},
      captureLost:()=>{},end:(e,cancel)=>{
        if(this.main.owner!==e.pointerId)return;
        if(!cancel)this.follow(e);const t=now();this.main.endInputTime=Number.isFinite(e.timeStamp)?e.timeStamp/1000:t;
        this.main.release(t,e.pointerId,null,cancel);
        const dest=this.anchors.committed;
        this.configure(dest,this.main.sample(t).x);this.main.segment.physics=this.main.physics;
        this.owner=0;this.act(cancel?"cancelDrag":"releaseDrag",stops.indexOf(dest),"pointer");
      }};
    const bindings=[this.handle,this.edgeGrip].map(n=>bindGrabPointer(n,pointerHandlers));
    this.detach=()=>bindings.forEach(detach=>detach());
  }
  cancelPending(t){
    if(this.main.owner===null)return null;
    this.main.release(t,this.main.owner,null,true);
    this.owner=0;
    const target=this.anchors.committed;
    this.configure(target,this.main.sample(t).x);this.main.segment.physics=this.main.physics;
    return this.anchors.targets.indexOf(target);
  }
  follow(e){
    if(this.main.owner!==e.pointerId)return;
    const ts=now();
    for(const p of [...e.getCoalescedEvents?.()??[],e]){
      if(!Number.isFinite(p.clientY))continue;
      const t=Math.max(this.main.lastEvent,Math.min(ts,p.timeStamp/1000));
      this.main.follow(t,e.pointerId,-p.clientY);this.main.recordInput(p.timeStamp/1000);
    }
  }
  configure(dest,x){this.omega=this.policy==="fixed"?36:strongFrequency(dest-x,this.plan.parameters);this.main.physics=coefficients(1,this.omega,.85);}
  input(op,i,t){
    if(!["stop","releaseDrag","cancelDrag"].includes(op)||!Number.isInteger(i)||i<0||i>=this.anchors.targets.length||this.main.owner!==null)return false;
    const dest=this.anchors.targets[i];
    if(op==="stop"){this.configure(dest,this.main.sample(t).x);this.anchors.commit(dest);this.main.retarget(t,dest);}
    this.selected=i;this.open=i!==0;this.goal=[0,this.world.clientHeight-dest,this.world.clientWidth,this.full];
    this.event("ownership",{to:"system",target:dest});return true;
  }
  paint(height,y){
    this.panel.style.top=(this.world.clientHeight-height)+"px";
    this.panel.inert=height<1&&this.main.owner===null;
    this.edgeGrip.hidden=height>=1;
    this.content.style.height=Math.max(0,height-this.handle.offsetHeight-this.panel.querySelector("h4").offsetHeight-8)+"px";
    this.summary.style.top=y+"px";
  }
  render(t){
    const s=tick(this.main,t),h=clamp(s.x,0,this.full);
    const y=this.policy==="coupled"?clamp(this.world.clientHeight-h-this.summary.offsetHeight-8,4,this.summaryBase):this.summaryBase;
    this.paint(h,y);
    const box=rect(this.panel,this.world);this.goal=[0,this.world.clientHeight-this.anchors.committed,this.world.clientWidth,this.full];
    return this.row(s,this.panel,this.world.clientHeight-box[1],rect(this.summary,this.world)[1],1,this.content.clientHeight,1,this.content.scrollTop);
  }
  restore(r){this.restoreState(r);this.recording=false;this.paint(r[4],r[5]);this.content.scrollTop=r[23];}
  dispose(){this.recording=false;this.detach?.();}
}

export class Drawer extends Scene{
  mount(){
    this.width=Math.min(this.plan.layout==="spec"?360:200,this.world.clientWidth-136);
    this.main=channel(0,[0,this.width]);this.command(this.controls,"drawer-toggle","切换抽屉","toggle");
    this.page=el(this.world,"div","drawer-page");el(this.page,"h4","",this.spec.items[0]);
    el(this.page,"p","order-copy",this.spec.details[0]+" "+this.spec.details[1]);
    this.count=this.command(this.page,"order-action","增加数量","add");
    this.result=el(this.page,"output","count","0");this.shade=el(this.world,"div","drawer-shade");
    this.panel=el(this.world,"aside","drawer-panel");this.panel.style.width=this.width+"px";el(this.panel,"h4","",this.spec.items[1]);
    el(this.panel,"p","",this.spec.details[2]);this.command(this.panel,"close-drawer","收起","close");
    this.shade.onclick=()=>this.act("close",0,"pointer");this.goal=[this.world.clientWidth,0,this.width,this.world.clientHeight];
  }
  input(op,i,t){
    if(op==="add"){
      if(this.open&&this.policy==="overlay")return false;
      this.business++;this.result.textContent=String(this.business);return true;
    }
    if(!["toggle","close"].includes(op))return false;
    this.open=op==="toggle"?!this.open:false;this.selected=+this.open;
    if(this.policy==="overlay")this.page.inert=this.open;
    const dest=this.open?this.width:0;this.omega=strongFrequency(dest-this.main.sample(t).x,this.plan.parameters);
    aim(this.main,t,dest,this.omega);this.goal=[this.world.clientWidth-dest,0,this.width,this.world.clientHeight];return true;
  }
  paint(h){
    const W=this.world.clientWidth;
    this.panel.style.left=W-h+"px";this.panel.inert=!this.open;
    this.page.style.width=(this.policy==="resize"?W-h:W)+"px";
    this.page.style.left=(this.policy==="push"?-h:0)+"px";
    this.page.inert=this.open&&this.policy==="overlay";
    this.shade.hidden=this.policy!=="overlay"||h===0;
    this.shade.style.pointerEvents=this.open?"auto":"none";this.shade.style.opacity=.55*h/this.width;
  }
  render(t){
    const s=tick(this.main,t);this.paint(s.x);
    const page=rect(this.page,this.world),r=rect(this.panel,this.world);
    return this.row(s,this.panel,this.world.clientWidth-r[0],page[0],1,page[2]);
  }
  restore(r){this.restoreState(r);this.paint(r[4]);this.result.textContent=String(this.business);}
}
