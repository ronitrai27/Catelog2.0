import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/**
 * Chef, the Catelog octopus: a small real-time 3D character built entirely in code (no model files).
 *
 * World: y = 0 is the top edge of the input bar, and the bar's face is the plane z = BAR_Z. The canvas lies over the
 * real input; an invisible wall at BAR_Z hides whatever is behind the bar, so the body sits behind it while the arms
 * reach over the edge and hang in front. Loaded lazily by `chef-mascot.tsx`; nothing here touches React.
 */

export type ChefAction = "wave" | "hat" | "laptop";

export type ChefSize = {
  width: number;
  /** Pixels of canvas above and below the bar's top edge. */
  above: number;
  below: number;
  /** Pixels per world unit. Chef is about 2.7 units tall with the hat. */
  scale: number;
};

export type ChefEngine = {
  /** Play a move. Ignored while hidden or when animations are off. */
  play: (a: ChefAction) => void;
  /** A random hello: a wave or a lift of the hat. */
  greet: () => void;
  /** Duck behind the bar, or pop back up. */
  setHidden: (hidden: boolean) => void;
  /** Off: one still frame, no loop. */
  setAnimated: (on: boolean) => void;
  /** Off screen: stop drawing. */
  setOnScreen: (on: boolean) => void;
  /** Where the pointer is, in pixels from the middle of the bar's top edge (y down). */
  lookAt: (x: number, y: number) => void;
  resize: (o: ChefSize) => void;
  dispose: () => void;
};

const BAR_Z = 1.05;
const BODY_Z = -0.5;
/** How far down the body goes to be fully out of sight. */
const DOWN = -3.4;

const C = {
  top: new THREE.Color("#9a8cd0"),
  mid: new THREE.Color("#bcb6d6"),
  low: new THREE.Color("#c8c6d1"),
  tip: new THREE.Color("#d3d3da"),
  ink: "#17151f",
};

/* ───────────────────────── small maths ───────────────────────── */

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Eased 0→1 as `t` goes from `a` to `b`. */
const ease = (t: number, a: number, b: number) => {
  const x = clamp((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};
/** Eased 0→1→0: up over a..b, down over c..d. */
const hump = (t: number, a: number, b: number, c: number, d: number) => ease(t, a, b) * (1 - ease(t, c, d));
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** A damped spring: lively when `damp` < 1. */
class Spring {
  v = 0;
  constructor(public x: number, private freq: number, private damp: number) {}
  step(to: number, dt: number) {
    const w = this.freq * Math.PI * 2;
    this.v += (w * w * (to - this.x) - 2 * this.damp * w * this.v) * dt;
    this.x += this.v * dt;
    return this.x;
  }
  snap(to: number) {
    this.x = to;
    this.v = 0;
  }
}

/* ───────────────────────── materials ───────────────────────── */

/** Soft, slightly glossy skin with a coloured glow at the edges. */
function skin(rim: string, strength: number, o: THREE.MeshPhysicalMaterialParameters = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35, envMapIntensity: 0.75, ...o,
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.uRim = { value: new THREE.Color(rim).multiplyScalar(strength) };
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uRim;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.6);",
      );
  };
  return m;
}

function paint(g: THREE.BufferGeometry, at: (p: THREE.Vector3, out: THREE.Color) => void) {
  const pos = g.attributes.position;
  const out = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    at(p.fromBufferAttribute(pos, i), c);
    c.toArray(out, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(out, 3));
  return g;
}

/** Free every geometry and material under `root`. */
function disposeAll(root: THREE.Object3D) {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
}

/** A little studio to reflect: a bright ceiling, two soft boxes and a violet floor. */
function studio(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const glow = (color: string, k: number, w: number, h: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }),
    );
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  scene.background = new THREE.Color("#8d8a9c");
  glow("#ffffff", 3.2, 8, 8, 0, 7, 1);
  glow("#ffffff", 3.6, 3, 5, -6, 3, 4);
  glow("#d9ccff", 2.4, 3, 6, 7, 1, 1);
  glow("#8f78e0", 0.8, 14, 14, 0, -6, 0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.04);
  pmrem.dispose();
  disposeAll(scene);
  return rt;
}

/* ───────────────────────── arms ───────────────────────── */

const SEG = 44;
/** Rings that round off the tip, and where along the arm they start. */
const CAP = 9;
const CAP_AT = 0.945;
const SIDES = 22;
const SUCKERS = 16;
type P3 = [number, number, number];

const T1 = new THREE.Vector3();
const T2 = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1);
const DUMMY = new THREE.Object3D();

