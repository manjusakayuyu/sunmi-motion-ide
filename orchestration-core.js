import {Controller} from "./core/controller.js";
import {coefficients} from "./core/physics.js";
import {LinearReorder} from "./reorder.js";

function channel(id,physics,x,limits,emit){
  return new Controller({x,limits,physics:coefficients(1,physics.omega,physics.zeta),onEvent:e=>{
    const info={id,type:e.type,t:e.wall};
    if(e.before)Object.assign(info,{from:e.before.x,inV:e.before.v});
    if(e.after)Object.assign(info,{value:e.after.x,v:e.after.v,target:e.after.target});
    for(const key of ["x","v","target","rawX","rawV"])if(Number.isFinite(e[key]))info[key]=e[key];
    if(e.id!=null)info.pointer=e.id;
    emit(info);
  }});
}
export class GroupMotion {
  constructor(spec,objects,policy,emit){
    this.spec=spec;this.objects=objects;this.policy=policy;this.emit=emit;
    this.channels=new Map(spec.members.map(id=>[id,channel(id,objects[id].physics,objects[id].x,[-8000,8000],emit)]));
    this.pending=new Map();this.forward=false;
  }
  request(t,task){
    for(const id of this.pending.keys())this.emit({t,id,type:"pending-interrupted",task:this.task,by:task});
    this.pending.clear();this.forward=!this.forward;this.task=task;
    const direction=this.forward?1:-1;
    const ids=[...this.channels.keys()].sort((a,b)=>direction*(this.objects[b].x-this.objects[a].x));
    for(const [index,id] of ids.entries()){
      const a=this.objects[id],target=a.x+(this.forward?this.spec.travel:0), c=this.channels.get(id);
      if(c.segment.kind==="hold" && c.segment.x===target)continue;
      const blockers=ids.filter(other=>{
        const b=this.objects[other];
        return direction*(b.x-a.x)>0 && a.y<b.y+b.height && b.y<a.y+a.height;
      });
      this.pending.set(id,{target,blockers:this.policy==="causal"?blockers:[],due:t+(this.policy==="stagger"?index*this.spec.intervalMs/1000:0),waited:new Set()});
    }
    this.pump(t);
    for(const id of this.pending.keys()){
      const c=this.channels.get(id);
      if(c.segment.kind!=="hold")c.interrupt(t);
    }
  }
  pump(t){
    for(const [id,p] of this.pending){
      if(t<p.due)continue;
      const blocked=p.blockers.filter(b=>{
        const bx=this.channels.get(b).sample(t).x;
        return this.forward ? bx < p.target+this.objects[id].width+this.spec.clearance-1e-8 :
          bx+this.objects[b].width+this.spec.clearance > p.target+1e-8;
      });
      for(const other of blocked)if(!p.waited.has(other)){
        p.waited.add(other);this.emit({t,id,type:"wait-clearance",other,task:this.task,target:p.target});
      }
      if(blocked.length)continue;
      this.pending.delete(id);
      this.emit({t,id,type:"dispatch",task:this.task,policy:this.policy,target:p.target,
        cause:p.waited.size?"space-cleared":this.policy==="stagger"?"interval-due":"intent",
        dependencies:[...p.waited].map(other=>({id:other,x:this.channels.get(other).sample(t).x})),due:p.due});
      this.channels.get(id).retarget(t,p.target);
    }
  }
  tick(t){this.pump(t);for(const c of this.channels.values())c.settle(t);}
}

