import {newId as browserUUID} from "./browser-id.js";
import data from './examples.js';
import {resolve,trial} from './motion.js';
import {makePlan, receipt} from './records.js';

const {samples,registry}=data;
const copy=structuredClone, uid=()=>browserUUID(), now=()=>Date.now()/1000;
const has=(obj,key)=>obj!=null && Object.hasOwn(obj,key);
function check(ok,msg="输入无效"){ if(!ok)throw Error(msg); }
const database=new Promise((done,fail)=>{
  const r=indexedDB.open("sunmi-motion-try",1);
  r.onupgradeneeded=()=>{
    r.result.createObjectStore("projects",{keyPath:"id"});
    r.result.createObjectStore("records",{keyPath:["pid","type","id"]}).createIndex("byProject",["pid","type"]);
  };
  r.onsuccess=()=>done(r.result);
  r.onerror=()=>fail(Error("请允许本站使用浏览器存储后刷新"));
});

async function transact(store,write,read,fn){
  const db=await database;
  return new Promise((done,fail)=>{
    const tx=db.transaction(store,write?"readwrite":"readonly"), table=tx.objectStore(store);
    let result;
    tx.onabort=()=>fail(tx.error||Error("保存失败，请检查浏览器可用空间"));
    tx.oncomplete=()=>done(copy(result));
    const r=read(table);
    r.onsuccess=()=>{try{result=fn(r.result,table);}catch(e){fail(e);tx.abort();}};
  });
}
function state(row,pid){
  check(row||has(samples,pid),"本浏览器没有该工程，请返回工作台选择体验工程");
  return row||{...copy(samples[pid]),undo:[],redo:[],history:[],conditions:0};
}
function metadata(s){
  const {id,route,source,saved,revision}=s;
  return {id,route,source,saved,revision,title:s.project.title};
}
function clean(v){
  check(typeof v!=="number"||Number.isFinite(v));
  if(v&&typeof v==="object")for(const [k,x] of Object.entries(v)){
    check(!["constructor","__proto__","prototype"].includes(k));clean(x);
  }
}
function validate(p){
  clean(p);
  const objects=p.objects,ids=Object.keys(objects),members=new Set();
  check(ids.length<=128,"体验工作区对象过多");
  for(const id of ids){
    const o=objects[id],parents=new Set([id]);
    let next=o.parent;
    while(next!=null){
      check(has(objects,next)&&!parents.has(next),"父级关系无效");parents.add(next);next=objects[next].parent;
    }
    check(has(p.behaviors,o.behaviorRef)&&has(p.profiles,o.physicsRef)&&has(p.materials,o.materialRef),"缺少绑定");
    const m=resolve(p,id);
    check(m.physics.omega>0 && m.physics.omega<=300 && m.physics.zeta>=0 && m.physics.zeta<=10 && m.width>0 && m.height>0,"请检查尺寸及物理参数");
    check(m.space.min<=m.space.max && Array.isArray(m.space.anchors)&&m.space.anchors.length>0,"请检查空间锚点");
    check(m.behavior&&typeof m.behavior==="object"&&typeof m.color==="string"&&/^#[a-fA-F0-9]{6,8}$/.test(m.color),"请检查行为和颜色");
  }
  for(const g of Object.values(p.spatialGroups||{})){
    check(g.order.length>=2 && g.gap>=0 && g.omega>0 && g.zeta>=0 && g.threshold>0 && g.threshold<=1 && g.hysteresis>=0 && g.hysteresis<g.threshold,"请检查换位参数");
    for(const id of g.order){check(has(objects,id)&&!members.has(id),"请先解除排列绑定");members.add(id);}
  }
  for(const name of ["componentStudies","microStudies","distanceStudies","orchestrationStudies"]){
    const r=p[name]?.trial;if(r?.object)check(has(objects,r.object),"该对象正在参与研究");
  }
  for(const a of Object.values(p.assetInstances||{})){
    const asset=registry[a.assetId],v=a.properties;
    check(asset?.variants.includes(a.variant),"缺少组件版本");
    if('min' in v)check(Number.isInteger(v.value)&&v.value>=v.min&&v.value<=v.max,"数量超出范围");
    if('selected'in v)check(v.labels.length>=2&&v.selected>=0&&v.selected<v.labels.length&&Number.isInteger(v.selected),"选项越界");
  }
}
function apply(p,ops){
  check(ops?.length&&ops.length<=100);
  for(const {op,path,value} of ops){
    const pieces=path.split("/"),k=pieces.at(-1),top=pieces[0];
    check(pieces.every(x=>/^[\w.-]+$/.test(x)&&!["constructor","__proto__","prototype"].includes(x)));
    check((pieces.length===1&&["title","background"].includes(top))||
      (pieces.length>=2&&pieces.length<=6&&["objects","materials","profiles","behaviors","spatialGroups"].includes(top)));
    let d=p;
    for(const key of pieces.slice(0,-1)){check(has(d,key));d=d[key];}
    if(op==="remove"){check(has(d,k));delete d[k];continue;}
    if(op==="add"){
      check(pieces.length===2&&!has(d,k),"ID 已存在");
      d[k]=top==="objects"?{...copy(data.object),layer:Math.max(-1,...Object.values(d).map(o=>o.layer??0))+1,...value}:value;
    }else{
      check(op==="set"&&(has(d,k)||["physics","material","transition"].includes(pieces.at(-2))||k==="layer"||k==="feedback"),"属性不存在");
      d[k]=value;
    }
  }
}
function componentEdit(p,b,insert){
  const map=p.assetInstances??={},id=b.instanceId;
  check(/^[\w-]+$/.test(id)&&!(id in Object.prototype));
  if(insert){
    const a=registry[b.assetId];check(a&&!has(map,id));
    map[id]={assetId:a.assetId,variant:b.variant,x:b.x,y:b.y,sourceVersion:a.version,properties:copy(a.defaultProperties),motionBinding:a.motionBinding};
  }else{
    const inst=map[id];check(inst);
    for(const [k,v] of Object.entries(b.changes)){
      if(["variant","x","y"].includes(k))inst[k]=v;
      else{check(has(inst.properties,k));inst.properties[k]=v;}
    }
  }
}
function delta(a,b,path=""){
  if(a===b)return [];
  if(a&&b&&typeof a==="object"&&typeof b==="object"&&!Array.isArray(a))
    return [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(k=>delta(a[k],b[k],path?path+"/"+k:k));
  return JSON.stringify(a)===JSON.stringify(b)?[]:[{path,before:a,after:b}];
}
function mutate(s,b,method){
  const before=copy(s.project),kind=b.kind||method;
  const old=s.history.find(e=>e.command===b.command);
  if(old)return old;
  check(b.base===s.revision,"工程已有新版本，请刷新后重试");
  if(kind==="undo"||kind==="redo"){
    const to=kind==="undo"?"redo":"undo";
    check(s[kind].length,"没有可用的历史版本");
    s[to].push(before);s.project=s[kind].pop();
  }else{
    if(method==="edit")apply(s.project,b.ops);
    else componentEdit(s.project,b,method==="component-insert");
    validate(s.project);
    s.undo.push(before);s.undo=s.undo.slice(-64);s.redo=[];
  }
  const changes=delta(before,s.project);
  const entry={revision:++s.revision,actor:"浏览器",kind,changes,command:b.command,status:"committed",time:now()};
  if(changes.some(c=>!/^spatialGroups\/[^/]+\/order$/.test(c.path)))s.conditions=s.revision;
  s.history.unshift(entry);s.history=s.history.slice(0,128);
  return entry;
}
function entries(pid,type,id){
  return transact("records",false,t=>id?t.get([pid,type,id]):t.index("byProject").getAll([pid,type]),rows=>{
    if(id){check(rows,"此浏览器没有该条记录");return rows.value;}
    return rows.map(r=>r.value).sort((a,b)=>b.created-a.created);
  });
}
function writeRecord(pid,type,id,fn){
  return transact("records",true,t=>t.get([pid,type,id]),(row,t)=>{
    const value=fn(row?.value);t.put({pid,type,id,value});return value;
  });
}
function study(p,id,revision){
  const object=resolve(p,id);
  for(const [gid,config] of Object.entries(p.spatialGroups||{})){
    if(config.order.includes(id))object.spatialGroup={config,id:gid,member:id};
  }
  return {revision,label:p.objects[id].name,object,trace:trial(object)};
}
export async function prepareEntry(route){
  const url=new URL(location.href);
  let pid=url.hash.slice(1);
  const projects=await call("projects");
  if(!projects.some(p=>p.id===pid&&p.route===route)){
    pid=projects.find(p=>p.route===route).id;
    url.hash=pid;
  }
  for(const field of ["round","compare","pair"]){
    const id=url.searchParams.get(field);
    if(!id)continue;
    const type=field==="pair"?"orchestration/pairs":route;
    try{await entries(pid,type,id);}catch{url.searchParams.delete(field);}
  }
  history.replaceState(null,"",url);
  addEventListener("hashchange",()=>{if(location.hash!==url.hash)location.reload();});
}
export async function call(path,body){
  const url=new URL(path,location.origin+"/"),q=url.searchParams,method=url.pathname.slice(1);
  const b=body?copy(body):{},pid=b.pid||q.get("pid")||b.source||"reorder",id=q.get("id");
  if(method==="projects")return transact("projects",false,t=>t.getAll(),rows=>{
    const map=new Map(Object.entries(samples));for(const row of rows)map.set(row.id,row);
    return [...map.values()].map(metadata);
  });
  if(method==="reviews")return [];
  if(method==="component-assets")return Object.values(registry).filter(r=>r.name.toLowerCase().includes((q.get("q")||"").toLowerCase()));
  if(method==="component-asset"){const a=registry[id];check(a&&(!q.get("version")||a.version===q.get("version")));return a;}
  const write=["edit","create","save","component-insert","component-update"].includes(method);
  const current=await transact("projects",write,t=>t.get(pid),(row,t)=>{
    const s=state(row,pid);
    if(method==="create"){
      check(!b.source||s.revision===b.base,"请刷新后重试");
      const project=copy(b.source?s.project:data.blank);project.title=b.title;
      const created={id:uid(),source:b.source||null,project,route:b.route||(b.source?s.route:"studio"),revision:0,saved:0,undo:[],redo:[],history:[],conditions:0};
      t.add(created);return metadata(created);
    }
    if(write){
      let result;
      if(method==="save"){s.saved=s.revision;result=metadata(s);}
      else result=mutate(s,b,method);
      t.put(s);return result;
    }
    if(method==="history")return s.history;
    return {...metadata(s),project:s.project,conditions:s.conditions};
  });
  if(write||["project","history"].includes(method))return current;
  const p=current.project,created=now(),revision=current.revision;
  if(method==="component-status")return Object.fromEntries(Object.entries(p.assetInstances||{}).map(([k,a])=>[k,{cached:registry[a.assetId]?.version===a.sourceVersion,pinned:a.sourceVersion}]));
  if(method==="component/content"){
    const spec=p.componentStudies.trial,index=+q.get("index");
    check(revision===Number(q.get("revision"))&&spec.component==="tabs"&&spec.items[index]);
    return {index,title:spec.items[index],body:spec.details[index],revision};
  }
  const [type,action]=method.split("/");
  if(["micro","component","distance"].includes(type)){
    if(!action){
      const rows=await entries(pid,type,id);if(id)return rows;
      return rows.filter(r=>r.trace||type==="distance"&&r.plan.mode==="blind").map(r=>({...r.plan,recorded:!!r.trace,revealed:!!r.choice}));
    }
    if(action==="start"||action==="begin"){
      check(b.revision===revision,"工程版本已改变，请刷新");
      const plan=makePlan(type,p,b,uid(),created);
      await writeRecord(pid,type,plan.id,()=>({plan,project:p,seed:current,created,trace:null,choice:null}));
      return plan;
    }
    const saved=await writeRecord(pid,type,b.round,r=>{
      check(r?.plan&&r.plan.revision===revision,"本轮工程版本已改变");
      if(action==="trace"){check(!r.trace&&b.trace.frames?.length,"没有可保存的轨迹");r.trace=b.trace;}
      else{
        check(action==="choice"&&r.trace&&!r.choice&&(b.slot==="tie"||has(r.plan.lanes,b.slot)),"无法保存选择");
        r.choice={slot:b.slot,selected:r.plan.lanes[b.slot]??null,time:created};
      }
      return r;
    });
    return action==="choice"?saved.choice:{id:b.round};
  }
  if(method==="study"||method==="replay"){
    const old=method==="replay"?await entries(pid,"studies",b.id):null,key=uid();
    const sides=old?old.sides.map(x=>({...x,trace:trial(x.object)})):[study(p,b.object,revision)];
    return writeRecord(pid,"studies",key,()=>({id:key,created,sides,runtime:b.runtime||null,replayOf:old?.id}));
  }
  if(!body){
    const rows=await entries(pid,method,id);
    return method==="continuity"&&!id?rows.map(r=>({...r,frames:r.frames.length})):rows;
  }
  const key=b.round&&method!=="comparison"?b.round:b.trace?.round||b.id||uid();
  const name=({comparison:"comparisons",reveal:"reveals"})[method]||method;
  const value=receipt(current,method,b,key,created);
  if(method==="orchestration/pairs"){
    value.samples=await Promise.all([b.left,b.right].map(async round=>{
      const r=await entries(pid,"orchestration",round);return {round,policy:r.policy};
    }));
  }
  return writeRecord(pid,name,key,old=>old||value);
}
