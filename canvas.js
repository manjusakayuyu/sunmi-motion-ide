import {newId as browserUUID} from "./browser-id.js";
import { PropertyTransition } from "./property-transition.js";
import { MotionAnalytics } from "./analytics.js";
import { Matter, resolve } from "./motion.js";
import { bindPointer } from "./core/gesture.js";
import { bindGrabPointer } from "./ui.js";
import { edgeKind } from "./edge-snap.js";
import { coefficients } from "./core/physics.js";
import { Anchors } from "./core/spatial.js";
import { Controller } from "./core/controller.js";
import { LinearReorder } from "./reorder.js";
const now = () => performance.now() / 1000;
function followInput(observer,entry,event,t,x,y) {
  const {m,id}=entry;
  const before=observer?.recording && m.axis.owner===event.pointerId ? m.axis.sample(t) : null;
  m.move(t,event.pointerId,x,y);
  if(before) observer.event(id,{type:"direct_sample",wall:t,before,after:m.axis.sample(t),
    source:event.type,pointerId:event.pointerId,clientX:x,clientY:y,trusted:event.isTrusted});
}
export class Canvas {
  constructor(world, callbacks) {
    this.world = world;
    this.cb = callbacks;
    this.entries = new Map();
    this.active = new Set();
    this.inputGestures = new Map();
    this.pendingOrders = 0;
    this.analytics = new MotionAnalytics();
    this.events = [];
    this.samples = [];
    this.mode = "edit";
    this.paused = false;
    const frame = () => {
      if (this.mode === "live") this.draw(now(), true);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  log(id, e) {
    const gesture=this.inputGestures.get(id);
    const property = e.property ?? (e.group && e.channel === "position" ? "position" : null);
    if (property && ["capture","start","release","cancel"].includes(e.type)) {
      const cfg = e.property ? e : this.state.project.spatialGroups?.[e.group];
      if (cfg) {
        const direct = e.type === "capture";
        const state = e.type==="start" ? e.before : direct ? e.after : e;
        this.analytics.start(id,property,e.wall,state.x,state.v,direct ? null : (e.after?.target ?? e.target),
          cfg.omega,cfg.zeta,e.type,direct ? e.id : "spring",this.state.revision,gesture);
      }
    }
    this.observer?.event(id,e);
    this.events.push({ ...e, id, gesture, pointer:typeof e.id==="number" ? e.id : undefined, revision:this.state.revision });
    if (this.events.length > 500) this.events.shift();
  }
  input(entry, event, t, linked, type) {
    if (!entry.transition && !entry.group && !entry.o.behavior.targetMotion) return;
    this.log(entry.id, {type, wall:t, source:event.type, trusted:event.isTrusted, pointerId:event.pointerId, linked,
      clientX:event.clientX, clientY:event.clientY, buttons:event.buttons, pointerType:event.pointerType,
      sampleTime:event.timeStamp / 1000 || undefined});
  }
  moveAnchor(entry, event, wall) {
    const {m} = entry;
    for (const sample of [...event.getCoalescedEvents?.() ?? [],event]) {
      const {clientX:x,clientY:y} = sample;
      if (x === entry.pointer[0] && y === entry.pointer[1]) continue;
      entry.pointer = [x,y];
      const t=Math.max(m.axis.lastEvent,Math.min(wall,sample.timeStamp/1000));
      followInput(this.observer,entry,event,t,x,y);
      m.axis.recordInput?.(sample.timeStamp/1000);
    }
  }
  moveGroup(entry, event, wall) {
    const { id, m, group } = entry;
    const apply = (sample) => {
      const { clientX: x, clientY: y } = sample;
      if (x === entry.pointer[0] && y === entry.pointer[1]) return;
      entry.pointer = [x, y];
      const inputTime = Math.max(m.axis.lastEvent, Math.min(wall, sample.timeStamp / 1000));
      followInput(this.observer,entry,event,inputTime,x,y);
      const from = group.preview.indexOf(id);
      if (group.move(wall)) {
        this.log(id, {
          type: "slot_preview", group: group.id, input: event.type,
          originSlot: group.startOrder.indexOf(id), from,
          slot: group.preview.indexOf(id), position: m.axis.sample(wall).x / group.pitch,
          threshold: group.config.threshold, hysteresis: group.config.hysteresis,
          order: [...group.preview], wall,
        });
      }
    };
    for (const sample of event.getCoalescedEvents?.() ?? []) apply(sample);
    apply(event);
  }
  install(state, force = false) {
    if ((this.active.size || this.pendingOrders) && !force) {
      this.queued = state;
      return;
    }
    const previous = this.state,
      same = previous?.id === state.id;
    if (!same) {
      this.analytics = new MotionAnalytics();
      this.events = [];
      this.samples = [];
    }
    this.state = state;
    this.queued = null;
    const old = this.entries;
    this.entries = new Map();
    for (const x of old.values()) x.detach();
    this.world.replaceChildren();
    const p = state.project;
    const memberships = new Map();
    for (const [gid, config] of Object.entries(p.spatialGroups ?? {})) {
      const first = p.objects[config.order[0]];
      const group = new LinearReorder(
        gid,
        config,
        config.axis === "y" ? first.height : first.width,
      );
      for (const member of config.order) memberships.set(member, group);
      if (this.mode === "live") {
        group.marker = document.createElement("div");
        group.marker.className = "slot-marker";
        group.marker.hidden = true;
        group.marker.dataset.group = gid;
        this.world.append(group.marker);
      }
    }
    const add = (id) => {
      if (this.entries.has(id)) return;
      const o = resolve(p, id);
      const group = memberships.get(id),
        cfg = group?.config;
      if (group) {
        o.space = {
          axis: cfg.axis,
          min: 0,
          max: group.limit,
          elastic: 0,
          anchors: [0],
        };
        o.x = cfg.x;
        o.y = cfg.y;
      }
      if (o.parent) add(o.parent);
      const el = document.createElement("div"),
        surface = document.createElement("div"),
        label = document.createElement("span"),
        handle = document.createElement("i");
      el.className = "matter";
      el.classList.toggle(
        "passive",
        !o.behavior.rules.some((r) => r.event !== "cancel"),
      );
      el.dataset.id = id;
      el.setAttribute("aria-label", o.name);
      el.setAttribute("role", "button");
      el.tabIndex = 0;
      surface.className = "surface";
      label.className = "letter";
      handle.className = "resize";
      label.textContent = o.text;
      Object.assign(el.style, {
        left: o.x + "px",
        top: o.y + "px",
        width: o.width + "px",
        height: o.height + "px",
      });
      Object.assign(surface.style, {
        backgroundColor: o.kind === "text" ? "transparent" : o.color,
        borderRadius:
          o.kind === "circle"
            ? "50%"
            : (o.kind === "rectangle" ? 0 : o.radius) + "px",
        backgroundImage:
          o.material.surface === "satin"
            ? "linear-gradient(140deg,#ffffff45,transparent 55%,#0002)"
            : o.material.surface === "soft"
              ? "linear-gradient(160deg,#fff1,transparent 65%)"
              : "none",
      });
      const rgb = o.color
        .slice(1)
        .match(/../g)
        .map((s) => parseInt(s, 16));
      surface.style.setProperty(
        "--feedback-color",
        rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114 > 128
          ? "#000"
          : "#fff",
      );
      label.style.color =
        o.kind === "text"
          ? o.color
          : rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114 > 135
            ? "#161719"
            : "#fff";
      const outcome = document.createElement("span");
      outcome.className = "outcome";
      outcome.setAttribute("aria-live", "polite");
      el.append(surface, label, handle, outcome);
      (o.parent ? this.entries.get(o.parent).el : this.world).append(el);
      const prior = same && old.get(id);
      let m =
        prior &&
        Boolean(prior.transition) === Boolean(o.behavior.transition) &&
        JSON.stringify(prior.o.behavior.targetMotion) === JSON.stringify(o.behavior.targetMotion) &&
        (o.behavior.targetMotion?.kind!=="edgeInertia.v1" || JSON.stringify(prior.o.space)===JSON.stringify(o.space)) &&
        prior.group?.id === group?.id &&
        prior.group?.config.axis === cfg?.axis &&
        prior.m;
      if (m) {
        if (JSON.stringify(m.o.space) !== JSON.stringify(o.space)) {
          m.anchors = new Anchors({ targets: o.space.anchors });
          m.axis.limits = [
            o.space.min - o.space.elastic,
            o.space.max + o.space.elastic,
          ];
        }
        m.o = o;
        m.axis.physics = m.depth.physics = coefficients(
          1,
          o.physics.omega,
          o.physics.zeta,
        );
        m.configureMaterial(o);
      } else m = new Matter(o, (e) => this.log(id, e));
      if (group) {
        const physics = coefficients(1, cfg.omega, cfg.zeta);
        const target = group.target(id);
        if (!prior || prior.m !== m) {
          m.axis = new Controller({
            physics,
            x: target,
            limits: [0, group.limit],
            onEvent: (e) =>
              this.log(id, { ...e, channel: "position", group: group.id }),
          });
        } else {
          m.axis.physics = physics;
          m.axis.limits = [0, group.limit];
          if (m.axis.segment.target !== target) m.axis.retarget(now(), target);
        }
        group.controllers.set(id, m.axis);
        el.dataset.group = group.id;
      }
      if (this.paused) m.pause(now());
      const entry = { el, surface, outcome, m, o, id, group, last: null };
      this.entries.set(id, entry);
      if (o.behavior.transition) {
        if (prior?.transition) {
          prior.transition.configure(o,now());
          entry.transition = prior.transition;
        } else entry.transition = new PropertyTransition(o,e => this.log(id,e));
        if ("width" in o.behavior.transition.from || "height" in o.behavior.transition.from) el.classList.add("geometry-transition");
        const spec=o.behavior.transition;
        label.style.width = Math.min(spec.from.width ?? o.width,spec.to.width ?? o.width)+"px";
        label.style.height = Math.min(spec.from.height ?? o.height,spec.to.height ?? o.height)+"px";
      }
      let drag, linked = [];
      const bind = o.behavior.targetMotion?.kind === edgeKind ? bindGrabPointer : bindPointer;
      entry.detach = bind(el, {
        captureLost: (e) => {
          if (this.mode === "live") {
            const t = now();
            for (const p of [entry,...linked]) this.input(p,e,t,p!==entry,"input_capture_lost");
          }
        },
        down: (e) => {
          e.stopPropagation();
          if (this.paused && this.mode === "live") return false;
          this.cb.select(id, false);
          const rect = el.getBoundingClientRect();
          if (this.mode === "live") {
            linked = this.companions(entry);
            const participants = [entry,...linked];
            if (participants.some(p => this.active.has(p.id) || p.group?.member || p.m.axis.owner!==null)) return false;
            const t = now();
            this.observer?.humanInput();
            const gesture=browserUUID();
            for (const p of participants) {
              for(const member of p.group?.order ?? [p.id]) this.inputGestures.set(member,gesture);
              if (!p.m.down(t,e.pointerId,e.clientX,e.clientY,
                {x:e.clientX-rect.left,y:e.clientY-rect.top},p.last)) return false;
              p.m.axis.recordInput?.(e.timeStamp/1000);
              if (p.o.behavior.targetMotion) p.pointer=[e.clientX,e.clientY];
              if (p.group) {
                p.group.begin(p.id,t);
                p.pointer=[e.clientX,e.clientY];
              }
              this.active.add(p.id);
              this.input(p,e,t,p!==entry,"input_down");
            }
          } else if (group) return false;
          else
            drag = {
              x: e.clientX,
              y: e.clientY,
              resize: e.target === handle,
              base: this.state.revision,
              w: o.width,
              h: o.height,
            };
          this.active.add(id);
          if (this.mode === "live") this.draw(now());
          return true;
        },
        move: (e) => {
          if (this.mode === "live") {
            const t = now();
            for (const p of [entry,...linked]) this.input(p,e,t,p!==entry,"input_move");
            if (group) for(const p of [entry,...linked]) this.moveGroup(p,e,t);
            else {
              const box = el.getBoundingClientRect();
              for(const p of [entry,...linked]) {
                if (p.o.behavior.targetMotion) { this.moveAnchor(p,e,t); continue; }
                if (p.transition) for (const s of e.getCoalescedEvents?.() ?? [])
                  p.m.gesture.move(e.pointerId,s.clientX,s.clientY);
                p.m.move(t, e.pointerId, e.clientX, e.clientY, {
                  x: e.clientX - box.left, y: e.clientY - box.top,
                });
              }
            }
            this.draw(t);
            return;
          }
          if (!drag) return;
          const dx = Math.round(e.clientX - drag.x),
            dy = Math.round(e.clientY - drag.y);
          drag.patch = drag.resize
            ? {
                width: Math.max(8, drag.w + dx),
                height: Math.max(8, drag.h + dy),
              }
            : { x: o.x + dx, y: o.y + dy };
          for (const [k, v] of Object.entries(drag.patch))
            el.style[{ x: "left", y: "top" }[k] ?? k] = v + "px";
        },
        end: (e, cancel) => {
          if (this.mode === "live") {
            const rect = el.getBoundingClientRect(),
              inside =
                e.clientX >= rect.left &&
                e.clientX <= rect.right &&
                e.clientY >= rect.top &&
                e.clientY <= rect.bottom;
            const t = now();
            const orders = [];
            for (const p of [entry,...linked]) {
              this.input(p,e,t,p!==entry,cancel ? "input_cancel" : "input_up");
              if (p.group && !cancel) this.moveGroup(p,e,t);
              if (p.o.behavior.targetMotion && !cancel) {
                this.moveAnchor(p,e,t);
                if(p.m.axis.recordInput)p.m.axis.endInputTime=e.timeStamp/1000;
              }
              if (p.transition && !cancel) {
                for (const s of e.getCoalescedEvents?.() ?? []) p.m.gesture.move(e.pointerId,s.clientX,s.clientY);
                p.m.gesture.move(e.pointerId,e.clientX,e.clientY);
              }
              const change = p.group?.finish(t,cancel);
              const action = p.m.end(t,e.pointerId,cancel,inside,change?.target);
              if (p.transition && action==="toggle") p.transition.toggle(t);
              if (change && !cancel && change.before.some((k,i)=>k!==change.after[i]))
                orders.push({gid:p.group.id, expected:{...p.group.config,order:change.before}, order:change.after});
              for(const member of p.group?.order ?? [p.id]) this.inputGestures.delete(member);
              this.active.delete(p.id);
            }
            linked = [];
            if (orders.length) {
              this.pendingOrders++;
              this.cb.reorder(state.id,orders,state.revision)
                .finally(() => {
                  this.pendingOrders--;
                  if (!this.active.size && !this.pendingOrders)
                    this.install(this.queued ?? this.state);
                });
            }
            this.draw(t);
          } else if (!cancel && drag?.patch)
            this.cb.patch(id, drag.patch, drag.base);
          else if (drag?.patch)
            Object.assign(el.style, {
              left: o.x + "px",
              top: o.y + "px",
              width: o.width + "px",
              height: o.height + "px",
            });
          this.active.delete(id);
          drag = null;
          if (!this.active.size && this.queued)
            queueMicrotask(() => {
              if (this.queued && !this.active.size) this.install(this.queued);
            });
        },
      });
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter") this.cb.select(id, true);
      });
    };
    for (const id of Object.keys(p.objects).sort(
      (a, b) => (p.objects[a].layer ?? 0) - (p.objects[b].layer ?? 0),
    ))
      add(id);
    this.select(this.selected);
    this.draw(now());
    document.querySelector("#empty").hidden = this.entries.size > 0;
    this.world.parentElement.style.backgroundColor = p.background;
  }
  companions(entry, enabled=this.synchronized) {
    if (!enabled) return [];
    const entries = [...this.entries.values()];
    if (entry.transition) {
      const shape = ({kind,anchor,from,to}) => JSON.stringify([kind,anchor,from,to]);
      return entries.filter(p => p !== entry && p.transition && shape(p.transition.spec)===shape(entry.transition.spec));
    }
    const g = entry.group;
    if (!g) return [];
    const slot = g.order.indexOf(entry.id);
    return entries.filter(p => p.group && p.group!==g && p.group.order[slot]===p.id &&
      p.group.pitch===g.pitch && p.group.order.length===g.order.length && p.group.config.axis===g.config.axis &&
      p.group.config.kind===g.config.kind && p.group.config.mode===g.config.mode &&
      p.group.config.threshold===g.config.threshold && p.group.config.hysteresis===g.config.hysteresis);
  }
  switch(mode) {
    if (this.active.size || this.pendingOrders) return false;
    this.mode = mode;
    this.paused = false;
    this.world.classList.toggle("live", mode === "live");
    if (this.state) {
      const state = this.state;
      this.state = null;
      this.install(state);
    }
    return true;
  }
  pause() {
    if (this.active.size || this.pendingOrders) return false;
    this.paused = !this.paused;
    const t = now();
    if(this.paused) this.analytics.interrupt();
    for (const { m, group, id, transition } of this.entries.values()) {
      if(transition) for(const c of transition.controllers.values()) this.paused ? c.pause(t) : c.resume(t);
      if (this.paused) m.pause(t);
      else {
        m.resume(t);
        if (transition) transition.configure(m.o,t);
        if (group && m.axis.segment.target !== group.target(id))
          m.axis.retarget(t, group.target(id));
      }
    }
    this.draw(t);
    return true;
  }
  select(id) {
    this.selected = id;
    for (const [k, { el }] of this.entries)
      el.classList.toggle("selected", k === id);
  }
  draw(t, recordFrame = false) {
    for (const [id, e] of this.entries) {
      const { o, m, el, surface } = e,
        s = m.sample(t);
      e.last = s;
      const g = e.group;
      let measured = s, propertyMoving = false;
      const presentation = this.presentation?.get(g ? "group/"+g.id : "object/"+id);
      if (e.transition || presentation) {
        const frame = e.transition && this.mode==="live" ? e.transition.frame(t,o) : null;
        if (frame) {
          measured=Object.values(frame.channels)[0];
          propertyMoving=[...e.transition.controllers.values()].some(c=>c.segment.kind!=="hold");
        }
        el.style.left = ((frame?.left ?? o.x)+(presentation?.dx ?? 0))+"px";
        el.style.top = ((frame?.top ?? o.y)+(presentation?.dy ?? 0))+"px";
        el.style.width = (frame?.width ?? o.width)+"px";
        el.style.height = (frame?.height ?? o.height)+"px";
        if(frame && recordFrame && !this.paused) for(const [k,sample] of Object.entries(frame.channels)) {
          this.analytics.frame(id,k,t,sample,e.transition.controllers.get(k).segment.kind==="hold",null);
        }
      }
      if(g && recordFrame && !this.paused)
        this.analytics.frame(id,"position",t,s,m.axis.segment.kind==="hold",m.axis.owner);
      const offset = this.mode === "live" ? s.x : g ? g.target(id) : 0;
      if (g) {
        el.style.zIndex = g.member === id ? "2" : "";
        el.dataset.slot =
          this.state.project.spatialGroups[g.id].order.indexOf(id);
        el.dataset.previewSlot = g.preview.indexOf(id);
        if (g.marker) {
          g.marker.hidden = !g.member || g.config.mode !== "release";
          if (g.member === id && !g.marker.hidden) {
            const target = g.target(id);
            Object.assign(g.marker.style, {
              top: o.y + (o.space.axis === "y" ? target : 0) + "px",
              left: o.x + (o.space.axis === "x" ? target : 0) + "px",
              width: o.width + "px",
              height: o.height + "px",
              borderRadius: o.radius + "px",
            });
          }
        }
      }
      el.style.transform =
        o.space.axis === "x"
          ? "translateX(" + offset + "px)"
          : "translateY(" + offset + "px)";
      surface.style.clipPath = s.clip;
      surface.style.transform = s.scale === 1 ? "" : "scale(" + s.scale + ")";
      surface.style.setProperty("--feedback-opacity", String(s.light));
      const outcome =
        this.mode === "live" && !["idle", "contact"].includes(s.state)
          ? s.state
          : "";
      if (e.outcome.textContent !== outcome) e.outcome.textContent = outcome;
      Object.assign(el.dataset, {
        x: s.x,
        phase: s.owner!=null?"direct":m.axis.segment.kind,
        depth: s.depth,
        owner: s.owner ?? "",
        outcome: s.state,
        target: s.target ?? "",
        revision: this.state.revision,
      });
      if ((g && m.axis.segment.kind !== "hold") || propertyMoving) m.enabled = true;
      if (recordFrame && this.mode === "live" && m.enabled && !this.paused) {
        if (
          !propertyMoving && s.owner === null &&
          m.axis.segment.kind === "hold" &&
          m.depth.segment.kind === "hold" &&
          m.feedback.segment.kind === "hold"
        )
          m.enabled = false;
        this.samples.push({
          id,
          t,
          x: measured.x,
          v: measured.v,
          a: measured.a,
          target: measured.target,
          owner: s.owner ?? "spring",
          depth: s.depth,
          revision: this.state.revision,
        });
        if (this.samples.length > 3000) this.samples.splice(0, 300);
      }
    }
    if (recordFrame && !this.paused) this.observer?.frame(t);
  }
  snapshot(id) {
    return {
      project: this.state.id,
      revision: this.state.revision,
      object: id,
      type: "Runtime · browser rAF",
      analytics: this.analytics.forObject(id),
      samples: this.samples
        .filter((s) => s.id === id && s.revision === this.state.revision)
        .slice(-600),
      events: this.events
        .filter((e) => e.id === id && e.revision === this.state.revision)
        .slice(-120),
    };
  }
}
