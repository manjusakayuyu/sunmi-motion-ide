import {Controller} from "./core/controller.js";
import {coefficients} from "./core/physics.js";
import {clamp} from "./core/spatial.js";
import {strongFrequency} from "./component-samples.js";

export {clamp,coefficients,strongFrequency};
export const now=()=>performance.now()/1000;
export function el(parent,tag,cls,text){
  const n=parent.ownerDocument.createElement(tag);n.className=cls;
  if(text!==undefined)n.textContent=text;parent.append(n);return n;
}
export function button(parent,cls,text,fn){
  const b=el(parent,"button",cls,text);b.type="button";b.onclick=e=>fn(e.detail?"pointer":"keyboard");return b;
}
export const rect=(n,root)=>{const b=n.getBoundingClientRect(),r=root.getBoundingClientRect();return [b.left-r.left,b.top-r.top,b.width,b.height];};
export function place(n,[x,y,w,h],r){Object.assign(n.style,{left:x+"px",top:y+"px",width:w+"px",height:h+"px",borderRadius:r+"px"});}
export function channel(x=0,limits=[-2000,2000]){return new Controller({x,limits,physics:coefficients(1,36,.85)});}
export function aim(c,t,to,w){c.physics=coefficients(1,w,.85);c.retarget(t,to);}
export function tick(c,t){c.settle(t);return c.sample(t);}
export function stationary(c,t,x){c.interrupt(t);c.segment={kind:"hold",x,v:0,at:c.time(t),target:x};}
export function distance(a,b){return Math.max(Math.hypot(a[0]-b[0],a[1]-b[1]),Math.abs(a[2]-b[2]),Math.abs(a[3]-b[3]));}
export class Geometry{
  constructor(initial){this.channels=initial.map((x,i)=>channel(x,i>=2?[0,2000]:[-2000,2000]));this.goal=[...initial];}
  values(t){return this.channels.map(c=>tick(c,t).x);}
  to(t,goal,w,jump=false){
    this.goal=[...goal];
    this.channels.forEach((c,i)=>{if(jump)stationary(c,t,goal[i]);else aim(c,t,goal[i],w);});
  }
  active(){return this.channels.some(c=>c.segment.kind!=="hold");}
}
export const controls={
  sheet:{name:"Sheet",policies:{fixed:"A · 固定 36",strong:"B · 强化距离适应",coupled:"C · 强化适应与空间协同"},layouts:{middle:"中档 50%",low:"中档 35%"},scope:"点击档位可联动对照。手柄只控制抓取的面板，正文可独立滚动。观察面板接近订单摘要时的让位。"},
  drawer:{name:"Drawer",policies:{overlay:"A · Overlay 覆盖",push:"B · Push 推移",resize:"C · Resize 重排"},layouts:{spec:"360 px 参考档",compact:"紧凑研究档"},scope:"切换抽屉，在正文中操作同一笔订单。比较实际操作坐标、文字换行与可用空间。"},
  dialog:{name:"Dialog",policies:{fade:"A · 透明度",geometry:"B · 轻量几何与透明度",associated:"C · 关联来源"},layouts:{source:"用户发起的任务",system:"系统提示，无共同来源"},scope:"每个样本是独立的模态窗口。核对、取消或确认后，检查焦点、背景权限及业务回执。"},
  morph:{name:"Shared Element Morph",policies:{independent:"A · 独立切换与淡入",geometry:"B · 同源几何转换",layers:"C · 同源几何与分层显现"},layouts:{stable:"返回原位",reflow:"详情中重排原位",missing:"详情中移除原位"},scope:"打开同一商品并在运动中返回。详情中可改动来源位置，观察当前锚点与返回策略。"}
};
export class Scene{
  constructor(stage,spec,plan,policy,act,observe){
    Object.assign(this,{stage,spec,plan,policy,act,observe,open:false,selected:0,business:0,owner:0,omega:36,flags:0,goal:[0,0,0,0],constraints:0});
    this.controls=el(stage,"div","scene-controls");this.world=el(stage,"div","scene-world");
    this.main=channel(0,[0,1]);this.lastClip=false;
  }
  command(parent,cls,label,op,index=0){return button(parent,cls,label,source=>this.act(op,index,source));}
  event(type,info={}){this.observe(type,{object:this.spec.object,...info});}
  active(){return this.main.owner!==null||this.main.segment.kind!=="hold"||this.geo?.active();}
  constrained(yes){if(yes&&!this.lastClip){this.constraints++;this.event("constraint",{reason:"legal geometry"});}this.lastClip=yes;}
  row(s,node,primary,aux,opacity,extra=0,layer=1,scroll=0){
    const box=rect(node,this.world),radius=parseFloat(getComputedStyle(node).borderTopLeftRadius)||0;
    return [s.x,s.v,s.a??0,s.target??s.x,primary,aux,opacity,this.omega,this.selected,+this.open,extra,...box,radius,this.owner,...this.goal,this.business,this.flags,scroll,layer].map(v=>+v.toFixed(4));
  }
  restoreState(r){this.selected=r[8];this.open=!!r[9];this.owner=r[16];this.goal=r.slice(17,21);this.business=r[21];this.flags=r[22];}
}
