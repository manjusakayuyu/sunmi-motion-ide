import {Scene,Geometry,el,button,rect,place,channel,aim,tick,stationary,now,strongFrequency,clamp,distance} from "./spatial-transition-core.js";

export function legal(g,w,h){
  const width=clamp(g[2],1,w),height=clamp(g[3],1,h);
  return [clamp(g[0],0,w-width),clamp(g[1],0,h-height),width,height,clamp(g[4],0,Math.min(width,height)/2)];
}
export class DialogScene extends Scene{
  mount(){
    this.world.remove();this.frame=el(this.stage,"iframe","modal-frame");this.frame.title="独立模态任务";
    const d=this.frame.contentDocument;
    d.documentElement.lang="zh-CN";d.title=this.frame.title;
    const css=el(d.head,"link","");css.rel="stylesheet";css.href="./spatial.css";
    this.world=el(d.body,"main","dialog-world");this.world.style.height="320px";
    this.page=el(this.world,"section","dialog-background");el(this.page,"h4","",this.spec.items[0]);
    el(this.page,"p","",this.spec.details[0]);
    this.trigger=this.command(this.page,"dialog-trigger",this.plan.layout==="source"?"核对这笔订单":"模拟系统通知","open");
    this.backgroundAction=this.command(this.page,"background-action","继续录入","add");this.result=el(this.page,"output","count","0");
    this.dialog=el(this.world,"dialog","native-dialog");this.dialog.setAttribute("aria-labelledby","task-title");
    this.scrim=el(this.dialog,"div","dialog-scrim");this.shell=el(this.dialog,"div","dialog-shell");this.shell.setAttribute("aria-hidden","true");
    this.task=el(this.dialog,"section","task-content");this.heading=el(this.task,"h3","",this.spec.items[1]);this.heading.id="task-title";
    this.warning=el(this.task,"p","task-warning",this.spec.details[1]);this.warning.setAttribute("role","alert");
    const actions=el(this.task,"div","task-actions");
    this.cancel=this.command(actions,"cancel-task","取消","cancel");this.confirm=this.command(actions,"confirm-task","确认","confirm");
    this.dialog.oncancel=e=>{e.preventDefault();this.act("cancel",0,"keyboard");};
    this.dialog.onkeydown=e=>{
      if(e.key!=="Tab"||!this.open)return;
      if(e.shiftKey&&d.activeElement===this.cancel){e.preventDefault();this.confirm.focus();}
      if(!e.shiftKey&&d.activeElement===this.confirm){e.preventDefault();this.cancel.focus();}
    };
    this.goal=this.destination();this.geo=new Geometry([...this.goal,16]);this.main=channel(0,[0,1]);
  }
  destination(){const W=this.world.clientWidth,H=320,w=Math.min(W-24,328);return [(W-w)/2,(H-210)/2,w,210];}
  input(op,i,t){
    if(op==="add"){if(this.open)return false;this.business++;this.result.textContent=String(this.business);return true;}
    const opening=op==="open";
    if((!opening&&!["cancel","confirm"].includes(op))||this.open===opening)return false;
    const dest=this.destination(),source=this.plan.layout==="source"?rect(this.trigger,this.world):null;
    const associated=this.policy==="associated"&&source!==null;
    const rest=associated?[...source,8]:this.policy==="geometry"?[dest[0]+5,dest[1]+5,dest[2]-10,dest[3]-10,14]:[...dest,16];
    if(opening&&this.main.sample(t).x===0)this.geo.to(t,rest,36,true);
    const g=opening?[...dest,16]:rest;
    this.goal=g.slice(0,4);this.omega=strongFrequency(associated?distance(source,dest):96,this.plan.parameters);
    this.geo.to(t,g,this.omega);aim(this.main,t,+opening,this.omega);
    this.open=opening;this.selected=+opening;
    this.flags=associated?1:0;
    if(opening){
      this.dialog.inert=false;this.dialog.removeAttribute("aria-hidden");
      this.task.inert=false;this.task.style.visibility="visible";
      if(this.dialog.open)this.dialog.removeAttribute("open");
      this.dialog.showModal();this.cancel.focus({preventScroll:true});
      this.event("anchor",{mode:associated?"trigger":"independent",source:associated?source:null,target:dest});
    }else{
      if(op==="confirm"){this.business++;this.result.textContent=String(this.business);}
      this.dialog.close();this.dialog.inert=true;this.dialog.setAttribute("aria-hidden","true");
      this.dialog.setAttribute("open","");this.trigger.focus({preventScroll:true});
    }
    this.owner=opening?2:0;this.event("ownership",{to:opening?"modal":"page",focus:this.frame.contentDocument.activeElement?.className??"",business:this.business});
    return true;
  }
  paint(g,alpha,opening,review=false){
    const dest=this.destination(),bounded=legal(g,this.world.clientWidth,320);
    if(!review)this.constrained(g.some((v,j)=>Math.abs(v-bounded[j])>.01));
    place(this.shell,bounded,bounded[4]);place(this.task,dest,16);
    this.shell.style.opacity=alpha;this.scrim.style.opacity=.50*alpha;
    this.task.style.visibility=opening?"visible":"hidden";this.task.inert=!opening;
    if(!opening&&alpha<.001&&!this.dialog.matches(":modal"))this.dialog.removeAttribute("open");
  }
  render(t){
    const s=tick(this.main,t),g=this.geo.values(t);this.paint(g,s.x,this.open);
    const alpha=Number(getComputedStyle(this.shell).opacity);
    return this.row(s,this.shell,rect(this.shell,this.world)[2],Number(this.dialog.matches(":modal")),alpha,this.task.offsetWidth,Number(this.open));
  }
  restore(r){
    this.restoreState(r);
    if(this.dialog.matches(":modal"))this.dialog.close();
    this.dialog.toggleAttribute("open",this.open||r[6]>.001);this.dialog.inert=true;
    this.result.textContent=String(this.business);this.paint([...r.slice(11,15),r[15]],r[6],this.open,true);
  }
}

