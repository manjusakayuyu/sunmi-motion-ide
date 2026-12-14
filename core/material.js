import {finite} from './physics.js';
import {clamp} from './spatial.js';
export const permits=Object.freeze({'DF-0':0,'DF-1':3,'DF-2':9,'DF-3':16});
export function materialFrame(permit,input,contact=.5,width=160,height=100,budget=16){
  finite(input,contact,width,height,budget);
  if(!Object.hasOwn(permits,permit)||width<=0||height<=0||budget<0)throw new RangeError('Invalid material');
  const d=clamp(input,0,Math.min(permits[permit],budget,height*.15,width*.1));
  const anchor=clamp(contact,.05,.95);
  const top=Array.from({length:25},(_,i)=>{
    const x=i/24;
    const span=permit==='DF-3' ? (x < anchor ? .19 : .34) : .26;
    const dist=(x-anchor)/span;
    const weight=permit==='DF-2'?1:Math.exp(-dist*dist);
    const inset=permit==='DF-2'?d*.4:0;
    return [inset+x*(width-2*inset),d*weight*Math.sin(Math.PI*x)];
  });
  return {surface:{light:d/height},boundary:{depth:d,top,restore:0},
    content:{scale:1},interaction:{width,height,scale:1}};
}
