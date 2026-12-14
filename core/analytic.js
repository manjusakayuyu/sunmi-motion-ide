export function spring(x, v, target, t, {mass, naturalFrequency: w, dampingRatio: z}) {
  if (![x,v,target,t,mass,w,z].every(Number.isFinite) || t<0 || mass<=0 || w<=0 || z<0 || w>300 || z>4)
    throw new RangeError('invalid spring parameters');
  const e=x-target, u=w*t, q=v/w;
  let position, velocity;
  if (Math.abs(z-1)<1e-9) {
    const decay=Math.exp(-u), b=q+e;
    position=decay*(e+b*u);
    velocity=w*decay*(q-b*u);
  } else if (z<1) {
    const a=Math.sqrt((1-z)*(1+z)), phase=a*u, decay=Math.exp(-z*u);
    const c=Math.cos(phase), s=Math.sin(phase)/a;
    position=decay*(e*c+(q+z*e)*s);
    velocity=w*decay*(q*c-(e+z*q)*s);
  } else {
    const a=Math.sqrt((z-1)*(z+1)), slow=-1/(z+a), fast=-z-a;
    const A=(q-fast*e)/(2*a), B=e-A;
    const s=A*Math.exp(slow*u), f=B*Math.exp(fast*u);
    position=s+f; velocity=w*(slow*s+fast*f);
  }
  return {x:target+position,v:velocity,target};
}

export class Axis {
  constructor(physics, low, high) {
    this.physics=physics; this.low=low; this.high=high;
    this.segment={x:0,v:physics.initialVelocity??0,target:0,t:0};
    this.owner=null;
  }
  bound(s) {
    const x=Math.min(this.high,Math.max(this.low,s.x));
    const clipped=x!==s.x || (x===this.low && s.v<0) || (x===this.high && s.v>0);
    return {...s,x,v:clipped?0:s.v,clipped};
  }
  sample(t) {
    if (this.owner!==null) return this.direct;
    const s=this.segment;
    return this.bound(spring(s.x,s.v,s.target,t-s.t,this.physics));
  }
  retarget(t,target) {
    if (this.owner!==null || !Number.isFinite(target) || target<this.low || target>this.high) return false;
    this.segment={...this.sample(t),target,t};
    return true;
  }
  capture(t,id,pointer) {
    if (this.owner!==null) return false;
    this.direct=this.sample(t); this.offset=this.direct.x-pointer;
    this.owner=id; this.last=t;
    return true;
  }
  move(t,id,pointer) {
    if (this.owner!==id || t<this.last) return;
    const x=pointer+this.offset, dt=t-this.last;
    this.direct=this.bound({x,v:dt>0?(x-this.direct.x)/dt:0,target:null});
    this.last=t;
  }
  release(t,id,target,cancel=false) {
    if (this.owner!==id || !Number.isFinite(target) || target<this.low || target>this.high) return false;
    this.segment={...this.direct,t,target,v:cancel||t-this.last>.08?0:this.direct.v};
    this.owner=null;
    return true;
  }
}
