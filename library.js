import data from "./examples.js";
const categories=[
 ["推荐体验",["reorder","拖动卡片换位"],["morph-c2","卡片与详情转换 · C2"],["components","SUNUI 组件组合"],["inertia","抓取、惯性与贴边"],["pos","模拟点单"]],
 ["空间转换",["sheet","Sheet · 底部面板"],["drawer","Drawer · 抽屉"],["dialog","Dialog · 对话框"],["morph","Card → Detail · 原对照"]],
 ["组件动效",["button","Button · 按钮"],["stepper","Stepper · 计数器"],["switch","Switch · 开关"],["checkbox","Checkbox · 复选框"],["segmented","Segmented · 分段选择"],["tabs","Tabs · 标签页"],["accordion","Accordion · 组合样片"],["select","Select · 下拉选择"]],
 ["计数器按压",["precision","A · 精密刚性"],["micro","B · 均匀微弹性"],["hybrid","C · 混合反馈"]],
 ["物质与空间",["materials","精密刚性与微弹性"],["tickets","横向拖动取餐号牌"],["release","松开后换位"],["continuous","连续换位"],["reverse","快速反向"],["retarget","动态切换目标"]],
 ["运动研究",["move","位移 · 频率"],["size","展开 · 频率"],["arrange","换位 · 频率"],["damping-move","位移 · 阻尼"],["damping-size","展开 · 阻尼"],["damping-arrange","换位 · 阻尼"],["move-distance","位移 · 距离"],["size-distance","展开 · 距离"],["inertia-distance","吸附 · 距离"],["group","群体运动"],["coordination","多物质协同"]]
];
export function setupLibrary(){
 const panel=document.getElementById("agent");
 const intro=document.createElement("p");
 intro.className="guide";
 intro.textContent="上下拖动卡片试试。切到编辑模式，可选中对象、调整参数。";
 panel.append(intro);
 for(const [category,...entries] of categories){
   const h=document.createElement("h3");h.textContent=category;panel.append(h);
   for(const [key,title] of entries){
     const a=document.createElement("a"),sample=data.samples[key];
     const route=sample.route==="studio"?"./?mode=live"+(["reverse","retarget","continuous","inertia"].includes(key)?"&continuity=1":/^(move|size|arrange|damping-)/.test(key)?"&research=1":""):"./"+sample.route+".html";
     a.href=route+"#"+key;a.textContent=title;a.dataset.key=key;
     a.addEventListener("click",()=>{document.body.classList.remove("library-open")});
     panel.append(a);
   }
 }
 const foot=document.createElement("p");foot.className="storage";foot.textContent="研究体验版 · Proposed。修改和记录只保存在本浏览器。Motion Agent 仅在桌面端提供。";panel.prepend(foot);
 function current(){
   for(const a of panel.querySelectorAll("a"))a.classList.toggle("current",document.body.dataset.pid===a.dataset.key);
   intro.hidden=document.body.dataset.pid!=="reorder";
 }
 new MutationObserver(current).observe(document.body,{attributes:true,attributeFilter:["data-pid"]});
 document.getElementById("mobileLibrary").onclick=()=>{document.body.classList.toggle("library-open");document.getElementById("agentTab").click()};
 document.getElementById("hideRight").addEventListener("click",()=>document.body.classList.remove("library-open"));
 document.getElementById("inspectTab").addEventListener("click",()=>document.body.classList.add("library-open"));
}
