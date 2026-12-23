import * as T from 'three'

// Render repeated upholstery, hardware and joinery in a handful of GPU calls.
// Only rebuild instance matrices for an object whose hinge or slider moved.
export function pack(floor,groups,mat,layer){
 const batches=new Map(),white=mat('#ffffff')
 for(const group of groups){
   const transforms=[]
   group.traverse(part=>{
     if(!part.isMesh)return
     const m=part.material
     const tint=m.isMeshStandardMaterial&&!m.map&&!m.bumpMap&&!m.transparent&&!m.metalness
     const material=tint?white:m
     const key=part.geometry.uuid+material.uuid
     if(!batches.has(key))batches.set(key,{geometry:part.geometry,material,entries:[]})
     const batch=batches.get(key),index=batch.entries.length
     batch.entries.push(tint?m.color:null)
     transforms.push({part,batch,index})
   })
   group.removeFromParent()
   group.userData.flush=()=>{
     group.updateMatrixWorld(true)
     for(const {part,batch,index} of transforms){
       batch.inst.setMatrixAt(index,part.matrixWorld)
       batch.inst.instanceMatrix.needsUpdate=true
       batch.inst.boundingSphere=null
     }
   }
 }
 for(const batch of batches.values()){
   const {geometry,material,entries}=batch
   const inst=new T.InstancedMesh(geometry,material,entries.length)
   entries.forEach((colour,j)=>{if(colour)inst.setColorAt(j,colour)})
   inst.userData.layer=layer;inst.castShadow=inst.receiveShadow=!material.transparent
   floor.add(inst)
   batch.inst=inst
 }
 for(const group of groups)group.userData.flush()
}

// Large rooms reuse a simplified silhouette beyond the working distance.
// Keep desk, chair and screen locations identical at both levels of detail.
export function packWorkstations(floor,pieces,{mat,box}){
 const cells=new Map()
 for(const entry of pieces){
   const cell=Math.floor(entry.o.x/10)+'/'+Math.floor(entry.o.z/10)
   if(!cells.has(cell))cells.set(cell,[])
   cells.get(cell).push(entry)
 }
 for(const entries of cells.values()){
   const lod=new T.LOD(),near=new T.Group(),far=new T.Group()
   const x=Math.floor(entries[0].o.x/10)*10+5,z=Math.floor(entries[0].o.z/10)*10+5
   lod.position.set(x,0,z);lod.userData.layer='furniture'
   const low=[]
   for(const {group,o} of entries){
     const g=new T.Group(),{w,d,h}=o
     group.position.x-=x;group.position.z-=z
     g.position.copy(group.position);g.rotation.copy(group.rotation)
     if(o.kind==='chair'){
       box(g,0,.44,0,w*.91,.11,d*.85,'#536c65')
       box(g,0,.7,d*.37,w*.86,.46,.065,'#384b46')
       box(g,0,.23,0,.08,.39,.08,'#454945')
       box(g,0,.06,0,w*.76,.06,d*.68,'#48534f')
     }else{
       box(g,0,h-.05,0,w,.1,d,'wood')
       for(const side of [-1,1])box(g,side*w*.41,h*.45,0,.05,h*.9,d*.78,'#364542')
       if(!o.noDevice)box(g,0,h+(o.laptop?.135:.28),-.08,o.laptop?.39:.74,o.laptop?.26:.49,.04,'#263135')
     }
     low.push(g)
   }
   pack(near,entries.map(e=>e.group),mat,'furniture')
   pack(far,low,mat,'furniture')
   lod.addLevel(near,0);lod.addLevel(far,16/.3048,.1);floor.add(lod)
 }
}
