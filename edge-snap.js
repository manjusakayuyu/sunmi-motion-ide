import { Controller } from "./core/controller.js";
import { evaluate } from "./core/physics.js";
import { clamp } from "./core/spatial.js";

export const edgeKind = "edgeInertia.v1";

export function containerSpace(object) {
  const { axis, min, max, anchors } = object.space;
  const size = axis === "x" ? "width" : "height";
  const start = -object[axis];
  const travel = object.edgeContainer[size] - object[size];
  return {
    ...object.space,
    min: start,
    max: start + travel,
    anchors: anchors.map(stop => start + travel * (stop - min) / (max - min)),
  };
}

function recentVelocity(points, time, clipped) {
  const last = points.at(-1);
  if (!last || clipped || time - last.wall > .08) return 0;
  let first = last, direction = 0;
  for (let i = points.length - 2; i >= 0; i--) {
    const previous = points[i], step = Math.sign(first.x - previous.x);
    if (time - previous.wall > .10 || (direction && step && step !== direction)) break;
    if (step) direction = step;
    first = previous;
  }
  return first.wall < last.wall ? (last.x - first.x) / (last.wall - first.wall) : 0;
}

export class EdgeSnapController extends Controller {
  constructor(options, settings, anchors) {
    super(options);
    this.settings = settings;
    this.anchors = anchors;
    anchors.commit(anchors.preview(0));
    this.handoff = null;
  }

  recordInput(time) {
    if (this.owner === null || !Number.isFinite(time)) return;
    const last = this.delivered.at(-1);
    if (last && last.wall > time) return;
    if (last?.wall === time) this.delivered.pop();
    this.delivered.push({ wall: time, x: this.input.x });
    this.delivered = this.delivered.filter(p => time - p.wall <= .10).slice(-16);
  }

  releaseTarget(position) {
    const { targets, committed } = this.anchors;
    const nearest = this.anchors.preview(position);
    if (nearest === committed) return committed;
    return nearest > committed ? targets.at(-1) : targets[0];
  }

  inertialTarget(_projected, velocity) {
    return velocity > 0 ? this.anchors.targets.at(-1) : this.anchors.targets[0];
  }

  release(wall, id, _requestedTarget, cancel = false) {
    if (id == null || this.owner !== id) return false;
    const before = this.sample(wall);
    const { targets, committed } = this.anchors;
    const { decayRate, speedLimit } = this.settings;
    const pointerClock = Number.isFinite(this.endInputTime) && this.delivered.length > 0;
    const rawV = cancel ? 0 : recentVelocity(
      pointerClock ? this.delivered : this.points,
      pointerClock ? this.endInputTime : wall,
      before.clipped,
    );
    const v = speedLimit == null ? rawV : clamp(rawV, -speedLimit, speedLimit);
    const projected = before.x + v / decayRate;
    const projectedX = clamp(projected, ...this.limits);
    const edge = this.inertialTarget(projectedX,v);
    const index = targets.indexOf(edge);
    const neighbor = targets[index + (v > 0 ? -1 : 1)] ?? edge;
    const captureDistance = Math.abs(edge - neighbor) / 2;
    const captureSpeed = decayRate * captureDistance;
    const fling = !cancel && Math.abs(v) > captureSpeed &&
      this.releaseTarget(projectedX) === edge && (edge - before.x) * v > 0;
    const target = cancel ? committed : fling ? edge : this.releaseTarget(before.x);
    const kind = fling ? "decay" : "spring", at = this.time(wall);

    this.owner = null;
    this.lastEvent = wall;
    this.quietSince = null;
    this.handoff = null;
    this.anchors.commit(target);
    this.segment = { kind, x: before.x, v, target, rate: decayRate, physics: this.physics, at };
    if (fling) {
      const toCapture = Math.log(Math.abs(v) / captureSpeed) / decayRate;
      const portion = (edge - before.x) * decayRate / v;
      const toEdge = portion < 1 ? -Math.log1p(-portion) / decayRate : Infinity;
      this.handoff = { at: at + Math.min(toEdge, toCapture), target, hard: toEdge <= toCapture };
    }
    this.emit({
      type: cancel ? "cancel" : "release", kind, wall, id, x: before.x, v, target,
      previousTarget: committed, releaseX: before.x, rawV, effectiveV: v, limit: speedLimit,
      projected, projectedX, captureDistance, decayRate, clock: pointerClock ? "pointer" : "runtime",
      before, after: { ...super.sample(wall), target },
    });
    return true;
  }

  advance(wall) {
    const h = this.handoff;
    if (!h || this.pausedAt !== null || this.time(wall) < h.at) return;
    this.handoff = null;
    const crossing = h.at + this.delay;
    const raw = evaluate(this.segment, h.at - this.segment.at);
    const before = super.sample(crossing);
    const x = h.hard ? h.target : before.x, v = h.hard ? 0 : before.v;
    this.segment = { kind: "spring", at: h.at, x, v, target: h.target, physics: this.physics };
    this.lastEvent = crossing;
    this.quietSince = null;
    this.emit({
      type: "decay_to_spring", kind: "spring", wall: crossing, target: h.target,
      reason: h.hard ? "hard-edge" : "capture-speed", rawX: raw.x, incomingV: raw.v,
      before, after: super.sample(crossing),
    });
  }

  sample(wall) {
    this.advance(wall);
    return super.sample(wall);
  }
  capture(wall, id, pointer, presented = null) {
    const accepted = super.capture(wall, id, pointer, presented);
    if (accepted) {
      this.handoff = null;
      this.delivered = [];
      this.endInputTime = null;
    }
    return accepted;
  }
  start(wall, kind, target, options = {}) {
    if (this.owner !== null || this.pausedAt !== null) return false;
    this.advance(wall);
    this.handoff = null;
    return super.start(wall, kind, target, options);
  }
  interrupt(wall) {
    const accepted = super.interrupt(wall);
    if (accepted) this.handoff = null;
    return accepted;
  }
  pause(wall) {
    this.advance(wall);
    return super.pause(wall);
  }
  settle(wall, options) {
    this.advance(wall);
    return this.handoff ? false : super.settle(wall, options);
  }
}
