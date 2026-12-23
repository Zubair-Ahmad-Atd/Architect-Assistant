// Plotwise uses feet with north at +Y and up at +Z. Cedar uses metres with
// north at -Z and up at +Y. Only the renderer crosses this boundary.
import { bounds, rectPoints, overlaps } from './geometry.js'
import { family, kit } from './room-kit.js'

export const FT = 0.3048
export const centre = (x,y) => [x*FT, -y*FT]
export const objectBounds = o => bounds(rectPoints(o))
export const toFeet = r => [r.x/FT, -(r.z+r.d)/FT, (r.x+r.w)/FT, -r.z/FT]

export function doorLeaf(o) {
  const sign = o.hinge === 0 ? 1 : -1
  const start = o.at_ft + (o.hinge === 0 ? 0 : o.width_ft)
  const end = start + sign*(o.width_ft-.1)
  const xy = t => o.axis === 'x' ? centre(o.line,t) : centre(t,o.line)
  return {a:xy(start), b0:xy(end), dir:(o.axis==='x'?1:-1)*sign*o.swing_dir}
}

function wallPiece(part) {
  const [x,z]=centre(...part.c)
  const w=part.s[0]*FT, d=part.s[1]*FT
  const dx=w>d?w/2:0, dz=w>d?0:d/2
  return {kind:'solid', p:[x-dx,z-dz], q:[x+dx,z+dz]}
}

export function windowPiece(o,base) {
  const xy = t => o.axis==='x'?centre(o.line,t):centre(t,o.line)
  return {kind:'window',opening:o.id,p:xy(o.a),q:xy(o.b),sill:(o.z0-base)*FT,head:(o.z1-base)*FT}
}

const names = {
 'side table':'nightstand','tv unit':'media','dining chair':'chair','dining table':'table',
 'counter':'kitchen', 'armchair':'sofa', 'shelves':'shelf'
}
export const cedarTypes = new Set(['bed','side table','wardrobe','sofa','armchair','table','tv unit',
 'dining table','dining chair','counter','wc','basin','shower','shelves','desk','chair','plant','fridge',
 'washer','rack','cabinet','couch','projector','stove','reception','treadmill'])
export function convertItem(o) {
  const kind=names[o.type]||o.type
  const [cx,cz]=centre(o.x,o.y), w=o.w*FT, d=o.d*FT
  // The seats face local -Z. The other assets face local +Z.
  const turn = o.yaw + (kind==='chair'||kind==='sofa'?0:Math.PI)
  return {id:o.id,type:'furniture',kind,room:o.room,x:cx-w/2,z:cz-d/2,w,d,h:o.h*FT,
    rotation:-turn*180/Math.PI, name: o.type==='table'?'Coffee table':o.type==='dining table'?'Family dining':o.type,
    seats:o.seats??1,asset:o.type==='sofa'?'lounge-sofa':undefined,
    sink:o.sink?.map(t=>-t*FT),stove:o.stove?.map(t=>-t*FT)}
}