export class CoordinatedReorder extends LinearReorder {
  constructor(id,g,objects,policy,emit){
    const size=g.axis==="x"?"width":"height";
    super(id,g,objects[g.order[0]][size]);this.policy=policy;this.emit=emit;this.length=objects[g.order[0]][size];
    this.claims=[...g.order];
    for(const [i,key] of g.order.entries())this.controllers.set(key,channel(key,g,i*this.pitch,[0,this.limit],emit));
  }
  redirect(t,order,held){
    const chain=new Set();
    let slot=order.indexOf(held);
    while(slot>=0){
      const peer=this.claims[slot];
      if(!peer||peer===held||chain.has(peer))break;
      chain.add(peer);slot=order.indexOf(peer);
    }
    const direct=this.controllers.get(held).sample(t).x;
    const touching=order.filter(id=>id!==held && Math.abs(this.controllers.get(id).sample(t).x-direct)<this.length);
    const batch=this.policy==="full"?order.filter(id=>id!==held):[...new Set([...chain,...touching])];
    const changed=[];
    for(const id of batch){
      const c=this.controllers.get(id),target=this.target(id,order);
      if(c.segment.target===target)continue;
      changed.push(id);c.retarget(t,target);
    }
    this.emit({t,id:held,type:"reconcile",policy:this.policy,considered:batch,conflicts:[...chain],touching,changed,
      prior:this.claims,preview:[...order]});
    this.claims=[...order];
  }
  tick(t){for(const c of this.controllers.values())c.settle(t);}
}

export class OrderLedger {
  constructor(catalog){this.prices=new Map(catalog.map(i=>[i.object,i.priceCents]));this.qty=new Map(catalog.map(i=>[i.object,0]));this.sequence=0;this.total=0;this.applied=new Map();}
  apply(task,id,delta){
    if(!this.prices.has(id)||![1,-1].includes(delta))throw Error("Invalid order operation");
    const previous=this.applied.get(task);
    if(previous){
      if(previous.id!==id||previous.delta!==delta)throw Error("Conflicting task identity");
      return {receipt:previous,fresh:false};
    }
    const before=this.qty.get(id),after=before+delta;
    if(after<0)return {receipt:null,fresh:false};
    this.qty.set(id,after);this.total+=this.prices.get(id)*delta;
    const receipt={task,id,delta,before,after,seq:++this.sequence,totalCents:this.total};
    this.applied.set(task,receipt);return {receipt,fresh:true};
  }
}
export class CommercialRhythm {
  constructor(spec,objects,policy,emit){
    this.spec=spec;this.emit=emit;this.policy=policy;this.focus=null;
    this.ledger=new OrderLedger(spec.catalog);this.channels=new Map();
    this.hintVisible=false;this.hintDue=null;
    for(const {object:id} of spec.catalog)this.channels.set(id,channel(id,objects[id].physics,0,[0,1],emit));
    const phys=objects[spec.catalog[0].object].physics;
    for(const id of ["@order","@hint"])this.channels.set(id,channel(id,phys,0,[0,1],emit));
  }
  apply(t,task,id,delta){
    const {fresh,receipt}=this.ledger.apply(task,id,delta);
    if(!fresh)return receipt;
    this.emit({t,type:"order-commit",...receipt});this.focus=id;
    const hint=this.channels.get("@hint");
    if(this.hintVisible || this.hintDue!==null){
      this.emit({t,id:"@hint",type:this.hintVisible?"hint-yield":"hint-rescheduled",by:task});
      if(this.hintVisible)hint.retarget(t,0);
    }
    this.hintVisible=false;
    this.hintDue=[...this.ledger.qty.values()].reduce((s,n)=>s+n,0)>=this.spec.hintQuantity ? t+this.spec.quietMs/1000 : null;
    for(const key of [id,"@order"]){
      const c=this.channels.get(key);
      if(this.policy==="merge" && c.segment.kind!=="hold" && c.segment.target===1)
        this.emit({t,id:key,type:"feedback-merged",task,seq:receipt.seq});
      else {
        this.emit({t,id:key,type:c.segment.kind==="hold"?"feedback-start":"feedback-retarget",task,seq:receipt.seq});
        c.retarget(t,1);
      }
    }
    return receipt;
  }
  tick(t){
    if(this.hintDue!==null && t>=this.hintDue){
      this.hintDue=null;this.hintVisible=true;this.channels.get("@hint").retarget(t,1);
      this.emit({t,id:"@hint",type:"quiet-and-quantity",seq:this.ledger.sequence});
    }
    for(const [id,c] of this.channels){
      if(id!=="@hint" && c.segment.target===1 && c.sample(t).x>=.93)c.retarget(t,0);
      c.settle(t);
    }
  }
}
