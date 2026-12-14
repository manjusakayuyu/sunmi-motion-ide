import {finite} from './physics.js';
export const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
export function boundary(x,min,max,L=0){
  finite(x,min,max,L);
  if(min>max || L<0)throw new RangeError('Invalid bounds');
  const edge=clamp(x,min,max),d=x-edge;
  return !d || !L ? edge : edge+Math.sign(d)*L/(1+L/Math.abs(d));
}
export class Anchors {
  constructor({origin=0,destination=100,interaction=0,returnTo=0,targets=[-100,0,100]}={}){
    finite(origin,destination,interaction,returnTo,...targets);
    if(!targets.length || new Set(targets).size!==targets.length) throw new RangeError('Invalid snap targets');
    Object.assign(this,{origin,destination,interaction,returnTo,targets:Object.freeze([...targets])});
    this.committed=origin;
  }
  preview(x,allowed=this.targets){
    finite(x);
    return this.targets.filter(p=>allowed.includes(p)).reduce((best,p)=>
      best===null || Math.abs(p-x)<Math.abs(best-x)?p:best,null);
  }
  commit(selected,allowed=this.targets){
    if(!this.targets.includes(selected)||!allowed.includes(selected)) return false;
    this.committed=selected;return true;
  }
}
