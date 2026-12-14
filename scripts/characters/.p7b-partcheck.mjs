// scratch: bake one part and report dark vertices / flipped triangles
import { buildCharacter } from "./character-builder.js";
import { bakePart } from "./bake-lib.js";
const [id, lod, name] = process.argv.slice(2);
const def = (await import(`./defs/${id}.js`)).default;
const built = buildCharacter(def, lod);
for (const spec of built.parts) {
  if (!name.split(",").includes(spec.name)) continue;
  if (process.env.H) spec.h = +process.env.H; if (process.env.TRIS) spec.tris = +process.env.TRIS; if (process.env.ERR) spec.error = +process.env.ERR;
  const p = bakePart(spec);
  const n = p.vertexCount; let dark = 0;
  for (let v = 0; v < n; v++) { const l = (p.colors[v*3]+p.colors[v*3+1]+p.colors[v*3+2])/3; if (l < 90) dark++; }
  const P = (v) => [0,1,2].map((a) => p.min[a] + (p.quant[v*3+a] + 32768) / 65535 * (p.max[a]-p.min[a]));
  let flip = 0;
  for (let t = 0; t < p.idx.length; t += 3) {
    const a = P(p.idx[t]), b = P(p.idx[t+1]), c = P(p.idx[t+2]);
    const e1 = [b[0]-a[0], b[1]-a[1], b[2]-a[2]], e2 = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
    const fn = [e1[1]*e2[2]-e1[2]*e2[1], e1[2]*e2[0]-e1[0]*e2[2], e1[0]*e2[1]-e1[1]*e2[0]];
    let vn = [0,0,0]; for (const v of [p.idx[t],p.idx[t+1],p.idx[t+2]]) for (let k=0;k<3;k++) vn[k]+=p.normals[v*3+k];
    if (fn[0]*vn[0]+fn[1]*vn[1]+fn[2]*vn[2] < 0) flip++;
  }
  console.log(spec.name, "verts", n, "tris", p.idx.length/3, "dark verts", dark, "flipped tris", flip);
}
