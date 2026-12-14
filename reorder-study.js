import { LinearReorder } from "./reorder.js";
import { Controller } from "./core/controller.js";
import { coefficients } from "./core/physics.js";
export function reorderTrial(object) {
  const { id, config, member } = object.spatialGroup;
  const length = config.axis === "y" ? object.height : object.width;
  const group = new LinearReorder(id, config, length);
  const physics = coefficients(1, config.omega, config.zeta);
  const events = [],
    groupFrames = [],
    samples = [];
  for (const k of config.order)
    group.controllers.set(
      k,
      new Controller({ physics, x: group.target(k), limits: [0, group.limit] }),
    );
  const axis = group.controllers.get(member),
    start = group.target(member);
  const destination = start < group.limit / 2 ? group.limit : 0;
  function record(t, phase) {
    groupFrames.push({
      t,
      phase,
      committed: [...group.order],
      preview: [...group.preview],
      positions: Object.fromEntries(
        [...group.controllers].map(([k, c]) => [k, c.sample(t).x]),
      ),
    });
  }
  record(0, "rest");
  axis.capture(0, 1, start);
  group.begin(member, 0);
  for (let i = 1; i <= 30; i++) {
    const t = i / 120;
    axis.follow(t, 1, start + ((destination - start) * i) / 30);
    if (group.move(t))
      events.push({
        id: member,
        type: "slot_preview",
        wall: t,
        order: [...group.preview],
      });
  }
  record(0.45, "preview");
  const result = group.finish(0.45, false);
  axis.release(0.45, 1, result.target);
  events.push({
    id: member,
    type: "order_commit",
    wall: 0.45,
    order: result.after,
  });
  record(0.45, "release");
  for (let i = 0; i <= 180; i++) {
    const t = 0.45 + i / 120;
    const { x, v, a } = axis.sample(t);
    samples.push({ t, x, v, a });
  }
  record(1.95, "end-of-window");
  return {
    type: "Analytical · scripted group input",
    units: ["s", "px", "px/s", "px/s²"],
    samples,
    events,
    groupFrames,
  };
}
