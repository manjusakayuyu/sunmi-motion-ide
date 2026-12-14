import { Controller } from "./core/controller.js";
import { coefficients } from "./core/physics.js";

const limits = { x: [-4000,4000], y: [-4000,4000], width: [8,2000], height: [8,2000] };
const anchors = { topLeft: 0, center: .5, bottomRight: 1 };

export class PropertyTransition {
  constructor(object, emit) {
    this.controllers = new Map();
    this.side = "from";
    this.emit = emit;
    this.configure(object, 0);
  }
  configure(object, t) {
    const spec = object.behavior.transition;
    this.spec = spec;
    const omega = object.physics.omega, zeta = spec.zeta ?? object.physics.zeta;
    this.omega = omega;
    this.zeta = zeta;
    const physics = coefficients(1, omega, zeta);
    for (const k of this.controllers.keys())
      if (!(k in spec.from)) this.controllers.delete(k);
    for (const k of Object.keys(spec.from)) {
      let c = this.controllers.get(k);
      if (!c) {
        c = new Controller({x: spec[this.side][k], limits: limits[k], physics,
          onEvent: event => this.emit({...event, property:k, omega:this.omega, zeta:this.zeta})});
        this.controllers.set(k, c);
      } else {
        c.physics = physics;
        const running = c.segment.kind === "spring" && c.segment.physics;
        if (c.segment.target !== spec[this.side][k] ||
            (running && (running.naturalFrequency !== omega || running.dampingRatio !== zeta)))
          c.retarget(t, spec[this.side][k]);
      }
    }
  }
  toggle(t) {
    this.side = this.side === "from" ? "to" : "from";
    for (const [k,c] of this.controllers)
      if (c.segment.target !== this.spec[this.side][k]) c.retarget(t, this.spec[this.side][k]);
  }
  frame(t, o) {
    const channels = {};
    for (const [k,c] of this.controllers) {
      c.settle(t);
      channels[k] = c.sample(t);
    }
    const width = channels.width?.x ?? o.width, height = channels.height?.x ?? o.height;
    const pivot = anchors[this.spec.anchor];
    return { channels, width, height,
      left: Math.max(-4000,Math.min(4000,o.x + (channels.x?.x ?? 0) + (o.width-width)*pivot)),
      top: Math.max(-4000,Math.min(4000,o.y + (channels.y?.x ?? 0) + (o.height-height)*pivot)) };
  }
}

export function propertyTrial(o) {
  const events = [], samples = [], channels = {};
  const motion = new PropertyTransition(o,e=>events.push(e));
  motion.toggle(0);
  for (let i=0; i<=180; i++) {
    const t=i/120, frame=motion.frame(t,o);
    for (const [k,s] of Object.entries(frame.channels))
      (channels[k] ??= []).push({t,x:s.x,v:s.v,a:s.a,target:s.target});
    samples.push(Object.values(channels)[0].at(-1));
  }
  return {type:"Analytical · property transition",units:["s","px","px/s","px/s²"],samples,channels,events};
}
