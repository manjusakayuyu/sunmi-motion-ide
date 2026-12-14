export class LinearReorder {
  constructor(id, config, length) {
    this.id = id;
    this.config = config;
    this.pitch = length + config.gap;
    this.limit = this.pitch * (config.order.length - 1);
    this.order = [...config.order];
    this.preview = [...this.order];
    this.member = null;
    this.controllers = new Map();
  }
  begin(id, t) {
    this.member = id;
    this.startOrder = [...this.order];
    this.preview = [...this.order];
    if (this.config.kind === "linearReorder.v2") {
      this.originSlot = this.order.indexOf(id);
      this.lastPosition = this.controllers.get(id).sample(t).x / this.pitch;
    }
  }
  target(id, order = this.preview) {
    return order.indexOf(id) * this.pitch;
  }
  redirect(t, ids, except) {
    for (const [i, id] of ids.entries()) {
      if (id === except) continue;
      const c = this.controllers.get(id),
        target = i * this.pitch;
      if (c.segment.target !== target) c.retarget(t, target);
    }
  }
  resolveSlot(position, previous) {
    const { threshold, hysteresis } = this.config;
    let slot = previous;
    if (this.config.kind === "linearReorder.v2") {
      const step = Math.sign(position - this.lastPosition);
      this.lastPosition = position;
      if (!step) return slot;
      while (slot + step >= 0 && slot + step < this.order.length) {
        const edge = Math.min(slot, slot + step);
        const outward = edge >= this.originSlot ? 1 : -1;
        const near = outward > 0 ? edge : edge + 1;
        const distance = outward === step ? threshold : threshold - hysteresis;
        const boundary = near + outward * distance;
        if ((position - boundary) * step < -1e-6) break;
        slot += step;
      }
      return slot;
    }
    while (
      slot < this.order.length - 1 &&
      position > slot + threshold + hysteresis
    )
      slot++;
    while (slot > 0 && position < slot - 1 + threshold - hysteresis) slot--;
    return slot;
  }
  move(t) {
    const id = this.member;
    const position = this.controllers.get(id).sample(t).x / this.pitch;
    const previous = this.preview.indexOf(id);
    const slot = this.resolveSlot(position, previous);
    if (slot === previous) return false;
    const ids = this.startOrder.filter((k) => k !== id);
    ids.splice(slot, 0, id);
    this.preview = ids;
    if (this.config.mode === "live") this.redirect(t, ids, id);
    return true;
  }
  finish(t, cancel) {
    const before = this.startOrder,
      id = this.member;
    this.order = [...(cancel ? before : this.preview)];
    this.preview = [...this.order];
    this.redirect(t, this.order, id);
    this.member = null;
    this.startOrder = null;
    return { before, after: [...this.order], target: this.target(id) };
  }
}
