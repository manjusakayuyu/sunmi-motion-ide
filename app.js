import {newId as browserUUID} from "./browser-id.js";
import {setupLibrary} from "./library.js";
import { $, element, ask, button, hint, call, initLayout } from "./ui.js";
import { ContinuityPanel } from "./continuity.js";
import { PersonalityPanel } from "./personality.js";
import { Canvas } from "./canvas.js";
import { inspector, behaviorEditor } from "./editors.js";

const kinds = [
  "rectangle",
  "roundedRectangle",
  "circle",
  "text",
  "container",
  "card",
];
let state,
  selected = null,

  projects = [],
  studies = [],
  reviews = [],
  history = [],
  studyId = null,
  bottom = "behavior",

  loading = false,
  transition = 0;
const dirtyEditors = new Set();
for (const area of ["inspector", "behaviorBody"])
  $(area).addEventListener("input", () => dirtyEditors.add(area));
const status = (text) => {
  $("status").textContent = text;
};
const guard =
  (fn) =>
  async (...args) => {
    try {
      return await fn(...args);
    } catch (e) {
      status(e.message);
      return null;
    }
  };
window.addEventListener("unhandledrejection", (e) => {
  status(e.reason.message || String(e.reason));
  e.preventDefault();
});
window.addEventListener("error", (e) => status(e.message));
let orderWrites = Promise.resolve();
const orderReceipts = new Map();
const canvas = new Canvas($("world"), {
  select: (id, inspect) => select(id, inspect),
  reorder: (pid, orders, base) => {
    orderWrites = orderWrites
      .then(async () => {
        try {
          const current = await call(query("project", pid));
          const own = orderReceipts.get(pid) ?? [];
          const intervening = current.revision - base;
          if (
            intervening < 0 ||
            intervening > own.length ||
            own.filter((r) => r > base && r <= current.revision).length !==
              intervening ||
            orders.some(({gid,expected}) => JSON.stringify(current.project.spatialGroups?.[gid]) !== JSON.stringify(expected))
          )
            throw new Error("排列关系已变更，已重新载入");
          const receipt = await call("edit", {
            pid,
            base: current.revision,
            kind: "edit",
            command: browserUUID(),
            ops: orders.map(({gid,order})=>({op:"set",path:"spatialGroups/"+gid+"/order",value:order})),
          });
          orderReceipts.set(pid, [...own, receipt.revision].slice(-128));
          if (state.id === pid) status("排列已提交 · r" + receipt.revision);
        } catch (error) {
          if (state.id === pid) status(error.message);
        } finally {
          if (state.id === pid) await refresh(pid);
        }
      })
      .catch((error) => status(error.message));
    return orderWrites;
  },
  patch: (id, fields, base) =>
    command(
      Object.entries(fields).map(([k, v]) => ({
        op: "set",
        path: "objects/" + id + "/" + k,
        value: v,
      })),
      base,
    ),
});
const continuity = new ContinuityPanel(canvas);
const research = new PersonalityPanel(canvas,select);
const query = (path, pid = state.id) =>
  path + "?pid=" + encodeURIComponent(pid);
function chooseSide(which) {
  $("agent").hidden = which !== "agent";
  $("inspector").hidden = which !== "inspector";
  $("agentTab").classList.toggle("active", which === "agent");
  $("inspectTab").classList.toggle("active", which === "inspector");
}
function chooseBottom(which) {
  if (bottom==="personality" && which!=="personality") research.leave();
  if (bottom==="continuity" && which!=="continuity") continuity.leave();
  bottom = which;
  for (const el of document.querySelectorAll("[data-bottom]")) {
    const on = el.dataset.bottom === which;
    el.classList.toggle("active", on);
    $(el.dataset.bottom).hidden = !on;
  }
  if (which === "continuity") continuity.open();
  if (which === "changes") renderChanges();
  if (which === "timeline") plot();
  if (which === "personality") {
    research.draw();
    const entry = canvas.entries.get(selected) ?? [...canvas.entries.values()].find(e=>e.transition || e.group);
    if(entry) select(entry.id,true);
  }
}
$("agentTab").onclick = () => chooseSide("agent");
$("inspectTab").onclick = () => chooseSide("inspector");
for (const el of document.querySelectorAll("[data-bottom]"))
  el.onclick = () => chooseBottom(el.dataset.bottom);