/** A tapered tube through five control points, each on its own spring so a move rolls from shoulder to tip. */
class Arm {
  mesh: THREE.Mesh;
  suckers?: THREE.InstancedMesh;
  private readonly p: THREE.Vector3[];
  private readonly v: THREE.Vector3[];
  private readonly centre = Array.from({ length: SEG + 1 }, () => new THREE.Vector3());
  private readonly N = Array.from({ length: SEG + 1 }, () => new THREE.Vector3());
  private readonly B = Array.from({ length: SEG + 1 }, () => new THREE.Vector3());
  private readonly R = new Float32Array(SEG + 1);

  constructor(
    start: P3[],
    private r0: number,
    private r1: number,
    mat: THREE.Material,
    /** Which way the suckers face. */
    private under: THREE.Vector3,
    suckerMat?: THREE.Material,
  ) {
    this.p = start.map((q) => new THREE.Vector3(...q));
    this.v = start.map(() => new THREE.Vector3());
    const g = new THREE.BufferGeometry();
    const n = (SEG + 1) * SIDES;
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const col = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let i = 0; i <= SEG; i++) {
      c.lerpColors(C.low, C.tip, ease(i / SEG, 0.1, 0.9));
      for (let j = 0; j < SIDES; j++) c.toArray(col, (i * SIDES + j) * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const idx: number[] = [];
    for (let i = 0; i < SEG; i++)
      for (let j = 0; j < SIDES; j++) {
        const a = i * SIDES + j;
        const b = i * SIDES + ((j + 1) % SIDES);
        idx.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
      }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    if (suckerMat) {
      this.suckers = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), suckerMat, SUCKERS);
      this.suckers.frustumCulled = false;
    }
  }

  /** `grip` 0..1 tightens the springs, for when the hand has to stay on something. */
  step(target: P3[], dt: number, grip = 0) {
    const z = lerp(0.62, 0.95, grip);
    for (let i = 0; i < 5; i++) {
      const w = lerp(3.1 - i * 0.28, 5.5, grip) * Math.PI * 2;
      const p = this.p[i];
      const v = this.v[i];
      v.x += (w * w * (target[i][0] - p.x) - 2 * z * w * v.x) * dt;
      v.y += (w * w * (target[i][1] - p.y) - 2 * z * w * v.y) * dt;
      v.z += (w * w * (target[i][2] - p.z) - 2 * z * w * v.z) * dt;
      p.addScaledVector(v, dt);
    }
  }

  snap(target: P3[]) {
    target.forEach((q, i) => {
      this.p[i].set(...q);
      this.v[i].set(0, 0, 0);
    });
  }

  /** `show` 0..1: how far the suckers are out. */
  build(show = 0) {
    const { p, centre, N, B, R } = this;
    for (let i = 0; i <= SEG; i++) {
      const q = clamp((i - (SEG - CAP)) / CAP) * (Math.PI / 2);
      const s = q > 0 ? CAP_AT + (1 - CAP_AT) * Math.sin(q) : (i / (SEG - CAP)) * CAP_AT;
      const u = s * 4;
      const k = Math.min(3, Math.floor(u));
      const t = u - k;
      const b = p[k];
      const c = p[k + 1];
      // past the ends, continue the first and last span in a straight line
      const a = k > 0 ? p[k - 1] : T1.copy(b).multiplyScalar(2).sub(c);
      const d = k < 3 ? p[k + 2] : T2.copy(c).multiplyScalar(2).sub(b);
      const t2 = t * t;
      const t3 = t2 * t;
      centre[i]
        .set(0, 0, 0)
        .addScaledVector(a, -0.5 * t3 + t2 - 0.5 * t)
        .addScaledVector(b, 1.5 * t3 - 2.5 * t2 + 1)
        .addScaledVector(c, -1.5 * t3 + 2 * t2 + 0.5 * t)
        .addScaledVector(d, 0.5 * t3 - 0.5 * t2);
      // taper, then a round tip
      R[i] = lerp(this.r0, this.r1, s ** 0.85) * Math.cos(q) + 0.0005;
    }
    const pos = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const nor = this.mesh.geometry.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i <= SEG; i++) {
      const lo = Math.max(0, i - 1);
      const hi = Math.min(SEG, i + 1);
      const tan = T1.subVectors(centre[hi], centre[lo]).normalize();
      // carry the frame along the curve, so the tube never twists
      N[i].copy(i === 0 ? this.under : N[i - 1]);
      N[i].addScaledVector(tan, -N[i].dot(tan)).normalize();
      B[i].crossVectors(tan, N[i]);
      const slope = (R[hi] - R[lo]) / Math.max(1e-4, centre[hi].distanceTo(centre[lo]));
      for (let j = 0; j < SIDES; j++) {
        const a = (j / SIDES) * Math.PI * 2;
        const n = T2.copy(N[i]).multiplyScalar(Math.cos(a)).addScaledVector(B[i], Math.sin(a));
        const o = i * SIDES + j;
        pos.setXYZ(o, centre[i].x + n.x * R[i], centre[i].y + n.y * R[i], centre[i].z + n.z * R[i]);
        n.addScaledVector(tan, -slope).normalize();
        nor.setXYZ(o, n.x, n.y, n.z);
      }
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;

    if (!this.suckers) return;
    this.suckers.visible = show > 0.02;
    if (!this.suckers.visible) return;
    for (let k = 0; k < SUCKERS; k++) {
      const i = Math.round(lerp(0.34, 0.97, Math.floor(k / 2) / (SUCKERS / 2 - 1)) * (SEG - CAP));
      const side = k % 2 ? 0.5 : -0.5;
      const n = T2.copy(N[i]).multiplyScalar(Math.cos(side)).addScaledVector(B[i], Math.sin(side));
      const s = R[i] * 0.27 * show;
      DUMMY.position.copy(centre[i]).addScaledVector(n, R[i] * 0.97);
      DUMMY.quaternion.setFromUnitVectors(Z, n);
      DUMMY.scale.set(s, s, s * 0.35);
      DUMMY.updateMatrix();
      this.suckers.setMatrixAt(k, DUMMY.matrix);
    }
    this.suckers.instanceMatrix.needsUpdate = true;
  }
}

