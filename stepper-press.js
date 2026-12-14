import {Controller} from "./core/controller.js";
import {paintMaterial} from "./material.js";

export const pressNames={precision:"A · Precision",micro:"B · Micro Elastic",hybrid:"C · Hybrid"};

export class StepperSurface {
  constructor(variant,physics){
    this.physics=physics;
    this.enabled=variant!=="micro";
    this.channels=[null,null];
  }
  down(i){
    if(this.enabled)this.channels[i]=new Controller({x:1,physics:this.physics,limits:[0,1]});
  }
  up(i,t){this.channels[i]?.retarget(t,0);}
  tick(t){for(const c of this.channels)c?.settle(t);}
  active(){return this.channels.some(c=>c&&c.segment.kind!=="hold");}
  level(i,t){return this.channels[i]?.sample(t).x??0;}
}

export function projectPress(variant,depth,budget,level,box){
  const object={width:box.width,height:box.height,material:{permit:"DF-0",budget:0,feedback:.6}};
  const light=variant==="micro"?0:paintMaterial(object,0,level).light;
  object.material={permit:"DF-1",budget};
  const scale=variant==="precision"?1:paintMaterial(object,depth,0).scale;
  return {scale,light};
}

export function readFace(button,face,box=button.getBoundingClientRect()){
  const inset=(box.height-face.getBoundingClientRect().height)/2;
  const filter=getComputedStyle(face).filter;
  return {inset,light:1-Number(filter.match(/[\d.]+/)?.[0]??1)};
}
