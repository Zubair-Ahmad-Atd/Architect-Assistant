import * as T from 'three'
import {family} from './room-kit.js'
import {distance} from './geometry.js'
import {pack} from './mesh-batches.js'

export function roomDecor(m,i,g,actions,segments,lights,{box,mat,glass}){
 const windows=segments.filter(s=>s.kind==='window')
 const decor=[],frames=[],drapes=[]
 const rooms=m.floors[i].items.filter(o=>o.type==='room')
 const ceiling=m.floors[i].clear
 for(const r of rooms){
   const type=family(r)
   if(!type || Math.min(r.w,r.d)<.8)continue
   const x=r.x+r.w/2,z=r.z+r.d/2
   const group=new T.Group();group.position.set(x,0,z)
   decor.push(group)
   const rug=type==='bedroom'||type==='living'
   if(rug){
     const w=Math.min(r.w*.76,3.15),d=Math.min(r.d*.75,2.38)
     box(group,0,.029,0,w,.009,d,'#976854')
     box(group,0,.034,0,w-.11,.006,d-.11,'#e9d5ae')
     box(group,0,.038,0,w-.18,.004,d-.18,type==='living'?'#909c91':'#c9a889')
     for(const side of [-1,1])for(let j=0;j<3;j++)box(group,side*(w/2-.16-j*.035),.041,0,.012,.003,d-.23,'#ebd6b2')
   }else if(type==='bath'){
     box(group,0,.023,0,r.w-.15,.016,r.d-.15,'#c3d6d4')
   }
   const lamp=new T.Group()
   lamp.position.set(x,ceiling-.06,z);lamp.userData={ceiling:true,layer:'furniture'};g.add(lamp)
   const light=box(lamp,0,0,0,.52,.08,.52,'#fff2c8')
   const bulb=lights.filter(l=>l.room===r.id)
   actions.add(i,lamp,{kind:'light',label:'light',at:[x,z],on:true,update:t=>{
     for(const l of bulb)l.off=t<.5;light.material=mat(t>.5?'#fff2c8':'#535950')
   }})
   if(rug&&Math.min(r.w,r.d)>2.8){
     const blades=new T.Group();lamp.add(blades)
     box(lamp,0,-.149,0,.056,.29,.056,'#483d35')
     box(blades,0,-.3,0,.154,.094,.154,'#483d35')
     for(let j=0;j<3;j++){
       const a=j*2*Math.PI/3
       box(blades,Math.sin(a)*.352,-.3,Math.cos(a)*.352,.124,.028,.56,'wood').rotation.y=a
     }
     actions.add(i,lamp,{kind:'fan',label:'fan',at:[x,z],spin:dt=>{blades.rotation.y+=dt*5.5}})
   }
 }
 for(const s of windows){
   const [u,v]=s.p,[a,b]=s.q,x=(u+a)/2,z=(v+b)/2,len=distance(s.p,s.q)
   if(len<=0)continue
   const mid=(s.sill+s.head)/2, height=s.head-s.sill
   const r=rooms.find(r=>x>=r.x-.18&&x<=r.x+r.w+.18&&z>=r.z-.18&&z<=r.z+r.d+.18)
   const pane=new T.Group()
   pane.position.set(x,0,z);pane.rotation.y=-Math.atan2(b-v,a-u)
   const rail=box(pane,0,mid,0,.046,height,.145,'#48534f')
   const fixed=box(pane,len*.25,mid,-.022,len*.5,height,.018,'#ccdfe7')
   const slider=box(pane,-len*.25,mid,.022,len*.5,height,.018,'#ccdfe7')
   fixed.material=slider.material=glass
   actions.add(i,pane,{kind:'window',id:s.opening,layer:'architecture',at:[x,z],label:'window',
     update:t=>{rail.position.x=t*len*.425;slider.position.x=-len*.25+rail.position.x}})
   frames.push(pane)
   if(!r||!['living','bedroom','dining'].includes(family(r)))continue
   const dir=Math.sign((a-u)*(r.z+r.d/2-z)-(b-v)*(r.x+r.w/2-x))||1
   const pair=new T.Group();pair.position.copy(pane.position);pair.rotation.y=pane.rotation.y
   drapes.push(pair)
   box(pair,0,s.head+.038,dir*.123,len+.22,.027,.027,'#bb935c')
   const panels=[]
   for(const side of [-1,1]){
     const panel=new T.Group();pair.add(panel)
     for(let j=0;j<6;j++)box(panel,side*(j+.5)*len/12,(s.head+.12)/2,dir*(.14+j%2*.032),len/11.9,s.head-.12,.044,j%2?'#dccaa4':'#f2e8d4')
     panels.push({panel,side})
   }
   actions.add(i,pair,{kind:'curtains',id:s.opening,label:'curtains',at:[x,z],on:true,update:t=>{
     for(const {panel,side} of panels){
       panel.scale.x=1-t*.78
       panel.position.x=side*len*.39*t
     }
   }})
 }
 const curtains=new T.Group()
 curtains.userData={drapery:true,layer:'furniture'}
 g.add(curtains)
 pack(curtains,drapes,mat,'furniture')
 pack(g,decor,mat,'furniture');pack(g,frames,mat,'architecture')
}

// Soft contact under fixed furniture, shared across the floor. A single
// transparent instance batch avoids a full-screen ambient occlusion pass.
export function contactShadows(){
 const n=48,data=new Uint8Array(n*n*4)
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const k=4*(y*n+x)
   const edge=Math.max(0,1-Math.pow(Math.abs(2*x/(n-1)-1),3)-Math.pow(Math.abs(2*y/(n-1)-1),3))
   data.set([53,38,21,Math.round(112*edge)],k)
 }
 const map=new T.DataTexture(data,n,n);map.magFilter=T.LinearFilter;map.needsUpdate=true
 const geometry=new T.PlaneGeometry(1,1).rotateX(-Math.PI/2)
 const material=new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1})
 return (floor,items)=>{
   const objects=items.filter(o=>o.type==='furniture')
   if(!objects.length)return
   const batch=new T.InstancedMesh(geometry,material,objects.length),dummy=new T.Object3D()
   objects.forEach((o,index)=>{
     dummy.position.set(o.x+o.w/2,.045,o.z+o.d/2)
     dummy.scale.set(o.w+.35,1,o.d+.32);dummy.rotation.y=-(o.rotation||0)*Math.PI/180
     dummy.updateMatrix();batch.setMatrixAt(index,dummy.matrix)
   })
   batch.userData.layer='furniture';floor.add(batch)
 }
}