/* ───────────────────────── the character ───────────────────────── */

/** Body outline, bottom to top: [radius, height]. */
const PROFILE: P3[] = [
  [0.86, -0.75, 0], [0.84, -0.45, 0], [0.86, -0.1, 0], [0.95, 0.25, 0], [1.01, 0.6, 0],
  [0.98, 0.95, 0], [0.84, 1.28, 0], [0.6, 1.49, 0], [0.3, 1.6, 0], [0, 1.63, 0],
];

function makeBody(mat: THREE.Material) {
  const curve = new THREE.SplineCurve(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)));
  const pts = curve.getPoints(60).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
  pts[pts.length - 1].x = 0;
  const g = paint(new THREE.LatheGeometry(pts, 64), (p, c) => {
    if (p.y > 0.75) c.lerpColors(C.mid, C.top, ease(p.y, 0.75, 1.55));
    else c.lerpColors(C.low, C.mid, ease(p.y, -0.25, 0.75));
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  /** Body radius at a height, to lay the face on the surface. */
  const radiusAt = (y: number) => {
    for (let i = 1; i < pts.length; i++)
      if (pts[i].y >= y) return lerp(pts[i - 1].x, pts[i].x, (y - pts[i - 1].y) / (pts[i].y - pts[i - 1].y));
    return 0;
  };
  return { mesh, radiusAt };
}

/** The Catelog "C": an open ring. */
const makeC = (r: number, w: number, mat: THREE.Material) =>
  new THREE.Mesh(new THREE.RingGeometry(r - w, r, 40, 1, 0.5, Math.PI * 2 - 1), mat);

function makeHat() {
  const hat = new THREE.Group();
  const cloth = skin("#b9aef0", 0.16, { vertexColors: false, color: "#fbfaff", roughness: 0.78, clearcoat: 0, envMapIntensity: 0.62 });
  // band, with soft pleats
  const band = new THREE.CylinderGeometry(0.5, 0.47, 0.36, 96, 4, true);
  const pos = band.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const k = 1 + 0.012 * Math.cos(Math.atan2(pos.getX(i), pos.getZ(i)) * 26);
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
  }
  band.computeVertexNormals();
  const bandMesh = new THREE.Mesh(band, cloth);
  bandMesh.position.y = 0.16;
  const hem = new THREE.Mesh(new THREE.TorusGeometry(0.472, 0.035, 12, 64), cloth);
  hem.rotation.x = Math.PI / 2;
  hem.position.y = -0.01;
  // puffy crown: one blob whose radius swells and dips around the side
  const crown = new THREE.SphereGeometry(1, 96, 48);
  const cp = crown.attributes.position;
  const q = new THREE.Vector3();
  for (let i = 0; i < cp.count; i++) {
    q.fromBufferAttribute(cp, i);
    const lobes = Math.abs(Math.cos(Math.atan2(q.x, q.z) * 3.5 + 0.3)) ** 0.7;
    const side = Math.max(0, 1 - q.y * q.y) ** 0.6;
    const r = 1 + (lobes - 0.55) * 0.17 * side;
    const pinch = q.y < 0 ? lerp(1, 0.74, (-q.y) ** 1.4) : 1;
    cp.setXYZ(i, q.x * 0.7 * r * pinch, q.y * 0.4 * (1 + 0.05 * side), q.z * 0.7 * r * pinch);
  }
  crown.computeVertexNormals();
  const top = new THREE.Mesh(crown, cloth);
  top.position.y = 0.56;
  for (const m of [bandMesh, hem, top]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  const mark = makeC(0.088, 0.032, new THREE.MeshBasicMaterial({ color: C.ink }));
  mark.position.set(0, 0.145, 0.496);
  hat.add(bandMesh, hem, top, mark);
  return hat;
}

function makeLaptop() {
  const group = new THREE.Group();
  const metal = new THREE.MeshPhysicalMaterial({ color: "#dddce6", roughness: 0.36, metalness: 0.3, envMapIntensity: 1 });
  const base = new THREE.Mesh(new RoundedBoxGeometry(1.16, 0.06, 0.84, 4, 0.028), metal);
  base.position.y = 0.03;
  const lid = new THREE.Group();
  lid.position.set(0, 0.055, 0.4);
  const shell = new THREE.Mesh(new RoundedBoxGeometry(1.16, 0.58, 0.045, 4, 0.022), metal);
  shell.position.y = 0.29;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.48), new THREE.MeshBasicMaterial({ color: "#efeaff" }));
  screen.position.set(0, 0.3, -0.024);
  screen.rotation.y = Math.PI;
  const mark = makeC(0.11, 0.041, new THREE.MeshBasicMaterial({ color: C.ink }));
  mark.position.set(0, 0.3, 0.0245);
  lid.add(shell, screen, mark);
  group.add(base, lid);
  base.castShadow = shell.castShadow = true;
  return { group, lid };
}

