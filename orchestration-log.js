export const ms=t=>Math.round(t*1e5)/100;
export const rounded=n=>n==null?null:Math.round(n*1000)/1000;
export class Observations {
  constructor(actors){this.actors=actors;this.origin=null;this.events=[];this.frames=[];this.pending=[];this.truncated=false;this.motion=new Set();}
  begin(t){this.origin??=t;}
  event(e){
    if(this.origin===null||this.truncated)return;
    if(this.events.length>=995){this.truncated=true;return;}
    const event={...e,t:ms(e.t-this.origin)};
    if(e.type==="start"){event.redirect=this.motion.has(e.id);this.motion.add(e.id);}
    if(e.type==="capture"||e.type==="interrupt"||e.type==="settled")this.motion.delete(e.id);
    if(e.type==="release"||e.type==="cancel")this.motion.add(e.id);
    if(e.due!=null)event.due=ms(e.due-this.origin);
    this.events.push(event);
  }
  input(t,task,id,source,stamp,prior,trusted,action,planned){
    this.begin(t);this.event({t,type:"input",task,id,source,action,trusted,
      inputTimeMs:ms(stamp-this.origin),plannedMs:planned??null});
    if(!this.truncated)this.pending.push({task,id,stamp,prior});
  }
  frame(t,frame,signatures,active){
    if(this.origin===null||this.truncated)return;
    const counts=new Map();
    for(const p of this.pending)counts.set(p.id,(counts.get(p.id)??0)+1);
    const waiting=[];
    for(const p of this.pending){
      const key=p.id;
      const changed=signatures[key]!==p.prior;
      const earlier=counts.get(key)>1;
      counts.set(key,counts.get(key)-1);
      if(changed || earlier){
        this.event({t,id:key,task:p.task,type:"feedback-observation",status:earlier?"coalesced":"visible",
          latencyMs:changed?ms(t-p.stamp):null});
      }else if(t-p.stamp>.6){
        this.event({t,id:key,task:p.task,type:"feedback-observation",status:"unobserved",latencyMs:null});
      }else waiting.push(p);
    }
    const changed=active||this.pending.length>0||this.wasActive||this.frames.length===0;
    this.pending=waiting;this.wasActive=active;
    if(changed)this.frames.push({...frame,t:ms(t-this.origin)});
    if(this.frames.length>=420)this.truncated=true;
  }
}
export function metrics(record){
  const {events,frames,actors}=record;
  const acks=events.filter(e=>e.type==="feedback-observation");
  const latencies=acks.filter(e=>e.status==="visible"&&e.latencyMs!=null).map(e=>e.latencyMs).sort((a,b)=>a-b);
  const inputs=events.filter(e=>e.type==="input");
  const channels=actors.map((id,i)=>{
    const own=events.filter(e=>e.id===id);
    const starts=own.filter(e=>["start","capture","release","cancel"].includes(e.type)),last=starts.at(-1);
    const origin=starts[0]?.from??starts[0]?.x;
    const firstChange=frames.find(f=>f.t>=(starts[0]?.t??Infinity)&&Math.abs(f.rows[i][4]-origin)>.001);
    return {id,firstFrame:firstChange?.t??null,first:starts[0]?.t??null,origin:starts[0]?.from??starts[0]?.x??null,target:last?.target??null,
      end:own.filter(e=>e.type==="settled"&&e.t>=(last?.t??0)).at(-1)?.t??null,
      takeovers:own.filter(e=>e.type==="capture").length,redirects:own.filter(e=>e.redirect===true).length};
  });
  const start=inputs[0]?.t??0,ends=channels.filter(c=>c.first!=null);
  return {channels,inputs:inputs.length,visible:latencies.length,merged:acks.filter(e=>e.status==="coalesced").length,
    unobserved:inputs.length-acks.filter(e=>e.status!=="unobserved").length,
    p50ms:latencies.length?latencies[Math.floor((latencies.length-1)/2)]:null,
    maxParallel:Math.max(0,...frames.map(f=>f.rows.filter(r=>r[8]!=="hold").length)),
    completionMs:!record.truncated&&!frames.at(-1)?.pending?.length&&ends.length&&ends.every(c=>c.end!=null)?Math.max(...ends.map(c=>c.end))-start:null,
    checked:events.reduce((sum,e)=>sum+(e.considered?.length??0),0),
    reassigned:events.reduce((sum,e)=>sum+(e.changed?.length??0),0),
    cleared:events.filter(e=>e.type==="dispatch"&&e.cause==="space-cleared").length,
    shaped:events.filter(e=>e.type==="feedback-merged").length,yielded:events.filter(e=>e.type==="hint-yield").length,
    commits:events.filter(e=>e.type==="order-commit").length};
}
