import {finite,evaluate,direct,coefficients} from './physics.js';
import {clamp} from './spatial.js';

export class Controller {
  constructor({physics=coefficients(1,24,1),x=0,limits=[-4096,4096],onEvent=()=>{}}={}){
    finite(x,...limits);
    if(limits.length!==2||limits[0]>x||x>limits[1])throw new RangeError('Invalid initial bounds');
    this.physics=physics;this.limits=limits;this.emit=onEvent;
    this.segment={kind:'hold',x,v:0,target:x,at:0};
    this.owner=null;this.pausedAt=null;this.delay=0;this.lastEvent=0;this.wasClipped=false;this.quietSince=null;
  }
  time(wall){
    finite(wall);
    if(wall<this.lastEvent)throw new RangeError('Time moved backwards');
    return (this.pausedAt??wall)-this.delay;
  }
  constrain(s,wall){
    const x=clamp(s.x,...this.limits);
    const clipped=s.clipped===true || x!==s.x || (x===this.limits[0] && s.v<0) || (x===this.limits[1] && s.v>0);
    if(clipped&&!this.wasClipped)this.emit({type:'constraint',wall,rawX:s.x,rawV:s.v,x,v:0});
    this.wasClipped=clipped;
    return clipped?{...s,x,v:0,a:0,clipped:true}:{...s,clipped:false};
  }
  sample(wall){
    const t=this.time(wall);
    const s=this.owner===null?evaluate(this.segment,t-this.segment.at):this.input;
    return this.constrain(s,wall);
  }
  start(wall,kind,target,options={}){
    if(this.owner!==null||this.pausedAt!==null)return false;
    const before=this.sample(wall);
    const v=options.v??before.v;finite(target,v);
    const s={kind,x:before.x,v,target:clamp(target,...this.limits),physics:this.physics,
      rate:options.rate??5,duration:options.duration??.55,at:this.time(wall)};
    const first=evaluate(s,0);
    if(first.target<this.limits[0]||first.target>this.limits[1]){
      if(kind!=='decay')throw new RangeError('Invalid target');
    }
    this.quietSince=null;this.segment=s;this.lastEvent=wall;
    this.emit({type:'start',kind,wall,before,after:this.sample(wall)});
    return true;
  }
  retarget(wall,target){return this.start(wall,'spring',target)}
  pause(wall){
    this.time(wall);
    if(this.owner!==null||this.pausedAt!==null)return false;
    this.pausedAt=wall;this.lastEvent=wall;return true;
  }
  resume(wall){
    this.time(wall);
    if(this.pausedAt===null)return false;
    this.delay+=wall-this.pausedAt;this.pausedAt=null;this.lastEvent=wall;return true;
  }
  interrupt(wall){
    if(this.owner!==null)return false;
    const s=this.sample(wall);
    this.segment={kind:'hold',x:s.x,v:0,target:s.x,at:this.time(wall)};
    this.lastEvent=wall;this.emit({type:'interrupt',wall,before:s,after:this.sample(wall)});return true;
  }
  capture(wall,id,pointer,presented=null){
    finite(pointer);
    if(id==null||this.owner!==null||this.pausedAt!==null)return false;
    const current=this.sample(wall);
    if(presented!==null){
      finite(presented.x,presented.v);
      if(presented.x<this.limits[0]||presented.x>this.limits[1])throw new RangeError('Invalid presented position');
    }
    this.input=presented?{...current,x:presented.x,v:presented.v}:current;
    this.offset=this.input.x-pointer;
    this.points=[{wall,x:this.input.x}];
    this.quietSince=null;this.owner=id;this.lastEvent=wall;this.emit({type:'capture',wall,id,x:this.input.x,offset:this.offset,before:presented??current,after:{...this.input}});
    return true;
  }
  follow(wall,id,pointer,map=x=>x){
    if(id==null||this.owner!==id)return false;
    this.time(wall);
    this.input=this.constrain(direct(pointer,this.offset,this.input.x,wall-this.lastEvent,map),wall);
    this.points.push({wall,x:this.input.x});
    this.points=this.points.filter(p=>wall-p.wall<=.10).slice(-16);
    this.lastEvent=wall;return true;
  }
  release(wall,id,target,cancel=false){
    if(id==null||id!==this.owner)return false;
    this.time(wall);finite(target);
    const s=this.sample(wall),first=this.points[0],last=this.points.at(-1);
    const dt=last.wall-first.wall;
    const v=cancel||wall-last.wall>.08||s.clipped||dt<=0?0:(last.x-first.x)/dt;
    this.segment={kind:'spring',x:s.x,v,target:clamp(target,...this.limits),physics:this.physics,at:this.time(wall)};
    this.owner=null;this.lastEvent=wall;
    this.emit({type:cancel?'cancel':'release',wall,id,x:s.x,v,target:this.segment.target,before:s,after:this.sample(wall)});
    return true;
  }
  cancel(wall,id,target){return this.release(wall,id,target,true)}
  settle(wall,{position=.05,velocity=.5,window=.08}={}){
    if(this.owner!==null||this.pausedAt!==null||this.segment.kind==='hold')return false;
    const s=this.sample(wall);
    finite(position,velocity,window);
    if(Math.min(position,velocity,window)<0)throw new RangeError('Invalid settling tolerances');
    if(s.target===null||Math.abs(s.x-s.target)>position||Math.abs(s.v)>velocity){this.quietSince=null;return false}
    this.quietSince??=this.time(wall);
    if(this.time(wall)-this.quietSince<window)return false;
    this.segment={kind:'hold',x:s.target,v:0,target:s.target,at:this.time(wall)};
    this.lastEvent=wall;this.emit({type:'settled',wall,x:s.target});return true;
  }
}
