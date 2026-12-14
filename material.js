import { permits, materialFrame } from "./core/material.js";
import { clamp } from "./core/spatial.js";
import { spring } from "./core/analytic.js";

function perimeter(o) {
  const w = o.width,
    h = o.height;
  const radius = o.kind === "rectangle" ? 0 : Math.min(o.radius, w / 2, h / 2);
  const rx = o.kind === "circle" ? w / 2 : radius,
    ry = o.kind === "circle" ? h / 2 : radius;
  const points = [];
  let length = 0;
  function point(x, y, nx, ny) {
    if (points.length) {
      const last = points.at(-1),
        delta = Math.hypot(last.x - x, last.y - y);
      if (delta < 1e-7) return;
      length += delta;
    }
    points.push({ x, y, nx, ny, s: length });
  }
  const corners = [
    [w - rx, ry],
    [w - rx, h - ry],
    [rx, h - ry],
    [rx, ry],
  ];
  const starts = [
    [rx, 0],
    [w, ry],
    [w - rx, h],
    [0, h - ry],
  ];
  const ends = [
    [w - rx, 0],
    [w, h - ry],
    [rx, h],
    [0, ry],
  ];
  for (let i = 0; i < 4; i++) {
    const angle = ((i - 1) * Math.PI) / 2;
    const [ax, ay] = starts[i],
      [bx, by] = ends[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 4));
    for (let n = 0; n < steps; n++)
      point(
        ax + ((bx - ax) * n) / steps,
        ay + ((by - ay) * n) / steps,
        Math.cos(angle),
        Math.sin(angle),
      );
    if (!rx || !ry) continue;
    const count = Math.max(6, Math.ceil((Math.PI * Math.max(rx, ry)) / 6));
    for (let n = 0; n < count; n++) {
      const a = angle + (Math.PI * n) / (2 * count),
        c = Math.cos(a),
        s = Math.sin(a);
      const norm = Math.hypot(c / rx, s / ry);
      point(
        corners[i][0] + rx * c,
        corners[i][1] + ry * s,
        c / rx / norm,
        s / ry / norm,
      );
    }
  }
  length += Math.hypot(
    points.at(-1).x - points[0].x,
    points.at(-1).y - points[0].y,
  );
  return { points, length };
}
function projectContact(points, x, y) {
  let best = Infinity,
    arc = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length],
      dx = b.x - a.x,
      dy = b.y - a.y;
    const fraction = clamp(
      ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy),
      0,
      1,
    );
    const distance =
      (a.x + fraction * dx - x) ** 2 + (a.y + fraction * dy - y) ** 2;
    if (distance < best - 1e-8) {
      best = distance;
      arc = a.s + fraction * Math.hypot(dx, dy);
    }
  }
  return arc;
}
export class DirectionalBoundary {
  constructor(o) {
    Object.assign(this, perimeter(o));
    this.width = o.width;
    this.height = o.height;
    this.span = Math.min(
      this.length * 0.17,
      Math.max(12, Math.min(o.width, o.height) * 0.27),
    );
    this.weights = [];
    this.at = 0;
    this.arc = null;
  }
  weight(i, time, physics) {
    const w = this.weights[i];
    if (!w) return { x: 0, v: 0 };
    if (w.x === w.target && w.v === 0) return w;
    return spring(w.x, w.v, w.target, Math.max(0, time - this.at), physics);
  }
  touch(time, x, y, physics, atRest) {
    const arc = projectContact(this.points, x, y);
    if (this.arc !== null && Math.abs(this.arc - arc) < 0.05 && !atRest) return;
    this.arc = arc;
    this.weights = this.points.map((p, i) => {
      const delta = Math.abs(arc - p.s),
        distance = Math.min(delta, this.length - delta);
      const u = Math.min(1, distance / this.span),
        target = (1 - u * u) ** 2;
      const current = atRest
        ? { x: target, v: 0 }
        : this.weight(i, time, physics);
      return { x: current.x, v: current.v, target };
    });
    this.at = time;
  }
  clip(depth, time, physics) {
    if (depth < 0.001 || !this.weights.length) return "";
    const points = this.points,
      n = points.length;
    const d = points.map(
      (_, i) => depth * clamp(this.weight(i, time, physics).x, 0, 1),
    );
    const vertex = (index, offset) => {
      const p = points[(index + n) % n];
      return (
        (p.x + p.nx * offset).toFixed(3) +
        " " +
        (p.y + p.ny * offset).toFixed(3)
      );
    };
    const gap = d.findIndex((x) => x < 0.002);
    if (gap < 0)
      return 'path("M ' + d.map((v, i) => vertex(i, -v)).join(" L ") + ' Z")';
    const cuts = [];
    let run = [];
    for (let j = 1; j <= n; j++) {
      const i = (gap + j) % n;
      if (d[i] >= 0.002) {
        if (!run.length) run.push((i + n - 1) % n);
        run.push(i);
      } else if (run.length) {
        run.push(i);
        const inner = run.map((k) => vertex(k, -d[k]));
        const outer = run.reverse().map((k) => vertex(k, 2));
        cuts.push("M " + inner.concat(outer).join(" L ") + " Z");
        run = [];
      }
    }
    return cuts.length
      ? 'path(evenodd, "M -4 -4 H ' +
          (this.width + 4) +
          " V " +
          (this.height + 4) +
          " H -4 Z " +
          cuts.join(" ") +
          '")'
      : "";
  }
}
export function depthLimit(o) {
  const { permit, budget } = o.material;
  if (!Object.hasOwn(permits, permit))
    throw new RangeError("Unsupported material permit: " + permit);
  return Math.min(permits[permit], budget, o.height * 0.15, o.width * 0.1);
}
export function paintMaterial(o, rawDepth, feedback, direction, time, physics) {
  const permit = o.material.permit;
  const depth = clamp(rawDepth, 0, depthLimit(o));
  const frame = { depth, scale: 1, light: 0, clip: "" };
  switch (permit) {
    case "DF-0":
      frame.light = clamp(feedback, 0, 1) * 0.3 * (o.material.feedback ?? 0.6);
      break;
    case "DF-1":
      frame.scale = 1 - (2 * depth) / Math.min(o.width, o.height);
      break;
    case "DF-2": {
      if (depth <= 0.001) break;
      const { boundary } = materialFrame(
        permit,
        depth,
        0.5,
        o.width,
        o.height,
        o.material.budget,
      );
      frame.clip =
        "polygon(" +
        boundary.top.map(([x, y]) => x + "px " + y + "px").join(",") +
        ",100% 100%,0 100%)";
      break;
    }
    case "DF-3":
      frame.clip = direction.clip(depth, time, physics);
      break;
  }
  return frame;
}
