import * as T from 'three'

// Feet at Y=0, facing local +Z. Hips anchor both the chair and bed poses.
export function person({mesh,egg,box}){
 const root=new T.Group(),bones=[]
 root.name='Visitor'
 const cloth='#216661',jeans='#354355',skin='#b77a52',hair='#302721',sole='#eee3cf'
 const joint=(parent,x,y,z)=>{
   const node=new T.Group();node.position.set(x,y,z);parent.add(node);return node
 }
 const tube=new T.CylinderGeometry(.5,.39,1,9)
 const taper=(g,x,y,z,w,h,d,c)=>mesh(g,tube,x,y,z,w,h,d,c)
 const hips=joint(root,0,.91,0),chest=joint(hips,0,0,0),head=joint(chest,0,.685,0)
 egg(hips,0,.016,0,.36,.23,.24,jeans)
 taper(chest,0,.265,0,.41,.51,.257,cloth)
 egg(chest,0,.473,0,.456,.147,.246,cloth)
 taper(chest,0,.542,0,.125,.14,.129,skin)
 taper(chest,0,.525,0,.175,.052,.18,'#184540')
 box(chest,.105,.369,.12,.106,.111,.009,'#23574f')
 egg(head,0,0,.003,.212,.275,.222,skin)
 egg(head,0,.079,-.02,.231,.152,.239,hair)
 egg(head,0,.02,-.062,.206,.198,.13,hair)
 egg(head,.015,.106,.048,.198,.097,.149,hair).rotation.z=.19
 egg(head,0,-.026,.11,.03,.046,.031,skin)
 egg(head,0,-.067,.094,.051,.008,.012,'#763e35')
 for(const side of [-1,1]){
   egg(head,side*.102,-.013,.002,.036,.057,.034,skin)
   egg(head,side*.044,.003,.103,.018,.014,.012,hair)
   box(head,side*.044,.022,.101,.039,.007,.011,hair).rotation.z=-side*.09
   const leg=joint(hips,.092*side,0,0),knee=joint(leg,0,-.438,0)
   taper(leg,0,-.22,0,.177,.455,.20,jeans);egg(knee,0,0,0,.151,.171,.158,jeans)
   taper(knee,0,-.193,0,.148,.399,.164,jeans)
   egg(knee,0,-.394,.043,.128,.127,.265,'#333332')
   egg(knee,0,-.438,.046,.13,.05,.267,sole)
   const arm=joint(chest,side*.214,.466,0),elbow=joint(arm,0,-.287,0)
   egg(arm,0,-.027,0,.126,.149,.154,cloth)
   taper(arm,0,-.13,0,.126,.23,.145,cloth)
   taper(arm,0,-.252,0,.097,.091,.097,skin)
   egg(elbow,0,0,0,.085,.102,.091,skin)
   taper(elbow,0,-.115,0,.092,.238,.097,skin)
   egg(elbow,0,-.282,.012,.065,.146,.086,skin)
   bones.push({side,leg,knee,arm,elbow})
 }
 function update(phase,gait,sit,lie,reach,height){
   const step=Math.sin(phase)*gait
   hips.position.y=.91+.022*Math.sin(phase*2)*gait+sit*(height+.065-.91)+lie*(height+.19-.91)
   hips.rotation.x=-lie*Math.PI/2
   chest.rotation.set(-.09*sit+.06*gait,-step*.1,0)
   head.rotation.x=.06*sit+.08*lie
   for(const {side,leg,knee,arm,elbow} of bones){
     const bend=Math.max(0,side*Math.cos(phase))*gait
     leg.rotation.x=step*.43*side-.24*bend-1.53*sit
     knee.rotation.x=.57*bend+1.52*sit
     arm.rotation.z=side*(.075+.095*lie)
     arm.rotation.x=-step*.39*side-.37*sit-(side<0?reach*1.1:0)
     elbow.rotation.x=-.14-.25*gait-.98*sit-.34*reach
   }
 }
 return {root,update}
}