const sizes={
  nightstand:[.42,.42,.53],
  desk:[1.32,.65,.76],chair:[.52,.54,.93],rack:[.7,.85,1.95],shelf:[1.2,.4,1.9],
  couch:[.78,1.94,.66],counter:[1.5,.62,.92],cabinet:[.75,.51,1.14],table:[1.5,.8,.75],
  wc:[.48,.69,.78],basin:[.61,.5,.84],bed:[1.53,2,.62],sofa:[1.85,.82,.83],stove:[.64,.61,.89],
}
// Only fill otherwise empty rooms with a known purpose. Keep a continuous
// aisle, each opening's swing / approach and the structural footprint clear.
function supplement(r,restricted) {
  const label=r.name+' '+r.role, type=family(r)
  const office=/office|workstation|software|work ?area|studio|staff|admin|manager|training|classroom|computer lab|meeting|conference|reception|waiting|cafe|café/i.test(label)
  const result=[]
  const make=(kind,name,x,z,extra={})=>{
    const [w,d,h]=sizes[kind]
    return {kind,name,x,z,w,d,h,rotation:0,...extra}
  }
  const free=o=>{
    const b=objectBounds(o)
    return b.x>=r.x+.07 && b.z>=r.z+.07 && b.x+b.w<=r.x+r.w-.07 && b.z+b.d<=r.z+r.d-.07 &&
      !restricted.some(a=>overlaps(a,b,.055))&&!result.some(a=>overlaps(objectBounds(a),b,.03))
  }
  const place=(...pieces)=>{
    if(!pieces.every(free))return
    for(const o of pieces)result.push({...o,id:r.id+'-detail-'+result.length,room:r.id,type:'furniture',supplement:true})
  }
  if(office){
    if(/reception|waiting/i.test(label)){
      place(make('counter','Reception counter',r.x+r.w/2-.75,r.z+.86))
      for(let i=0;i<Math.min(5,Math.floor((r.w-.5)/.76));i++)place(make('chair','Visitor waiting chair',r.x+.22+i*.76,r.z+r.d-.95))
    }else if(/meeting|conference|cafe|café/i.test(label)){
      const dx=r.x+r.w/2,dz=r.z+r.d/2
      const w=Math.min(3.5,r.w-1.5)
      if(w>1&&r.d>3){
        place(make('table','Meeting table',dx-w/2,dz-.4,{w}))
        if(result.length)for(let i=0;i<Math.floor(w/.7);i++)for(const side of [-1,1])
          place(make('chair','Meeting chair',dx-w/2+.12+i*.7,dz+side*.77-.27,{rotation:side===-1?180:0}))
      }
    }else{
      const training=/training|classroom|computer lab/i.test(label)
      const cols=Math.min(12,Math.floor((r.w-.92)/1.47)),rows=Math.min(14,Math.floor((r.d-.65)/2.12))
      for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
        const x=r.x+.15+i*1.47+(i>=Math.ceil(cols/2)?.79:0), z=r.z+.3+2.12*j
        place(make('desk',training?'Laptop workstation':'Workstation',x,z,{laptop:training}),make('chair','Task chair',x+.4,z+.76))
      }
    }
  }else if(type==='bedroom'){
    // Try the four headboard walls from a double down to a single bed.
    // A blocked window or an entrance must not force a floating centre bed.
    for(const width of [1.5,1.05])for(const rotation of [0,90,180,270]){
      const a=rotation*Math.PI/180, c=Math.cos(a),s=Math.sin(a)
      const pad=.24
      const half=(rotation%180?r.w:r.d)/2
      const side=(rotation%180?r.d:r.w)/2
      if(half*2 < 2.2+pad || side*2<width+.4)continue
      for(const offset of [0,side-width/2-pad,-side+width/2+pad]){
        const x=r.x+r.w/2+s*(half-1-pad)+offset*c
        const z=r.z+r.d/2-c*(half-1-pad)+offset*s
        const bed=make('bed','Bed',x-width/2,z-1,{w:width,rotation})
        if(!free(bed))continue
        place(bed)
        for(const sign of [-1,1]){
          const dx=sign*(width/2+.29)
          place(make('nightstand','Bedside table',x+c*dx+s*.77-.21,z+s*dx-c*.77-.21,{rotation}))
        }
        return result
      }
    }
  }else if(type){
    for(const o of kit(label,r.w,r.d,make) ?? [])place({...o,x:r.x+o.x,z:r.z+o.z})
  }
  return result
}

export function convertPlan(scene,plan,doors,items){
  const floors=scene.storeys.map(st=>{
    const lv=st.level, base=st.base*FT
    const rooms=(plan.floors.find(f=>f.level===lv)?.rooms??[]).map(r=>({
      id:r.id,type:'room',role:r.type,name:r.name||r.type,x:r.x_ft*FT,z:-(r.y_ft+r.length_ft)*FT,w:r.width_ft*FT,d:r.length_ft*FT
    }))
    const pieces=items.filter(o=>o.level===lv&&cedarTypes.has(o.type)).map(convertItem)
    const openings=scene.openings.filter(o=>o.level===lv)
    const floorParts=scene.parts.filter(p=>p.level===lv)
    const columns=floorParts.filter(p=>p.kind==='column').map(p=>({type:'column',x:(p.c[0]-p.s[0]/2)*FT,z:-(p.c[1]+p.s[1]/2)*FT,w:p.s[0]*FT,d:p.s[1]*FT}))
    const segments=floorParts.filter(p=>p.kind==='wall').map(wallPiece)
    const reserved=[...columns]
    for(const o of openings){
      const line=windowPiece(o,st.base)
      const pass=['main','door','arch','open'].includes(o.kind)
      if(o.kind==='window')segments.push(line)
      else if(!pass)segments.push({...line,kind:'solid'})
      const margin=pass?Math.max(.93,(o.b-o.a)*FT):.17
      const b=bounds([line.p,line.q])
      reserved.push({x:b.x-margin,z:b.z-margin,w:b.w+2*margin,d:b.d+2*margin})
    }
    const fitted=new Set(items.filter(o=>o.level===lv).map(o=>o.room))
    for(const room of rooms)if(!fitted.has(room.id))pieces.push(...supplement(room,reserved))
    return {level:lv, base, clear:(st.wallTop-st.base)*FT, items:[...rooms,...pieces,...columns], segments,
      doors:doors.filter(d=>d.level===lv&&d.points?.length&&d.hinge!=null&&d.swing_dir&&(d.kind==='main'||d.kind==='door'))}
  })
  return {floors}
}
