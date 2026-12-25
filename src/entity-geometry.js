/*! Geometry/UV layout adapted from PrismarineJS/prismarine-viewer. Copyright (c) 2020 PrismarineJS. MIT license: /entity-models-license.txt */
import * as THREE from 'three';
const faces=[
 {dir:[0,1,0],u0:[0,0,1],v0:[0,0,0],u1:[1,0,1],v1:[0,0,1],corners:[[0,1,1,0,0],[1,1,1,1,0],[0,1,0,0,1],[1,1,0,1,1]]},
 {dir:[0,-1,0],u0:[1,0,1],v0:[0,0,0],u1:[2,0,1],v1:[0,0,1],corners:[[1,0,1,1,0],[0,0,1,0,0],[1,0,0,1,1],[0,0,0,0,1]]},
 {dir:[1,0,0],u0:[1,0,1],v0:[0,0,1],u1:[1,0,2],v1:[0,1,1],corners:[[1,1,1,1,0],[1,0,1,1,1],[1,1,0,0,0],[1,0,0,0,1]]},
 {dir:[-1,0,0],u0:[0,0,0],v0:[0,0,1],u1:[0,0,1],v1:[0,1,1],corners:[[0,1,0,1,0],[0,0,0,1,1],[0,1,1,0,0],[0,0,1,0,1]]},
 {dir:[0,0,-1],u0:[0,0,1],v0:[0,0,1],u1:[1,0,1],v1:[0,1,1],corners:[[1,0,0,1,1],[0,0,0,0,1],[1,1,0,1,0],[0,1,0,0,0]]},
 {dir:[0,0,1],u0:[1,0,2],v0:[0,0,1],u1:[2,0,2],v1:[0,1,1],corners:[[0,0,1,1,1],[1,0,1,0,1],[0,1,1,1,0],[1,1,1,0,0]]}
];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export function createEntityMesh(model,material,{slim=false}={}){const definitions=structuredClone(model.bones||[]),bones={},index=new Map(),vertices=[],normals=[],uvs=[],skinIndices=[],skinWeights=[],indices=[];
 for(const [i,definition]of definitions.entries()){const bone=new THREE.Bone();bone.name=definition.name;bone.position.fromArray(definition.pivot||[0,0,0]);const angles=definition.bind_pose_rotation||definition.rotation||[0,0,0];bone.rotation.set(...angles.map(n=>-n*Math.PI/180));bones[definition.name]=bone;index.set(definition.name.toLowerCase(),{definition,bone});
  for(const cube of definition.cubes||[]){const c={...cube,origin:[...cube.origin],size:[...cube.size]};if(slim&&/(?:arm|sleeve)/i.test(definition.name)&&c.size[0]===4){c.size[0]=3;if(c.origin[0]<0)c.origin[0]++;}const turn=new THREE.Euler(...(c.rotation||[0,0,0]).map(n=>-n*Math.PI/180)),pivot=new THREE.Vector3(...(c.pivot||[0,0,0]));
   for(const f of faces){const start=vertices.length/3;for(const p of f.corners){let u=((c.uv?.[0]||0)+dot(p[3]?f.u1:f.u0,c.size))/(model.texturewidth||64);const v=((c.uv?.[1]||0)+dot(p[4]?f.v1:f.v0,c.size))/(model.textureheight||64);if(c.mirror||definition.mirror){const other=((c.uv?.[0]||0)+dot(p[3]?f.u0:f.u1,c.size))/(model.texturewidth||64);u=other;}const inflate=c.inflate||0;let point=new THREE.Vector3(...c.origin.map((n,k)=>n+p[k]*c.size[k]+(p[k]?inflate:-inflate)));point.sub(pivot).applyEuler(turn).add(pivot).sub(bone.position).applyEuler(bone.rotation).add(bone.position);vertices.push(point.x,point.y,point.z);const normal=new THREE.Vector3(...f.dir).applyEuler(turn).applyEuler(bone.rotation);normals.push(normal.x,normal.y,normal.z);uvs.push(u,v);skinIndices.push(i,0,0,0);skinWeights.push(1,0,0,0);}indices.push(start,start+1,start+2,start+2,start+1,start+3);}
  }
 }
 const roots=[];for(const d of definitions){const parent=d.parent?index.get(d.parent.toLowerCase()):null,bone=bones[d.name];if(parent){bone.position.sub(new THREE.Vector3(...(parent.definition.pivot||[0,0,0])));parent.bone.add(bone);}else roots.push(bone);}
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(skinIndices,4));geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(skinWeights,4));geometry.setIndex(indices);const skeleton=new THREE.Skeleton(Object.values(bones)),mesh=new THREE.SkinnedMesh(geometry,material);mesh.add(...roots);mesh.bind(skeleton);mesh.scale.set(-1/16,1/16,1/16);mesh.frustumCulled=false;return {mesh,bones:Object.values(bones),skeleton};
}
