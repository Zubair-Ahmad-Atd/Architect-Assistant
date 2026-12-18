import { describe, expect, it } from "vitest";
import { FT, centre, convertItem, convertPlan, doorLeaf, objectBounds, toFeet } from "./bridge";
import { doorSwing, type Door } from "../phase9/drawing";
import { createActions } from "./walk-actions";

describe("Cedar in Plotwise", () => {
  it("preserves plan coordinates for every hinge, axis and swing", () => {
    for (const axis of ["x","y"] as const) for(const hinge of [0,1] as const) for(const swing_dir of [-1,1] as const) {
      const d: Door = {id:"door",level:0,kind:"door",from:"hall",to:"room",axis,hinge,swing_dir,
        line:12,at_ft:5,width_ft:3,points:[[0,0],[0,1]],pinned:false};
      const expected=doorSwing(d)!;
      const {a,b0,dir}=doorLeaf(d);
      expect(a).toEqual(centre(...expected.hinge));
      const rotated=[a[0]-dir*(b0[1]-a[1]),a[1]+dir*(b0[0]-a[0])];
      const tip=centre(...expected.tip);
      for(let j=0;j<2;j++)expect(Math.abs(rotated[j]-tip[j])).toBeLessThanOrEqual(.101*FT);
    }
  });

  it("aligns the back and footprint of rotated furniture with the plan",()=>{
    for(const type of ["bed","sofa","side table","dining chair","counter"]){
      const o=convertItem({x:12,y:7,w:6,d:4,h:2,yaw:Math.PI/2,type});
      const bounds=toFeet(objectBounds(o));
      [10,4,14,10].forEach((n,i)=>expect(bounds[i]).toBeCloseTo(n,3));
      expect(o.h).toBeCloseTo(.6096);
    }
  });

  it("keeps basements and high floors distinct, respects columns, and leaves the source unchanged",()=>{
    const scene={storeys:[-1,0,4].map(level=>({level,base:level*11,wallTop:level*11+10})),
      openings:[],parts:[{level:0,kind:"column",c:[2,18,1],s:[3,3,10]}]};
    const plan={floors:scene.storeys.map(({level})=>({level,rooms:[
      {type:"other",name:"Software house",id:"office",x_ft:0,y_ft:0,width_ft:20,length_ft:20}
    ]}))};
    const before=structuredClone(plan);
    const m=convertPlan(scene,plan,[],[]);
    expect(m.floors.map((f:{base:number})=>f.base)).toEqual([-11*FT,0,44*FT]);
    const count=(i:number)=>m.floors[i].items.filter((o:{kind:string})=>o.kind==="desk").length;
    expect(count(1)).toBeGreaterThan(0);
    expect(count(1)).toBeLessThan(count(0));
    expect(count(0)).toBe(count(2));
    expect(plan).toEqual(before);
  });

  it.each([
    ["Master bedroom with bath","bedroom","bed"],["Bedroom 2","bedroom","nightstand"],
    ["Washroom","bath","wc"],["Kitchen","kitchen","stove"],["TV lounge","living","sofa"],
    ["Dining","dining","table"],["Laundry","other","cabinet"],["Gym","other","cabinet"],
    ["Library","other","shelf"],["Study","other","desk"],["Exam room","other","couch"],
    ["Server room","other","rack"],["Shop","other","shelf"],["Training centre","other","desk"],
    ["Reception","other","counter"],["Meeting room","other","chair"],
  ])("furnishes an empty %s with finite dimensions", (name,type,expected)=>{
    const scene={storeys:[{level:0,base:0,wallTop:10}],openings:[],parts:[]};
    const room={type,name,id:"r",x_ft:4,y_ft:8,width_ft:18,length_ft:20};
    const plan={floors:[{level:0,rooms:[room]}]};
    const pieces=convertPlan(scene,plan,[],[]).floors[0].items.slice(1);
    expect(pieces).toContainEqual(expect.objectContaining({kind:expected}));
    for(const o of pieces){
      expect([o.w,o.d,o.h].every(n=>n>0 && Number.isFinite(n))).toBe(true);
      const [x0,y0,x1,y1]=toFeet(objectBounds(o));
      expect(x0>=4 && y0>=8 && x1<=22 && y1<=28).toBe(true);
    }
  });

  it("supports walking up to a bed, lying down, standing up and leaving the view",()=>{
    const hints:string[]=[];
    const actions=createActions([[]],()=>{},()=>{},(v:{label:string})=>hints.push(v.label));
    const item={id:'bed',kind:'bed',type:'furniture',x:0,z:0,w:1.5,d:2,h:.6,rotation:0,name:'bed'};
    const model={floors:[{items:[item],doors:[]}]};
    const pos={x:.75,z:-.45};
    const tick=()=>actions.update({dt:.1,pos,level:0,yaw:0,walking:true,tour:false,layers:{},travel:false});
    actions.doors(model,0,{}, {box:()=>{},mat:()=>({})});
    actions.furniture(model,0,{},item);
    tick();
    expect(hints.at(-1)).toBe("Lie down · bed");
    actions.use(pos);
    for(let i=0;i<6;i++)tick();
    expect(actions.body(pos,0).lie).toBe(1);
    expect(hints.at(-1)).toBe("Stand up");
    actions.use(pos);
    for(let i=0;i<6;i++)tick();
    expect(actions.posed).toBe(false);
    actions.clear();
    expect(hints.at(-1)).toBe("");
  });
});
