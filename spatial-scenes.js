import {Sheet,Drawer} from "./spatial-panels.js";
import {ContentMorph} from "./morph-content.js";
import {DialogScene,Morph} from "./spatial-overlays.js";
export {controls as spatialScenes} from "./spatial-transition-core.js";
export function spatialLane(stage,trial,plan,policy,act,observe){
  const Type=plan.contract==="morphContent.v1"?ContentMorph:{sheet:Sheet,drawer:Drawer,dialog:DialogScene,morph:Morph}[plan.kind];
  const lane=new Type(stage,trial,plan,policy,act,observe);lane.mount();lane.render(performance.now()/1000);return lane;
}
