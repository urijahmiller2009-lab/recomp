// The 3D body. One hidden renderer draws for every view on screen and copies the picture into that view's own
// canvas, so the model is in memory once. It only draws when something changes. Loaded on demand (three.js is big).
import { AmbientLight, Color, DataTexture, DirectionalLight, HemisphereLight, LinearFilter, MeshBasicMaterial, MeshStandardMaterial, NoColorSpace, PerspectiveCamera, RGBAFormat, Scene, SRGBColorSpace, Vector3, WebGLRenderer, WebGLRenderTarget, type SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import modelUrl from '../assets/body/human-muscle-rig.meshopt.glb?url';
import map from '../data/bodyMap.json';
import type { Muscle } from '../types';

export type RGB = [number, number, number];
/** az: degrees turned from the front. y: height the camera looks at (m). h: meters of body that fit the view's height. */
export interface View { az: number; y: number; h: number }
export interface BodyEngine {
  draw(to: HTMLCanvasElement, w: number, h: number, views: View[], colors: Partial<Record<Muscle, RGB>>): void;
  pick(w: number, h: number, views: View[], x: number, y: number): Muscle | null;
}

const { cells, cellPixels, rows, width, height, shadeMin } = map.palette;
const GRAY: RGB = [128, 130, 134], BONE: RGB = [158, 160, 164], TENDON: RGB = [146, 148, 152];
const FOV = 24, CACHE = 'recomp-body';
const OWNERS = Object.entries(map.muscles) as [Muscle, number[]][];

/** The model file is kept on the device after the first load, so the body works offline. */
async function modelFile(): Promise<ArrayBuffer> {
  const url = new URL(modelUrl, location.href).href;
  const store = await globalThis.caches?.open(CACHE).catch(() => null);
  const hit = await store?.match(url).catch(() => undefined);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`body model: ${res.status}`);
  if (store) { const copy = res.clone(); store.keys().then((ks) => Promise.all(ks.map((k) => store.delete(k)))).then(() => store.put(url, copy)).catch(() => { /* storage full: loads again next time */ }); }
  return res.arrayBuffer();
}

function palette() {
  const data = new Uint8Array(width * height * 4), tex = new DataTexture(data, width, height, RGBAFormat);
  tex.flipY = false; tex.generateMipmaps = false; tex.minFilter = tex.magFilter = LinearFilter;
  const paint = (cell: number, [r, g, b]: RGB, floor = shadeMin) => {
    for (let row = 0; row < rows; row++) {
      const f = floor + (1 - floor) * (row / (rows - 1));
      for (let p = 0; p < cellPixels; p++) { const i = (row * width + cell * cellPixels + p) * 4; data[i] = r * f; data[i + 1] = g * f; data[i + 2] = b * f; data[i + 3] = 255; }
    }
  };
  return { tex, paint };
}

