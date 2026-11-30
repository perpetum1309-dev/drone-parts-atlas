import {catalog} from './catalog.js';
import * as T from 'three';
import {OrbitControls} from './vendor/examples/jsm/controls/OrbitControls.js';
import {GLTFLoader} from './vendor/examples/jsm/loaders/GLTFLoader.js';
import {MeshoptDecoder} from './vendor/examples/jsm/libs/meshopt_decoder.module.js';
import {parts,compactNotes,standardNotes} from './parts.js';

const el = id => document.getElementById(id);
const view = el('view');
let groups = new Map();
const speed = 0.16;
const cameraDirection = new T.Vector3(1,0.82,1.15).normalize();
const directions = {frame:[0,-1,0],drive:[0,1,0],'board-OpenFC-Lite':[1,0.6,0],'board-OpenESC-30x30-4in1':[-1,0.5,0],'board-OpenRX-Mono':[0,0.8,1]};
let selected = null;
Object.assign(directions,{
  video:[0,0,1.35], battery:[1.5,0,0], battery_holder:[0,1.5,0], cf_body_001:[0,-1.35,0],
  Cylinder:[-1.6,0,0], cw_prop:[0,0,1.6], core:[0,1.6,0], arms:[-1.7,0,0],
  holders:[1.7,0,0], rotors:[0,0,1.9], batteryPack:[0,-1.5,0]
});
const owners={
  crazy:{pin_headers:'cf_body_001',motor_mount:'Cylinder'},
  comet:{legs:'core',handle:'core'}
};
const stackHardware={
  model:['Socket button head screw M3x0.5 x 20','Prevailing torque nut M3x0.5'],
  model3:['Hexalobular socket pan head screw M2x0.40 x 20','Hex nut grade A & B M2x0.4']
};
const cards = folder => catalog[folder]?.cards || parts;

