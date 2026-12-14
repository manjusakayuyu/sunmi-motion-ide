export const $ = (id) => document.getElementById(id);

export function bindGrabPointer(element, handlers) {
  const doc = element.ownerDocument, view = doc.defaultView;
  const binding = new AbortController();
  let gesture = null;

  function finish(event, cancelled) {
    if (!gesture || event.pointerId !== gesture.id) return;
    const {id, listeners} = gesture;
    gesture = null;
    listeners.abort();
    try {
      handlers.end(event, cancelled);
    } finally {
      if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
    }
  }
  function cancel(reason) {
    if (gesture) finish({type:reason, pointerId:gesture.id}, true);
  }
  function capture(id) {
    try { element.setPointerCapture(id); }
    catch (err) {
      if (err.name !== "NotFoundError" && err.name !== "InvalidStateError") throw err;
    }
  }
  function down(event) {
    if (gesture || event.button !== 0 || !handlers.down(event)) return;
    const id = event.pointerId, listeners = new AbortController();
    gesture = {id, listeners};
    const opt = {capture:true, signal:listeners.signal};
    let lastPressed = event;
    function finishMouse(source, position, signal) {
      finish({type:source, pointerId:id, clientX:position.clientX, clientY:position.clientY,
        timeStamp:signal.timeStamp, isTrusted:signal.isTrusted, pointerType:"mouse", buttons:signal.buttons}, false);
    }
    view.addEventListener("pointermove", e => {
      if (e.pointerId !== id) return;
      if (e.pointerType === "mouse" && !(e.buttons & 1)) {
        finishMouse("buttons-released", lastPressed, e);
        return;
      }
      lastPressed = e;
      handlers.move(e);
      if (!element.hasPointerCapture(id) && !e.target.hasPointerCapture?.(id)) capture(id);
    }, opt);
    view.addEventListener("pointerup", e => finish(e, false), opt);
    view.addEventListener("pointercancel", e => finish(e, true), opt);
    if (event.pointerType === "mouse") {
      view.addEventListener("mouseup", e => {
        if (e.button === 0 && !e.sourceCapabilities?.firesTouchEvents)
          finishMouse("mouseup", e, e);
      }, opt);
    }
    element.addEventListener("lostpointercapture", e => {
      if (e.pointerId === id && e.target === element) handlers.captureLost(e);
    }, opt);
    view.addEventListener("blur", () => cancel("blur"), {signal:listeners.signal});
    view.addEventListener("pagehide", () => cancel("pagehide"), opt);
    doc.addEventListener("visibilitychange", () => {
      if (doc.hidden) cancel("hidden");
    }, opt);
    capture(id);
  }
  element.addEventListener("pointerdown", down, {signal:binding.signal});
  return () => {cancel("detach"); binding.abort();};
}

export function element(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}
export function choice(values, current) {
  const s = element("select");
  for (const v of values) {
    const opt = element("option", "", v);
    opt.value = v;
    s.append(opt);
  }
  s.value = current ?? values[0];
  return s;
}
export function button(label, action) {
  const b = element("button", "", label);
  b.type = "button";
  b.onclick = action;
  return b;
}
export function hint(text) {
  return element("p", "hint", text);
}
export {call} from "./browser-store.js";
export function ask(title, label, initial, options) {
  const d = $("dialog"),
    field = options ? choice(options, initial) : element("input");
  field.required = true;
  field.value = initial;
  $("dialogTitle").textContent = title;
  $("dialogLabel").replaceChildren(label, field);
  d.returnValue = "";
  d.showModal();
  field.focus();
  if (!options) field.select();
  return new Promise((resolve) =>
    d.addEventListener(
      "close",
      () => resolve(d.returnValue === "ok" ? field.value.trim() : null),
      { once: true },
    ),
  );
}
export function initLayout() {
  const root = document.documentElement,
    defaults = { left: 210, right: 306, bottom: 205 };
  const save = (key, value) => {
    localStorage.setItem("motion-layout-" + key, value);
    root.style.setProperty("--" + key, value + "px");
    if (key === "left") $("showLeft").hidden = value > 0;
    if (key === "right") $("showRight").hidden = value > 0;
  };
  for (const [key, normal] of Object.entries(defaults)) {
    const stored = localStorage.getItem("motion-layout-" + key);
    if (stored !== null) save(key, Number(stored));
    const grip = $(key + "Grip");
    grip.onpointerdown = (e) => {
      grip.setPointerCapture(e.pointerId);
      const move = (e) =>
        save(
          key,
          Math.round(
            key === "bottom"
              ? Math.max(
                  42,
                  Math.min(innerHeight * 0.65, innerHeight - e.clientY - 25),
                )
              : Math.max(
                  125,
                  Math.min(
                    innerWidth * 0.42,
                    key === "left" ? e.clientX : innerWidth - e.clientX,
                  ),
                ),
          ),
        );
      grip.onpointermove = move;
      grip.onpointerup = grip.onpointercancel = () => {
        grip.onpointermove = null;
      };
    };
    if (key !== "bottom") {
      const word = key === "left" ? "Left" : "Right";
      $("hide" + word).onclick = () => save(key, 0);
      $("show" + word).onclick = () => save(key, normal);
    }
  }
  $("layoutReset").onclick = () =>
    Object.entries(defaults).forEach(([k, v]) => save(k, v));
  $("toggleBottom").onclick = () =>
    save(
      "bottom",
      document.querySelector(".bottom").clientHeight < 50 ? 205 : 42,
    );
}
