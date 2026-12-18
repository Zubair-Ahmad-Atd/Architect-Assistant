import {machineMesh} from './machine-mesh.js'
import * as T from 'three'
import {detail} from './room-kit.js'

const linen='#f6f1e5',oak='wood',walnut='#684738',brass='#bb935c',slate='#303c40',steel='#858c89',sage='#708b7f',clay='#b96340'
const sides=[-1,1]
// All dimensions in metres. Local zero is the floor at the centre of the
// recorded footprint. Articulated parts keep their own pivot inside it.
export function interiorKit({box,cushion,mesh,mat,glass,keep}){
 const ring=new T.TorusGeometry(.425,.075,6,24)
 const spout=new T.TorusGeometry(.095,.014,6,15,Math.PI)
 const drum=new T.CylinderGeometry(.5,.5,1,16)
 const disk=(g,x,y,z,w,h,d,c)=>mesh(g,drum,x,y,z,w,h,d,c)
 const paint=document.createElement('canvas')
 paint.width=384;paint.height=216
 const ctx=paint.getContext('2d')
 const sky=ctx.createLinearGradient(0,0,0,216)
 sky.addColorStop(0,'#336782');sky.addColorStop(.65,'#ffc691');sky.addColorStop(1,'#d48255')
 ctx.fillStyle=sky;ctx.fillRect(0,0,384,216)
 ctx.fillStyle='#ffeeab';ctx.beginPath();ctx.arc(249,91,32,0,Math.PI*2);ctx.fill()
 for(let n=0;n<4;n++){
   ctx.fillStyle=['#977a76','#556073','#2b4651','#142d34'][n]
   ctx.beginPath();ctx.moveTo(0,216)
   for(let j=0;j<=384;j+=3)ctx.lineTo(j,114+n*23+24*Math.sin(n+j*.023)+7*Math.cos(j*.053+n*3))
   ctx.lineTo(384,216);ctx.fill()
 }
 const texture=new T.CanvasTexture(paint);texture.colorSpace=T.SRGBColorSpace
 const screen=keep(new T.MeshBasicMaterial({map:keep(texture)}))
 return function build(g,o,register){
  const {w,d}=o,front=d/2,back=-front,k=detail(o)
  const h=k==='wardrobe'?Math.max(2.04,o.h):o.h
  const b=(...args)=>box(g,...args),pad=(...args)=>cushion(g,...args)
  const pivot=(x,y,z)=>{
    const p=new T.Group();p.position.set(x,y,z);g.add(p);return p
  }
  const action=(kind,label,update,opts={})=>register({kind,label,update,item:o,...opts})
  function drawer(top,height,width=w){
    const slide=pivot(0,top-height/2,front-.03)
    box(slide,0,0,0,width-.025,height-.014,.04,oak)
    box(slide,0,0,.036,width*.36,.024,.035,brass)
    box(slide,0,-height*.4,-d*.35,width*.93,.02,d*.7,walnut)
    for(const s of sides)box(slide,s*width*.45,0,-d*.35,.02,height*.76,d*.7,oak)
    action('drawer','drawer',t=>{slide.position.z=front-.03+t*d*.64},{travel:d*.64})
  }
  function cupboard(height,single=false){
    const doors=[]
    const width=single?w:w/2
    for(const s of single?[-1]:sides){
      const door=pivot(s*w*.5,0,front-.03)
      box(door,-s*width*.5,height*.5,0,width-.012,height-.04,.043,single?'#a8b6b4':oak)
      box(door,-s*width*.86,height*.52,.04,.025,Math.min(.48,height*.4),.035,single?slate:brass)
      if(single)box(door,width*.5,height*.67,.024,width,.017,.01,slate)
      doors.push({door,s})
    }
    action('cupboard',single?'fridge':k==='wardrobe'?'wardrobe':'cabinet',t=>{
      for(const {door,s} of doors)door.rotation.y=s*t*1.42
    },{travel:width})
  }
  function casework(height){
    b(0,height/2,back+.02,w,height,.04,walnut)
    for(const s of sides)b(s*(w/2-.02),height/2,0,.04,height,d,oak)
    for(const y of [.07,height-.026])b(0,y,0,w,.05,d,oak)
  }
  function sink(x,y,width){
    const z=back+d*.59,basin=k==='basin'
    const rim=basin?'#fbfaf4':'#a2afad'
    const depth=d*.54
    pad(x,y+.016,z,width,.05,depth,rim)
    pad(x,y+.043,z,width-.041,.01,depth-.038,basin?'#a1adab':'#465d60')
    pad(x,y+.049,z,width-.085,.007,depth-.079,basin?'#c9d4cf':'#748f91')
    disk(g,x,y+.054,z,.05,.006,.05,steel)
    const mixer=basin?brass:steel
    disk(g,x,y+.113,back+.075,.035,.22,.035,mixer)
    mesh(g,spout,x,y+.217,back+.17,1,1,1,mixer).rotation.y=Math.PI/2
    disk(g,x,y+.193,back+.265,.036,.054,.036,mixer)
    b(x+.038,y+.112,back+.075,.062,.02,.031,mixer)
    const stream=b(x,y+.107,back+.265,.014,.112,.014,'#80cad5')
    stream.scale.y=0
    action('tap','tap',t=>{stream.scale.y=t*.112})
  }
  switch(k){
   case 'rack':case 'printer':case 'dispenser':{
     if(k==='rack'&&o.kind!=='rack')return machineMesh(g,{...o,equipmentKey:'server_rack'},box,disk,cushion)
     if(k!=='rack'&&!o.equipmentKey)return machineMesh(g,o,box,disk,cushion)
     return false
   }
   case 'plant':{
     disk(g,0,.24,0,w*.83,.43,d*.83,'#b66f4a')
     disk(g,0,.446,0,w*.95,.063,d*.95,'#bd8258')
     disk(g,0,.479,0,w*.8,.012,d*.8,walnut)
     for(let j=0;j<10;j++){
       const a=j*2.4,stem=pivot(0,.48,0);stem.rotation.y=a
       const height=.33+.39*(j%4)/3
       box(stem,0,height*.43,.052,.012,height*.87,.012,'#405f33').rotation.x=.26
       cushion(stem,0,height,.126,.146,.35,.045,['#628148','#314f35','#476947'][j%3]).rotation.x=.35+j%4*.18
     }
     return true
   }
   case 'table':{
     if(/coffee|family dining/i.test(o.name)){
       b(w*.15,h+.02,0,w*.3,.04,d*.46,'#b76140')
       b(w*.15,h+.047,0,w*.275,.02,d*.43,linen).rotation.y=.11
       disk(g,-w*.231,h+.09,0,.109,.18,.109,'#526f70')
       for(let j=-1;j<=1;j++){
         b(-w*.231+j*.026,h+.205,0,.008,.19,.011,'#537048').rotation.z=-j*.27
         pad(-w*.231+j*.054,h+.297,.01,.057,.089,.057,j?clay:linen).rotation.z=-j*.4
       }
     }
     return false
   }
   case 'bed':{
     b(0,.16,0,w*.92,.24,d*.96,walnut)
     pad(0,.37,0,w,.27,d,linen)
     pad(0,.61,back+.048,w,1.07,.095,'#526c68')
     for(let j=0;j<7;j++)pad((j-3)*w*.139,.79,back+.092,w*.132,.59,.05,'#536c65')
     for(const side of sides){
       pad(side*w*.235,.57,back+d*.205,w*.435,.17,d*.24,linen).rotation.y=side*.06
       pad(side*w*.204,.67,back+d*.298,w*.36,.145,d*.19,'#dcb892').rotation.x=.35
     }
     pad(0,.536,d*.161,w,.15,d*.676,'#809b8d')
     pad(0,.619,-d*.103,w*.996,.063,d*.118,linen)
     pad(0,.626,d*.312,w,.069,d*.174,clay)
     for(const z of [.248,.37])b(0,.663,z*d,w*.91,.003,.009,'#f2ce98')
     return true
   }
   case 'nightstand':{
     casework(h);drawer(h-.04,h*.43)
     disk(g,0,h+.02,0,.185,.04,.185,brass);b(0,h+.15,0,.021,.26,.021,brass)
     disk(g,0,h+.325,0,.245,.185,.245,'#ffe1a1')
     return true
   }
   case 'wardrobe':case 'fridge':case 'cabinet':{
     if(o.name==='Teaching display')return false
     if(o.equipment&&k==='cabinet')return machineMesh(g,o,box,disk,cushion)
     casework(h)
     for(let j=1;j<=3;j++)b(0,h*j/4,0,w,.026,d*.85,k==='fridge'?linen:oak)
     if(k==='wardrobe')for(let j=0;j<3;j++)pad(-w*.2,h*.5+.06+j*.082,0,w*.48,.082,d*.65,[sage,linen,clay][j])
     if(k==='fridge')for(let j=-1;j<2;j++)disk(g,w*.21*j,h*.25+.12,0,.077,.218,.077,[sage,clay,linen][j+1])
     cupboard(h,k==='fridge')
     return true
   }
   case 'shelf':{
     casework(h)
     for(let j=0;j<4;j++){
       const y=.08+j*(h-.12)/4
       b(0,y,0,w,.035,d,oak)
       for(let i=0;i<7;i++){
         const height=(.16+.013*((j+3*i)%5))*h
         b((i-3)*w*.126,y+.02+height/2,d*.08,w*.117,height,d*.68,[slate,clay,sage,linen,brass][(j+i)%5])
       }
     }
     return true
   }
   case 'media':{
     g.userData.display=true
     casework(.54)
     for(const s of sides)b(w*.29*s,.26,0,w*.37,.35,d,oak)
     b(0,.24,0,w*.18,.11,d,slate)
     b(0,1.04,-d*.26,.07,1,.05,slate)
     b(0,1.14,0,w*.95,.54*w,.067,slate)
     const panel=b(0,1.14,.037,w*.92,.513*w,.009,'#152726')
     action('tv','TV',t=>{panel.material=t>.5?screen:mat('#152726')},{on:true})
     return true
   }
   case 'kitchen':{
     const y=.92
     casework(.611)
     b(0,.66,back+.014,w,.49,.025,walnut)
     for(const s of sides)b(s*(w/2-.02),.72,0,.04,.41,d,oak)
     b(0,.14,0,w*.95,.115,d*.8,'#425955')
     for(const s of sides){
       const door=pivot(s*w*.5,0,front-.035)
       box(door,-s*w*.25,.372,0,w*.49,.48,.046,sage)
       box(door,-s*(w/2-.052),.495,.035,.02,.147,.035,brass)
       action('cupboard',s<0?'left cabinet':'right cabinet',t=>{door.rotation.y=s*1.23*t},{travel:w*.47,side:s})
     }
     b(0,1.28,back+.016,w,.731,.025,'#d6d6cc')
     for(let row=0;row<5;row++)for(let col=0;col<10;col++)
       b((col-4.5)*w/10,1+row*.144,back+.035,w*.1-.008,.136,.022,(row+col)%3?'#f7f3e8':'#eae7da')
     for(const side of sides){
       const x=w*(.36+side*.045)
       disk(g,x,1.01,back+.147,.122,.172,.122,side>0?linen:clay)
       disk(g,x,1.104,back+.147,.123,.021,.123,oak)
     }
     b(0,y-.032,0,w,.066,d,linen)
     drawer(.876,.256)
     if(o.sink||o.supplement)sink(o.sink?(o.sink[0]+o.sink[1])/2:-w*.206,y,Math.min(w*.51,.65))
     if(o.stove){
       const centre=(o.stove[0]+o.stove[1])/2,size=Math.abs(o.stove[1]-o.stove[0])
       b(centre,y+.015,0,size,.03,d*.8,slate)
       for(const i of sides)for(const j of sides){
         disk(g,centre+i*size*.24,y+.036,j*d*.19,.18,.021,.18,steel)
         disk(g,centre+i*size*.24,y+.05,j*d*.19,.128,.01,.128,slate)
       }
     }
     if(!o.stove&&!o.sink)b(w*.28,y+.022,0,w*.31,.045,d*.54,oak)
     for(let n=0;n<3;n++){
       const x=(n-1)*w/3
       b(x,1.99,back+.158,w/3-.013,.68,.313,oak)
       b(x,1.72,back+.33,.145,.017,.03,brass)
     }
     b(0,1.635,back+.268,w*.95,.018,.035,'#ffe1a1')
     return true
   }
   case 'stove':{
     b(0,h*.5,0,w,h,d,steel);b(0,h*.44,front,w*.87,h*.57,.021,slate)
     b(0,h*.674,front+.028,w*.76,.023,.042,steel)
     for(const a of sides)for(const s of sides){
       disk(g,w*.234*a,h+.016,d*.234*s,.22,.032,.22,slate)
       disk(g,w*.234*a,h+.035,d*.234*s,.14,.012,.14,steel)
       disk(g,w*(a*.25+s*.088),h*.84,front+.024,.054,.044,.054,slate).rotation.x=Math.PI/2
     }
     b(0,1.78,back+.2,w,.092,.42,steel);b(0,2.08,back+.135,w*.42,.54,.26,steel)
     return true
   }
   case 'basin':{
     b(0,.39,0,w*.89,.73,d*.93,oak);b(0,.78,0,w,.115,d,linen)
     for(const y of [.25,.56]){
       b(0,y,front,w*.89,.294,.032,'#688880')
       b(0,y+.067,front+.026,w*.36,.026,.035,brass)
     }
     disk(g,w*.371,.903,back+.055,.06,.146,.06,clay)
     disk(g,w*.371,.996,back+.055,.034,.041,.034,slate)
     b(0,1.44,back+.003,w,.78,.043,oak)
     sink(0,.84,w*.85)
     b(0,1.58,back+.03,w,.79,.04,brass);b(0,1.58,back+.056,w-.042,.744,.014,'#b5ced1')
     for(const v of [0,.056])b(-w*.08,1.51+v,back+.065,w*.61,.017,.004,'#dfeeea').rotation.z=.82
     b(0,2.015,back+.075,w,.045,.09,'#fff4dd')
     return true
   }
   case 'wc':{
     pad(0,.4,back+.088,w*.88,.8,.174,linen)
     pad(0,.796,back+.088,w*.92,.038,.177,'#fefdf4')
     disk(g,0,.81,back+.08,.068,.018,.068,steel)
     disk(g,0,.215,.055,w*.69,.42,d*.67,linen)
     disk(g,0,.43,.07,w*.94,.057,d*.78,linen)
     disk(g,0,.46,.07,w*.71,.008,d*.61,'#8dabad')
     mesh(g,ring,0,.47,.07,w*.95,d*.76,.26,'#fffdfa').rotation.x=Math.PI/2
     return true
   }
   case 'shower':{
     b(0,.04,0,w,.08,d,linen)
     disk(g,0,.087,0,.082,.012,.082,steel)
     b(0,1.22,back+.05,.034,1.54,.026,steel)
     b(0,1.99,back+.18,.036,.035,.3,steel)
     disk(g,0,1.953,back+.31,.22,.042,.22,steel)
     for(const a of sides){
       const pane=b(a*(w/2-.022),1,0,.018,1.95,d,linen);pane.material=glass;pane.castShadow=false
       b(a*(w/2-.022),1,front-.014,.027,1.95,.027,steel)
     }
     return true
   }
   case 'washer':{
     b(0,h/2,0,w,h,d,linen)
     for(const [size,c] of [[.76,steel],[.61,slate],[.46,'#487084']])disk(g,0,h*.44,front+(1-size)*.05,w*size,.025,w*size,c).rotation.x=Math.PI/2
     b(w*.23,h*.84,front,.21,.085,.018,slate)
     return true
   }
   case 'treadmill':{
     b(0,.12,0,w,.18,d,slate);b(0,.216,0,w*.77,.014,d*.91,'#515e62')
     for(const s of sides)b(s*w*.42,.674,back+.27,.052,1.14,.056,steel)
     b(0,1.22,back+.27,w,.32,.14,slate).rotation.x=-.42
     return true
   }
   case 'projector':{
     b(0,h*.41,0,w*.94,h*.82,d*.92,linen)
     disk(g,w*.23,h*.46,d*.47,w*.24,.054,w*.24,slate).rotation.x=Math.PI/2
     return true
   }
  }
  return false
 }
}