async function start(){
  const renderer = new T.WebGLRenderer({antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  view.append(renderer.domElement);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(38,1,0.001,20);
  const controls = new OrbitControls(camera,renderer.domElement);
  controls.enablePan = false;
  scene.add(new T.HemisphereLight(0xffffff,0xb2c8c1,2.4));
  const key = new T.DirectionalLight(0xffffff,3);
  key.position.set(2,4,3);
  scene.add(key);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const cache = new Map();
  let assembly, radius, center, active;
  const compact = 'model3';
  const equivalent = {
    'board-OpenFC-Lite-Mini':'board-OpenFC-Lite',
    'board-OpenESC-20x20-4in1-mini':'board-OpenESC-30x30-4in1',
    'board-OpenRX-Lite-UFL':'board-OpenRX-Mono'
  };
  async function load(folder){
    if(cache.has(folder)) return cache.get(folder);
    const response=await fetch('./'+folder+'/chunks.json');
    if(!response.ok) throw Error('Манифест модели недоступен');
    const {chunks}=await response.json();
    const root=new T.Group();
    const nodes=new Map();
    const hardware=[];
    for(const chunk of chunks){
      const id=owners[folder]?.[chunk.id] || equivalent[chunk.id] || chunk.id;
      const asset=await loader.loadAsync('./'+folder+'/'+chunk.file);
      const mesh=asset.scene;
      if(id==='frame'){
        mesh.traverse(node=>{
          const index=asset.parser.associations.get(node)?.nodes;
          const name=asset.parser.json.nodes[index]?.name;
          if(stackHardware[folder]?.includes(name)) hardware.push(node);
        });
      }
      const group=nodes.get(id) || new T.Group();
      group.add(mesh);
      if(!nodes.has(id)) root.add(group);
      group.userData={amount:0,apart:false};
      mesh.traverse(node=>{
        if(!node.isMesh) return;
        node.userData.part=id;
        node.material=node.material.clone();
        node.userData.originalEmissive=node.material.emissive?.clone();
      });
      nodes.set(id,group);
    }
    if(stackHardware[folder]){
      if(hardware.length!==8) throw Error('Несовпадение крепежа плат');
      root.updateMatrixWorld(true);
      const board=nodes.get('board-OpenFC-Lite');
      for(const node of hardware){
        board.attach(node);
        node.traverse(child=>{if(child.isMesh) child.userData.part='board-OpenFC-Lite';});
      }
    }
    for(const id of nodes.keys()) if(!cards(folder)[id]) throw Error('Нет карточки '+id);
    for(const id of Object.keys(cards(folder))) if(!nodes.has(id)) throw Error('Отсутствует узел '+id);
    const sphere=new T.Box3().setFromObject(root).getBoundingSphere(new T.Sphere());
    const model={root,nodes,sphere};
    cache.set(folder,model);
    return model;
  }
  async function switchModel(folder){
    const buttons=document.querySelectorAll('[data-model]');
    buttons.forEach(button=>button.disabled=true);
    el('status').textContent='Загрузка модели…';
    el('status').hidden=false;
    try{
      const next=await load(folder);
      const offset=camera.position.clone().sub(controls.target);
      if(assembly) scene.remove(assembly);
      assembly=next.root;
      scene.add(assembly);
      groups=next.nodes;
      if(!cards(folder)[selected]) selected=null;
      center=next.sphere.center;
      const fixedScale = active && !catalog[active] && !catalog[folder];
      const previousRadius=radius;
      radius=fixedScale ? radius : next.sphere.radius;
      if(active && !fixedScale) offset.multiplyScalar(radius/previousRadius);
      controls.minDistance=radius*0.45;
      controls.maxDistance=radius*14;
      if(active){
        controls.target.copy(center);
        camera.position.copy(center).add(offset);
        controls.update();
      }
      active=folder;
      el('modelName').textContent=catalog[folder]?.name || (folder===compact?'Freestyle 3″':'Freestyle 5″');
      el('measure').textContent=catalog[folder]?.note || (folder===compact?'Диаметр винта 7,62 см':'Диаметр винта 12,7 см');
      el('author').textContent=catalog[folder]?.author || 'OpenDrone';
      buildList();
      buttons.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.model===active)));
      select(selected);
      el('status').hidden=true;
    }catch(error){
      showError(error,()=>switchModel(folder));
      if(!assembly) throw error;
    }finally{
      buttons.forEach(button=>button.disabled=false);
    }
  }
  await switchModel('model');
  document.querySelectorAll('[data-model]').forEach(button=>{
    button.onclick=()=>{if(button.dataset.model!==active) switchModel(button.dataset.model);};
  });
  function home(){
    const distance = radius*3.6/Math.min(camera.aspect,1);
    controls.target.copy(center);
    camera.position.copy(center).addScaledVector(cameraDirection,distance);
    controls.minDistance=radius*0.45;
    controls.maxDistance=distance*3;
    camera.far=distance*12;
    camera.updateProjectionMatrix();
    controls.update();
  }
  function resize(){
    renderer.setSize(view.clientWidth,view.clientHeight);
    camera.aspect=view.clientWidth/view.clientHeight;
    home();
  }
  resize();
  let previousWidth=view.clientWidth;
  let previousHeight=view.clientHeight;
  new ResizeObserver(()=>{
    if(previousWidth===view.clientWidth && previousHeight===view.clientHeight) return;
    previousWidth=view.clientWidth;
    previousHeight=view.clientHeight;
    renderer.setSize(previousWidth,previousHeight);
    camera.aspect=previousWidth/previousHeight;
    camera.updateProjectionMatrix();
  }).observe(view);
  function select(id){
    selected=id;
    for(const [key,group] of groups){
      group.traverse(n=>{
        if(n.userData.originalEmissive) n.material.emissive.copy(key===id ? new T.Color(0x284ac2) : n.userData.originalEmissive);
      });
    }
    for(const button of el('parts').children) button.setAttribute('aria-pressed',String(button.value===id));
    const [name,description,purpose]=cards(active)[id] || ['','',''];
    el('name').textContent=name;
    const notes = catalog[active] ? {} : active===compact ? compactNotes : standardNotes;
    el('description').textContent=notes[id] || description;
    el('purpose').textContent=purpose;
    el('move').hidden=!id;
    if(id) el('move').textContent=groups.get(id).userData.apart?'Вернуть компонент':'Отделить компонент';
  }
  function buildList(){
    el('parts').replaceChildren();
  for(const [id,[label]] of Object.entries(cards(active))){
    if(!groups.has(id)) throw Error();
    const button=document.createElement('button');
    button.textContent=label;
    button.value=id;
    button.onclick=()=>select(id);
    el('parts').append(button);
  }
  }
  const ray = new T.Raycaster();
  let down=null;
  const canvas=renderer.domElement;
  canvas.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY];});
  canvas.addEventListener('pointerup',e=>{
    if(!down || Math.hypot(e.clientX-down[0],e.clientY-down[1])>5) return;
    const rect=canvas.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height),camera);
    const hit=ray.intersectObject(assembly,true)[0];
    if(hit && cards(active)[hit.object.userData.part]) select(hit.object.userData.part);
  });
  el('move').onclick=()=>{
    const state=groups.get(selected).userData;
    state.apart=!state.apart;
    select(selected);
  };
  el('reset').onclick=()=>{
    for(const group of groups.values()){
      group.userData.apart=false;
      group.userData.amount=0;
      group.position.set(0,0,0);
    }
    select(null);
    home();
  };
  el('reset').disabled=false;
  el('status').hidden=true;
  renderer.setAnimationLoop(()=>{
    for(const [id,group] of groups){
      if(!cards(active)[id]) continue;
      const state=group.userData;
      const target=Number(state.apart);
      state.amount+=(target-state.amount)*speed;
      if(Math.abs(target-state.amount)<0.001) state.amount=target;
      group.position.fromArray(directions[active==='comet' && id==='battery' ? 'batteryPack' : id]).multiplyScalar(state.amount*radius*0.8);
    }
    renderer.render(scene,camera);
  });
}
function showError(error,retryAction){
  console.error(error);
  el('status').textContent='Не удалось открыть 3D-модель. ';
  const retry=document.createElement('button');
  retry.textContent='Повторить';
  retry.onclick=retryAction;
  el('status').append(retry);
}
start().catch(error=>showError(error,()=>location.reload()));



