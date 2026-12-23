// Catalogue silhouettes use the equipment footprint supplied by the user.
// They are for visual identification, not manufacturer or installation data.
export function machineMesh(g,o,box,cylinder,pad){
 const {w,d,h}=o,key=o.equipmentKey||''
 const ink='#35444c',metal='#858c89',cream='#ecefe5',blue='#416e76',yellow='#ce9345'
 // Local coordinates are fractions of the recorded footprint.
 const panel=(x,y,z,a,b,c,color)=>box(g,x*w,y*h,z*d,a*w,b*h,c*d,color)
 const drum=(x,y,z,a,b,c,color)=>cylinder(g,x*w,y*h,z*d,a*w,b*h,c*d,color)
 const wheel=(x,y,z,size)=>{drum(x,y,z,size,.1,size*d/h,ink).rotation.z=Math.PI/2}
 const sides=[-1,1]
 if(['network_rack','server_rack','ups','generator_100kva','chiller_ac','split_ac','compressor'].includes(key)){
   panel(0,.51,0,.98,.97,.92,metal)
   panel(0,.5,.46,.92,.9,.038,ink)
   for(let j=0;j<9;j++){
     panel(0,.11+j*.09,.486,.78,.064,.024,blue)
     panel(.29,.11+j*.09,.498,.05,.02,.004,j===4?yellow:'#8cda98')
   }
 }else if(['workstation_pc','computer','pos','sound_system','ultrasound_machine','lab_analyser'].includes(key)){
   panel(0,.06,0,.94,.12,.82,ink)
   panel(0,.41,-.21,.12,.71,.15,metal)
   panel(0,.68,-.12,.93,.58,.124,ink)
   panel(0,.68,-.05,.87,.51,.024,'student-screen')
   panel(0,.15,.22,.71,.04,.32,'keyboard')
 }else if(['car','motorbike','forklift','hand_pallet'].includes(key)){
   const bike=key==='motorbike',fork=key==='forklift',lift=key==='hand_pallet'||fork
   if(lift){
     for(const side of sides)panel(.29*side,.07,.13,.15,.06,.74,yellow)
     panel(0,.4,-.15,.73,.74,.08,ink)
   }
   if(key!=='hand_pallet'){
     const width=bike?.43:.89
     pad(g,0,h*.31,-d*(lift?.32:0),w*width,h*.33,d*(lift?.34:.93),fork?yellow:blue)
     pad(g,0,h*.575,-d*(lift?.32:.04),w*width*.89,h*.33,d*(lift?.31:.52),ink)
     if(!bike)panel(0,.73,lift?-.32:-.04,.71,.065,lift?.31:.43,cream)
     for(const s of sides){
       wheel(bike?0:s*.42,.156,-.31,.29)
       wheel(bike?0:s*.42,.156,.31,.29)
       if(!lift)panel(s*.31,.33,.463,.19,.069,.025,'#ffe8af')
     }
   }
 }else if(['coffee_machine','water_pump','geyser','water_tank','tandoor','autoclave','exhaust_fan'].includes(key)){
   if(key==='coffee_machine'){
     panel(0,.09,0,.94,.17,.91,ink);panel(0,.5,-.27,.93,.85,.37,metal)
     panel(0,.82,0,.96,.36,.9,ink);panel(0,.82,.46,.54,.19,.028,blue)
     drum(0,.3,.24,.34,.28,.35,cream);drum(0,.56,.24,.14,.21,.15,metal)
   }else{
     drum(0,.46,0,.92,.88,.92,key==='tandoor'?'#ad5739':blue)
     for(const y of [.08,.8,.91])drum(0,y,0,.96,.04,.96,metal)
     drum(0,.95,0,.59,.06,.59,ink)
   }
 }else if(['display_chiller','walk_in_chiller','shelving','book_racks','pallet_rack','weight_rack','power_rack','multi_gym'].includes(key)){
   for(const s of sides)for(const t of sides)panel(.46*s,.5,.45*t,.065,.99,.065,ink)
   for(let j=0;j<4;j++){
     panel(0,.06+j*.26,0,.97,.046,.96,metal)
     for(const s of sides)panel(s*.22,.16+j*.26,-.08,.39,.14,.68,[ink,blue,yellow,cream][j])
   }
 }else if(key==='ceiling_fan'||key==='exhaust_hood'){
   if(key==='ceiling_fan'){
     drum(0,.8,0,.2,.18,.2,metal)
     for(let j=0;j<3;j++)panel(0,.69,0,.98,.025,.092,ink).rotation.y=j*Math.PI/3
   }else{panel(0,.67,0,.97,.18,.91,metal);panel(0,.86,-.24,.45,.28,.37,ink)}
 }else if(key==='dental_chair'||key==='xray_machine'){
   panel(0,.085,0,.77,.17,.74,metal);drum(0,.24,0,.36,.36,.29,ink)
   pad(g,0,h*.43,0,w*.65,h*.16,d*.74,blue)
   pad(g,0,h*.62,-d*.24,w*.64,h*.39,d*.19,blue).rotation.x=-.4
   panel(.395,.48,-.27,.062,.86,.062,metal);panel(.22,.905,-.27,.422,.05,.06,cream)
   drum(0,.863,-.27,.18,.14,.136,ink)
 }else{
   // Unspecified industrial equipment keeps a neutral housing.
   panel(0,.075,0,.91,.14,.82,ink)
   panel(0,.5,0,.98,.78,.92,metal)
   panel(0,.61,.466,.74,.34,.036,ink)
   panel(-.125,.61,.488,.39,.26,.018,blue)
   for(const s of sides)panel(.21+s*.067,.59,.491,.062,.056,.014,s>0?yellow:cream)
   panel(0,.929,0,.97,.072,.87,ink)
 }
 return true
}
