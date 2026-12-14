import {Morph,legal} from "./spatial-overlays.js";
import {el,rect,clamp} from "./spatial-transition-core.js";

const phase={list:0,opening:1,detail:2,closing:3,missing:4};
const rounded=n=>+n.toFixed(4);
function focusOwner(scene){
  const active=scene.stage.ownerDocument.activeElement;
  if(active===scene.hit)return 1;
  if(scene.description.contains(active))return 2;
  if(scene.controls.contains(active))return 3;
  return 0;
}

export class ContentMorph extends Morph{
  mount(){
    super.mount();
    this.cycle=0;this.phase=phase.list;this.unified=this.policy==="unified";
    if(this.unified){
      this.face.classList.add("unified-morph");
      this.face.dataset.layer="boundary";
      const shared=el(this.face,"div","shared-product");
      shared.dataset.layer="shared";shared.dataset.object=this.spec.object;
      this.face.prepend(shared);
      for(const child of [...this.face.children]){
        if(child.matches(".product-image,.product-name,.product-price"))shared.append(child);
      }
      this.description.dataset.layer="additional";this.description.dataset.object=this.spec.object;
      const target=rect(this.dest,this.world);
      const {readingWidthFraction=.82,readingTop=146,bottomReserve=28,contentClearance=8}=this.plan.parameters;
      this.description.style.top=readingTop+"px";
      this.description.style.width=Math.floor(target[2]*readingWidthFraction)+"px";
      const available=target[3]-this.description.offsetTop-bottomReserve;
      this.description.style.maxHeight=available+"px";
      if(this.description.scrollHeight>this.description.clientHeight){
        const top=this.description.getBoundingClientRect().top;
        const range=document.createRange();
        let lastLine=0;
        for(const paragraph of this.description.children){
          range.selectNodeContents(paragraph);
          for(const box of range.getClientRects()){
            const bottom=box.bottom-top;
            if(bottom+1<=available)lastLine=Math.max(lastLine,bottom);
          }
        }
        if(lastLine)this.description.style.maxHeight=Math.ceil(lastLine+1)+"px";
      }
      this.requiredWidth=this.description.offsetLeft+this.description.offsetWidth+contentClearance;
      this.requiredHeight=this.description.offsetTop+this.description.offsetHeight+contentClearance;
      this.endWidth=target[2];this.endHeight=target[3];
      this.description.setAttribute("role","region");this.description.setAttribute("aria-label","商品补充说明");
      this.description.onscroll=()=>this.event("scroll",{owner:"additional",offset:this.description.scrollTop});
    }
    const focus=()=>this.event("ownership",{motion:"system",focus:focusOwner(this)});
    this.stage.addEventListener("focusin",focus);
    this.stage.addEventListener("focusout",()=>queueMicrotask(()=>{if(this.stage.isConnected)focus();}));
  }
  input(op,index,t,source){
    this.intentSource=source;
    return super.input(op,index,t);
  }
  additionalAlpha(box,progress){
    if(!this.unified)return super.additionalAlpha(box,progress);
    const fit=clamp(Math.min((box[2]-this.requiredWidth)/(this.endWidth-this.requiredWidth),
                             (box[3]-this.requiredHeight)/(this.endHeight-this.requiredHeight)),0,1);
    const u=Math.min(clamp(progress,0,1),fit);
    return (u*u*(3-2*u))**this.plan.alphaExponent;
  }
  snapshot(t){
    const states=this.geo.channels.map(c=>c.sample(t));
    const box=legal(states.map(s=>s.x),this.world.clientWidth,this.world.clientHeight);
    const progress=this.main.sample(t).x;
    return {position:box.map(rounded),velocity:states.map(s=>rounded(s.v)),progress:rounded(progress),
      alpha:rounded(this.additionalAlpha(box,progress))};
  }
  redirect(t,opening){
    const continuing=this.phase===phase.opening||this.phase===phase.closing;
    const before=this.snapshot(t);
    if(!continuing)this.cycle++;
    super.redirect(t,opening);this.phase=opening?phase.opening:phase.closing;
    this.event("lifecycle",{cycle:this.cycle,phase:this.phase,action:continuing?"retarget":"start",
      source:this.intentSource,motion:"system",before,after:this.snapshot(t)});
  }
  paint(g,surface,layer){
    const readable=this.open&&surface*layer>(this.plan.parameters.readableAlpha??.02);
    if(this.unified&&!readable&&this.description.contains(this.stage.ownerDocument.activeElement)){
      (this.origin.hidden?this.controls.querySelector(".morph-toggle"):this.hit).focus({preventScroll:true});
    }
    super.paint(g,surface,layer);
    if(this.unified){
      this.description.inert=!readable;
      this.description.setAttribute("aria-hidden",String(!readable));
      this.description.tabIndex=readable&&this.description.scrollHeight>this.description.clientHeight?0:-1;
      this.hit.setAttribute("aria-expanded",String(this.open));
    }
  }
  render(t){
    const row=super.render(t);
    if((this.phase===phase.opening||this.phase===phase.closing)&&!this.active()){
      this.phase=this.open?phase.detail:this.origin.hidden?phase.missing:phase.list;
      this.event("lifecycle",{cycle:this.cycle,phase:this.phase,action:"settled",motion:"system"});
    }
    const opacity=Number(getComputedStyle(this.description).opacity),area=this.description.getBoundingClientRect();
    row[23]=this.description.scrollTop;row[24]=opacity;
    row.push(rounded(this.main.sample(t).x),this.phase,this.cycle,Number(this.description.getAttribute("aria-hidden")==="false"),
      rounded(area.width),rounded(area.height),focusOwner(this),rounded(opacity*row[6]),this.description.children.length);
    return row;
  }
  restore(row){
    if(this.unified){
      this.description.style.width=row[29]+"px";
      this.description.style.maxHeight=row[30]+"px";
    }
    this.cycle=row[27];this.phase=row[26];super.restore(row);
    this.description.scrollTop=row[23];
  }
}
