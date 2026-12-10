// The models shared by the 3D views on the page: one download and one normals pass each, a fresh copy per view.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";

// colour, metalness, roughness
export const COLORS = {
  base: [0xdfe3e8, 0.1, 0.6], lid: [0x7f8792, 0.15, 0.55], bearing_retainer: [0xdfe3e8, 0.1, 0.6],
  bearing: [0xc9ced6, 0.65, 0.3], shaft: [0xe2b443, 0.35, 0.4], gear: [0xf3f4f6, 0.05, 0.5],
  spacer: [0x35c4e0, 0.1, 0.45], hardware: [0x4a515b, 0.6, 0.4],
};
export const kind = (n) =>
  n.startsWith("bearing_lower") || n.startsWith("bearing_upper") ? "bearing"
  : n.startsWith("shaft") ? "shaft"
  : n.endsWith("spacer") ? "spacer"
  : /pinion|wheel/.test(n) ? "gear"
  : COLORS[n] ? n : "hardware";

let source;
const load = () => (source ||= new Promise((resolve, reject) => new GLTFLoader().load("assets/models/gearbox.glb", (gltf) => {
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.deleteAttribute("color");
    o.geometry = toCreasedNormals(o.geometry, (50 * Math.PI) / 180); // the model ships without normals
  });
  resolve(gltf.scene);
}, undefined, reject)));

// A copy of the gearbox in millimetres with Y up. parts: name -> { node, mat, base }.
// A part's node keeps the model's own axes (Z up, metres), so node.position.z = mm / 1000 lifts it.
export async function gearbox() {
  const root = (await load()).clone();
  const parts = {};
  root.traverse((o) => {
    if (!o.isMesh) return;
    const [hex, metalness, roughness] = COLORS[kind(o.name)];
    o.material = new THREE.MeshStandardMaterial({ color: hex, metalness, roughness });
    parts[o.name] = { node: o, mat: o.material, base: new THREE.Color(hex) };
  });
  const pivot = new THREE.Group();
  pivot.rotation.x = -Math.PI / 2; // model is Z-up
  pivot.scale.setScalar(1000); // metres -> millimetres
  pivot.add(root);
  return { pivot, parts };
}

// The real cell (tools/export_cell_models.py): both arms, the laser profiler on its bracket, the gripper and its claws.
// cell.glb holds every part once in its body's frame; cell.json holds colours and the bodies' poses along each motion.
// The profiler is satin black, as on the real cell (assets/img/cell_a.jpg); the simulation shows it mid grey.
// It and its bracket keep flat faces, so the housing's panel lines stay sharp.
const LOOKS = [ // mesh name starts with -> colour (null keeps the model's), metalness, roughness, flat faces
  ["link", 0xeceef1, 0.05, 0.42], ["base_link", 0xe6e8ec, 0.05, 0.45], ["end_tool", 0xb9bcc2, 0.7, 0.35],
  ["bracket_scanner", 0xa5a5ad, 0, 0.7, true], ["lj_x8200", 0x26282c, 0.1, 0.5, true], ["claw_soft", 0x2f55d4, 0.05, 0.6],
  ["claw_hard", 0x9ea1a8, 0.5, 0.45], ["d435", 0xb0b3b9, 0.5, 0.45], ["", null, 0.2, 0.5],
];
let cellSource;
const loadCell = () => (cellSource ||= Promise.all([
  new Promise((resolve, reject) => new GLTFLoader().load("assets/models/cell.glb", (gltf) => {
    const creased = new Map(); // the two arms share their links
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      if (!creased.has(o.geometry)) {
        o.geometry.deleteAttribute("color");
        creased.set(o.geometry, toCreasedNormals(o.geometry, (40 * Math.PI) / 180));
      }
      o.geometry = creased.get(o.geometry);
    });
    resolve(gltf.scene);
  }, undefined, reject)),
  fetch("assets/models/cell.json").then((r) => (r.ok ? r.json() : Promise.reject(new Error("cell.json")))),
]));

// A copy of the cell in millimetres with Y up. bodies: name -> group, posed with place(). want(body) picks the bodies.
// The claw links hang under the gripper's body, since their poses are relative to it.
export async function cell(want = () => true) {
  const [source, info] = await loadCell();
  const pivot = new THREE.Group(), bodies = {};
  pivot.rotation.x = -Math.PI / 2; // the cell frame is Z-up
  pivot.scale.setScalar(1000); // metres -> millimetres
  source.traverse((o) => {
    const part = o.isMesh && info.parts[o.name];
    if (!part || !want(part.body)) return;
    const [, hex, metalness, roughness, flatShading = false] = LOOKS.find(([start]) => part.mesh.startsWith(start));
    const color = hex === null ? new THREE.Color().setRGB(...part.rgb, THREE.SRGBColorSpace) : new THREE.Color(hex);
    const mesh = new THREE.Mesh(o.geometry, new THREE.MeshStandardMaterial({ color, metalness, roughness, flatShading }));
    mesh.castShadow = mesh.receiveShadow = true;
    (bodies[part.body] ||= new THREE.Group()).add(mesh);
  });
  const hand = bodies[info.fingers.relative_to];
  for (const [name, group] of Object.entries(bodies)) (info.fingers.poses[name] && hand ? hand : pivot).add(group);
  return { pivot, bodies, info };
}

// Put a body at step t (fractional) of a list of poses [x, y, z, qx, qy, qz, qw].
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
export function place(group, poses, t) {
  const i = Math.min(poses.length - 2, Math.max(0, Math.floor(t))), u = Math.min(1, Math.max(0, t - i));
  const a = poses[i], b = poses[i + 1];
  group.position.set(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u);
  group.quaternion.slerpQuaternions(qa.set(a[3], a[4], a[5], a[6]), qb.set(b[3], b[4], b[5], b[6]), u);
}

// Renderer, lit scene and camera for one canvas. Throws where WebGL is unavailable.
// shadows: the key light casts them over an area that many millimetres across.
export function studio({ shadows = 0 } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(200, 400, 300);
  if (shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    key.position.set(350, 1000, 520);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.6;
    key.shadow.radius = 5;
    Object.assign(key.shadow.camera, { left: -shadows / 2, right: shadows / 2, top: shadows / 2, bottom: -shadows / 2, near: 100, far: 2600 });
  }
  scene.add(key);
  const camera = new THREE.PerspectiveCamera(30, 1, 10, 4000);
  // a light that travels with the camera, so the side facing the viewer is never in the dark
  const head = new THREE.DirectionalLight(0xffffff, 0.9);
  head.position.set(-0.4, 0.5, 1);
  camera.add(head, head.target);
  head.target.position.set(0, 0, -1);
  scene.add(camera);
  return { renderer, scene, camera };
}

// orbit position: azimuth and elevation in radians around a point at height y
export function orbit(camera, x, y, dist, az, el) {
  camera.position.set(x + dist * Math.cos(el) * Math.sin(az), y + dist * Math.sin(el), dist * Math.cos(el) * Math.cos(az));
  camera.lookAt(x, y, 0);
  camera.updateMatrixWorld();
}
