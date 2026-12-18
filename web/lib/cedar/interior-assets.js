import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

let lounge
export function fitLounge(group,item,onReady){
  // Keep the fitted, collidable placeholder while the local model decodes.
  lounge??=new GLTFLoader().loadAsync('/cedar/models/lounge-sofa.glb').then(({scene})=>{
    for(const child of [...scene.children])if(child.isLight)scene.remove(child)
    const asset=new T.Group()
    scene.traverse(o=>{
      if(!o.isMesh)return
      const mesh=new T.Mesh(o.geometry,o.material.clone())
      if(mesh.material.name.includes('fabric')){
        mesh.material.color.set('#4e756c');mesh.material.sheenColor?.set('#a0b6a7')
      }
      mesh.castShadow=mesh.receiveShadow=true;asset.add(mesh)
    })
    asset.rotation.y=Math.PI
    const b=new T.Box3().setFromObject(asset),centre=b.getCenter(new T.Vector3()),size=b.getSize(new T.Vector3())
    asset.position.set(-centre.x,-b.min.y,-centre.z)
    return {asset,size}
  }).catch(()=>null)
  lounge.then(data=>{
    if(!data||!group.parent?.parent)return
    group.clear()
    const root=new T.Group();root.add(data.asset.clone(true))
    root.scale.set(item.w/data.size.x,1,item.d/data.size.z)
    root.userData.sharedAsset=true;group.add(root);group.userData.asset='lounge-sofa';onReady()
  })
}

export function displayMaterial(large){
  const c=document.createElement('canvas');c.width=512;c.height=288
  const g=c.getContext('2d')
  g.fillStyle=large?'#eff2ea':'#17272d';g.fillRect(0,0,512,288)
  g.fillStyle='#254d45';g.fillRect(0,0,512,41)
  g.fillStyle='#f4f4e8';g.font='bold 18px sans-serif';g.fillText(large?'Learning Centre':'Student workspace',24,27)
  if(large){
    g.fillStyle='#203e38';g.font='bold 33px sans-serif';g.fillText('Network topology',26,93)
    const pts=[[80,192],[212,155],[212,227],[365,143],[396,222]]
    g.strokeStyle='#627e70';g.lineWidth=3
    for(const [a,b] of [[0,1],[0,2],[1,3],[1,4]]){g.beginPath();g.moveTo(...pts[a]);g.lineTo(...pts[b]);g.stroke()}
    for(const [x,y] of pts){g.fillStyle='#3b7466';g.fillRect(x-19,y-11,38,22)}
  }else{
    g.font='17px monospace'
    for(const [i,line] of ['network.py','', 'def connect(node):','    return node.connect()', '', 'for node in classroom:', '    connect(node)'].entries()){
      g.fillStyle=i%3===0?'#9ec7a4':'#d0dcde';g.fillText(line,25,67+i*26)
    }
  }
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace
  return new T.MeshBasicMaterial({map,toneMapped:false})
}

const loaded=new Map()
function loadScene(url){
  if(!loaded.has(url))loaded.set(url,new GLTFLoader().loadAsync(url).then(v=>v.scene).catch(()=>null))
  return loaded.get(url)
}
export function catalogType(item){
  if(item.kind==='desk'&&item.laptop)return 'laptopDesk'
  if(item.name==='Reception counter')return 'enquiryDesk'
  if(item.kind==='couch')return 'examCouch'
  if(item.kind==='wc')return 'toilet'
  if(item.kind==='basin')return 'washbasin'
  if(item.kind==='bed'&&/patient|ward/i.test(item.name))return 'wardBed'
  if(['Visitor waiting chair','Discussion chair','Meeting chair'].includes(item.name))return 'visitorChair'
}
export async function installFurniture(floor,entries,ready){
  const byType=new Map()
  for(const e of entries){
    if(!byType.has(e.type))byType.set(e.type,[])
    byType.get(e.type).push(e)
  }
  await Promise.all([...byType].map(async ([type,items])=>{
    const chair=type==='visitorChair',source=await loadScene('/cedar/models/'+(chair?'visitor-chair':'cedar-fitout')+'.glb')
    if(!source||!floor.parent)return
    const root=chair?source:source.getObjectByName(type);if(!root)return
    root.updateWorldMatrix(true,true)
    const b=new T.Box3().setFromObject(root),size=b.getSize(new T.Vector3()),centre=b.getCenter(new T.Vector3())
    const offset=new T.Matrix4().makeTranslation(-centre.x,-b.min.y,-centre.z)
    // The source chair's back is at negative Z. Plan symbols put the back at positive Z.
    if(chair)offset.premultiply(new T.Matrix4().makeRotationY(Math.PI))
    const parts=new Map()
    root.traverse(o=>{
      if(!o.isMesh)return
      const key=o.geometry.uuid+o.material.uuid
      if(!parts.has(key))parts.set(key,{mesh:o,instances:[]})
      for(const {group,item} of items){
        group.updateMatrix()
        const fit=new T.Matrix4().makeScale(item.w/size.x,item.fitHeight?item.fitHeight/size.y:chair?.87/size.y:1,item.d/size.z)
        parts.get(key).instances.push(group.matrix.clone().multiply(fit).multiply(offset).multiply(o.matrixWorld))
      }
    })
    for(const {mesh,instances} of parts.values()){
      const batch=new T.InstancedMesh(mesh.geometry,mesh.material,instances.length)
      instances.forEach((mat,i)=>batch.setMatrixAt(i,mat));batch.castShadow=batch.receiveShadow=true
      if(mesh.material.transparent)batch.castShadow=false
      batch.userData.layer=items[0].group.userData.layer||'furniture';batch.userData.asset=type;floor.add(batch)
    }
    for(const {group} of items)floor.remove(group)
    ready()
  }))
}