function makeFace(radiusAt: (y: number) => number) {
  const face = new THREE.Group();
  const ink = new THREE.MeshPhysicalMaterial({ color: C.ink, roughness: 0.16, clearcoat: 1, envMapIntensity: 0.7 });
  const line = new THREE.MeshBasicMaterial({ color: C.ink });
  const white = new THREE.MeshBasicMaterial({ color: "#ffffff" });

  /** A holder lying on the body's surface at angle `a` and height `y`. */
  const on = (a: number, y: number, lift = 0) => {
    const g = new THREE.Group();
    const r = radiusAt(y) + lift;
    g.position.set(Math.sin(a) * r, y, Math.cos(a) * r);
    g.rotation.y = a;
    face.add(g);
    return g;
  };

  const eyes = [-1, 1].map((s) => {
    const holder = on(s * 0.37, 0.8, -0.012);
    const open = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), ink);
    ball.scale.set(0.118, 0.165, 0.05);
    const hi = new THREE.Mesh(new THREE.CircleGeometry(0.037, 24), white);
    hi.position.set(0.036, 0.066, 0.052);
    const lo = new THREE.Mesh(new THREE.CircleGeometry(0.018, 16), white);
    lo.position.set(-0.032, -0.06, 0.05);
    open.add(ball, hi, lo);
    const happy = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.027, 12, 32, Math.PI), line);
    happy.position.set(0, -0.045, 0.03);
    happy.visible = false;
    holder.add(open, happy);
    return { open, happy };
  });

  for (const s of [-1, 1]) {
    const cheek = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 16),
      new THREE.MeshStandardMaterial({ color: "#f08fc0", roughness: 0.9, transparent: true, opacity: 0.42, depthWrite: false }),
    );
    cheek.scale.set(0.115, 0.068, 0.02);
    on(s * 0.72, 0.57, 0.001).add(cheek);
  }

  const mouth = on(0, 0.62, 0.008);
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.021, 12, 28, Math.PI * 0.86), line);
  smile.rotation.z = Math.PI * 1.07;
  smile.position.y = 0.045;
  // open, laughing mouth
  const grin = new THREE.Group();
  const half = new THREE.Shape();
  half.moveTo(-0.125, 0.045);
  half.quadraticCurveTo(0, 0.02, 0.125, 0.045);
  half.bezierCurveTo(0.12, -0.14, -0.12, -0.14, -0.125, 0.045);
  const tongue = new THREE.Mesh(new THREE.CircleGeometry(0.055, 24), new THREE.MeshBasicMaterial({ color: "#f27fae" }));
  tongue.scale.y = 0.6;
  tongue.position.set(0, -0.06, 0.003);
  grin.add(new THREE.Mesh(new THREE.ShapeGeometry(half, 24), line), tongue);
  grin.position.z = 0.012;
  grin.visible = false;
  mouth.add(smile, grin);

  return { face, eyes, smile, grin };
}

