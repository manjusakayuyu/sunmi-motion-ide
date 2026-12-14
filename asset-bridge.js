import {newId as browserUUID} from "./browser-id.js";
import {Controller} from "./core/controller.js";
import {coefficients} from "./core/physics.js";

const $=id=>document.getElementById(id);
import {call as api} from './browser-store.js';
const say=t=>$('status').textContent=t;
const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;};
const esc=encodeURIComponent;
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
let rows=[], selectedAsset=null, state=null, selectedInstance=null, contracts=new Map(), bindings={}, renderers=[],previewRenderer=null,selectionWrites=Promise.resolve();
async function contract(id,version){const k=id+'@'+(version||'latest');if(!contracts.has(k))contracts.set(k,await api('component-asset?id='+esc(id)+(version?'&version='+esc(version):'')));return contracts.get(k);}
function spring(x,omega,zeta){return new Controller({x,limits:[-4000,4000],physics:coefficients(1,omega,zeta)});}
function motion(control,target,t,omega,zeta){control.physics=coefficients(1,omega,zeta);control.retarget(t,target);}
function sample(control,t){control.settle(t);return control.sample(t).x;}
const secs=()=>performance.now()/1000;
function position(root,instance){root.style.left=instance.x+'px';root.style.top=instance.y+'px';}
function buildVisual(instance,asset,profile){
  const variant=asset.variantDefinitions[instance.variant],v=variant.visual,slots=variant.semanticSlots;
  const root=node('div','asset-instance');root.dataset.assetId=asset.assetId;root.dataset.version=instance.sourceVersion;root.dataset.binding=profile.kind;
  root.style.width=v.width+'px';root.style.height=v.height+'px';position(root,instance);
  const cleanup=[];
  if(profile.kind==='surface-press'){
    root.classList.add('asset-button');root.style.color=v.foreground;
    const surface=node('div','asset-surface');surface.dataset.nodeId=slots.surface;surface.style.background=v.background;surface.style.borderRadius=v.radius+'px';
    const content=node('div','asset-button-content');content.style.gap=v.gap+'px';content.style.paddingInline=v.paddingInline+'px';
    const icon=(suffix)=>{const img=node('img','asset-icon');img.src='./assets/cap002/icons/'+(instance.variant.startsWith('neutral')?'button-neutral-':'button-')+(suffix?'suffix':'prefix')+'.svg';img.alt='';img.draggable=false;img.style.width=img.style.height=v.iconSize+'px';img.dataset.nodeId=suffix?slots.suffixIcon:slots.prefixIcon;return img;};
    if(instance.properties.prefixIcon)content.append(icon(false));
    const label=node('span','asset-label',instance.properties.label);label.dataset.nodeId=slots.content;content.append(label);
    if(instance.properties.suffixIcon)content.append(icon(true));
    root.append(surface,content);root.style.fontSize=v.fontSize+'px';root.style.lineHeight=v.lineHeight+'px';
    const depth=spring(0,profile.omega,profile.zeta);let pressed=false;
    const down=e=>{if(e.button!==0)return;pressed=true;root.setPointerCapture(e.pointerId);motion(depth,profile.depthCssPx,secs(),profile.omega,profile.zeta);};
    const up=e=>{if(!pressed)return;pressed=false;motion(depth,0,secs(),profile.omega,profile.zeta);};
    root.addEventListener('pointerdown',down);root.addEventListener('pointerup',up);root.addEventListener('pointercancel',up);root.addEventListener('lostpointercapture',up);
    root.addEventListener('click',()=>say(instance.properties.label+' · 本地激活'));
    return {root,paint:t=>{const d=sample(depth,t);surface.style.inset=d+'px';},cleanup:()=>{}};
  }
  if(profile.kind==='local-press'){
    root.classList.add('asset-stepper');root.style.background=v.background;root.style.border='1px solid '+(v.border||'transparent');root.style.borderRadius=v.radius+'px';root.style.padding=v.padding+'px';root.style.color=v.foreground;root.style.fontSize=v.fontSize+'px';
    const controls=[],pressEnabled=!profile.allowedVariants||profile.allowedVariants.includes(instance.variant);
    for(const [direction,slot,iconName] of [[-1,'subtractSurface','stepper-subtract'],[1,'addSurface','stepper-add']]){
      const hit=node('button','asset-step-hit');hit.type='button';hit.setAttribute('aria-label',direction<0?'减少':'增加');hit.dataset.nodeId=slots[slot];hit.style.width=hit.style.height=v.buttonSize+'px';
      const surface=node('span','asset-step-surface');surface.style.background=v.buttonBackground;surface.style.borderRadius=v.buttonRadius+'px';
      const icon=node('img','asset-step-icon');icon.src='./assets/cap002/icons/'+iconName+'.svg';icon.alt='';icon.draggable=false;icon.style.width=icon.style.height=v.iconSize+'px';hit.append(surface,icon);
      const depth=spring(0,profile.omega,profile.zeta);let timer=null,repeat=null,down=false;
      let persist=Promise.resolve();
      const change=()=>{const p=instance.properties;const value=clamp(p.value+direction,p.min,p.max);if(value===p.value)return;p.value=value;valueSpan.textContent=String(value);persist=persist.then(async()=>{const r=await api('component-update',{pid:state.id,base:state.revision,command:browserUUID(),instanceId:instance.id,changes:{value}});state.revision=r.revision;$('revision').textContent='r'+r.revision+' · 草稿';}).catch(e=>say(e.message));};
      hit.addEventListener('pointerdown',e=>{if(e.button!==0||hit.disabled)return;down=true;hit.setPointerCapture(e.pointerId);if(pressEnabled)motion(depth,profile.depthCssPx,secs(),profile.omega,profile.zeta);change();timer=setTimeout(()=>{repeat=setInterval(change,90);},360);});
      const release=()=>{if(!down)return;down=false;clearTimeout(timer);clearInterval(repeat);motion(depth,0,secs(),profile.omega,profile.zeta);persist.then(()=>setTimeout(()=>openProject(state.id).catch(e=>say(e.message)),350));};
      for(const event of ['pointerup','pointercancel','lostpointercapture'])hit.addEventListener(event,release);
      controls.push({direction,hit,surface,depth});
    }
    const valueSpan=node('span','asset-step-value',instance.properties.value);valueSpan.dataset.nodeId=slots.value;
    root.append(controls[0].hit,valueSpan,controls[1].hit);
    return {root,paint:t=>{for(const c of controls){const d=sample(c.depth,t);c.surface.style.inset=d+'px';c.hit.disabled=c.direction<0?instance.properties.value<=instance.properties.min:instance.properties.value>=instance.properties.max;}},cleanup:()=>{}};
  }
  if(profile.kind==='selection'){
    root.classList.add('asset-segmented');root.style.background=v.background;root.style.borderRadius=v.radius+'px';root.style.padding=v.padding+'px';root.style.gap=v.gap+'px';root.style.fontSize=v.fontSize+'px';root.style.lineHeight=v.lineHeight+'px';root.setAttribute('role','tablist');
    const marker=node('i','asset-selected-material');marker.dataset.nodeId=slots.selectedMaterial;marker.style.background=v.selectedBackground;marker.style.borderRadius=Math.max(0,v.radius-2)+'px';root.append(marker);
    const items=instance.properties.labels.map((label,i)=>{const b=node('button','asset-option',label);b.type='button';b.setAttribute('role','tab');b.dataset.nodeId=slots.options[i];b.style.height=v.optionHeight+'px';b.style.color=i===instance.properties.selected?v.selectedForeground:v.foreground;b.style.fontWeight=i===instance.properties.selected?'500':'400';b.setAttribute('aria-selected',String(i===instance.properties.selected));b.style.flex=instance.properties.layout==='equal'?'1 1 0':'0 0 auto';if(instance.properties.layout==='equal')b.style.minWidth='0';b.addEventListener('click',()=>updateInstance(instance.id,{selected:i}));b.addEventListener('keydown',e=>{const d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(d){e.preventDefault();const next=(i+d+items.length)%items.length;items[next].focus();updateInstance(instance.id,{selected:next});}});root.append(b);return b;});
    if(instance.properties.layout==='unequal')root.style.width='max-content';
    const center=spring(0,profile.referenceOmega,profile.zeta),width=spring(v.optionWidth,profile.referenceOmega,profile.zeta);let ready=false,lastTarget='';
    const geometry=()=>{const b=items[instance.properties.selected].getBoundingClientRect(),r=root.getBoundingClientRect();return {x:b.left-r.left,w:b.width};};
    const paint=t=>{if(!root.isConnected)return;const g=geometry(),key=g.x+':'+g.w;if(!ready){center.segment={kind:'hold',x:g.x,v:0,target:g.x,at:t};width.segment={kind:'hold',x:g.w,v:0,target:g.w,at:t};center.lastEvent=width.lastEvent=t;ready=true;lastTarget=key;}else if(key!==lastTarget){const currentCenter=sample(center,t)+sample(width,t)/2,targetCenter=g.x+g.w/2,dist=Math.abs(targetCenter-currentCenter);const omega=clamp(profile.referenceOmega*(profile.referenceDistance/Math.max(.001,dist))**profile.exponent,profile.minOmega,profile.maxOmega);motion(center,g.x,t,omega,profile.zeta);motion(width,g.w,t,omega,profile.zeta);lastTarget=key;root.dataset.omega=omega.toFixed(3);}marker.style.left=sample(center,t)+'px';marker.style.width=sample(width,t)+'px';marker.style.height=v.optionHeight+'px';marker.style.top=v.padding+'px';};
    const update=changes=>{if(!('selected' in changes))return;instance.properties.selected=changes.selected;items.forEach((item,i)=>{const active=i===changes.selected;item.setAttribute('aria-selected',String(active));item.style.color=active?v.selectedForeground:v.foreground;item.style.fontWeight=active?'500':'400';});};
    return {root,paint,update,cleanup:()=>{}};
  }
  throw Error('unsupported motion binding');
}
async function listRegistry(){rows=await api('component-assets?q='+esc($('search').value));$('registry').replaceChildren(...rows.map(row=>{const b=node('button','asset-card',row.name+' · '+row.version);b.onclick=()=>chooseAsset(row.assetId);return b;}));}
async function chooseAsset(id){selectedAsset=await contract(id);const variants=Object.keys(selectedAsset.variantDefinitions),version=selectedAsset.cacheVersion||selectedAsset.sourceRevision,stage=node('div','asset-preview');previewRenderer=buildVisual({id:'preview',assetId:id,sourceVersion:version,variant:variants[0],x:8,y:12,properties:structuredClone(selectedAsset.defaultProperties),motionBinding:selectedAsset.motionBinding},selectedAsset,bindings[selectedAsset.motionBinding]);stage.append(previewRenderer.root);$('source').replaceChildren(node('p','',selectedAsset.name+' · '+version),stage,node('p','',variants.join(' / ')),node('p','small','Unsupported/Partial: '+selectedAsset.unsupportedProperties.map(x=>x.property).join(', ')));$('insert').disabled=false;}
async function listProjects(){const projects=(await api('projects')).filter(p=>p.route==='asset-bridge');$('projects').replaceChildren(...projects.map(p=>{const o=node('option','',p.title);o.value=p.id;return o;}));if(state)$('projects').value=state.id;return projects;}
async function openProject(id){state=await api('project?pid='+esc(id));history.replaceState(null,'','#'+id);$('projects').value=id;$('revision').textContent='r'+state.revision+' · '+(state.saved===state.revision?'已保存':'草稿');await draw();}
async function draw(){for(const r of renderers)r.cleanup();renderers=[];$('canvas').replaceChildren();const instances=state.project.assetInstances||{};for(const [id,instance] of Object.entries(instances)){try{const a=await contract(instance.assetId,instance.sourceVersion);const profile=bindings[instance.motionBinding];const v=buildVisual({...instance,id},a,profile);v.id=id;v.root.onclick=(e)=>{if(e.target.closest('button')&&profile.kind!=='surface-press')return;selectInstance(id);};$('canvas').append(v.root);renderers.push(v);}catch(e){const missing=node('div','asset-missing',id+' · 资产缓存缺失：'+e.message);position(missing,instance);$('canvas').append(missing);}}if(selectedInstance in instances)selectInstance(selectedInstance).catch(e=>$('inspector').textContent='缓存缺失：'+e.message);else $('inspector').textContent='选择画布中的组件';const statuses=await api('component-status?pid='+esc(state.id));$('versions').replaceChildren(...Object.entries(statuses).map(([id,s])=>node('p','small',id+' · '+(s.cached?'已缓存 '+s.pinned+(s.updateAvailable?' · 有新版':' · 当前缓存版'):'缺失 '+s.error))));}
async function updateInstance(id,changes){if(Object.keys(changes).length===1&&'selected' in changes){const instance=state.project.assetInstances[id],r=renderers.find(x=>x.id===id);if(r?.update){r.update(changes);instance.properties.selected=changes.selected;selectionWrites=selectionWrites.then(async()=>{const receipt=await api('component-update',{pid:state.id,base:state.revision,command:browserUUID(),instanceId:id,changes});state.revision=receipt.revision;$('revision').textContent='r'+receipt.revision+' · 草稿';}).catch(async e=>{say(e.message);await openProject(state.id);});return selectionWrites;}}try{await selectionWrites;const receipt=await api('component-update',{pid:state.id,base:state.revision,command:browserUUID(),instanceId:id,changes});say('命令 '+receipt.status+' · r'+receipt.revision);await openProject(state.id);}catch(e){say(e.message);await openProject(state.id);}}
function field(label,value,onchange,type='text'){const wrap=node('label','field',label),input=node('input');input.type=type;input.value=value;input.onchange=()=>onchange(type==='number'?Number(input.value):input.value);wrap.append(input);return wrap;}
async function selectInstance(id){selectedInstance=id;const inst=state.project.assetInstances[id],a=await contract(inst.assetId,inst.sourceVersion),box=$('inspector');box.replaceChildren(node('h3','',id),node('p','small',a.name+' · '+inst.sourceVersion));const variant=node('select');for(const key of Object.keys(a.variantDefinitions)){const o=node('option','',key);o.value=key;variant.append(o);}variant.value=inst.variant;variant.onchange=()=>updateInstance(id,{variant:variant.value});box.append(node('label','field','Variant'),variant);for(const [k,v] of Object.entries(inst.properties)){if(typeof v==='boolean'){const label=node('label','field',k),input=node('input');input.type='checkbox';input.checked=v;input.onchange=()=>updateInstance(id,{[k]:input.checked});label.append(input);box.append(label);}else if(Array.isArray(v))box.append(field(k,v.join(' | '),x=>updateInstance(id,{[k]:x.split('|').map(t=>t.trim())})));else if(k==='layout'){const choice=node('select');for(const value of ['equal','unequal']){const opt=node('option','',value);opt.value=value;choice.append(opt);}choice.value=v;choice.onchange=()=>updateInstance(id,{layout:choice.value});box.append(node('label','field',k),choice);}else box.append(field(k,v,x=>updateInstance(id,{[k]:x}),typeof v==='number'?'number':'text'));}box.append(field('x',inst.x,x=>updateInstance(id,{x}),'number'),field('y',inst.y,x=>updateInstance(id,{y}),'number'),node('p','small','Motion Binding: '+inst.motionBinding+' · '+(bindings[inst.motionBinding].allowedVariants&&!bindings[inst.motionBinding].allowedVariants.includes(inst.variant)?'此 Variant 仅保留静态数量交互；局部 Hybrid 不适用':bindings[inst.motionBinding].source)));}
function animate(){const t=secs();for(const r of renderers)r.paint(t);if(previewRenderer)previewRenderer.paint(t);requestAnimationFrame(animate);}
$('search').oninput=()=>listRegistry().catch(e=>say(e.message));$('projects').onchange=()=>openProject($('projects').value).catch(e=>say(e.message));
$('new').onclick=async()=>{try{const p=await api('create',{title:'空白组件研究',route:'asset-bridge'});await listProjects();await openProject(p.id);}catch(e){say(e.message);}};
$('save').onclick=async()=>{try{const r=await api('save',{pid:state.id});say('保存检查点 · r'+r.saved);await openProject(state.id);}catch(e){say(e.message);}};
$('insert').onclick=async()=>{try{const a=selectedAsset,row=rows.find(x=>x.assetId===a.assetId),count=Object.keys(state.project.assetInstances||{}).length,id=a.assetId.split('/').pop()+'_'+(count+1);const r=await api('component-insert',{pid:state.id,base:state.revision,command:browserUUID(),instanceId:id,assetId:a.assetId,variant:row.variants[0],x:36+(count%2)*260,y:36+Math.floor(count/2)*110});say('插入 '+id+' · r'+r.revision);await openProject(state.id);selectInstance(id);}catch(e){say(e.message);}};
try{bindings=await fetch('./motion-bindings.json').then(r=>r.json());await listRegistry();const projects=await listProjects();const id=location.hash.slice(1)||'components';if(id)await openProject(id);await chooseAsset(rows[0].assetId);animate();}catch(e){say(e.message);}
