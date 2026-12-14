export const rounded = n => n == null ? null : Math.round(n*1e6)/1e6;
export function traceEvent(id,e,start) {
  if (!Number.isFinite(e.wall) || e.channel==="material" || e.type==="state") return null;
  const event={id,type:e.type,t:rounded(Math.max(0,e.wall-start))};
  for(const key of ["pointerId","pointerType","buttons","clientX","clientY","source","target","slot","order","offset","x","v","rawX","rawV","policy","owner","plannedMs","trusted","limit","kind","reason","previousTarget","releaseX","effectiveV","decayRate","projected","projectedX","captureDistance","incomingV","clock"])
    if(e[key]!=null) event[key]=e[key];
  if(Number.isFinite(e.sampleTime)) event.deliveryMs=rounded((e.wall-e.sampleTime)*1000);
  if(e.before && e.after) {
    event.from=[rounded(e.before.x),rounded(e.before.v)];
    event.to=[rounded(e.after.x),rounded(e.after.v)];
    event.target=e.after.target;
    event.positionJump=rounded(e.after.x-e.before.x);
    event.velocityJump=rounded(e.after.v-e.before.v);
  }
  event.cause=({decay_to_spring:e.reason==="hard-edge"?"hard-bound":"inertia-capture",start:"system-retarget",capture:"human-takeover",release:"estimated-release",cancel:"cancel",
    constraint:"hard-bound",release_limit:"release-speed-bound",input_move:"human-input",input_down:"human-input",input_up:"human-input",
    direct_sample:"human-input",input_cancel:"human-input",input_capture_lost:"pointer-routing",target_request:"intent",target_declined:"ownership",slot_preview:"spatial-rule"})[e.type] ?? "runtime";
  if(e.type==="direct_sample"){
    event.inputDisplacement=event.positionJump;
    event.inputVelocityChange=event.velocityJump;
    delete event.positionJump;delete event.velocityJump;
  }
  if(e.type==="constraint") {
    event.positionJump=null; // raw-to-legal correction is not a jump between two rendered frames
    event.velocityCorrection=rounded(e.v-e.rawV);
  }
  return event;
}

export function metrics(trace) {
  const segments=[];
  for(const [i,id] of trace.order.entries()) {
    const events=trace.events.filter(e=>e.id===id);
    for (const [j,e] of events.entries()) {
      if (!["start","release","release_limit","cancel"].includes(e.type) || !e.to || e.target==null) continue;
      const next=events.slice(j+1).find(v=>["capture","start","release_limit","cancel","release","settled"].includes(v.type));
      const stop=next?.t ?? trace.frames.at(-1)?.t;
      const sign=Math.sign(e.target-e.to[0]);
      let overshoot=0;
      for(const f of trace.frames) if(f.t>=e.t && f.t<=(stop??0))
        overshoot=Math.max(overshoot,(f.rows[i][0]-e.target)*sign);
      segments.push({id,t:e.t,target:e.target,positionJump:e.positionJump,velocityJump:e.velocityJump,
        overshootPx:sign?rounded(overshoot):null,settlingMs:next?.type==="settled"?rounded(1000*(next.t-e.t)):null,
        outcome:next?(next.type==="settled"?"settled":"interrupted"):"observation-ended"});
    }
  }
  return segments;
}
