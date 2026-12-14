import { $, choice, button, element, hint } from "./ui.js";
import { resolve } from "./motion.js";
export function inspector(state, id, change, duplicate, remove) {
  const root = $("inspector");
  root.replaceChildren();
  if (!id) {
    root.append(hint("选择画布中的对象以编辑属性。"));
    return;
  }
  const p = state.project,
    o = resolve(p, id),
    raw = p.objects[id];
  const binding = Object.entries(p.spatialGroups ?? {}).find(([, g]) =>
    g.order.includes(id),
  );
  let group;
  function section(name) {
    group = element("div", "group");
    group.append(element("h3", "groupTitle", name));
    root.append(group);
  }
  function field(
    name,
    path,
    value,
    type = "text",
    options = null,
    prefix = "objects/" + id,
    scale = 1,
  ) {
    const field = element("label", "prop", name),
      input = options ? choice(options, value ?? "") : element("input");
    if (!options) {
      input.type = type;
      input.value = type === "json" ? JSON.stringify(value) : value;
      if (scale !== 1) input.value = Number((value * scale).toFixed(10));
      if (type === "number") input.step = "any";
    }
    input.dataset.path = !prefix.startsWith("objects/")
      ? prefix + "/" + path
      : path;
    if (
      binding &&
      prefix.startsWith("objects/") &&
      (["x", "y"].includes(path) || path.startsWith("space/"))
    )
      input.disabled = true;
    input.onchange = () => {
      const v =
        type === "number"
          ? Number(input.value) / scale
          : type === "json"
            ? JSON.parse(input.value)
            : path === "parent"
              ? input.value || null
              : input.value;
      change(
        [{ op: "set", path: prefix + "/" + path, value: v }],
        state.revision,
      );
    };
    field.append(input);
    group.append(field);
  }
  if (binding) {
    const [gid, cfg] = binding,
      prefix = "spatialGroups/" + gid;
    section("空间换位 · Proposed");
    group.append(hint(cfg.order.map((k) => p.objects[k].name).join(" → ")));
    field("让位时机", "mode", cfg.mode, "text", ["release", "live"], prefix);
    const directional = cfg.kind === "linearReorder.v2";
    for (const [k, label, scale] of [
      ["omega", directional ? "Spring Frequency · ω (rad/s)" : "组弹簧 ω · rad/s"],
      ["zeta", directional ? "Damping Ratio · ζ" : "组弹簧 ζ"],
      ["gap", "槽间距 · px"],
      ["threshold", directional ? "Reorder Threshold · 槽距 %" : "换位阈值 · 槽距比例", directional ? 100 : 1],
      ["hysteresis", directional ? "Hysteresis · 迟滞宽度 (百分点)" : "迟滞半宽 · 槽距比例", directional ? 100 : 1],
      ["x", "排列起点 X"],
      ["y", "排列起点 Y"],
    ])
      field(label, k, cfg[k], "number", null, prefix, scale);
    if (directional) {
      const percent = (v) => Number((100 * v).toFixed(4)) + "%";
      group.append(hint("相邻槽位中心距为 100%。向外达到 " + percent(cfg.threshold) +
        " 让位，退到 " + percent(cfg.threshold - cfg.hysteresis) + " 恢复。"));
    }
    group.append(hint("排列组控制位置与回弹。对象的材质及内容独立。"));
  }
  if (o.behavior.transition) {
    const spec=o.behavior.transition, prefix="behaviors/"+o.behaviorRef+"/transition";
    section("属性转换 · Proposed");
    if ("zeta" in spec) field("转换弹簧 ζ", "zeta", spec.zeta, "number", null, prefix);
    field("尺寸锚点","anchor",spec.anchor,"text",["topLeft","center","bottomRight"],prefix);
    for(const side of ["from","to"]) for(const [property,value] of Object.entries(spec[side]))
      field((side==="from"?"起点 ":"终点 ")+property+" · px",side+"/"+property,value,"number",null,prefix);
  }
  section("身份与引用");
  group.append(element("code", "", id + " · " + o.kind));
  field("名称", "name", o.name);
  for (const [key, sectionName, label] of [
    ["physicsRef", "profiles", "物理定义"],
    ["materialRef", "materials", "材质定义"],
    ["behaviorRef", "behaviors", "行为绑定"],
  ])
    field(label, key, raw[key], "text", Object.keys(p[sectionName]));
  section("外观");
  field("图层顺序", "layer", o.layer ?? 0, "number");
  for (const [key, label] of [
    ["x", "X"],
    ["y", "Y"],
    ["width", "宽度"],
    ["height", "高度"],
    ["radius", "圆角"],
  ])
    field(label, key, o[key], "number");
  field("填色", "color", o.color, "color");
  field("内容", "text", o.text);
  section("物理");
  field("释放模型", "physics/model", o.physics.model, "text", [
    "spring",
    "timed",
  ]);
  for (const [k, n] of [
    ["omega", "ω · rad/s"],
    ["zeta", "阻尼比 ζ"],
    ["velocity", "按压初速"],
  ])
    field(n, "physics/" + k, o.physics[k], "number");
  section("材质与保护");
  field("表面", "material/surface", o.material.surface, "text", [
    "flat",
    "soft",
    "satin",
  ]);
  field("边界许可", "material/permit", o.material.permit, "text", [
    "DF-0",
    "DF-1",
    "DF-2",
    "DF-3",
  ]);
  if (o.material.permit === "DF-0") {
    group.append(element("small", "muted", "刚性边界 · 几何位移 0 px"));
    field("表面反馈 · 0–1", "material/feedback", o.material.feedback, "number");
  } else {
    field("形变预算 · px", "material/budget", o.material.budget, "number");
    const meanings = {
      "DF-1": "居中等比压缩 · 上限 3 px",
      "DF-2": "几何轮廓 · 上限 9 px",
      "DF-3": "局部边缘凹陷 · 设计已淘汰，仅供实验复现 · 上限 16 px",
    };
    group.append(element("small", "muted", meanings[o.material.permit]));
  }
  group.append(element("small", "muted", "内容与热区稳定 · 指针独占至释放"));
  section("空间");
  field("父容器", "parent", o.parent, "text", [
    "",
    ...Object.keys(p.objects).filter(
      (k) => k !== id && p.objects[k].kind === "container",
    ),
  ]);
  field("运动轴", "space/axis", o.space.axis, "text", ["x", "y"]);
  for (const [key, label] of [
    ["min", "下界"],
    ["max", "上界"],
    ["elastic", "弹性长度"],
  ])
    field(label, "space/" + key, o.space[key], "number");
  field("锚点 · JSON", "space/anchors", o.space.anchors, "json");
  section("对象操作");
  group.append(button("复制对象", duplicate), button("删除对象", remove));
}
export function behaviorEditor(state, id, change) {
  const pane = $("behaviorBody");
  pane.replaceChildren();
  if (!id) {
    pane.append(hint("选择对象以编辑绑定行为。"));
    return;
  }
  const binding = Object.entries(state.project.spatialGroups ?? {}).find(
    ([, g]) => g.order.includes(id),
  );
  if (binding) {
    const [gid, cfg] = binding;
    pane.append(
      hint(
        "空间关系 " +
          gid +
          " · " +
          (cfg.mode === "live" ? "拖动中让位" : "释放后让位") +
          "。下方规则处理本对象输入，合法槽位与提交顺序由排列组管理。",
      ),
    );
  }
  const ref = state.project.objects[id].behaviorRef;
  let b = structuredClone(state.project.behaviors[ref]);
  const source = element("textarea", "dsl");
  const rows = element("div"),
    tools = element("div", "rowbuttons"),
    error = element("span", "muted");
  const draw = () => {
    rows.replaceChildren();
    b.rules.forEach((r, i) => {
      const row = element("div", "rule");
      for (const [k, vals] of [
        ["event", ["down", "move", "up", "cancel"]],
        ["condition", ["always", "tap", "dragged"]],
        ["action", ["press", "drag", "restore", "snap", "toggle", "state"]],
        ["target", null],
      ]) {
        const input = vals ? choice(vals, r[k]) : element("input");
        input.value = r[k];
        input.setAttribute("aria-label", k);
        input.onchange = () => {
          r[k] = input.value;
          source.value = JSON.stringify(b, null, 2);
        };
        row.append(input);
      }
      row.append(
        button("−", () => {
          b.rules.splice(i, 1);
          draw();
        }),
      );
      rows.append(row);
    });
    source.value = JSON.stringify(b, null, 2);
  };
  const d = element("details"),
    summary = element("summary", "", "Motion DSL · " + ref);
  d.append(summary, source);
  source.onchange = () => {
    try {
      const v = JSON.parse(source.value);
      if (!Array.isArray(v.rules)) throw Error("rules 必须为数组");
      b = v;
      draw();
      error.textContent = "";
    } catch (e) {
      error.textContent = e.message;
    }
  };
  tools.append(
    element("strong", "", ref),
    button("＋ 规则", () => {
      b.rules.push({
        event: "up",
        condition: "tap",
        action: "state",
        target: "selected",
      });
      draw();
    }),
    button("应用行为", () => {
      try {
        change(
          [
            {
              op: "set",
              path: "behaviors/" + ref,
              value: JSON.parse(source.value),
            },
          ],
          state.revision,
        );
      } catch (e) {
        error.textContent = e.message;
      }
    }),
    error,
  );
  pane.append(tools, rows, d);
  draw();
}