export class Morph extends Scene{
  mount(){
    this.command(this.controls,"morph-toggle","打开 / 返回","toggle");
    this.command(this.controls,"relocate","移动原位","relocate");this.command(this.controls,"remove-anchor","移除 / 恢复原位","remove");
    this.origin=el(this.world,"div","card-anchor");this.origin.dataset.object=this.spec.object;
    this.dest=el(this.world,"div","detail-anchor");this.empty=el(this.world,"div","missing-note","商品原位已移除");
    this.face=el(this.world,"article","product-surface");this.face.dataset.object=this.spec.object;
    const image=el(this.face,"img","product-image");image.src="./spatial-product.png";image.alt="";
    const lines=(this.spec.material.text||this.spec.material.name).split("\n");
    this.name=el(this.face,"strong","product-name",lines[0]);
    if(lines.length>1)el(this.face,"span","product-price",lines.slice(1).join(" "));
    this.description=el(this.face,"div","product-description");
    for(const text of this.spec.additional??this.spec.details.slice(0,2))el(this.description,"p","",text);
    this.hit=this.command(this.face,"product-hit","查看商品详情","toggle");
    this.goal=rect(this.origin,this.world);this.geo=new Geometry([...this.goal,10]);
    this.main=channel(0,[0,1]);this.opacity=channel(1,[0,1]);this.flags=0;
    this.setAnchors();
  }
  setAnchors(){
    this.origin.hidden=!!(this.flags&2);this.origin.classList.toggle("moved",!!(this.flags&1));this.empty.hidden=!this.origin.hidden;
  }
  redirect(t,opening){
    const hasSource=this.origin.isConnected&&!this.origin.hidden&&this.origin.dataset.object===this.face.dataset.object;
    const targetNode=opening?this.dest:this.origin;
    const current=this.geo.values(t);
    const target=hasSource?rect(targetNode,this.world):opening?rect(this.dest,this.world):current.slice(0,4);
    this.goal=target;
    const w=strongFrequency(distance(current,target),this.plan.parameters);this.omega=w;
    const discrete=this.policy==="independent";
    if(discrete&&hasSource){stationary(this.opacity,t,.80);aim(this.opacity,t,1,w);}
    else aim(this.opacity,t,!opening&&!hasSource?0:1,w);
    this.geo.to(t,[...target,opening?20:hasSource?10:current[4]],w,discrete);
    aim(this.main,t,+opening,w);
    this.event("anchor",{mode:!hasSource&&!opening?"missing-fade":discrete?"independent":"same-object",id:this.spec.object,target,source:hasSource?rect(this.origin,this.world):null});
  }
  input(op,i,t){
    if(op==="relocate"||op==="remove"){
      this.flags^=op==="relocate"?1:2;this.setAnchors();if(!this.open)this.redirect(t,false);
      this.event("layout",{flags:this.flags});return true;
    }
    if(!["toggle","open","close"].includes(op))return false;
    const open=op==="toggle"?!this.open:op==="open";
    if(open===this.open||open&&this.origin.hidden)return false;
    this.open=open;this.selected=+open;
    this.redirect(t,open);
    if(open&&this.plan.layout!=="stable"){
      this.flags|=this.plan.layout==="missing"?2:1;this.setAnchors();
      this.event("layout",{flags:this.flags,reason:"detail-layout"});
    }
    return true;
  }
  active(){return super.active()||this.opacity.segment.kind!=="hold";}
  paint(g,alpha,layer){
    place(this.face,g,g[4]);this.face.style.opacity=alpha;this.face.inert=!this.open&&this.origin.hidden;
    this.hit.setAttribute("aria-label",this.open?"返回商品列表":"查看"+this.name.textContent);
    this.description.style.opacity=layer;this.description.setAttribute("aria-hidden",String(!this.open||layer<=.01));
  }
  additionalAlpha(box,progress){
    return this.policy==="layers"?clamp((box[2]-130)/110,0,1):Number(this.open);
  }
  render(t){
    const s=tick(this.main,t),g=this.geo.values(t),a=tick(this.opacity,t);
    const box=legal(g,this.world.clientWidth,this.world.clientHeight);
    this.constrained(g.some((v,j)=>Math.abs(v-box[j])>.01));
    const layer=this.additionalAlpha(box,s.x);
    this.paint(box,a.x,layer);
    return this.row(this.geo.channels[2].sample(t),this.face,rect(this.face,this.world)[2],rect(this.face,this.world)[0],a.x,box[3],layer);
  }
  restore(r){this.restoreState(r);this.setAnchors();this.paint([...r.slice(11,15),r[15]],r[6],r[24]);}
}
