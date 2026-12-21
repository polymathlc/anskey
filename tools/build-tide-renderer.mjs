// Regenerate the local renderer with three@0.186.0 and esbuild@0.27.3.
// No build step, network modules or CDNs are required to play.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { readFileSync, copyFileSync } from 'node:fs';
const root=fileURLToPath(new URL('../',import.meta.url));
const vendor=resolve(root,'tidefall/vendor');
const modules=resolve(process.argv[2]||'.');
const require=createRequire(resolve(modules,'package.json'));
const esbuild=require('esbuild');
const pkg=JSON.parse(readFileSync(resolve(modules,'node_modules/three/package.json')));
if(pkg.version!=='0.186.0'||esbuild.version!=='0.27.3')throw Error('Use three 0.186.0 and esbuild 0.27.3');
const names=`ACESFilmicToneMapping, AdditiveBlending, AmbientLight, BackSide, Bone, BoxGeometry,
BufferGeometry, BufferAttribute, CanvasTexture, CatmullRomCurve3, CircleGeometry, Color, ConeGeometry,
CylinderGeometry, DataTexture, DirectionalLight, DoubleSide, DynamicDrawUsage, EdgesGeometry,
Euler, Float32BufferAttribute, Fog, FogExp2, FrontSide, Group, HalfFloatType, HemisphereLight,
IcosahedronGeometry, InstancedMesh, LinearFilter, LinearSRGBColorSpace, Line, LineBasicMaterial,
LineSegments, Matrix3, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial,
MirroredRepeatWrapping, NearestFilter, NoBlending, NoToneMapping, NormalBlending, Object3D,
OctahedronGeometry, OrthographicCamera, PCFShadowMap, PerspectiveCamera, Plane, PlaneGeometry,
PointLight, Points, PointsMaterial, Quaternion, Raycaster, RepeatWrapping, RingGeometry,
Scene, ShaderMaterial, Shape, ShapeGeometry, Skeleton, SkinnedMesh, SphereGeometry, Sprite, SpriteMaterial,
SRGBColorSpace, TextureLoader, TorusGeometry, TubeGeometry, Uint16BufferAttribute, Vector2, Vector3,
Vector4, WebGLRenderer, WebGLRenderTarget`;
await esbuild.build({stdin:{contents:'export {'+names+'} from "three";',resolveDir:modules},outfile:resolve(vendor,'three.mjs'),
  format:'esm',bundle:true,minify:true,legalComments:'inline',target:'es2020',
  banner:{js:'/*! Three.js r186 | MIT | Copyright 2010-2026 Three.js Authors | see THREE-LICENSE.txt */'}});
copyFileSync(resolve(modules,'node_modules/three/LICENSE'), resolve(vendor,'THREE-LICENSE.txt'));