async function create(): Promise<BodyEngine> {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await modelFile(), '');
  const scene = new Scene(), cam = new PerspectiveCamera(FOV, 1, 0.1, 20);
  scene.add(new HemisphereLight(0xffffff, 0x5c5f66, 1.35), new AmbientLight(0xffffff, 0.3));
  // the lights turn with the camera, so the back is as clear as the front
  const key = new DirectionalLight(0xffffff, 2.1), rim = new DirectionalLight(0xe8eefc, 0.8);
  key.position.set(-1.4, 1.8, 2.4); rim.position.set(2.2, 0.8, -1.2); cam.add(key, rim, key.target, rim.target);
  key.target.position.set(0, 0, -4); rim.target.position.set(0, 0, -4); scene.add(cam);

  const look = palette(), ids = palette();
  look.tex.colorSpace = SRGBColorSpace; ids.tex.colorSpace = NoColorSpace;
  for (let c = 0; c < cells; c++) look.paint(c, GRAY);
  for (const [a, b] of map.bones) for (let c = a; c <= b; c++) look.paint(c, BONE);
  for (const [a, b] of map.connective) for (let c = a; c <= b; c++) look.paint(c, TENDON);
  OWNERS.forEach(([, cs], i) => cs.forEach((c) => ids.paint(c, [(i + 1) * 10, 0, 0], 1))); ids.tex.needsUpdate = true;

  const skin = new MeshStandardMaterial({ map: look.tex, roughness: 0.62, metalness: 0.04 });
  gltf.scene.traverse((o) => { const m = o as SkinnedMesh; if (m.isSkinnedMesh) { m.material = skin; m.frustumCulled = false; } });
  // standing at ease instead of the textbook palms-forward pose
  const rot = map.stand.rotations as Record<string, number[]>;
  gltf.scene.traverse((o) => { const q = rot[o.name]; if (q) o.quaternion.fromArray(q); });
  gltf.scene.position.add(new Vector3(...(map.stand.root as RGB)));
  scene.add(gltf.scene); scene.updateMatrixWorld(true);

  const aim = (v: View, aspect: number) => {
    const d = v.h / (2 * Math.tan((FOV * Math.PI) / 360)), a = (v.az * Math.PI) / 180;
    cam.aspect = aspect; cam.position.set(Math.sin(a) * d, v.y + d * 0.05, Math.cos(a) * d); cam.lookAt(0, v.y, 0); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  };
  const flat = new MeshBasicMaterial({ map: ids.tex, toneMapped: false }), N = 25, spot = new WebGLRenderTarget(N, N), px = new Uint8Array(N * N * 4);
  const black = new Color(0, 0, 0);
  renderer.setPixelRatio(1); renderer.setScissorTest(true); renderer.setClearColor(black, 0);
  let bw = 0, bh = 0, lost = false;
  renderer.domElement.addEventListener('webglcontextlost', () => { lost = true; });
  renderer.domElement.addEventListener('webglcontextrestored', () => { lost = false; look.tex.needsUpdate = ids.tex.needsUpdate = true; dispatchEvent(new Event('body-redraw')); });

  return {
    draw(to, w, h, views, colors) {
      if (lost || w < 2 || h < 2) return;
      if (w > bw || h > bh) { bw = Math.max(bw, w); bh = Math.max(bh, h); renderer.setSize(bw, bh, false); }
      for (const [m, cs] of OWNERS) for (const c of cs) look.paint(c, colors[m] ?? GRAY);
      look.tex.needsUpdate = true;
      const vw = Math.floor(w / views.length);
      views.forEach((v, i) => { renderer.setViewport(i * vw, 0, vw, h); renderer.setScissor(i * vw, 0, vw, h); aim(v, vw / h); renderer.render(scene, cam); });
      if (to.width !== w || to.height !== h) { to.width = w; to.height = h; }
      const g = to.getContext('2d')!; g.clearRect(0, 0, w, h); g.drawImage(renderer.domElement, 0, bh - h, w, h, 0, 0, w, h);
    },
    // draws a few pixels around the finger with one flat color per muscle, and takes the closest
    pick(w, h, views, x, y) {
      if (lost) return null;
      const vw = w / views.length, i = Math.min(views.length - 1, Math.max(0, Math.floor(x / vw)));
      aim(views[i], vw / h); cam.setViewOffset(vw, h, x - i * vw - N / 2, y - N / 2, N, N);
      scene.overrideMaterial = flat; renderer.setRenderTarget(spot); renderer.setClearColor(black, 0); renderer.setViewport(0, 0, N, N); renderer.setScissor(0, 0, N, N);
      renderer.render(scene, cam); renderer.readRenderTargetPixels(spot, 0, 0, N, N, px);
      renderer.setRenderTarget(null); scene.overrideMaterial = null; cam.clearViewOffset();
      let best: Muscle | null = null, near = Infinity;
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { const id = Math.round(px[(r * N + c) * 4] / 10); if (!id) continue; const d = (r - N / 2) ** 2 + (c - N / 2) ** 2; if (d < near) { near = d; best = OWNERS[id - 1]?.[0] ?? null; } }
      return best;
    },
  };
}

let ready: Promise<BodyEngine> | null = null;
/** Loads once; a failed load (offline the first time, no 3D) can be tried again. */
export const bodyEngine = () => (ready ??= create().catch((e) => { ready = null; throw e; }));
