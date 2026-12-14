import {resolve} from "./motion.js";
import {theory98} from "./analytics.js";
export function studyProject(state,plan) {
  const p=structuredClone(state.project), spec=p.distanceStudies.trial;
  const seed=p.objects[spec.object], source=resolve(p,spec.object), parent=p.objects[seed.parent];
  const d=plan.distance;
  p.objects={};
  p.spatialGroups={};
  delete p.distanceStudies;
  p.behaviors=parent?{passiveGuide:structuredClone(p.behaviors[parent.behaviorRef])}:{};

  for(const [i,lane] of plan.lanes.entries()){
    const id="lane"+i, guide="guide"+i, b="study_behavior_"+i;
    const y=36+i*100;
    const behavior=structuredClone(source.behavior);
    const o=structuredClone(seed);
    Object.assign(o,{parent:null,x:24,y,name:"物质",behaviorRef:b,physics:{...o.physics,omega:lane.omega,zeta:lane.zeta}});
    if(plan.scene==="inertia"){
      p.objects[guide]={...structuredClone(parent),x:24,y:y-seed.y,width:seed.width+d,behaviorRef:"passiveGuide"};
      Object.assign(o,{x:0,y:seed.y,parent:guide,space:{...seed.space,min:0,max:d,anchors:[0,d/2,d]}});
      behavior.targetMotion.speedLimit=lane.cap;
    }else{
      const k=plan.scene==="geometry"?"width":"x";
      behavior.transition.to[k]=behavior.transition.from[k]+d;
    }
    p.behaviors[b]=behavior;
    p.objects[id]=o;
  }
  return {project:p,id:plan.id,revision:state.revision};
}

export function results(plan,trace){
  return plan.lanes.map((lane,index)=>{
    const events=trace.events.filter(e=>e.lane===index);
    const frames=trace.frames.map(f=>({t:f[0],row:f[index+1]}));
    const command=events.filter(e=>["start","release","cancel"].includes(e.type)).at(-1);
    if(!command || !frames.length)return null;
    const {t,x,target}=command, step=target-x;
    const hand=events.find(e=>e.type==="decay_to_spring" && e.t>=t);
    const later=frames.filter(f=>f.t>=t);
    if(!later.length)return null;
    const settled=events.find(e=>e.type==="settled" && e.t>=t);
    const end=settled?.t??later.at(-1).t;
    const rows=later.filter((f,i)=>i===0 || later[i-1].t<end);
    const obs=rows.find(f=>step && Math.abs(f.row[0]-target)<=.02*Math.abs(step));
    const geom=plan.scene==="geometry"?4:3;
    const first=frames[0].row[geom], last=rows.at(-1).row[geom];
    const hits=events.filter(e=>e.t>=t && e.t<=end && (e.type==="constraint" || e.reason==="hard-edge"));
    const boundaries=events.filter(e=>e.t>=t && e.t<=end && e.outV!=null);
    const speeds=rows.map(f=>Math.abs(f.row[1])), accels=rows.filter(f=>f.row[2]!=null).map(f=>Math.abs(f.row[2]));
    const pathLength=frames.slice(1).reduce((sum,f,i)=>sum+Math.abs(f.row[geom]-frames[i].row[geom]),0);
    const movingFrames=rows.filter(f=>Math.abs(f.row[1])>1e-7).length;
    return {strategy:lane.strategy,omega:lane.omega,zeta:lane.zeta,commandX:x,target,
      releaseV:command.rawV??null,effectiveV:command.effectiveV??null,cap:lane.cap,
      distance:Math.abs(last-first),renderedPathLength:pathLength,releaseTravel:Math.abs(rows.at(-1).row[0]-x),
      movingFrames,framePeakVelocity:Math.max(...speeds),framePeakAcceleration:accels.length?Math.max(...accels):null,
      peakVelocity:Math.max(...speeds,...boundaries.map(e=>Math.abs(e.outV))),
      peakAcceleration:Math.max(0,...accels,...boundaries.filter(e=>Number.isFinite(e.outA)).map(e=>Math.abs(e.outA))),
      t98:obs?obs.t-t:null,theoryT98:command.kind==="decay"?null:theory98(x,command.v??0,target,lane.omega,lane.zeta),
      settling:settled?settled.t-t:null,overshoot:Math.max(0,...rows.map(f=>(f.row[0]-target)*Math.sign(step))),
      inertia:plan.scene!=="inertia"?null:command.kind!=="decay"?0:hand?Math.abs(hand.x-x):null,
      constraints:new Set(hits.map(e=>e.t)).size,phase:command.kind??"spring",frames:rows.length};
  });
}