/* ───────────────────────── poses ───────────────────────── */

type Slot = { kind: "hand" | "front" | "outer" | "back"; s: -1 | 1 };
const SLOTS: Slot[] = (["hand", "front", "outer", "back"] as const).flatMap((kind) => [{ kind, s: -1 as const }, { kind, s: 1 as const }]);
const THICK: Record<Slot["kind"], [number, number]> = { hand: [0.26, 0.125], front: [0.26, 0.125], outer: [0.27, 0.1], back: [0.25, 0.1] };

/** Resting pose: every arm over, along or behind the bar. */
function rest({ kind, s }: Slot): P3[] {
  switch (kind) {
    case "hand":
      return [[s * 0.66, -0.2, -0.2], [s * 1.0, 0.12, 0.35], [s * 1.2, 0.2, 0.95], [s * 1.27, -0.05, 1.27], [s * 1.21, -0.34, 1.23]];
    case "front":
      return [[s * 0.3, -0.35, 0.0], [s * 0.42, 0.04, 0.5], [s * 0.5, 0.17, 1.0], [s * 0.54, -0.05, 1.26], [s * 0.48, -0.29, 1.21]];
    case "outer":
      return [[s * 0.72, -0.35, -0.5], [s * 1.35, 0.02, -0.2], [s * 1.8, 0.16, 0.45], [s * 2.2, 0.12, 0.8], [s * 2.42, 0.34, 0.8]];
    case "back":
      return s < 0
        ? [[-0.6, -0.3, -0.9], [-1.25, 0.0, -1.1], [-1.62, 0.5, -1.0], [-1.46, 0.92, -0.95], [-1.2, 0.78, -0.9]]
        : [[0.6, -0.3, -0.9], [1.2, -0.05, -1.1], [1.6, 0.3, -1.0], [1.72, 0.68, -0.95], [1.98, 0.74, -0.9]];
  }
}

/** Blend `pts` towards `q` by `w`, in place. */
function blend(pts: P3[], q: P3[], w: number) {
  for (let i = 0; i < 5; i++) for (let a = 0; a < 3; a++) pts[i][a] = lerp(pts[i][a], q[i][a], w);
}

/* ───────────────────────── engine ───────────────────────── */

const HAT_SEAT = new THREE.Vector3(0.1, 1.47, 0.02);
const LENGTH: Record<ChefAction, number> = { wave: 2.9, hat: 3.7, laptop: 13 };

