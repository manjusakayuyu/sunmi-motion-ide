import {StepperSurface} from "./stepper-press.js";
import {Controller} from "./core/controller.js";
import {coefficients} from "./core/physics.js";

export class MicroLane {
  constructor(spec, plan, sample, emit) {
    this.spec=spec;
    this.kind=spec.component;
    this.distance=plan.distance;
    this.sample=sample;
    this.emit=emit;
    this.seq=0;
    this.pulses=new Set();
    this.pendingTapRelease=new Set();
    this.disabled=false;
    this.held=null;
    this.value=spec.initial ?? (this.kind==="checkbox"?spec.items.map(()=>false):0);
    const count=this.kind==="checkbox"?spec.items.length+1:this.kind==="stepper"?2:1;
    const physics=coefficients(1,sample.omega,plan.zeta);
    this.pressSurface=spec.pressFeedback?new StepperSurface(sample.policy,physics):null;
    this.channels=Array.from({length:count},(_,i)=>new Controller({
      x:this.kind==="switch"&&this.value?this.distance:0,limits:[0,this.distance],physics,
      onEvent:e=>emit(e.wall,e.type,{channel:i,x:e.after?.x??e.x,v:e.after?.v??e.v,target:e.after?.target??e.target})
    }));
  }
  commit(t,value,action){
    if(JSON.stringify(this.value)===JSON.stringify(value))return;
    const before=this.value;
    this.value=value;
    this.emit(t,"commit",{seq:++this.seq,before,after:value,action});
  }
  target(t,i,value){
    if(this.pressSurface && this.distance===0)return;
    const c=this.channels[i];
    if(c.segment.target===value){
      this.emit(t,"feedback-merged",{channel:i,target:value});
    }else c.retarget(t,value);
  }
  allowed(i){
    if(this.disabled)return false;
    if(this.kind!=="stepper")return true;
    return i===0?this.value>this.spec.min:this.value<this.spec.max;
  }
  step(t,i){
    if(!this.allowed(i))return;
    this.commit(t,this.value+(i?1:-1),i?"increment":"decrement");
    if(this.pressSurface && this.distance===0)this.emit(t,"feedback-merged",{channel:i,reason:"surface-held"});
    this.target(t,i,this.distance);
  }
  down(t,i,pointer,x,presented=null,source="pointer"){
    if(this.held||!this.allowed(i))return false;
    this.held={i,pointer,x,dragged:false,repeated:false,next:t+this.spec.repeatDelay/1000};
    this.emit(t,"down",{channel:i,source});
    this.pendingTapRelease.delete(i);
    this.pressSurface?.down(i);
    if(this.kind==="switch")this.channels[0].capture(t,pointer,x,presented);
    if(this.kind==="button"||this.kind==="stepper")this.target(t,i,this.distance);
    return true;
  }
  move(t,pointer,x){
    const h=this.held;
    if(!h||h.pointer!==pointer||this.kind!=="switch")return;
    if(!h.dragged&&Math.abs(x-h.x)<3)return;
    h.dragged=true;
    this.channels[0].follow(t,pointer,x);
    this.emit(t,"drag",{pointerX:x,presented:this.channels[0].sample(t).x});
  }
  end(t,pointer,cancel=false,source="pointer"){
    const h=this.held;
    if(!h||h.pointer!==pointer)return;
    this.held=null;
    const i=h.i;
    this.emit(t,cancel?"cancel-input":"release-input",{channel:i,source});
    if(this.kind==="button"){
      this.target(t,0,0);
      if(!cancel)this.commit(t,this.value+1,"activate");
    }else if(this.kind==="stepper"){
      if(!cancel&&!h.repeated)this.step(t,i);
      if(this.pressSurface){
        this.pressSurface.up(i,t);
        if(!cancel && this.distance>0 && this.channels[i].sample(t).x<this.minimumTapDepth()){
          this.pendingTapRelease.add(i);
          this.emit(t,"subframe-tap",{channel:i});
        }else this.target(t,i,0);
      }else if(cancel)this.target(t,i,0);else this.pulses.add(i);
    }else if(this.kind==="switch"){
      const c=this.channels[0];
      if(!cancel)this.commit(t,h.dragged?c.sample(t).x>=this.distance/2:!this.value,h.dragged?"drag-commit":"toggle");
      c.release(t,pointer,this.value?this.distance:0,cancel);
    }else if(!cancel){
      const next=i===0?this.value.map(()=>!this.value.every(Boolean)):this.value.map((v,k)=>i===k+1?!v:v);
      this.commit(t,next,i===0?"batch":"item");
      const aggregate=next.every(Boolean)?1:next.some(Boolean)?.5:0;
      [aggregate,...next.map(Number)].forEach((v,k)=>{
        if(this.channels[k].segment.target!==v*this.distance)this.target(t,k,v*this.distance);
      });
    }
  }
  minimumTapDepth(){return Math.min(.12,this.distance*.25);}
  tick(t){
    for(const i of this.pendingTapRelease){
      if(this.channels[i].sample(t).x>=this.minimumTapDepth()){
        this.pendingTapRelease.delete(i);
        this.target(t,i,0);
      }
    }
    const h=this.held;
    if(h&&this.kind==="stepper"&&t>=h.next&&this.allowed(h.i)){
      h.repeated=true;h.next=t+this.spec.repeatInterval/1000;
      this.step(t,h.i);
    }
    for(const i of this.pulses){
      if(h?.i===i)continue;
      const c=this.channels[i];
      if(c.segment.target===0||c.sample(t).x>=.93*this.distance){
        this.pulses.delete(i);this.target(t,i,0);
      }
    }
    this.pressSurface?.tick(t);
    for(const c of this.channels)c.settle(t);
  }
}
