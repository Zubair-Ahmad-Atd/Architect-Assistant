export const EPS = 1e-6
export const round = n => Math.round(n * 10000) / 10000
export const distance = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1])
export const pairs = points => points.map((p, i) => [p, points[(i + 1) % points.length]])
export function bounds(points) {
  if (!points.length) return {x:0,z:0,w:0,d:0}
  const xs = points.map(p=>p[0]), zs = points.map(p=>p[1])
  const x = Math.min(...xs), z = Math.min(...zs)
  return {x,z,w:Math.max(...xs)-x,d:Math.max(...zs)-z}
}
export function along(p, q, offset) {
  const t = offset / (distance(p,q) || 1)
  return [p[0]+(q[0]-p[0])*t, p[1]+(q[1]-p[1])*t]
}
export function projection(p, a, b) {
  return ((p[0]-a[0])*(b[0]-a[0])+(p[1]-a[1])*(b[1]-a[1])) / (distance(a,b)||1)
}
export function segmentDistance(p, a, b) {
  return distance(p,along(a,b,Math.min(distance(a,b),Math.max(0,projection(p,a,b)))))
}
export function rectPoints({x,z,w,d,rotation=0}) {
  const cx=x+w/2, cz=z+d/2, a=rotation*Math.PI/180, c=Math.cos(a), s=Math.sin(a)
  return [[-w/2,-d/2],[w/2,-d/2],[w/2,d/2],[-w/2,d/2]].map(([u,v])=>[round(cx+u*c-v*s),round(cz+u*s+v*c)])
}
export const overlaps = (a,b,pad=0) => a.x<b.x+b.w+pad-EPS && a.x+a.w>b.x-pad+EPS && a.z<b.z+b.d+pad-EPS && a.z+a.d>b.z-pad+EPS
