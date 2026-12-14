export class Gesture {
  constructor(slop=5){this.slop=slop;this.contact=null}
  down(id,x,y,region){
    if(this.contact||id==null||region!=='handle')return false;
    this.contact={id,x,y,drag:false};return true;
  }
  move(id,x,y){
    const c=this.contact;
    if(!c||id!==c.id)return null;
    if(Math.hypot(x-c.x,y-c.y)>=this.slop)c.drag=true;
    return c.drag?'drag':'contact';
  }
  end(id,cancel,inside){
    if(!this.contact||this.contact.id!==id)return null;
    const tap=!cancel&&inside&&!this.contact.drag;
    this.contact=null;
    return {tap,cancel};
  }
}
export function bindPointer(element,handlers){
  let owner=null;
  const abort=new AbortController(),opts={signal:abort.signal};
  function end(e,cancel){
    if(owner===null||e.pointerId!==owner)return;
    const id=owner;owner=null;
    handlers.end(e,cancel);
    if(element.hasPointerCapture(id))element.releasePointerCapture(id);
  }
  element.addEventListener('pointerdown',e=>{
    if(owner!==null||e.button!==0||!handlers.down(e))return;
    owner=e.pointerId;
    try{element.setPointerCapture(owner)}catch{end(e,true)}
  },opts);
  element.addEventListener('pointermove',e=>{if(e.pointerId===owner)handlers.move(e)},opts);
  element.addEventListener('pointerup',e=>end(e,false),opts);
  for(const name of ['pointercancel','lostpointercapture'])element.addEventListener(name,e=>end(e,true),opts);
  function cancel(){if(owner!==null)end({pointerId:owner, type:'blur'},true)}
  window.addEventListener('blur',cancel,opts);
  return ()=>{cancel();abort.abort()};
}
