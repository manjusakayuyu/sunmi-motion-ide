import {Controller} from "./core/controller.js";
import {coefficients} from "./core/physics.js";

export const policies={
  segmented:{fixed:"A · 固定 36 rad/s",strong:"B · 强化距离适应"},
  tabs:{direct:"A · 内容直接切换",fade:"B · 内容轻量淡入",directional:"C · 内容方向转场"},
  accordion:{fixed:"A · 固定 36 rad/s",strong:"B · 强化距离适应",shared:"C · 共同布局进度"},
  select:{fade:"A · 透明度",size:"B · 锚点尺寸展开",combined:"C · 尺寸与透明度"}
};
export const layouts={
  segmented:{equal:"等宽选项",unequal:"不等宽选项"},tabs:{horizontal:"横向 Tabs",side:"侧边 Tabs"},
  accordion:{short:"精简内容",long:"详细内容"},select:{down:"向下展开",up:"向上展开",auto:"按可用空间选择"}
};
const priorParameters={referenceOmega:36,zeta:.85,referenceDistance:96,exponent:.5,minOmega:24,maxOmega:65,lightOpacity:.8};
export function strongFrequency(d,p=priorParameters){
  return Math.min(p.maxOmega,Math.max(p.minOmega,p.referenceOmega*(p.referenceDistance/Math.max(.001,Math.abs(d)))**p.exponent));
}
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const sec=()=>performance.now()/1000;
function el(tag,cls,text){const n=document.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function icon(name){const n=el("img","sunui-icon");n.src="./sunui-"+name+".png";n.alt="";n.draggable=false;return n;}
function labelButton(text,cls){const b=el("button",cls,text);b.type="button";return b;}
function channel(x=0,min=-8192,max=8192){return new Controller({x,limits:[min,max],physics:coefficients(1,36,.85)});}
function target(c,t,x,w){c.physics=coefficients(1,w,.85);c.retarget(t,x);}
function sample(c,t){c.settle(t);return c.sample(t);}
const box=n=>n.getBoundingClientRect();
const px=n=>n+"px";

class Lane{
  constructor(stage,spec,plan,policy,action,load){
    Object.assign(this,{stage,spec,plan,policy,action,load,selected:0,open:false,omega:36,generation:0});
    this.parameters=plan.parameters??priorParameters;
    this.primary=channel();this.secondary=channel();
  }
  bind(b,action,index){b.addEventListener("click",e=>this.action(action,index,e.detail?"pointer":"keyboard"));}
  metrics(s,actual,aux=0,opacity=1,offset=0){
    return [s.x,s.v,s.a,s.target,actual,aux,opacity,this.omega,this.selected,Number(this.open),offset].map(x=>+x.toFixed(4));
  }
  active(){return [this.primary,this.secondary].some(c=>c.segment.kind!=="hold");}
}

class Navigation extends Lane{
  mount(){
    this.tabs=this.plan.kind==="tabs";
    this.vertical=this.plan.layout==="side";
    this.nav=el("div","navstrip "+(this.tabs?"tabs":"segmented")+" "+this.plan.layout);
    this.nav.setAttribute("role","tablist");this.nav.setAttribute("aria-orientation",this.vertical?"vertical":"horizontal");
    this.ind=el("i","indicator");this.nav.append(this.ind);
    this.buttons=this.spec.items.map((name,j)=>{
      const b=labelButton("","nav-item");b.setAttribute("role","tab");
      if(this.tabs)b.append(icon("prefix"));
      b.append(el("span","",name));this.nav.append(b);this.bind(b,"select",j);
      b.onkeydown=e=>{
        const delta=["ArrowRight","ArrowDown"].includes(e.key)?1:["ArrowLeft","ArrowUp"].includes(e.key)?-1:0;
        if(!delta)return;e.preventDefault();const k=(j+delta+this.buttons.length)%this.buttons.length;
        this.buttons[k].focus();this.action("select",k,"keyboard");
      };return b;
    });
    this.stage.classList.toggle("side-stage",this.vertical);this.stage.append(this.nav);
    this.pages=el("div","page-window");this.track=el("div","page-track");
    this.panes=this.spec.items.map((name,j)=>{
      const pane=el("div","pane");pane.setAttribute("role","tabpanel");pane.append(el("strong","",name),el("p","",this.spec.details[j]));this.track.append(pane);return pane;
    });
    this.pages.append(this.track);this.stage.append(this.pages);
    const g=this.geometry(0);this.primary=channel(g.start);this.secondary=channel(g.width,0,2000);
    this.content=channel(this.policy==="fade"?1:0);
    this.status=this.spec.items.map(()=>"ready");
    if(this.plan.remote)for(let i=1;i<this.panes.length;i++)this.pageStatus(i,"unloaded");
    if(this.policy==="directional")this.content.limits=[0,(this.panes.length-1)*this.pageSpan()];
    this.updateSemantics();
  }
  active(){return super.active()||this.content.segment.kind!=="hold";}
  geometry(i){
    const r=box(this.buttons[i]),base=box(this.nav);
    const center=this.vertical?r.top-base.top+r.height/2:r.left-base.left+r.width/2;
    const width=this.vertical?22:r.width;
    return {start:center-width/2,width,center};
  }
  pageSpan(){return this.vertical?this.pages.clientHeight:this.pages.clientWidth;}
  updateSemantics(){
    this.buttons.forEach((b,j)=>{b.setAttribute("aria-selected",String(j===this.selected));b.tabIndex=j===this.selected?0:-1;});
    this.panes.forEach((pane,j)=>{pane.inert=j!==this.selected;pane.setAttribute("aria-hidden",String(j!==this.selected));});
  }
  pageStatus(index,status,body){
    this.status[index]=status;const pane=this.panes[index];
    pane.setAttribute("aria-busy",String(status==="loading"));
    pane.lastChild.textContent=status==="unloaded"?"尚未读取":status==="loading"?"正在读取内容…":status==="error"?"读取失败，再次选择可重试。":body??this.spec.details[index];
  }
  input(action,j,t){
    if(j===this.selected&&this.status[j]!=="error")return false;
    if(this.status[this.selected]==="loading")this.pageStatus(this.selected,"unloaded");
    this.selected=j;this.updateSemantics();
    const g=this.geometry(j),currentWidth=this.secondary.sample(t).x;
    const from=this.legalStart(this.primary.sample(t).x,currentWidth)+currentWidth/2;
    this.omega=this.policy==="fixed"?this.parameters.referenceOmega:strongFrequency(g.center-from,this.parameters);
    target(this.primary,t,g.start,this.omega);target(this.secondary,t,g.width,this.omega);
    if(this.policy==="fade"){this.content=channel(this.parameters.lightOpacity,0,1);target(this.content,t,1,this.omega);}
    if(this.policy==="directional")target(this.content,t,j*this.pageSpan(),this.omega);
    if(this.plan.remote){this.pageStatus(j,"loading");this.load(this,j,++this.generation);}
    return true;
  }
  legalStart(x,w){
    const pad=this.tabs?0:3;
    const extent=this.vertical?this.nav.clientHeight:this.nav.clientWidth;
    return clamp(x,pad,extent-w-pad);
  }
  paint(x,w,alpha,offset){
    x=this.legalStart(x,w);
    if(this.vertical){this.ind.style.top=px(x);this.ind.style.height=px(w);}
    else{this.ind.style.left=px(x);this.ind.style.width=px(w);}
    this.panes.forEach((p,j)=>{
      const sliding=this.policy==="directional";
      p.style.visibility=sliding||j===this.selected?"visible":"hidden";
      const travel=sliding?j*this.pageSpan()-offset:0;
      p.style.transform=this.vertical?"translateY("+px(travel)+")":"translateX("+px(travel)+")";
      p.style.opacity=j===this.selected?alpha:1;
    });
  }
  render(t){
    const s=sample(this.primary,t),w=sample(this.secondary,t).x,content=sample(this.content,t);
    this.paint(s.x,w,this.policy==="fade"?content.x:1,this.policy==="directional"?content.x:0);
    const r=box(this.ind),base=box(this.nav),p=box(this.panes[this.selected]),viewport=box(this.pages);
    return this.metrics(s,this.vertical?r.top-base.top:r.left-base.left,this.vertical?r.height:r.width,
      Number(getComputedStyle(this.panes[this.selected]).opacity),this.vertical?p.top-viewport.top:p.left-viewport.left);
  }
  restore(row){this.selected=row[8];this.updateSemantics();this.paint(row[4],row[5],row[6],this.selected*this.pageSpan()-row[10]);}
}

class Accordion extends Lane{
  mount(){
    this.list=el("div","fold-list");this.header=labelButton("","fold-header");this.header.append(icon("prefix"),el("span","",this.spec.items[0]),icon("arrow"));
    this.bind(this.header,"toggle",0);
    this.space=el("div","layout-space");this.clip=el("div","fold-clip");this.body=el("div","fold-body "+this.plan.layout);
    for(const detail of this.spec.details.slice(0,this.plan.layout==="short"?1:3))this.body.append(el("p","",detail));
    this.clip.append(this.body);this.space.append(this.clip);this.list.append(this.header,this.space);
    this.neighbors=this.spec.items.slice(1).map((v,i)=>{const row=el("div","neighbor");row.append(icon("prefix"),el("span","",v));row.title=this.spec.details[i+1];this.list.append(row);return row;});
    this.stage.append(this.list);this.primary=channel(0,0,4096);this.reserve=0;
  }
  input(action,j,t){
    this.open=!this.open;const h=this.body.offsetHeight;
    const goal=this.open?h:0;this.omega=this.policy==="fixed"?this.parameters.referenceOmega:strongFrequency(goal-this.primary.sample(t).x,this.parameters);
    target(this.primary,t,goal,this.omega);
    if(this.open)this.reserve=h;
    return true;
  }
  paint(height,space){
    this.clip.style.height=px(height);this.space.style.height=px(space);
    this.header.setAttribute("aria-expanded",String(this.open));this.clip.inert=!this.open;
  }
  render(t){
    const s=sample(this.primary,t),h=clamp(s.x,0,this.body.offsetHeight);
    if(!this.open&&this.primary.segment.kind==="hold")this.reserve=0;
    this.paint(h,this.policy==="shared"?h:this.reserve);
    const neighbor=box(this.neighbors[0]).top-box(this.header).bottom;
    return this.metrics(s,box(this.clip).height,neighbor,1,box(this.body).height);
  }
  restore(row){this.open=!!row[9];this.paint(row[4],row[5]);}
}

class Select extends Lane{
  mount(){
    this.stage.classList.add("choice-stage",this.plan.layout);
    this.trigger=labelButton("","select-trigger");this.trigger.append(icon("prefix"),el("span","",this.spec.items[0]),icon("arrow"));
    this.trigger.setAttribute("aria-haspopup","listbox");this.bind(this.trigger,"toggle",0);
    this.panel=el("div","select-panel");this.panel.setAttribute("role","listbox");this.inner=el("div","option-stack");
    this.options=this.spec.items.map((v,j)=>{const b=labelButton("","select-option");b.setAttribute("role","option");b.append(icon("folder"),el("span","",v));this.bind(b,"select",j);this.inner.append(b);return b;});
    this.panel.append(this.inner);this.stage.append(this.trigger,this.panel);
    this.stage.onkeydown=e=>{if(e.key==="Escape"&&this.open){e.preventDefault();this.action("toggle",0,"keyboard");this.trigger.focus();}};
    this.primary=channel(0,0,4096);this.secondary=channel(0,0,1);this.sign=1;this.height=this.inner.offsetHeight;
  }
  input(action,j,t){
    if(action==="select"&&!this.open)return false;
    if(action==="select"){this.selected=j;this.open=false;this.trigger.focus();}
    else this.open=!this.open;
    const r=box(this.trigger),area=box(this.stage);
    if(this.open){
      const below=area.bottom-r.bottom-5,above=r.top-area.top-5;
      this.sign=this.plan.layout==="up"||this.plan.layout==="auto"&&below<this.inner.offsetHeight&&above>below?-1:1;
      this.height=Math.max(0,Math.min(this.inner.offsetHeight,this.sign>0?below:above));
    }
    const goal=this.open?this.height:0;
    this.omega=strongFrequency(this.height,this.parameters);
    target(this.primary,t,goal,this.omega);target(this.secondary,t,Number(this.open),this.omega);
    this.trigger.children[1].textContent=this.spec.items[this.selected];return true;
  }
  paint(h,opacity){
    const r=box(this.trigger),area=box(this.stage),up=this.sign<0;
    this.trigger.setAttribute("aria-expanded",String(this.open));
    this.panel.style.top=px(up?r.top-area.top-4-h:r.bottom-area.top+4);
    this.panel.style.left=px(r.left-area.left);
    this.panel.style.height=px(h);this.panel.style.opacity=opacity;this.panel.inert=!this.open;
    this.panel.style.visibility=h>.01&&opacity>.001?"visible":"hidden";
    this.inner.style.top=up?"auto":"0";this.inner.style.bottom=up?"0":"auto";
    const clip=box(this.panel);
    this.options.forEach((b,j)=>{
      const z=box(b);b.disabled=!this.open||opacity<.02||z.top<clip.top-.1||z.bottom>clip.bottom+.1;
      b.setAttribute("aria-selected",String(j===this.selected));
    });
  }
  render(t){
    const s=sample(this.primary,t),a=sample(this.secondary,t),fade=this.policy==="fade";
    const h=fade?(this.open||a.x>.001?this.height:0):clamp(s.x,0,this.height);
    let opacity=1;
    if(fade)opacity=a.x;
    if(this.policy==="combined"){
      const floor=this.parameters.lightOpacity;
      opacity=floor+(1-floor)*a.x;
    }
    this.paint(h,opacity);
    const progress=fade?a:Object.fromEntries(["x","v","a","target"].map(k=>[k,s[k]/Math.max(1,this.height)]));
    return this.metrics(progress,box(this.panel).height,this.sign,Number(getComputedStyle(this.panel).opacity),box(this.trigger).top-box(this.stage).top);
  }
  restore(row){this.open=!!row[9];this.selected=row[8];this.sign=row[5];this.trigger.children[1].textContent=this.spec.items[this.selected];this.paint(row[4],row[6]);}
}

export function createLane(stage,spec,plan,policy,action,load){
  const Type={tabs:Navigation,segmented:Navigation,accordion:Accordion,select:Select}[plan.kind];
  const lane=new Type(stage,spec,plan,policy,action,load);lane.mount();lane.render(sec());return lane;
}