export function createChef(canvas: HTMLCanvasElement, size: ChefSize, start: { animated: boolean; hidden: boolean; showcase?: boolean }): ChefEngine {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const env = studio(renderer);
  scene.environment = env.texture;
  const camera = new THREE.PerspectiveCamera(16, 1, 0.1, 100);

  /* light */
  const key = new THREE.DirectionalLight("#ffffff", 2);
  key.position.set(-2.6, 5, 5.5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 5;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.03;
  Object.assign(key.shadow.camera, { left: -3.2, right: 3.2, top: 3.4, bottom: -2.4, near: 1, far: 14 });
  const back = new THREE.DirectionalLight("#b79cff", 2.2);
  back.position.set(3.5, 2.5, -4);
  const screenGlow = new THREE.PointLight("#d8ccff", 0, 3, 1.6);
  screenGlow.position.set(0, 0.45, 0.78);
  scene.add(key, back, screenGlow);

  /* the bar: an invisible wall, and a film that catches the arms' shadow */
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(30, 12), new THREE.MeshBasicMaterial({ colorWrite: false }));
  wall.position.set(0, -6, BAR_Z);
  wall.renderOrder = -10;
  const film = new THREE.Mesh(new THREE.PlaneGeometry(30, 1), new THREE.ShadowMaterial({ color: "#2a1f55", opacity: 0.2 }));
  film.receiveShadow = true;
  scene.add(wall, film);

  /* character */
  const flesh = skin("#b3a4ea", 0.34);
  const sucker = new THREE.MeshStandardMaterial({ color: "#f3effd", roughness: 0.6 });
  const chef = new THREE.Group();
  const { mesh: bodyMesh, radiusAt } = makeBody(flesh);
  const { face, eyes, smile, grin } = makeFace(radiusAt);
  const hat = makeHat();
  chef.add(bodyMesh, face, hat);
  scene.add(chef);
  const { group: laptop, lid } = makeLaptop();
  scene.add(laptop);

  const arms = SLOTS.map((slot) => {
    const hand = slot.kind === "hand";
    const under = hand ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, -1, 0);
    const arm = new Arm(rest(slot), ...THICK[slot.kind], flesh, under, hand ? sucker : undefined);
    scene.add(arm.mesh);
    if (arm.suckers) scene.add(arm.suckers);
    return { slot, arm, phase: Math.random() * 6 };
  });

  /* state */
  let animated = start.animated;
  let hidden = start.hidden;
  let onScreen = true;
  let now = 0;
  /** When the last hide or show began. */
  let movedAt = -10;
  let action: ChefAction | null = null;
  let actionAt = 0;
  let nextBlink = 1.5;
  let blinkAt = -1;
  /** Seconds until it does something on its own. `showcase` (landing page) keeps the moves coming. */
  const pause = () => (start.showcase ? rand(2, 4) : rand(10, 20));
  let nextIdle = pause();
  const tour: ChefAction[] = start.showcase ? ["wave", "laptop", "hat"] : ["laptop"];
  let stop = 0;
  let lastGreeting: ChefAction = "hat";
  let pointerAt = -10;
  const pointer = { x: 0, y: 0 };
  const glance = { x: 0, y: 0, until: 0 };
  const rise = new Spring(start.hidden ? DOWN : 0, 1.7, 0.58);
  const yaw = new Spring(0, 1.6, 0.8);
  const pitch = new Spring(0, 1.6, 0.8);
  const roll = new Spring(0, 1.8, 0.6);
  const squash = new Spring(0, 2.6, 0.35);
  const lap = new Spring(0, 1.5, 0.8);
  const lidOpen = new Spring(0, 1.6, 0.7);
  /** The right hand is up, palm out. */
  let palm = 0;

  const begin = (a: ChefAction) => {
    action = a;
    actionAt = now;
  };

  /** Move everything on by `dt`; `snap` skips the springs (still frames). */
  function update(dt: number, snap: boolean) {
    now += dt;
    const go = (s: Spring, to: number) => (snap ? s.snap(to) : s.step(to, dt));
    if (action && now - actionAt > LENGTH[action]) {
      action = null;
      nextIdle = now + pause();
    }
    if (animated && !hidden && !action && now > nextIdle) begin(tour[stop++ % tour.length]);
    const t = now - actionAt;
    /** An envelope that only counts while `a` is playing. */
    const during = (a: ChefAction, i: number, j: number, k: number, l: number) => (action === a ? hump(t, i, j, k, l) : 0);

    const wave = during("wave", 0, 0.35, 2.3, 2.8);
    const hatHold = during("hat", 0, 0.5, 3.0, 3.5);
    const lift = during("hat", 0.55, 1.1, 2.35, 2.95);
    const work = during("laptop", 0, 0.6, 11.6, 12.4);
    const typing = during("laptop", 1.7, 2.1, 11.0, 11.4);
    palm = Math.max(wave, hatHold);
    const joy = Math.max(wave, during("hat", 0.9, 1.1, 2.4, 2.7));

    /* body: a small hop before it ducks */
    const since = now - movedAt;
    go(rise, hidden ? (!snap && since < 0.22 ? 0.16 : DOWN) : 0);
    const breathe = animated ? Math.sin(now * 1.9) : 0;
    const y = rise.x + breathe * 0.018 + work * 0.1; // sits up to see over the laptop
    go(squash, snap ? 0 : clamp(rise.v * 0.035, -0.16, 0.16));
    const sy = 1 + squash.x + breathe * 0.008;
    chef.position.set(0, y, BODY_Z - work * 0.14);
    chef.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));

    /* where to look: the pointer, or around the room when it rests */
    let lx = pointer.x;
    let ly = pointer.y;
    if (now - pointerAt > 3.5) {
      if (now > glance.until) {
        glance.until = now + rand(1.2, 3.4);
        glance.x = Math.random() < 0.4 ? 0 : rand(-0.8, 0.8);
        glance.y = rand(-0.3, 0.35);
      }
      lx = glance.x;
      ly = glance.y;
    }
    if (joy > 0.3) lx = lerp(lx, 0.15, 0.7);
    if (typing > 0.2) {
      // reads along the screen, and looks up now and then
      const up = Math.sin(t * 0.9) > 0.86;
      lx = up ? lx * 0.6 : Math.sin(t * 2.1) * 0.22;
      ly = up ? -0.2 : 0.45;
    }
    if (!animated) lx = ly = 0;
    go(yaw, lx * 0.42);
    go(pitch, ly * 0.2 + lift * 0.26 );
    go(roll, -lx * 0.05 - wave * 0.07 * Math.cos(t * 4.5) - lift * 0.06 + (animated ? Math.sin(now * 0.7) * 0.015 : 0));
    chef.rotation.set(pitch.x, yaw.x, roll.x);

    /* eyes and mouth */
    if (now > nextBlink) {
      blinkAt = now;
      nextBlink = now + (Math.random() < 0.18 ? 0.28 : rand(2, 5));
    }
    const b = (now - blinkAt) / 0.17;
    const shut = animated && b >= 0 && b < 1 ? Math.sin(b * Math.PI) : 0;
    const glad = joy > 0.55;
    for (const e of eyes) {
      e.open.visible = !glad;
      e.happy.visible = glad;
      e.open.scale.y = lerp(1, 0.08, shut);
      e.open.position.set(lx * 0.035, -ly * 0.03, 0);
    }
    grin.visible = glad;
    smile.visible = !glad;
    grin.scale.setScalar(0.85 + 0.15 * Math.abs(Math.sin(t * 6)));

    /* hat: sits on the head, or leaves with the hand; it lags a little behind a drop */
    hat.position.set(0.5, 0.44, 0.5).multiplyScalar(lift).add(HAT_SEAT);
    hat.position.y += clamp(-rise.v * 0.018, 0, 0.12);
    hat.rotation.set(-0.04 + lift * 0.1, 0, -0.13 - lift * 0.42 + squash.x * 0.2);
    chef.updateMatrixWorld();

    /* laptop: comes up from behind the bar, opens, closes, goes back */
    go(lap, during("laptop", 0.45, 0.75, 11.5, 11.9));
    go(lidOpen, during("laptop", 1.05, 1.5, 10.9, 11.3));
    const lapY = lerp(-1.1, 0.015, lap.x);
    laptop.visible = lap.x > 0.01;
    laptop.position.set(0, lapY, 0.56);
    lid.rotation.x = lerp(-Math.PI / 2 + 0.03, 0.16, lidOpen.x);
    screenGlow.intensity = clamp(lidOpen.x) * clamp(lap.x) * 1.5;

    /* arms */
    for (const { slot, arm, phase } of arms) {
      const { kind, s } = slot;
      const pts = rest(slot);
      let grip = 0;
      if (animated) {
        const free = kind === "outer" || kind === "back" ? 0.075 : 0.022;
        pts.forEach((p, i) => {
          const k = (i / 4) ** 1.4 * free;
          p[0] += Math.sin(now * 1.15 + phase + i * 0.7) * k;
          p[1] += Math.sin(now * 1.5 + phase * 1.7 + i * 0.8) * k * 0.8;
        });
        // an idle finger tap on the bar
        const beat = now % 7;
        if (kind === "front" && s > 0 && beat < 1) pts[4][2] += 0.16 * Math.abs(Math.sin(beat * Math.PI * 3));
      }

      if (kind === "hand") {
        if (s > 0 && wave > 0) {
          const o = Math.sin(t * 9.5);
          blend(pts, [[0.68, 0.1, -0.2], [1.22, 0.3, 0.1], [1.5, 0.85, 0.3], [1.52 + o * 0.12, 1.4, 0.35], [1.55 + o * 0.42, 1.86, 0.35]], wave);
          grip = wave * 0.5;
        }
        if (s > 0 && hatHold > 0) {
          const brim = T1.set(0.5, 0.1, 0.12).applyEuler(hat.rotation).add(hat.position).applyMatrix4(chef.matrixWorld);
          blend(pts, [[0.68, 0.1, -0.2], [1.32, 0.35, 0.05], [1.55, 0.95, 0.15], [lerp(1.3, brim.x + 0.4, 0.6), brim.y - 0.28, brim.z + 0.08], [brim.x - 0.03, brim.y, brim.z]], hatHold);
          grip = hatHold;
        }
        if (work > 0) {
          // carry it up by the sides, then type behind the lid
          const tap = typing * Math.max(0, Math.sin(t * 17 + (s > 0 ? 0 : 2.2)) * Math.sin(t * 2.3 + s));
          const hold: P3[] = [[s * 0.68, 0, -0.3], [s * 1.12, 0.22, 0.1], [s * 1.18, 0.34, 0.5], [s * 0.96, 0.28 + lapY * 0.5, 0.74], [s * 0.72, 0.1 + lapY, 0.72]];
          blend(hold, [[s * 0.68, 0.05, -0.3], [s * 1.12, 0.3, 0.0], [s * 1.12, 0.42, 0.4], [s * 0.84, 0.4 + tap * 0.1, 0.62], [s * 0.5, 0.2 + tap * 0.13, 0.6]], typing);
          blend(pts, hold, work);
          grip = work * 0.6;
        }
      }
      if (kind === "front") pts.forEach((p, i) => (p[0] += s * work * 0.42 * Math.min(1, i / 2)));
      if (kind === "outer" && joy > 0)
        blend(pts, [[s * 0.72, -0.35, -0.5], [s * 1.35, 0.05, -0.2], [s * 1.8, 0.2, 0.45], [s * 2.15, 0.35, 0.75], [s * 2.28, 0.7, 0.75]], joy * (s < 0 ? 1 : 0.4));

      // shoulders go where the body goes
      pts[0][1] += y;
      pts[1][1] += y * 0.35;
      const gone = pts.map((_, i): P3 => [s * (0.5 + i * 0.12), -3.2 - i * 0.25, -0.4]);
      if (snap) arm.snap(hidden ? gone : pts);
      else {
        // over the edge and back goes by way of "hands up", so the arms never pass through the bar
        const up: P3[] = [pts[0], [s * 0.95, 0.15, 0.2], [pts[2][0], 0.42, 0.65], [pts[3][0], 0.62, 0.72], [pts[4][0], 0.5, 0.66]];
        const via = kind === "back" ? pts : up;
        const target = hidden ? (since < 0.2 ? via : gone) : since < 0.2 ? gone : since < 0.5 ? via : pts;
        arm.step(target, dt, Math.max(grip, since < 0.6 ? 0.35 : 0));
      }
    }
  }

  /* loop */
  let raf = 0;
  let last = 0;
  const draw = () => {
    for (const { slot, arm } of arms) arm.build(slot.s > 0 ? palm : 0);
    renderer.render(scene, camera);
  };
  const asleep = () => hidden && rise.x < DOWN + 0.2 && Math.abs(rise.v) < 0.5;

  const wake = () => {
    if (raf) return;
    if (!animated || !onScreen || document.hidden || asleep()) {
      last = 0;
      return;
    }
    raf = requestAnimationFrame(frame);
  };
  function frame(ms: number) {
    raf = 0;
    const dt = last ? Math.min(0.06, (ms - last) / 1000) : 0.016;
    last = ms;
    // small steps keep the springs steady on slow machines
    const n = Math.max(1, Math.ceil(dt / 0.009));
    for (let i = 0; i < n; i++) update(dt / n, false);
    draw();
    wake();
  }
  const still = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
    action = null;
    update(0, true);
    draw();
  };

  const resize = (o: ChefSize) => {
    size = o;
    const h = o.above + o.below;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(o.width, h, false);
    camera.aspect = o.width / h;
    // the bar's plane maps to the screen at exactly `scale` pixels per unit
    const d = h / o.scale / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.position.set(0, (o.above - o.below) / 2 / o.scale, BAR_Z + d);
    camera.updateProjectionMatrix();
    const barH = o.below / o.scale;
    film.scale.y = barH;
    film.position.set(0, -barH / 2, BAR_Z + 0.002);
    draw();
  };

  document.addEventListener("visibilitychange", wake);
  update(0, true);
  resize(size);
  wake();

  const play = (a: ChefAction) => {
    if (!animated || hidden) return;
    if (action && action !== "laptop" && now - actionAt < LENGTH[action] - 0.4) return; // let a greeting finish
    begin(a);
    wake();
  };

  return {
    play,
    greet: () => {
      const other = lastGreeting === "wave" ? "hat" : "wave";
      lastGreeting = Math.random() < 0.3 ? lastGreeting : other;
      play(lastGreeting);
    },
    setHidden: (h) => {
      if (h === hidden) return;
      hidden = h;
      movedAt = now;
      action = null;
      nextIdle = now + pause();
      if (animated) wake();
      else still();
    },
    setAnimated: (on) => {
      if (on === animated) return;
      animated = on;
      nextIdle = now + pause();
      if (on) wake();
      else still();
    },
    setOnScreen: (on) => {
      onScreen = on;
      wake();
    },
    lookAt: (x, y) => {
      pointer.x = clamp(x / 420, -1, 1);
      pointer.y = clamp((y + size.scale) / 320, -0.8, 1);
      pointerAt = now;
    },
    resize,
    dispose: () => {
      cancelAnimationFrame(raf);
      raf = -1; // nothing may wake it again
      document.removeEventListener("visibilitychange", wake);
      disposeAll(scene);
      env.dispose();
      renderer.dispose();
    },
  };
}
