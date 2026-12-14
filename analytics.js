import { spring } from "./core/analytic.js";
export function zeroVelocityOvershoot(zeta) {
  return zeta >= 1 ? 0 : 100 * Math.exp(-Math.PI * zeta / Math.sqrt(1 - zeta*zeta));
}
export function theory98(x,v,target,omega,zeta) {
  if (x===target || target===null) return null;
  const tolerance=Math.abs(target-x)*.02;
  const side=Math.sign(x-target);
  const inside=t=>side*(spring(x,v,target,t,{mass:1,naturalFrequency:omega,dampingRatio:zeta}).x-target)<=tolerance;
  const step=.04/omega;
  for(let end=step;end<=1000/omega;end+=step) {
    if (!inside(end)) continue;
    let a=end-step,b=end;
    for(let i=0;i<20;i++){const mid=(a+b)/2;if(inside(mid)) b=mid;else a=mid;}
    return b;
  }
  return null;
}

export class MotionAnalytics {
  constructor(){this.runs=new Map();}
  start(id,property,t,x,v,target,omega,zeta,reason,owner,revision,gesture=null) {
    const key=id+"/"+property, history=this.runs.get(key) ?? [];
    const previous=history.at(-1);
    if(previous?.status==="running") previous.status="interrupted";
    const run={id,property,start:t,initial:x,initialVelocity:v,target,omega,zeta,reason,owner,gesture,
      revision,theoreticalT98:theory98(x,v,target,omega,zeta),observedT98:null,settlingTime:null,
      zeroVelocityOvershootPct:target===null || target===x ? null : zeroVelocityOvershoot(zeta),
      observedOvershootPx:null,observedOvershootPct:null,peakAt:null,
      status:"running",droppedFrames:0,samples:[]};
    history.push(run);
    this.runs.set(key,history.slice(-2));
  }
  frame(id,k,t,s,held,owner) {
    const run=this.runs.get(id+"/"+k)?.at(-1);
    if(!run || run.status!=="running") return;
    const dt=t-run.start;
    const row={t,dt,x:s.x,v:s.v,a:s.a,target:run.target,owner:owner??"spring"};
    if (run.target !== null) {
      const step = run.target-run.initial;
      const excess = step===0 ? Math.abs(s.x-run.target) : Math.max(0,(s.x-run.target)*Math.sign(step));
      if (run.observedOvershootPx===null || excess>run.observedOvershootPx) {
        run.observedOvershootPx=excess;
        run.observedOvershootPct=step===0 ? null : 100*excess/Math.abs(step);
        run.peakAt=excess>0 ? dt : null;
      }
    }
    run.samples.push(row);
    if(run.samples.length>600) { run.samples.shift(); run.droppedFrames++; }
    if(run.target!==null && run.initial!==run.target && run.observedT98===null &&
       Math.abs(s.x-run.target)<=.02*Math.abs(run.initial-run.target)) run.observedT98=dt;
    if(held && run.target!==null) {
      run.status="settled";
      run.settlingTime=dt;
    }
  }
  interrupt(){for(const pair of this.runs.values()) if(pair.at(-1).status==="running") pair.at(-1).status="interrupted";}
  forObject(id){return [...this.runs.values()].filter(pair=>pair.at(-1).id===id).flat();}
}
