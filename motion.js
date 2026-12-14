import {EdgeSnapController,containerSpace,edgeKind} from "./edge-snap.js";
import { propertyTrial } from "./property-transition.js";
import { reorderTrial } from "./reorder-study.js";
import { Controller } from "./core/controller.js";
import { coefficients } from "./core/physics.js";
import { boundary, Anchors } from "./core/spatial.js";
import { DirectionalBoundary, depthLimit, paintMaterial } from "./material.js";
import { Gesture } from "./core/gesture.js";

export function resolve(project, id) {
  const o = project.objects[id];
  const result = {
    ...o,
    physics: { ...project.profiles[o.physicsRef], ...o.physics },
    material: {
      feedback: 0.6,
      ...project.materials[o.materialRef],
      ...o.material,
    },
    behavior: project.behaviors[o.behaviorRef],
  };
  if(result.behavior.targetMotion?.kind===edgeKind){
    const parent=project.objects[o.parent];
    result.edgeContainer={width:parent.width,height:parent.height};
    result.space=containerSpace(result);
  }
  return result;
}
export class Matter {
  constructor(o, emit = () => {}) {
    this.o = o;
    this.emit = emit;
    this.state = "idle";
    this.gesture = new Gesture();
    const physics = coefficients(1, o.physics.omega, o.physics.zeta);
    this.anchors = new Anchors({ targets: o.space.anchors });
    const options = {
      physics,
      limits: [o.space.min - o.space.elastic, o.space.max + o.space.elastic],
      onEvent: (e) => emit({
        ...e, channel:"position",
        ...(e.type==="start" && this.releaseLimit!=null ? {type:"release_limit",limit:this.releaseLimit} : {}),
      }),
    };
    this.axis = o.behavior.targetMotion?.kind===edgeKind
      ? new EdgeSnapController(options,o.behavior.targetMotion,this.anchors)
      : new Controller(options);
    this.depth = new Controller({
      physics,
      onEvent: (e) => emit({ ...e, channel: "material" }),
    });
    this.feedback = new Controller({ physics });
    this.configureMaterial(o);
    this.enabled = false;
  }
  configureMaterial(o) {
    const shape = [o.material.permit, o.kind, o.width, o.height, o.radius].join(
      "/",
    );
    if (shape !== this.materialShape) {
      this.materialShape = shape;
      this.direction =
        o.material.permit === "DF-3" ? new DirectionalBoundary(o) : null;
    }
    this.feedback.physics = this.depth.physics;
  }
  contactAt(t, point, atRest = false) {
    if (this.direction)
      this.direction.touch(
        this.depth.time(t),
        point.x,
        point.y,
        this.depth.physics,
        atRest,
      );
  }
  rules(event, condition) {
    return this.o.behavior.rules.filter(
      (r) =>
        r.event === event &&
        (r.condition === "always" || r.condition === condition),
    );
  }
  run(event, t, condition) {
    let motion;
    for (const r of this.rules(event, condition)) {
      if (r.action === "state") {
        this.state = r.target;
        this.emit({ type: "state", state: this.state, wall: t });
      } else motion = r.action;
    }
    return motion;
  }
  pointer(x, y) {
    return this.o.space.axis === "x" ? x : y;
  }
  requestTarget(t, target) {
    const spec = this.o.behavior.targetMotion;
    if (!spec || !this.anchors.targets.includes(target)) return false;
    if (this.axis.owner !== null || this.axis.pausedAt !== null) {
      this.emit({type:"target_declined",wall:t,target,owner:this.axis.owner});
      return false;
    }
    this.enabled = true;
    this.anchors.commit(target);
    return spec.policy === "resetStudy"
      ? this.axis.start(t, "spring", target, {v:0})
      : this.axis.retarget(t, target);
  }
  cycleTarget(t) {
    const {targets, committed} = this.anchors;
    return this.requestTarget(t, targets[(targets.indexOf(committed)+1) % targets.length]);
  }
  down(t, id, x, y, contact, presented) {
    if (this.axis.pausedAt !== null || !this.gesture.down(id, x, y, "handle"))
      return false;
    this.enabled = true;

    this.state = "contact";
    if (this.o.behavior.targetMotion?.grab !== false)
      this.axis.capture(t, id, this.pointer(x, y), presented ?? null);
    if (this.run("down", t) === "press") {
      const resting = this.depth.segment.kind === "hold";
      this.contactAt(
        t,
        contact,
        resting || Math.abs(this.depth.sample(t).x) < 0.001,
      );
      if (this.o.material.permit === "DF-0") {
        this.feedback = new Controller({ physics: this.depth.physics, x: 1 });
      } else {
        const target =
          this.o.material.permit === "DF-2"
            ? this.o.material.budget
            : depthLimit(this.o);
        this.depth.start(
          t,
          "spring",
          target,
          resting ? { v: this.o.physics.velocity } : {},
        );
      }
    }
    return true;
  }
  move(t, id, x, y, contact) {
    const condition = this.gesture.move(id, x, y);
    if (!condition) return;
    const previous = this.axis.sample(t).x;
    if ((this.o.behavior.targetMotion?.grab === true || (condition === "drag" && this.o.behavior.targetMotion?.grab !== false)) && this.run("move", t) === "drag") {
      const s = this.o.space;
      this.axis.follow(t, id, this.pointer(x, y), (v) =>
        this.o.behavior.targetMotion ? v : boundary(v, s.min, s.max, s.elastic),
      );
    }
    if (contact && this.direction) {
      const delta = this.axis.sample(t).x - previous;
      this.contactAt(t, {
        x: contact.x - (this.o.space.axis === "x" ? delta : 0),
        y: contact.y - (this.o.space.axis === "y" ? delta : 0),
      });
    }
  }
  end(t, id, cancel, inside = true, slotTarget = null) {
    const dragged = !!this.gesture.contact?.drag;
    const outcome = this.gesture.end(id, cancel, inside);
    if (!outcome) return;
    this.state = "idle";
    const action = this.run(
      cancel ? "cancel" : "up",
      t,
      outcome.tap ? "tap" : dragged ? "dragged" : null,
    );
    const current = this.axis.sample(t);
    const cancelRule = this.rules("cancel").find((r) => r.action === "restore");
    let target = cancel
      ? cancelRule?.target === "committed"
        ? this.anchors.committed
        : 0
      : action === "snap"
        ? this.anchors.preview(current.x)
        : action === "restore"
          ? 0
          : Math.max(this.o.space.min, Math.min(this.o.space.max, current.x));
    const tapOnly = this.o.behavior.targetMotion?.grab === false;
    if (!(this.axis instanceof EdgeSnapController) && !tapOnly && !cancel && action === "snap") this.anchors.commit(target);
    if (!cancel && action === "restore") this.anchors.committed = 0;
    if (slotTarget !== null) target = slotTarget;
    if (tapOnly) {
      if (outcome.tap) this.cycleTarget(t);
      target = this.anchors.committed;
    } else {
      this.axis.release(t, id, target, cancel);
      if (this.axis instanceof EdgeSnapController) target=this.anchors.committed;
      else if (!cancel && this.o.behavior.targetMotion?.grab) {
        const targets=this.anchors.targets;
        const pitch=Math.min(...targets.slice(1).map((v,i)=>v-targets[i]));
        const limit=pitch*this.o.physics.omega, estimated=this.axis.segment.v;
        if (Math.abs(estimated)>limit) {
          this.releaseLimit=limit;
          try { this.axis.start(t,"spring",target,{v:Math.sign(estimated)*limit}); }
          finally { this.releaseLimit=null; }
        }
      }
    }
    if (slotTarget === null && this.o.physics.model === "timed")
      this.axis.start(t, "timed", target);
    this.depth.start(t, "spring", 0);
    if (this.o.material.permit === "DF-0") this.feedback.start(t, "spring", 0);
    this.emit({
      type: cancel ? "pointer_cancel" : "pointer_up",
      wall: t,
      target,
      outcome: this.state,
      tap: outcome.tap,
    });
    return action;
  }
  sample(t) {
    this.axis.settle(t);
    this.depth.settle(t);
    const s = this.axis.sample(t),
      o = this.o;
    this.feedback.settle(t);
    const frame = paintMaterial(
      o,
      this.depth.sample(t).x,
      this.feedback.sample(t).x,
      this.direction,
      this.depth.time(t),
      this.depth.physics,
    );
    return {
      ...s,
      target:this.axis.handoff?.target??s.target,
      ...frame,
      state: this.state,
      owner: this.axis.owner,
    };
  }
  pause(t) {
    this.axis.pause(t);
    this.depth.pause(t);
    this.feedback.pause(t);
  }
  resume(t) {
    this.axis.resume(t);
    this.depth.resume(t);
    this.feedback.resume(t);
  }
}
export function trial(o) {
  if(o.behavior.targetMotion?.kind===edgeKind)o={...o,space:containerSpace(o)};
  if (o.behavior.transition) return propertyTrial(o);
  if (o.spatialGroup) return reorderTrial(o);
  const events = [],
    m = new Matter(o, (e) => events.push(e)),
    samples = [];
  if (o.behavior.targetMotion) {
    const targets=o.space.anchors;
    for(let i=0;i<=180;i++){
      const t=i/120;
      if(i===0 || i===8 || i===16)m.requestTarget(t,i===8?0:targets.at(-1));
      const {x,v,a}=m.sample(t);samples.push({t,x,v,a});
    }
    return {type:"Analytical · scripted target requests",units:["s","px","px/s","px/s²"],samples,events};
  }
  m.down(0, 1, 0, 0, { x: o.width / 2, y: o.height / 2 });
  for (let i = 1; i <= 12; i++) {
    const d = i * 6;
    const time = i / 120,
      x = o.space.axis === "x" ? d : 0,
      y = o.space.axis === "y" ? d : 0;
    const previous = m.axis.sample(time).x;
    m.move(time, 1, x, y, {
      x: o.width / 2 + x - (o.space.axis === "x" ? previous : 0),
      y: o.height / 2 + y - (o.space.axis === "y" ? previous : 0),
    });
  }
  m.end(0.11, 1, false);
  for (let i = 0; i <= 180; i++) {
    const t = 0.11 + i / 120,
      { x, v, a } = m.sample(t);
    samples.push({ t, x, v, a });
  }
  return {
    type: "Analytical · scripted input",
    units: ["s", "px", "px/s", "px/s²"],
    samples,
    events,
  };
}
