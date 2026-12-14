import data from './examples.js';
import {resolve} from './motion.js';
function shuffle(items){
  for(let i=items.length-1;i>0;i--){
    const j=Math.floor(crypto.getRandomValues(new Uint32Array(1))[0]/4294967296*(i+1));
    [items[i],items[j]]=[items[j],items[i]];
  }
}
export function makePlan(type,p,b,id,created){
  const spec=p[type+"Studies"].trial,d=b.distance,component=spec.component;
  const plan={...b,id,created,status:"Proposed",project:b.pid,hardware:"Not Run"};
  const {omega,zeta}=resolve(p,spec.object).physics;
  if(type==="component"){
    const config=data.catalog[spec.kind];
    Object.assign(plan,{kind:component,contract:spec.kind,asset:spec.asset,parameters:config.parameters,lanes:[...config.policies[component]]});
  }else if(type==="micro"){
    const strong=Math.max(24,Math.min(65,omega*Math.sqrt(96/d)));
    const feedback=spec.pressFeedback;
    const lanes=feedback?[{policy:feedback.variant,omega:feedback.omega,material:feedback.variant,depth:d}]:
      b.axis==="material"?["DF-0","DF-1"].map(material=>({policy:material,material,omega:b.reference})):
      ["reference","strong","S1-frequency"].map((policy,i)=>({policy,omega:[b.reference,strong,65][i],material:b.material}));
    Object.assign(plan,{component,zeta,lanes});
  }else{
    const {reference,object,scene,omegaRange:[lo,hi]}=spec;
    const lanes=spec.exponents.map((exponent,i)=>{
      const w=Math.max(lo,Math.min(hi,omega*(reference/d)**exponent));
      return {exponent,strategy:"ABC"[i],omega:w,zeta,cap:b.cap?d/2*w:null};
    });
    Object.assign(plan,{reference,object,scene,lanes});
  }
  if(b.blind||b.mode==="blind")shuffle(plan.lanes);
  return plan;
}
function lanes(p){
  const groups=Object.entries(p.spatialGroups||{}),members=groups.flatMap(([,g])=>g.order);
  const list=groups.map(([id,g])=>({key:"group/"+id,x:g.x,y:g.y,omega:g.omega,zeta:g.zeta}));
  for(const id of Object.keys(p.objects)){
    const m=resolve(p,id),rule=m.behavior.transition;
    if(rule&&!members.includes(id))list.push({key:"object/"+id,x:m.x,y:m.y,omega:m.physics.omega,zeta:rule.zeta??m.physics.zeta});
  }
  list.sort((a,b)=>a.x-b.x||a.y-b.y||a.key.localeCompare(b.key));
  return new Map(list.map(({x,y,...m},canonical)=>[m.key,{...m,canonical}]));
}
function parameters(p,ids){
  return Object.fromEntries(ids.map(id=>{
    const m=resolve(p,id),s=m.behavior.targetMotion;
    const group=Object.values(p.spatialGroups||{}).find(g=>g.order.includes(id)),cfg=group||m.physics;
    return [id,{omega:cfg.omega,zeta:cfg.zeta,axis:group?.axis??m.space.axis,policy:s?.policy??"reflow",grab:s?.grab??true,
      kind:s?.kind,container:m.edgeContainer,decayRate:s?.decayRate,speedLimit:s?.speedLimit,parent:m.parent}];
  }));
}
export function receipt(current,method,b,id,time){
  const p=current.project;
  const meta={id,time,created:time,project:current.id,source:"Browser DOM + Motion Core rAF",hardware:"Not Run"};
  if(b.revision!=null&&current.revision!==b.revision||current.conditions>(b.base??b.trace?.base??current.revision))throw Error("工程条件已改变，请重新开始");
  if(method==="continuity")return {...b.trace,...meta,parameters:parameters(p,b.trace.order)};
  if(method==="reveal"){
    const map=lanes(p);
    if(map.size!==b.order.length||b.order.some(k=>!map.has(k)))throw Error("样本已改变，请重新开始");
    return {...b,...meta,mapping:b.order.map((k,slot)=>({...map.get(k),slot}))};
  }
  if(method==="comparison"){
    const map=lanes(p),runs=b.lanes.map(row=>row.run);
    const sequences=b.lanes.map(row=>{
      const m=map.get(row.key);
      if(!m||m.omega!==row.run.omega||m.zeta!==row.run.zeta)throw Error("请重新测量");
      row.canonical=m.canonical;
      const [,key]=row.key.split("/"),members=p.spatialGroups?.[key]?.order||[key];
      return b.events.filter(e=>members.includes(e.id)&&e.type.startsWith("input_")&&e.gesture===row.run.gesture)
        .map(e=>[e.type,e.wall,e.sampleTime,e.pointerId,e.clientX,e.clientY]);
    });
    const same=values=>new Set(values.map(v=>JSON.stringify(v))).size===1;
    const commonInput=runs.length>1&&runs[0].gesture!=null&&same(runs.map(r=>[r.gesture,r.start]))&&sequences[0][0]?.[0]==="input_down"&&same(sequences);
    return {...b,...meta,commonInput,equalInitialState:same(runs.map(r=>[r.initial,r.initialVelocity,r.target]))};
  }
  if(method.startsWith("orchestration"))return {...meta,...b,scene:p.orchestrationStudies.trial.scene};
  throw Error("当前网页不支持此操作");
}