function select(id, inspect) {
  if (id !== selected) dirtyEditors.clear();
  selected = id;
  canvas.select(id);
  $("selection").textContent = id ?? "";
  if (inspect) chooseSide("inspector");
  for (const el of $("tree").children)
    el.classList.toggle("selected", el.dataset.id === id);
  if (!dirtyEditors.has("inspector"))
    inspector(state, id, command, duplicate, remove);
  if (!dirtyEditors.has("behaviorBody")) behaviorEditor(state, id, command);
}
async function list() {
  projects = await call("projects");
  $("projects").replaceChildren();
  for (const p of projects.filter(p=>p.route!=="asset-bridge")) {
    const option = element("option", "", (p.source ? "↳ " : "") + p.title);
    option.value = p.id;
    $("projects").append(option);
  }
  if (state) $("projects").value = state.id;
}
function render() {
  const p = state.project,
    ids = Object.keys(p.objects);
  if (!ids.includes(selected)) {
    dirtyEditors.clear();
    selected = ids[0] ?? null;
  }
  $("crumb").textContent = p.title;
  $("rev").textContent = "r" + state.revision;
  $("objectCount").textContent = ids.length + " 个对象";
  $("bg").value = p.background;
  const tree = $("tree");
  tree.replaceChildren();
  const icons = {
    rectangle: "▭",
    roundedRectangle: "▢",
    circle: "○",
    text: "T",
    container: "⊞",
    card: "▤",
  };
  const branch = (parent, depth) => {
    for (const id of ids.filter((id) => p.objects[id].parent === parent)) {
      const o = p.objects[id],
        b = button(icons[o.kind] + "　" + o.name, () => select(id, true));
      b.dataset.id = id;
      b.style.paddingLeft = 8 + depth * 12 + "px";
      tree.append(b);
      branch(id, depth + 1);
    }
  };
  branch(null, 0);
  if (!ids.length) tree.append(hint("尚无对象"));
  const defs = $("definitions");
  defs.replaceChildren();
  for (const [section, label] of [
    ["profiles", "物理"],
    ["materials", "材质"],
    ["behaviors", "行为"],
  ]) {
    for (const k of Object.keys(p[section]))
      defs.append(button(label + "　" + k, () => definition(section, k)));
    defs.append(
      button("＋ " + label + "定义", () => definition(section, null)),
    );
  }
  $("assets").replaceChildren();
  for (const s of studies)
    $("assets").append(
      button("研究　" + s.id.slice(0, 8), () => {
        studyId = s.id;
        $("studyList").value = studyId;
        chooseBottom("timeline");
      }),
    );

  for (const p of projects.filter((p) => p.source === state.id))
    $("assets").append(button("候选　" + p.title, () => open(p.id)));
  $("componentLab").hidden=!p.componentStudies?.trial;
  $("componentLab").href="./component.html#"+state.id;
  $("microLab").hidden=!p.microStudies?.trial;
  $("microLab").href="./micro.html#"+state.id;
  $("orchestrationLab").hidden=!p.orchestrationStudies?.trial;
  $("orchestrationLab").href="./orchestration.html#"+state.id;
  $("distanceLab").hidden=!p.distanceStudies?.trial;
  $("distanceLab").href="./distance.html#"+state.id;
  document.body.dataset.pid=state.id;
  canvas.install(state);
  continuity.bind();
  select(selected, false);
  renderChanges();
}
async function loadExtras(pid) {
  const [h, r, st] = await Promise.all(
    ["history", "reviews", "studies"].map((path) => call(query(path, pid))),
  );
  if (state.id !== pid) return;
  history = h;
  reviews = r;
  studies = st;
  if (!studies.some((s) => s.id === studyId)) studyId = studies[0]?.id;
  $("studyList").replaceChildren(
    ...studies.map((s) => {
      const opt = element(
        "option",
        "",
        (s.replayOf ? "复跑 · " : "研究 · ") + s.id.slice(0, 8),
      );
      opt.value = s.id;
      return opt;
    }),
  );
  if (studyId) $("studyList").value = studyId;
  renderChanges();
  plot();
}
async function refresh(pid = state.id) {
  const next = await call(query("project", pid));
  if (state.id !== pid || next.revision < state.revision) return;
  if (next.revision !== state.revision) {
    state = next;
    render();
  }
  await list();
  await loadExtras(pid);
}
async function open(pid) {
  if (canvas.active.size || canvas.pendingOrders) {
    $("projects").value = state.id;
    status("请先结束当前手势");
    return;
  }
  const token = ++transition;
  const next = await call(query("project", pid));
  if (token !== transition) return;
  dirtyEditors.clear();
  state = next;
  selected = null;
  history = [];
  reviews = [];
  studies = [];
  studyId = null;
  if (canvas.mode !== "edit") mode("edit");

  localStorage.setItem("motion-current", pid);
  window.history.replaceState(null, "", "#" + pid);
  $("projects").value = pid;
  render();
  chooseSide("agent");
  await loadExtras(pid);
  status("已打开 · " + state.project.title);
}
async function command(ops, base = state.revision, kind = "edit") {
  const pid = state.id;
  try {
    const r = await call("edit", {
      pid,
      base,
      ops,
      kind,
      command: browserUUID(),
    });
    dirtyEditors.clear();
    await refresh(pid);
    status("已自动保存 · r" + r.revision);
    return r;
  } catch (e) {
    await refresh(pid);
    if (state.id === pid && e.message.includes("stale")) {
      dirtyEditors.clear();
      select(selected, false);
    }
    status(e.message);
    return null;
  }
}
const newId = () => "obj_" + browserUUID().slice(0, 8);
async function add() {
  const kind = await ask("创建数字物质", "对象类型", "card", kinds);
  if (!kind) return;
  const id = newId(),
    n = Object.keys(state.project.objects).length;
  const value = {
    kind,
    name: kind,
    text: kind === "text" ? "文字" : "",
    x: 35 + (n % 4) * 35,
    y: 35 + (n % 5) * 25,
  };
  if (kind === "circle") Object.assign(value, { width: 84, height: 84 });
  if (kind === "container")
    Object.assign(value, { width: 280, height: 160, color: "#373d43" });
  if (await command([{ op: "add", path: "objects/" + id, value }]))
    select(id, true);
}
async function duplicate() {
  if (!selected) return;
  const id = newId(),
    o = structuredClone(state.project.objects[selected]);
  o.name += " 副本";
  o.x += 16;
  o.y += 16;
  if (await command([{ op: "add", path: "objects/" + id, value: o }]))
    select(id, true);
}
async function remove() {
  if (!selected) return;
  await command([{ op: "remove", path: "objects/" + selected }]);
}
async function definition(section, id) {
  const data = state.project[section],
    base = state.revision;
  let key = id;
  if (!key) {
    key = await ask(
      "创建项目定义",
      "稳定 ID",
      "def_" + browserUUID().slice(0, 6),
    );
    if (!key) return;
  }
  const dialog = $("dialog"),
    ta = element("textarea", "dsl");
  ta.value = JSON.stringify(data[id] ?? Object.values(data)[0], null, 2);
  $("dialogTitle").textContent = key;
  $("dialogLabel").replaceChildren("定义 JSON", ta);
  dialog.returnValue = "";
  dialog.showModal();
  dialog.addEventListener(
    "close",
    guard(async () => {
      if (dialog.returnValue === "ok")
        await command(
          [
            {
              op: id ? "set" : "add",
              path: section + "/" + key,
              value: JSON.parse(ta.value),
            },
          ],
          base,
        );
    }),
    { once: true },
  );
}
$("add").onclick = $("emptyObject").onclick = guard(add);
$("projects").onchange = guard(async(e) => {const id=e.target.value,project=projects.find(p=>p.id===id);if(project.route!=="studio"){location.assign("./"+project.route+".html#"+id);return;}await open(id);if(state.id===id)mode("live");});
for (const [id, name] of [
  ["new", "新建项目"],
  ["saveAs", "项目另存为"],
  ["copyProject", "复制项目"],
  ["branchProject", "建立独立候选"],
]) {
  $(id).onclick = guard(async () => {
    const title = await ask(
      name,
      "项目名称",
      id === "new" ? "未命名项目" : state.project.title + " 副本",
    );
    if (!title) return;
    const r = await call("create", {
      title,
      source: id === "new" ? null : state.id,
      candidate: id === "branchProject",
      base: state.revision,
    });
    await list();
    await open(r.id);
  });
}
$("save").onclick = guard(async () => {
  const pid = state.id;
  await orderWrites;
  const r = await call("save", { pid });
  status("已保存检查点 · r" + r.revision);
});
$("undo").onclick = () => command([], state.revision, "undo");
$("redo").onclick = () => command([], state.revision, "redo");
$("bg").onchange = (e) =>
  command([{ op: "set", path: "background", value: e.target.value }]);
