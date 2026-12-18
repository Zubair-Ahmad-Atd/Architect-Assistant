// A room name can be a schedule key, a translated label or a custom entry.
// Keep the programme's real room role and furniture kinds for reporting.
const families=[
 ['bath',/wash ?room|bath|toilet|powder|ghusal|ghusl|wuzu|restroom|\bwc\b/],
 ['kitchen',/kitchen|rasoi|bawarchi|pantry|cooking/],
 ['bedroom',/bed ?room|master bed|guest room|servant room|suite|flat (studio|\dbed)|sone ka kamra/],
 ['living',/living|lounge|drawing|tv room|baithak|family room/],
 ['dining',/dining|canteen|cafeteria|restaurant/],
 ['laundry',/laundry|utility|housekeeping/],
 ['gym',/workout|cardio|fitness|\bgym\b/],
 ['library',/library|books|record room|store room|storage/],
 ['office',/office|study|cabin|principal|guard room/],
 ['clinic',/exam room|consultation|procedure room|observation/],
 ['server',/server room/],
 ['shop',/shop|showroom|pharmacy|supermarket/],
 ['prayer',/prayer|namaz|masjid/]
]
export function family(room){
 // A master bedroom with an en-suite is still a bedroom.
 if(['bedroom','servant'].includes(room.role))return 'bedroom'
 if(['bath','bath_wc','wc'].includes(room.role))return 'bath'
 const s=[room.name,room.role].join(' ').toLowerCase().replaceAll('_',' ')
 return families.find(([,pattern])=>pattern.test(s))?.[0]
}

// Minimum kit for custom rooms. Optional pieces are fitted after door placement.
export function kit(name,w,d,fixture){
 const type=family({name})
 const fit=(kind,label,x,z,extra={})=>{
   const o=fixture(kind,label,x,z,extra)
   return o.w>0&&o.d>0&&x>=.1&&z>=.1&&x+o.w<=w-.1&&z+o.d<=d-.6?[o]:[]
 }
 switch(type){
  case 'bath': return [...fit('wc','WC',.25,.22),...fit('basin','Washbasin',1.04,.2,{w:.54})]
  case 'kitchen':return [...fit('counter','Kitchen worktop',.2,.2,{w:Math.min(2,w-1.35),h:.91}),...fit('stove','Cooktop',Math.min(w-1,2.28),.21)]
  case 'bedroom':return fit('bed','Bed',(w-Math.min(1.55,w-.8))/2,.17,{w:Math.min(1.55,w-.8)})
  case 'living':return fit('sofa','Family sofa',(w-1.85)/2,d-1.42,{asset:'lounge-sofa'})
  case 'dining':return [...fit('table','Dining table',(w-1.6)/2,d/2-.4,{w:1.6,d:.8}),
    ...[-1,1].flatMap(sign=>[-1,1].flatMap(side=>fit('chair','Dining chair',w/2+side*.45-.27,d/2+sign*.85-.26,{w:.54,d:.52,rotation:sign<0?180:0})))]
  case 'laundry':return fit('cabinet','Washing machine',.3,.25,{w:.65,d:.64,h:.9,interior:'washer'})
  case 'gym':return fit('cabinet','Treadmill',.6,.46,{w:.88,d:1.85,h:1.4,interior:'treadmill'})
  case 'office':return [...fit('desk','Writing desk',.52,.24),...fit('chair','Office chair',.92,1.23)]
  case 'clinic':return fit('couch','Examination couch',.44,.42)
  case 'server':return fit('rack','Server rack',.42,.34)
  case 'shop':case 'library':return fit('shelf',type==='shop'?'Display shelf':'Bookshelf',.23,.22)
  case 'prayer': return []
 }
}
export function detail(o){
 if(o.interior)return o.interior
 const n=(o.equipmentKey||o.name||'').replaceAll('_',' ').toLowerCase()
 if(o.kind==='cabinet'){
   if(/fridge|refrigerator|freezer/.test(n))return 'fridge'
   if(/washing machine|washer|dryer/.test(n))return 'washer'
   if(/treadmill/.test(n))return 'treadmill'
   if(/wardrobe|closet|cupboard|almari/.test(n))return 'wardrobe'
   if(/tv unit|media unit|television/.test(n))return 'media'
   if(/server rack/.test(n))return 'rack'
   if(/cooking range|cooker|stove|cooktop|fryer/.test(n))return 'stove'
   if(/projector/.test(n))return 'projector'
   if(/printer/.test(n))return 'printer'
   if(/water dispenser/.test(n))return 'dispenser'
 }
 if(o.kind==='counter'&&/kitchen|worktop|tea counter|pantry/.test(n))return 'kitchen'
 return o.kind
}
