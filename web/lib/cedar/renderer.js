// Cedar world mounted in the existing R3F scene. The camera, site, walls,
// sun, service layers and controls are shared with Plotwise.
import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {person} from './avatar.js'
import {createActions} from './walk-actions.js'
import {roomDecor,contactShadows} from './room-decor.js'
import {fitLounge,catalogType,installFurniture,displayMaterial} from './interior-assets.js'
import {interiorKit} from './interior-mesh.js'
import {pack,packWorkstations} from './mesh-batches.js'
import {FT,convertPlan,objectBounds,toFeet} from './bridge.js'
import {bounds} from './geometry.js'

export function mountCedar({host,scene,plan,doors,items,lights,notify,invalidate,gl,light=false}){
 const ctx=gl.getContext(),info=ctx.getExtension('WEBGL_debug_renderer_info')
 const software=light||!!info&&/swiftshader|llvmpipe|software/i.test(ctx.getParameter(info.UNMASKED_RENDERER_WEBGL))
 const m=convertPlan(scene,plan,doors,items)
 const root=new T.Group()
 root.name='Cedar interiors'
 root.rotation.x=Math.PI/2
 root.scale.setScalar(1/FT)
 host.add(root)
 let active=true, furnished=true, shadows=true, walking=false
 const levels=new Map(m.floors.map((f,i)=>[f.level,i]))
 const segments=m.floors.map(f=>f.segments)
 const redraw=()=>{if(active){gl.shadowMap.needsUpdate=true;invalidate()}}
 const actions=createActions(segments,invalidate,redraw,notify)
 const loader=new T.TextureLoader(),materials=new Map(),owned=new Set()
 const keep=o=>{owned.add(o);return o}
 const texture=(path,color=false)=>{
   const map=keep(loader.load('/cedar/'+path,()=>{if(active)redraw();else map.dispose()}))
   if(color)map.colorSpace=T.SRGBColorSpace
   return map
 }
 const wood=texture('materials/wood-color.jpg',true)
 const rough=software?null:texture('materials/wood-roughness.jpg')
 wood.wrapS=wood.wrapT=T.RepeatWrapping
 if(rough)rough.wrapS=rough.wrapT=T.RepeatWrapping
 const weave=keep(new T.DataTexture(Uint8Array.from({length:256},(_,i)=>((i%4<2)!==(Math.floor(i/16)%4<2))?175:105),16,16,T.RedFormat))
 weave.wrapS=weave.wrapT=T.RepeatWrapping;weave.repeat.set(28,18);weave.needsUpdate=true
 function mat(color){
  if(!materials.has(color)){
   const surface=color==='wood'?{map:wood,roughnessMap:rough,color:'#dfbc9d',roughness:.82}:{color,roughness:.75}
   if(!software&&['#809b8d','#708b7f','#738f80','#657c77','#536c65'].includes(color))Object.assign(surface,{bumpMap:weave,bumpScale:.009,roughness:.95})
   if(['#48534f','#858c89','#364542','#bb935c'].includes(color))Object.assign(surface,{metalness:.55,roughness:.38})
   materials.set(color,new T.MeshStandardMaterial(surface))
  }
  return materials.get(color)
 }
 const cube=keep(new T.BoxGeometry(1,1,1)),ball=keep(new T.SphereGeometry(.5,12,10))
 const mesh=(group,geo,x,y,z,w,h,d,color)=>{
  const o=new T.Mesh(keep(geo),mat(color))
  o.position.set(x,y,z);o.scale.set(w,h,d);o.castShadow=o.receiveShadow=true;group.add(o);return o
 }
 const box=(g,x,y,z,w,h,d,c)=>mesh(g,cube,x,y,z,w,h,d,c)
 const egg=(g,x,y,z,w,h,d,c)=>mesh(g,ball,x,y,z,w,h,d,c)
 const glass=keep(new T.MeshPhysicalMaterial({color:0xc2e2df,transparent:true,opacity:.19,roughness:.13,metalness:.15,depthWrite:false}))
 const roundTop=keep(new T.CylinderGeometry(.5,.5,1,24)),wheel=keep(new T.IcosahedronGeometry(.5,0))
 const rounded=keep(new RoundedBoxGeometry(1,1,1,1,.15))
 const cushion=(g,x,y,z,w,h,d,c)=>mesh(g,rounded,x,y,z,w,h,d,c)
 const shapes={box,egg,mat,mesh,glass,cushion,keep}
 const interior=interiorKit(shapes),contacts=contactShadows()
 const keyboardCanvas=document.createElement('canvas');keyboardCanvas.width=256;keyboardCanvas.height=96
 const keyboard=keyboardCanvas.getContext('2d');keyboard.fillStyle='#64706e';keyboard.fillRect(0,0,256,96)
 keyboard.fillStyle='#242d30'
 for(let row=0;row<4;row++)for(let col=0;col<12;col++)keyboard.fillRect(3+col*21,3+row*23,17,18)
 const keymap=new T.CanvasTexture(keyboardCanvas);keymap.colorSpace=T.SRGBColorSpace
 materials.set('keyboard',new T.MeshStandardMaterial({map:keymap,roughness:.75}))
 materials.set('teaching-screen',displayMaterial(true));materials.set('student-screen',displayMaterial(false))
 function furniture(g,it){
  const {x,z,w,d,h,type}=it
  if(it.equipmentKey==='water_dispenser'){
    box(g,x,.43,z,w,.86,d,'#e9efed')
    box(g,x,.65,z+d*.5,w*.76,.28,.015,'#30414a')
    for(const s of [-1,1])box(g,x+w*.16*s,.74,z+d*.51,.045,.06,.05,s>0?'#248bb7':'#a34b41')
    mesh(g,roundTop,x,1.07,z,w*.8,.4,d*.8,'#76afbc')
    return
  }
  if(it.equipmentKey==='printer'){
    box(g,x,.43,z,w,.86,d,'#edeeec')
    box(g,x,.84,z+d*.5,w*.8,.11,.02,'#344144')
    box(g,x,.94,z,w*.97,.09,d*.97,'#434e51')
    return
  }
  if(it.name==='Teaching display'){
    if(it.projector){
      box(g,x,2.12,z,w+.1,.1,.14,'#394645')
      box(g,x,1.5,z,w,1.15,.04,'#f3f5ee')
      box(g,x,.92,z,w,.04,.05,'#455454')
      box(g,x,2.97,z+1.9,.08,.65,.08,'#455454')
      box(g,x,2.58,z+1.9,.42,.15,.3,'#e6e9e9')
      box(g,x,2.58,z+1.74,.1,.1,.04,'#394645')
      return
    }
    box(g,x,1.4,z,w,.96,.12,'#293434');box(g,x,1.4,z+.07,w*.94,.85,.02,'teaching-screen');return
  }
  if(type==='rack'){
   box(g,x,h/2,z,w,h,d,'#2b3940')
   for(let row=0;row<12;row++){
    const y=h*(.09+row*.075)
    box(g,x,y,z+d/2,w*.86,h*.062,.022,'#506069')
    box(g,x-w*.33,y,z+d/2+.012,.045,.018,.008,row%4?'#7ecdac':'#ffbf62')
   }
   return
  }
  if(['bed','couch','cabinet','shelf','wc','basin','stove'].includes(type)){
   const soft=type==='bed'||type==='couch';box(g,x,h/2,z,w,h,d,soft?'#89ada0':'#c1bba9');if(soft)box(g,x,h+.07,z+d*.28,w*.86,.14,d*.32,'#e8e7d6');return
  }
  if(type==='plant'){box(g,x,.22,z,w,.45,d,'#cabda7');for(let k=0;k<7;k++){const a=k*2.4;const leaf=egg(g,x+Math.cos(a)*.14,.65+k*.045,z+Math.sin(a)*.13,.19,.53,.17,'#486c43');leaf.rotation.z=Math.cos(a)*.5}return}
  if(type==='sofa'){
    box(g,x,.14,z,w*.93,.17,d*.92,'wood')
    const seats=it.seats||3, span=(w-.21)/seats
    for(let j=0;j<seats;j++)cushion(g,x+(j-(seats-1)/2)*span,.38,z-.035,span*.98,.22,d*.77,'#809b8d')
    for(let j=0;j<seats;j++){const back=cushion(g,x+(j-(seats-1)/2)*span,.68,z+d*.32,span*.98,.49,.15,'#708b7f');back.rotation.x=.11}
    for(const side of [-1,1])cushion(g,x+side*(w/2-.06),.47,z,.12,.46,d,'#738f80')
    return
  }
  if(type==='chair'&&it.name==='Task chair'){
    cushion(g,x,.45,z,w*.88,.11,d*.75,'#536c65')
    const back=cushion(g,x,.73,z+d*.34,w*.79,.47,.075,'#354741');back.rotation.x=.11
    box(g,x,.23,z,.07,.35,.07,'#858c89')
    for(let n=0;n<5;n++){
      const a=n*Math.PI*2/5,leg=box(g,x+Math.sin(a)*.12,.12,z+Math.cos(a)*.12,.04,.034,.235,'#48534f')
      leg.rotation.y=a;mesh(g,wheel,x+Math.sin(a)*.23,.058,z+Math.cos(a)*.23,.084,.095,.084,'#343d3b')
    }
    for(const side of [-1,1]){
      box(g,x+side*w*.42,.53,z,.03,.2,.03,'#48534f')
      cushion(g,x+side*w*.42,.635,z,.067,.042,d*.44,'#354741')
    }
    return
  }
  if(type==='chair'){
    cushion(g,x,.45,z,w,.1,d,'#657c77')
    const back=cushion(g,x,.69,z+d*.42,w*.95,.47,.085,'#536c65');back.rotation.x=.09
    for(const a of [-1,1])for(const b of [-1,1])box(g,x+a*w*.37,.21,z+b*d*.37,.035,.42,.035,'#48534f')
    return
  }
  if(it.shape==='round')mesh(g,roundTop,x,h-.035,z,w,.07,d,'wood');else box(g,x,h-.05,z,w,.1,d,'wood')
  if(type==='counter'){
    box(g,x,h*.47,z,w*.94,h*.9,d*.85,'#886c54')
    for(let j=0;j<14;j++)box(g,x+w*(j/14-.46),h*.46,z+d*.44,.047,h*.80,.036,'wood')
    if(it.name==='Reception counter'){box(g,x+.32,h+.07,z,.24,.12,.16,'#35403c');const monitor=box(g,x+.32,h+.24,z,.48,.29,.03,'#324940');monitor.rotation.x=-.13}
  }
  else for(const a of [-1,1])for(const b of [-1,1])box(g,x+a*w*.42,h*.46,z+b*d*.36,.07,h*.92,.07,'#364542')
  if(it.laptop){
    box(g,x,h+.024,z,.37,.035,.25,'#858c89');box(g,x,h+.045,z-.025,.31,.008,.12,'keyboard')
    const screen=box(g,x,h+.15,z-.105,.37,.23,.014,'#333c3a');screen.rotation.x=-.14
    const lit=box(g,x,h+.15,z-.095,.345,.198,.012,'student-screen');lit.rotation.x=-.14
  }else if(type==='desk'&&!it.noDevice){box(g,x,h+.16,z,.1,.32,.1,'#404845');box(g,x,h+.43,z,.78,.43,.055,'#293738')
    box(g,x,h+.43,z+.031,.748,.397,.008,'student-screen')
    box(g,x,h+.012,z+.215,.395,.019,.132,'keyboard')
    box(g,x+.283,h+.019,z+.211,.065,.033,.093,'#48534f')}
 }
 function roofEquipment(){
   const roof=new T.Group()
   roof.name='Roof equipment'
   root.add(roof)
   const groups=[]
   for(const p of scene.parts){
    if(p.kind!=='tank'&&p.kind!=='solar')continue
    const [w,d,height]=p.s.map(n=>n*FT),obj=new T.Group()
    const tube=(x,y,z,w,h,d,c)=>mesh(obj,roundTop,x,y,z,w,h,d,c)
    obj.position.set(p.c[0]*FT,p.c[2]*FT,-p.c[1]*FT)
    obj.rotation.y=p.yaw||0
    groups.push(obj)
    if(p.kind==='tank'){
     obj.position.y-=height/2
     const h=height-.12,y=.12
      const colour='#396e74',silver='#858c89'
      box(obj,0,y-.06,0,w,.12,d,'#adb5b2')
      tube(0,y+h/2,0,w*.92,h,d*.92,colour)
      for(const v of [.1,.35,.65,.9])tube(0,y+h*v,0,w*.96,.055,d*.96,'#2b575b')
      tube(0,y+h,0,w*.79,.08,d*.79,'#547f80')
      tube(0,y+h+.08,0,w*.4,.1,d*.4,'#26383c')
      tube(w*.46,y+h*.55,0,.055,h*1.1,.055,silver)
      box(obj,w*.3,y+h*1.08,0,w*.35,.055,.055,silver)
    }else{
      if(!materials.has('solar'))materials.set('solar',new T.MeshStandardMaterial({map:texture('pv-cells.svg',true),metalness:.18,roughness:.36}))
      const tilt=p.tiltX||0
      const panel=box(obj,0,0,0,w,height,d,'solar')
      panel.rotation.x=tilt
      for(const sign of [-1,1]){
        const z=sign*d*.34
        const bottom=scene.roofZ*FT-obj.position.y
        const top=-z*Math.sin(tilt)-height/2
        for(const side of [-1,1])box(obj,side*w*.37,(bottom+top)/2,z*Math.cos(tilt),.04,top-bottom,.04,'#858c89')
        box(obj,0,top,z*Math.cos(tilt),w*.88,.04,.04,'#858c89')
      }
    }
   }
   pack(roof,groups,mat,'architecture')
   return roof
 }
 const roof=roofEquipment()
 // Keep a light group per storey. Build its furniture and controls on first display.
 const floors=m.floors.map(f=>{
   const g=new T.Group()
   g.name='Level '+f.level;g.visible=false;root.add(g)
   return g
 })
 function populate(g,f,i){
   g.userData.loaded=true
   const stratum=lights.filter(l=>l.level===f.level)
   actions.doors(m,i,g,shapes)
   contacts(g,f.items)
   roomDecor(m,i,g,actions,segments[i],stratum,shapes)
   const batches=[],catalog=[],repeated=[]
   const dense=f.items.filter(o=>o.kind==='chair'||o.kind==='desk').length>(software?32:110)
   for(const it of f.items){
     if(it.type!=='furniture')continue
     const group=new T.Group()
     group.position.set(it.x+it.w/2,0,it.z+it.d/2)
     group.rotation.y=-it.rotation*Math.PI/180
     group.userData.layer='furniture'
     g.add(group)
     const register=actions.furniture(m,i,group,it)
     const built=interior(group,it,register)
     if(!built)furniture(group,{...it,type:it.kind,x:0,z:0})
     const type=catalogType(it)
     if(dense&&(it.kind==='chair'||it.kind==='desk'))repeated.push({group,o:it})
     else if(it.asset==='lounge-sofa'&&!software)fitLounge(group,it,redraw)
     else if(type&&!built&&!software)catalog.push({type,item:it,group})
     else if(!group.userData.display)batches.push(group)
   }
   packWorkstations(g,repeated,shapes)
   pack(g,batches,mat,'furniture')
   if(catalog.length)installFurniture(g,catalog,()=>{if(active){updateLayers(g);redraw()}})
 }
 const visitor=person(shapes)
 visitor.root.visible=false
 root.add(visitor.root)
 const extra=m.floors.map(f=>f.items.filter(o=>o.supplement).map(o=>toFeet(objectBounds(o))))
 function updateLayers(g){
   for(const o of g.children){
     o.visible=(o.userData.layer!=='furniture'||furnished)&&(!o.userData.ceiling||walking)
   }
 }
 function display(visible,shift,showFurniture,cast,inside,cutLevel){
   furnished=showFurniture;shadows=cast;walking=inside
   floors.forEach((g,i)=>{
     const f=m.floors[i]
     g.visible=visible.has(f.level)
     if(!g.visible)return
     if(!g.userData.loaded)populate(g,f,i)
     g.position.y=f.base+shift(f.level)*FT+.01
     updateLayers(g)
     for(const o of g.children){
       if(o.userData.layer==='architecture'){
         o.scale.y=f.level===cutLevel?.44:1
       }
       if(o.userData.drapery)o.visible=furnished&&f.level!==cutLevel
     }
   })
   roof.visible=visible.has(scene.roofLevel)
   roof.position.y=shift(scene.roofLevel)*FT
   root.traverseVisible(o=>{if(o.isMesh)o.castShadow=shadows&&!o.material.transparent})
   redraw()
 }
 let phase=0, gait=0, position={x:0,z:0}, heading=0
 function update(w,dt,travel){
   const index=levels.get(w.level)
   if(index===undefined)return w
   position={x:w.x*FT,z:-w.y*FT}
   heading=Math.PI/2+w.yaw
   actions.update({dt:Math.min(dt,.06),pos:position,level:index,yaw:heading,walking:true,
     tour:false,layers:{architecture:true,furniture:furnished},travel})
   const b=actions.body(position,heading)
   return {...w,x:b.x/FT,y:-b.z/FT,yaw:b.yaw-Math.PI/2+b.look,sit:b.sit,lie:b.lie,height:b.height,reach:b.reach}
 }
 function animate(state,dt){
   const o=visitor.root
   o.visible=state.visible
   if(!o.visible)return
   const {x,y,z,yaw,speed,sit=0,lie=0,height=0,reach=0}=state
   gait+=(Math.min(1,speed/4)-gait)*Math.min(1,dt*8)
   phase+=dt*Math.min(14,speed*1.56)
   o.position.set(x*FT,z*FT+.01,-y*FT)
   o.rotation.y=Math.PI/2+yaw
   visitor.update(phase,gait,sit,lie,reach,height)
 }
 function dynamicBlockers(lv){
   const i=levels.get(lv)
   if(i===undefined)return []
   const out=furnished?[...extra[i]]:[]
   for(const s of segments[i]){
     if(s.kind!=='leaf'&&(!furnished||s.kind!=='slider'))continue
     if(s.p[0]===s.q[0]&&s.p[1]===s.q[1])continue
     const b=bounds([s.p,s.q])
     // Short segments approximate the rotated leaf without blocking the entire sweep.
     const count=Math.min(b.w,b.d)>.02?6:1
     const dx=(s.q[0]-s.p[0])/count,dz=(s.q[1]-s.p[1])/count
     for(let j=0;j<count;j++)out.push(toFeet({
       x:b.x+Math.abs(dx)*j-.025, z:b.z+Math.abs(dz)*(dx*dz<0?count-j-1:j)-.025,
       w:Math.abs(dx)+.05,d:Math.abs(dz)+.05
     }))
   }
   return out
 }
 function dispose(){
   active=false
   root.removeFromParent()
   actions.clear()
   // GLB resources are shared by the module cache. Release only per-scene resources.
   root.traverse(o=>{
     if(o.isInstancedMesh)o.dispose()
     if(o.isMesh&&o.material.map?.isDataTexture){keep(o.geometry);keep(o.material);keep(o.material.map)}
   })
   for(const g of floors){g.clear();g.removeFromParent()}
   for(const material of materials.values()){keep(material);if(material.map)keep(material.map)}
   for(const resource of owned)resource.dispose()
   root.clear()
 }
 return {display,update,animate,dynamicBlockers,dispose,
   use:()=>actions.use(position,false,heading),cycle:actions.cycleNext,reset:actions.reset,
   get busy(){return actions.busy},get posed(){return actions.posed}}
}
