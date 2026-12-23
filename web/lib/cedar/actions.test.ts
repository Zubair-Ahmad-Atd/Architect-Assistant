import { expect, it, vi } from "vitest";
import { Group } from "three";
import { createActions } from "./walk-actions";
import { nearestLights } from "../phase10d/interior";

function setup(kind: string, door = false) {
  const item = {id:"object",kind,type:"furniture",x:0,z:0,w:1,d:1,h:.5,rotation:0,name:kind};
  const segments: {kind:string; p:number[]; q:number[]}[][]=[[]];
  const model = {floors:[{ items: door ? [] : [item], doors: door
    ? [{kind:"door",id:"front",axis:"y",line:0,at_ft:0,width_ft:3,hinge:0,swing_dir:1}] : [] }]};
  const pos = {x:.5,z:door ? 1.3 : 1.9};
  const notify = vi.fn();
  const actions = createActions(segments,vi.fn(),vi.fn(),notify);
  const group = new Group();
  actions.doors(model,0,group,{box:vi.fn(),mat:vi.fn()});
  const tick = (n=1) => {
    for (let i=0;i<n;i++) actions.update({dt:.05,pos,level:0,yaw:Math.PI,walking:true,tour:false,layers:{},travel:false});
  };
  const label = () => notify.mock.calls.at(-1)?.[0].label;
  return {actions,item,model,segments,pos,group,tick,label};
}

it("uses the same chair for sitting and standing without moving the plan item",()=>{
  const {actions,item,model,pos,group,tick,label}=setup("chair");
  actions.furniture(model,0,group,item);
  tick();
  expect(label()).toBe("Sit · chair");
  actions.use(pos);
  tick(10);
  expect(actions.body(pos,0).sit).toBe(1);
  expect(label()).toBe("Stand up");
  actions.use(pos);
  tick(10);
  expect(actions.posed).toBe(false);
  expect(item.z).toBe(0);
});

it("moves the door collision segment with the leaf and keeps the swing clear",()=>{
  const {actions,segments,pos,tick,label}=setup("door",true);
  tick();
  expect(label()).toBe("Close door");
  const leaf=segments[0][0];
  expect(leaf.q[0]).toBeCloseTo(0);
  actions.use(pos);
  tick(15);
  expect(leaf.q[1]).toBeCloseTo(0);
  expect(label()).toBe("Open door");
  pos.z=.1;
  actions.use(pos);
  tick();
  expect(label()).toMatch(/step back/i);
  expect(leaf.q[1]).toBeCloseTo(0);
  pos.z=1.3;
  tick(45);
  actions.use(pos);
  tick(15);
  expect(leaf.q[0]).toBeCloseTo(0);
});

it("opens a reachable drawer and resets its blocker on exit",()=>{
  const {actions,model,item,pos,group,tick,label,segments}=setup("drawer");
  let slide=0;
  const add=actions.furniture(model,0,group,item);
  add({item,kind:"drawer",label:"drawer",travel:.35,update:(v:number)=>{slide=v;}});
  tick();
  expect(label()).toBe("Open drawer");
  actions.use(pos);
  tick(10);
  expect(slide).toBe(1);
  expect(segments[0][0].p[1]).toBeCloseTo(1.35);
  actions.reset();
  expect(slide).toBe(0);
  expect(segments[0][0].p[1]).toBeCloseTo(1);
});

it("selects only the nearest lights that are on for the current storey",()=>{
  const lights=[8,3,9,1,2,0].map((x,i)=>({x,y:0,z:0,room:"room"+i,level:i===5?1:0,warm:true,off:i===3}));
  expect(nearestLights(lights,0,0,0,0,2).map(l=>l.x)).toEqual([2,3]);
  expect(nearestLights(lights,null,0,0,0,3).map(l=>l.x)).toEqual([0,2,3]);
});