function mode(m) {
  if (!canvas.switch(m)) {
    status("请先结束当前手势");
    return;
  }
  if(continuity.recording) continuity.stop();
  continuity.stopAuto();
  $("pause").hidden = m !== "live";
  $("pause").textContent = "暂停";
  $("edit").classList.toggle("active", m === "edit");
  $("live").classList.toggle("active", m === "live");
  status(m === "live" ? "体验模式 · 可直接抓取物质" : "编辑模式");
}
$("edit").onclick = () => mode("edit");
$("live").onclick = () => mode("live");
$("pause").onclick = () => {
  if (canvas.pause()) {
    if(canvas.paused && continuity.recording) continuity.stop();
    if(canvas.paused) continuity.stopAuto();
    $("pause").textContent = canvas.paused ? "继续" : "暂停";
  }
};
function renderChanges() {
  const pane = $("changes");
  pane.replaceChildren();
  for (const r of reviews) {
    const d = element("div", "history");
    d.append(
      element("strong", "", "Agent · " + r.status + " · r" + r.revision),
      element("pre", "", JSON.stringify(r.ops, null, 2)),
    );
    if (r.status === "review_required")
      for (const [label, approve] of [
        ["接受此差异", true],
        ["保留人工修改", false],
      ])
        d.append(
          button(
            label,
            guard(async () => {
              await call("decision", { pid: state.id, id: r.id, approve });
              await refresh();
            }),
          ),
        );
    pane.append(d);
  }
  for (const h of history) {
    const d = element("details", "history"),
      summary = element(
        "summary",
        "",
        "r" +
          h.revision +
          "　" +
          h.actor +
          " · " +
          h.kind +
          "　" +
          h.changes.length +
          " 项差异",
      );
    d.append(summary, element("pre", "", JSON.stringify(h.changes, null, 2)));
    pane.append(d);
  }
}
function plot() {
  if (bottom !== "timeline" || !state) return;
  const obj = selected,
    live = obj ? canvas.snapshot(obj) : null,
    study = studies.find((s) => s.id === studyId);
  const lines = (study?.sides ?? []).map((s, i) => ({
    label: s.label + " r" + s.revision + " · Analytical",
    data: s.trace.samples,
    color: ["#ff8a43", "#86c8bd"][i],
  }));
  const runtime = live?.samples.length ? live : study?.runtime;
  if (runtime?.samples.length)
    lines.push({
      label: "Runtime · rAF",
      data: runtime.samples,
      color: "#bb9cff",
    });
  const c = $("curve"),
    w = c.clientWidth || 320,
    h = 90;
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d"),
    ch = $("channel").value;
  const vals = lines.flatMap((l) =>
      l.data.map((p) => p[ch]).filter(Number.isFinite),
    ),
    min = Math.min(0, ...vals),
    max = Math.max(1, ...vals);
  const duration = Math.max(
    0.001,
    ...lines.map((l) => l.data.at(-1).t - l.data[0].t),
  );
  for (const l of lines) {
    ctx.strokeStyle = l.color;
    ctx.beginPath();
    let first = true;
    for (const p of l.data) {
      if (!Number.isFinite(p[ch])) continue;
      const x = 2 + ((w - 4) * (p.t - l.data[0].t)) / duration,
        y = h - 3 - ((h - 6) * (p[ch] - min)) / (max - min);
      if (first) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      first = false;
    }
    ctx.stroke();
  }
  $("legend").textContent =
    lines.map((l) => l.label + " (" + l.data.length + ")").join("　/　") ||
    "体验模式中操控对象，即可记录轨迹";
  $("runtimeEvents").textContent = (
    runtime?.events?.length
      ? runtime.events
      : (study?.sides.at(-1).trace.events ?? [])
  )
    .slice(-8)
    .map(
      (e) =>
        e.wall.toFixed(3) +
        "　" +
        e.type +
        "　" +
        (e.target ?? e.channel ?? ""),
    )
    .join("\n");
}
$("measure").onclick = guard(async () => {
  if (!selected) return status("请选择对象");
  const runtime = canvas.snapshot(selected);
  const r = await call("study", {
    pid: state.id,
    object: selected,
    runtime: runtime.samples.length ? runtime : null,
  });
  studyId = r.id;
  await loadExtras(state.id);
  status("研究快照已保存");
});
$("replay").onclick = guard(async () => {
  if (!studyId) return;
  const r = await call("replay", { pid: state.id, id: studyId });
  studyId = r.id;
  await loadExtras(state.id);
  status("已复跑已保存的参数与输入");
});
$("studyList").onchange = (e) => {
  studyId = e.target.value;
  plot();
};
$("channel").onchange = plot;
setInterval(plot, 240);
initLayout();
setupLibrary();

await list();
const preferred =
  location.hash.slice(1) || localStorage.getItem("motion-current");
await open(projects.find((p) => p.id === preferred)?.id ?? projects[0].id);
if (new URLSearchParams(location.search).get("mode") !== "edit") mode("live");
if (new URLSearchParams(location.search).has("continuity")) chooseBottom("continuity");
if (new URLSearchParams(location.search).has("research")) chooseBottom("personality");
setInterval(
  guard(async () => {
    if (loading || !state) return;
    loading = true;
    try {
      const pid = state.id,
        next = await call(query("project", pid));
      if (state.id === pid && next.revision > state.revision) {
        state = next;
        render();
        await loadExtras(pid);
      }
    } finally {
      loading = false;
    }
  }),
  800,
);
window.addEventListener(
  "hashchange",
  guard(async () => {
    const pid = location.hash.slice(1);
    if (pid && pid !== state.id) {
      if (canvas.active.size || canvas.pendingOrders) {
        window.history.replaceState(null, "", "#" + state.id);
        status("请先结束当前手势");
        return;
      }
      await open(pid);
      if (
        state.id === pid &&
        new URLSearchParams(location.search).get("mode") !== "edit"
      )
        mode("live");
    }
  }),
);
