import * as T from 'three'
import {doorLeaf,objectBounds} from './bridge.js'
import {distance,segmentDistance,overlaps,bounds,rectPoints,pairs} from './geometry.js'
import {pack} from './mesh-batches.js'

const pi=Math.PI
const centre=o=>[o.x+o.w/2,o.z+o.d/2]
const ease=t=>t*t*(3-2*t)
const advance=(v,to,step)=>v+Math.sign(to-v)*Math.min(Math.abs(v-to),step)
const point=(p,a,r)=>[p[0]+r*Math.cos(a),p[1]+r*Math.sin(a)]
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
function crosses(a,b,c,d){
 return cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0
}

export function createActions(segments,draw,shadows,notify){
 let previous=''
 function publish(label='',cycle=false,kind=''){
   const key=JSON.stringify([label,cycle,kind])
   if(previous!==key){previous=key;notify({label,cycle,kind})}
 }
 const lists=[],obstructions=[],moving=new Set(),spinning=new Set()
 let selected,pose,levelShown,near=[],hand=0,manualSelection=false,notice='',noticeTime=0
 function hide(){
   publish()
   selected=null;near=[];manualSelection=false
 }
 function reset(){
   // A jump or change of view ends the temporary walkthrough session.
   for(const list of lists)for(const a of list||[]){
     const initial=a.on?1:0
     if(a.target!==initial||a.value!==initial){apply(a,initial);a.target=initial;shadows()}
     a.manual=false
   }
   moving.clear();spinning.clear()
   hide();pose=null;hand=0;noticeTime=0
 }
 function clear(){
   reset();lists.length=obstructions.length=0
 }
 function add(i,group,opts){
   const item=opts.item
   const a={floor:i,group,at:opts.at||centre(item),value:opts.on?1:0,target:opts.on?1:0,...opts}
   a.update?.(a.value)
   ;(lists[i]??=[]).push(a)
   return a
 }
 function apply(a,value){
   a.value=value
   a.update?.(ease(value))
   a.group?.userData.flush?.()
 }
 function set(a,to){
   a.target=Number(to);moving.add(a);draw()
 }
 function doors(m,i,g,{box,mat}){
   const groups=[]
   obstructions[i]=m.floors[i].items.filter(o=>
     ['column','shaft','equipment','furniture','lift'].includes(o.type)).map(o=>({o,edges:pairs(rectPoints(o)),c:centre(o)}))
   const cache=segments[i]=segments[i].filter(s=>s.kind!=='leaf')
   for(const o of m.floors[i].doors){
     // Open passages without a door leaf must remain unobstructed.

     const {a,b0,dir}=doorLeaf(o),length=distance(a,b0),angle=Math.atan2(b0[1]-a[1],b0[0]-a[0])
     const pivot=new T.Group();pivot.position.set(a[0],0,a[1])
     box(pivot,length/2,1.055,0,length-.012,2.11,.055,'wood')
     for(const side of [-1,1]){
       box(pivot,length/2,1.08,side*.028,length*.79,1.78,.009,'#996b49')
       box(pivot,length*.87,1.01,side*.056,.052,.128,.053,'#48534f')
       box(pivot,length*.83,1.025,side*.092,.146,.027,.026,'#bb935c')
     }
     const wall={kind:'leaf',opening:o.id,p:a,q:b0}
     const end=t=>point(a,angle+dir*t*pi/2,length)
     cache.push(wall);groups.push(pivot)
     add(i,pivot,{kind:'door',id:o.id,label:o.kind==='main'?'entrance':'door',at:point(a,angle,length/2),on:true,wall,end,
       update:t=>{pivot.rotation.y=-angle-dir*t*pi/2;wall.q=end(t)}})
   }
   pack(g,groups,mat,'architecture')
 }
 function canMove(a,p){
   if(a.kind==='door'){
     for(let k=0;k<=16;k++)if(segmentDistance(p,a.wall.p,a.end(k/16))<.285)return false
   }
   if(!a.travel||a.target)return true
   const o=a.item,angle=(o.rotation||0)*pi/180
   const p1=point(a.at,angle+pi/2,a.travel/2)
   const zone=objectBounds({x:p1[0]-a.width/2,z:p1[1]-a.travel/2,w:a.width,d:a.travel,rotation:o.rotation})
   if(overlaps(zone,{x:p[0]-.22,z:p[1]-.22,w:.44,d:.44}))return false
   if(a.obstacles?.some(b=>overlaps(zone,b)))return false
   return !segments[a.floor].some(s=>s.kind!=='door'&&s.owner!==o.id&&overlaps(zone,bounds([s.p,s.q]),.035))
 }
 function furniture(m,i,g,o){
   const register=opts=>{
     const a=add(i,g,opts)
     if(a.travel){
       a.obstacles=m.floors[i].items.filter(b=>b!==o&&
          ['column','shaft','equipment','furniture','lift'].includes(b.type)&&distance(centre(o),centre(b))<o.w+o.d+b.w+b.d+1).map(objectBounds)
       const angle=(o.rotation||0)*pi/180
       a.at=point(centre(o),angle+pi/2,o.d/2)
       a.width=o.w
       if(a.side){a.width=o.w/2;a.at=point(a.at,angle,a.side*o.w/4)}
       const wall={kind:'slider',p:a.at,q:a.at,owner:o.id},update=a.update
       const left={...wall,p:point(a.at,angle,-a.width/2)},right={...wall,p:point(a.at,angle,a.width/2)}
       a.update=t=>{
         update(t)
         const p=point(a.at,angle+pi/2,t*a.travel)
         wall.p=left.q=point(p,angle,-a.width/2);wall.q=right.q=point(p,angle,a.width/2)
       }
       a.update(0);segments[i].push(wall,left,right)
     }
   }
   if(['chair','sofa','bed','couch'].includes(o.kind)){
     const bed=['couch','bed'].includes(o.kind)
     register({item:o,kind:bed?'lie':'sit',label:o.name||o.kind,height:bed?o.h+.05:.49})
   }
   return register
 }
 function use(pos,exit=false,yaw=0){
   if(pose){
     pose.leaving=true;draw();return
   }
   if(exit||!selected)return
   const a=selected
   noticeTime=0
   if(a.kind==='sit'||a.kind==='lie'){
     pose={a,yaw,t:0,leaving:false,angle:-(a.item.rotation||0)*pi/180+(a.kind==='sit'?pi:0)}

   }else{
     if(!canMove(a,[pos.x,pos.z])){
       notice='Step back to leave space to open or close'
       noticeTime=2;draw();return
     }
     hand=.48
     if(a.kind==='door')a.manual=true
     set(a,!a.target)
   }
   draw()
 }
 function cycleNext(){
   if(near.length<2)return
   selected=near[(near.indexOf(selected)+1)%near.length];manualSelection=true;draw()
 }
 function describe(a){
   if(!a)return ''
   if(a.kind==='sit')return 'Sit · '+a.label
   if(a.kind==='lie')return 'Lie down · '+a.label
   const power=['fan','light','tv','tap'].includes(a.kind)
   return (power?(a.target?'Turn off ':'Turn on '):(a.target?'Close ':'Open '))+a.label
 }
 function show(){

   const text=noticeTime>0?notice:pose?'Stand up':describe(selected)
   publish(text, !pose && near.length>1 && !!text && noticeTime<=0,pose?'stand':selected?.kind||'')

 }
 function update({dt,pos,level,yaw,walking,tour,layers,travel}){
   const p=[pos.x,pos.z]
   levelShown=level
   noticeTime=Math.max(0,noticeTime-dt);hand=Math.max(0,hand-dt)
   if(pose){
     pose.t=advance(pose.t,pose.leaving?0:1,dt*2.5)
     if(!pose.t&&pose.leaving){pose=null}
   }
   const candidates=[]
   if(walking)for(const a of lists[level]||[]){
     const d=distance(p,a.at)
     const door=a.kind==='door'
     if(door&&d>2.5)a.manual=false
     if(door&&!a.target&&(tour||travel&&(!a.manual||d<.66)&&d<1.65)&&canMove(a,p))set(a,1)
     if(tour||pose||d>(door?2.15:a.kind==='lie'||a.kind==='fan'||a.kind==='light'?2.35:1.95))continue
     if(layers[a.layer||(door?'architecture':'furniture')]===false)continue
     const dot=((a.at[0]-p[0])*Math.sin(yaw)+(a.at[1]-p[1])*Math.cos(yaw))/Math.max(.001,d)
     if(dot<-.16&&d>.8)continue
     if(segments[level].some(s=>s.kind!=='door'&&s.kind!=='slider'&&(!a.id||s.opening!==a.id)&&crosses(p,a.at,s.p,s.q)))continue
     if(a.item&&a.kind!=='fan'){
       // A wall-free line alone can still cross a desk or another seat.
       if((a.kind==='sit'||a.kind==='lie')&&obstructions[level].some(({o,c,edges})=>
         o!==a.item&&Math.abs(c[0]-p[0])<3+o.w+o.d&&Math.abs(c[1]-p[1])<3+o.w+o.d&&
         edges.some(([u,v])=>crosses(p,a.at,u,v))))continue
       const fwd=point(centre(a.item),((a.item.rotation||0)*pi/180)+pi/2,1)
       const c=centre(a.item)
       if(!['sit','lie'].includes(a.kind)&&(p[0]-c[0])*(fwd[0]-c[0])+(p[1]-c[1])*(fwd[1]-c[1])<0)continue
     }
     a.rank=d+(1-dot)*1.35+(a.kind==='light'||a.kind==='fan'?.9:0)
     candidates.push(a)
   }
   for(const a of moving){
     const next=advance(a.value,a.target,dt*(a.kind==='door'?2.2:3.6))
     if(a.wall&&a.floor===level&&segmentDistance(p,a.wall.p,a.end(ease(next)))<.26){
       a.target=1-a.target
       continue
     }
     if(a.travel&&a.target&&a.floor===level&&!canMove({...a,target:0},p))a.target=0
     apply(a,next)
     if(next===a.target){
       moving.delete(a)
       if(['door','window','curtains','cupboard','drawer'].includes(a.kind))shadows()
       if(a.kind==='fan'){if(a.target)spinning.add(a);else spinning.delete(a)}
     }
   }
   for(const a of spinning)if(a.floor===level&&walking)a.spin(dt)
   if(!walking||tour){hide();return}
   near=candidates.sort((a,b)=>a.rank-b.rank)
   if(!manualSelection||!near.includes(selected)){selected=near[0];manualSelection=false}
   show()
 }
 function body(pos,yaw){
   const t=ease(pose?.t||0),a=pose?.a
   const delta=pose?pose.angle-yaw:0
   return {look:pose?(yaw-pose.yaw)*t:0,x:pos.x+(a?a.at[0]-pos.x:0)*t,z:pos.z+(a?a.at[1]-pos.z:0)*t,
     yaw:yaw+Math.atan2(Math.sin(delta),Math.cos(delta))*t,
     lie:a?.kind==='lie'?t:0,sit:a?.kind==='sit'?t:0,height:a?.height||0,reach:Math.sin(hand*pi/.48)}
 }
 return {add,clear,reset,doors,furniture,update,body,cycleNext,use,hide,
   get busy(){return !!(moving.size||hand||noticeTime||pose&&(!pose.t||pose.t<1||pose.leaving)||[...spinning].some(a=>a.floor===levelShown))},
   get posed(){return !!pose}}
}
