import {spring} from './analytic.js';
export const profiles = Object.freeze({S1:65,S2:36,S3:24,S4:18});
export function finite(...values) {
  if (!values.every(Number.isFinite)) throw new RangeError('Expected finite numeric input');
}
export function coefficients(mass, naturalFrequency, dampingRatio) {
  finite(mass,naturalFrequency,dampingRatio);
  if (mass<=0 || naturalFrequency<=0 || naturalFrequency>300 || dampingRatio<0 || dampingRatio>4)
    throw new RangeError('Spring parameters outside the research envelope');
  const stiffness=mass*naturalFrequency**2, damping=2*mass*naturalFrequency*dampingRatio;
  finite(stiffness,damping);
  if (!stiffness) throw new RangeError('Stiffness underflow');
  return {mass,naturalFrequency,dampingRatio,stiffness,damping};
}
export function fromCoefficients(mass,k,c) {
  finite(mass,k,c);
  if (mass<=0 || k<=0 || c<0) throw new RangeError('Invalid m/k/c');
  return coefficients(mass,Math.sqrt(k/mass),c/(2*Math.sqrt(mass)*Math.sqrt(k)));
}
export function evaluate(segment,t) {
  const {kind,x,v,target}=segment;
  finite(x,v,t,target);
  if (t<0) throw new RangeError('Negative segment time');
  if (kind==='spring') {
    const p=segment.physics;
    const s=spring(x,v,target,t,p);
    const a=-2*p.dampingRatio*p.naturalFrequency*s.v-p.naturalFrequency**2*(s.x-target);
    finite(s.x,s.v,a);
    return {...s,a};
  }
  if (kind==='decay') {
    const k=segment.rate;
    finite(k);
    if (k<=0) throw new RangeError('Decay rate must be positive');
    const speed=v*Math.exp(-k*t);
    const end=x+v/k, position=x-v*Math.expm1(-k*t)/k;
    finite(position,speed,end,-k*speed);
    return {x:position,v:speed,a:-k*speed,target:end};
  }
  if(kind==='timed'){
    const d=segment.duration;
    finite(d);
    if(d<=0)throw new RangeError('Duration must be positive');
    if(t>=d)return {x:target,v:0,a:0,target};
    const u=t/d, delta=target-x;
    const pos=x+delta*u*u*(3-2*u)+v*d*u*(1-u)**2;
    const vel=6*delta*u*(1-u)/d+v*(1-4*u+3*u*u);
    const acc=6*delta*(1-2*u)/d**2+v*(-4+6*u)/d;
    finite(pos,vel,acc);return {x:pos,v:vel,a:acc,target};
  }
  if(kind==='hold')return {x,v:0,a:0,target:x};
  throw new TypeError('Unknown physics model');
}
export function direct(pointer, offset, previous, dt, map=x=>x){
  finite(pointer,offset,previous,dt);
  if(dt<0)throw new RangeError('Negative input interval');
  const x=map(pointer+offset),v=dt?(x-previous)/dt:0;
  finite(x,v);
  return {x,v,a:null,target:null};
}
