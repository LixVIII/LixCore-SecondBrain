import * as THREE from "three";
import { mulberry32, onSphere } from "../../lib/brainMath";

/**
 * Ciel d'ambiance derrière toutes les formes : trois couches d'étoiles à des distances
 * différentes (parallaxe quand la caméra se déplace) et une nébuleuse procédurale aux
 * couleurs du thème. Le ciel suit la position de la caméra : il reste toujours « à l'infini »,
 * seule la rotation de la caméra le fait défiler.
 */

const STAR_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uIntensity;
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float twinkle = 0.72 + 0.28 * sin(uTime * (0.6 + fract(aPhase * 7.3) * 1.6) + aPhase * 6.2831);
    vColor = aColor;
    vAlpha = twinkle * uIntensity;
    gl_PointSize = max(1.0, aSize * uPixelRatio * (0.85 + 0.15 * twinkle));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const STAR_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float a = (exp(-d * d * 10.0) + exp(-d * d * 60.0) * 0.8) * vAlpha;
    gl_FragColor = vec4(vColor * a, a);
  }
`;

const NEBULA_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** Nébuleuse : bruit fractal (fbm) sur la direction de vue, deux teintes + voile très léger. */
const NEBULA_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec3 vDir;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }
  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int k = 0; k < 5; k++) {
      v += a * noise(p);
      p = p * 2.03 + vec3(1.7, 9.2, 4.1);
      a *= 0.5;
    }
    return v;
  }
  void main() {
    vec3 d = normalize(vDir);
    float drift = uTime * 0.004;
    float n1 = fbm(d * 2.2 + vec3(drift, 0.0, -drift));
    float n2 = fbm(d * 4.5 + vec3(5.0, -drift, 2.0));
    // nuages : seuil doux, filaments plus fins par-dessus
    float cloud = smoothstep(0.45, 0.85, n1) * (0.55 + 0.45 * n2);
    float wisps = smoothstep(0.62, 0.9, n2) * 0.35;
    vec3 col = mix(uColorA, uColorB, smoothstep(0.3, 0.75, n2));
    float a = (cloud * 0.3 + wisps * 0.1) * uIntensity;
    gl_FragColor = vec4(col * a, a);
  }
`;

/** Aurore boréale : rideaux de lumière qui ondulent, couleur A en bas → couleur B en haut. */
const AURORA_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const AURORA_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uSeed;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec2 vUv;
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  float noise(float x) {
    float i = floor(x);
    float f = fract(x);
    return mix(hash(i + uSeed), hash(i + 1.0 + uSeed), f * f * (3.0 - 2.0 * f));
  }
  void main() {
    float t = uTime;
    // rayons verticaux qui dérivent, et ondulation lente de la luminosité
    // le rideau ondule : ses plis déplacent les rayons selon la hauteur
    float x = vUv.x + 0.02 * sin(vUv.y * 6.0 + t * 0.3 + uSeed);
    float rays = pow(max(noise(x * 60.0 + t * 0.35), 0.0), 2.0) * 0.65 + pow(max(noise(x * 150.0 - t * 0.8), 0.0), 3.0) * 0.35;
    float wave = pow(max(0.5 + 0.5 * sin(x * 9.0 + t * 0.45 + uSeed), 0.0), 1.5);
    // bord inférieur lumineux mais fondu, qui s'évanouit vers le haut ; extrémités très adoucies
    float base = smoothstep(0.0, 0.18, vUv.y) * pow(max(1.0 - vUv.y, 0.0), 2.4);
    float ends = smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.7, vUv.x);
    vec3 col = mix(uColorA, uColorB, smoothstep(0.1, 0.8, vUv.y));
    float a = uIntensity * base * ends * (0.35 + 0.65 * wave) * (0.15 + 0.85 * rays) * 0.42;
    gl_FragColor = vec4(col * a, a);
  }
`;

/** Étoile filante : tête brillante, traînée qui s'estompe (alpha par sommet). */
const METEOR_VERTEX = /* glsl */ `
  attribute float aAlpha;
  varying float vAlpha;
  void main() {
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const METEOR_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    gl_FragColor = vec4(uColor * vAlpha, vAlpha);
  }
`;
const METEOR_SLOTS = 3;
const METEOR_POINTS = 16;
const METEOR_RADIUS = 88;

interface Meteor {
  active: boolean;
  t: number;
  dur: number;
  start: THREE.Vector3;
  dir: THREE.Vector3;
  /** Longueur angulaire de la traînée (rad). */
  len: number;
  speed: number;
}

export interface SkyOptions {
  /** 0..1 : ciel étoilé + nébuleuse. */
  intensity: number;
  nebulaA: THREE.Color;
  nebulaB: THREE.Color;
  shootingStars: boolean;
  /** 0..1 : aurores boréales. */
  aurora: number;
  auroraA: THREE.Color;
  auroraB: THREE.Color;
}

interface StarLayer {
  points: THREE.Points;
  /** 0 = suit la caméra (infini), > 0 = un peu de parallaxe. */
  parallax: number;
}

export class Backdrop {
  readonly group = new THREE.Group();
  private readonly layers: StarLayer[] = [];
  private readonly nebula: THREE.Mesh;
  private readonly starMaterial: THREE.ShaderMaterial;
  private readonly nebulaMaterial: THREE.ShaderMaterial;
  /** Ciel (étoiles + nébuleuse) masquable indépendamment des aurores et étoiles filantes. */
  private readonly sky = new THREE.Group();
  private readonly aurora = new THREE.Group();
  private readonly auroraMaterials: THREE.ShaderMaterial[] = [];
  private readonly meteorLines: THREE.LineSegments;
  private readonly meteorPos: Float32Array;
  private readonly meteorAlpha: Float32Array;
  private readonly meteors: Meteor[] = [];
  private shootingStars = true;
  private nextMeteor = 2;
  private readonly rand = mulberry32(0x5707);

  constructor(shared: { uTime: { value: number }; uPixelRatio: { value: number } }) {
    this.starMaterial = new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime, uPixelRatio: shared.uPixelRatio, uIntensity: { value: 1 } },
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.nebulaMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: shared.uTime,
        uIntensity: { value: 1 },
        uColorA: { value: new THREE.Color("#5b2bd6") },
        uColorB: { value: new THREE.Color("#1fa3c9") },
      },
      vertexShader: NEBULA_VERTEX,
      fragmentShader: NEBULA_FRAGMENT,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.nebula = new THREE.Mesh(new THREE.SphereGeometry(150, 48, 24), this.nebulaMaterial);
    this.nebula.renderOrder = -20;
    this.nebula.frustumCulled = false;
    this.group.add(this.sky, this.aurora);
    this.sky.add(this.nebula);

    // Couches d'étoiles : lointaine (nombreuse, fine), moyenne, proche (rare, plus grosse)
    const specs = [
      { count: 2600, radius: 120, size: [0.8, 1.7], parallax: 0, seed: 0x51a },
      { count: 1100, radius: 95, size: [1.2, 2.4], parallax: 0.04, seed: 0x52b },
      { count: 380, radius: 75, size: [1.8, 3.4], parallax: 0.09, seed: 0x53c },
    ];
    const temp = [new THREE.Color("#9db8ff"), new THREE.Color("#ffffff"), new THREE.Color("#ffe6b8"), new THREE.Color("#ffb38a")];
    for (const sp of specs) {
      const rng = mulberry32(sp.seed);
      const pos = new Float32Array(sp.count * 3);
      const size = new Float32Array(sp.count);
      const phase = new Float32Array(sp.count);
      const color = new Float32Array(sp.count * 3);
      const c = new THREE.Color();
      for (let i = 0; i < sp.count; i++) {
        const d = onSphere(rng);
        // un tiers des étoiles se concentre dans une bande (Voie lactée inclinée)
        if (rng() < 0.35) d[1] *= 0.18;
        const l = Math.hypot(d[0], d[1], d[2]) || 1;
        const r = sp.radius * (0.95 + rng() * 0.1);
        pos.set([(d[0] / l) * r, (d[1] / l) * r, (d[2] / l) * r], i * 3);
        const big = rng() < 0.04 ? 1.8 : 1;
        size[i] = (sp.size[0] + Math.pow(rng(), 3) * (sp.size[1] - sp.size[0])) * big;
        phase[i] = rng();
        const t = rng();
        c.copy(temp[Math.min(3, Math.floor(Math.pow(t, 1.6) * 4))]).multiplyScalar(0.55 + rng() * 0.45);
        color.set([c.r, c.g, c.b], i * 3);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
      geo.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
      geo.setAttribute("aColor", new THREE.BufferAttribute(color, 3));
      const points = new THREE.Points(geo, this.starMaterial);
      points.renderOrder = -19;
      points.frustumCulled = false;
      // Voie lactée inclinée par rapport aux formes
      points.rotation.set(0.5, 0.3, 0.9);
      this.sky.add(points);
      this.layers.push({ points, parallax: sp.parallax });
    }

    // Aurores : 3 rideaux sur un arc du ciel, à des azimuts différents
    for (let k = 0; k < 3; k++) {
      const cols = 140;
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array((cols + 1) * 2 * 3);
      const uv = new Float32Array((cols + 1) * 2 * 2);
      const idx: number[] = [];
      const az0 = -0.6 + k * 2.1;
      const width = 1.25 + k * 0.15;
      const R = 100;
      for (let i = 0; i <= cols; i++) {
        const u = i / cols;
        const az = az0 + width * u + 0.09 * Math.sin(u * 17 + k * 2);
        const e0 = 0.1 + 0.05 * Math.sin(u * 9 + k);
        const e1 = e0 + 0.42 + 0.08 * Math.sin(u * 5 + k * 3);
        const rows: [number, number][] = [
          [0, e0],
          [1, e1],
        ];
        for (const [row, el] of rows) {
          const v = i * 2 + row;
          pos.set([R * Math.cos(el) * Math.cos(az), R * Math.sin(el), R * Math.cos(el) * Math.sin(az)], v * 3);
          uv.set([u, row], v * 2);
        }
        if (i < cols) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      }
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      geo.setIndex(idx);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: shared.uTime,
          uIntensity: { value: 0.5 },
          uSeed: { value: k * 13.7 },
          uColorA: { value: new THREE.Color("#2bff9a") },
          uColorB: { value: new THREE.Color("#8a5cff") },
        },
        vertexShader: AURORA_VERTEX,
        fragmentShader: AURORA_FRAGMENT,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = -18;
      mesh.frustumCulled = false;
      this.aurora.add(mesh);
      this.auroraMaterials.push(mat);
    }

    // Étoiles filantes : quelques traînées réutilisées
    const nv = METEOR_SLOTS * (METEOR_POINTS - 1) * 2;
    this.meteorPos = new Float32Array(nv * 3);
    this.meteorAlpha = new Float32Array(nv);
    const mg = new THREE.BufferGeometry();
    mg.setAttribute("position", new THREE.BufferAttribute(this.meteorPos, 3));
    mg.setAttribute("aAlpha", new THREE.BufferAttribute(this.meteorAlpha, 1));
    this.meteorLines = new THREE.LineSegments(
      mg,
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color("#dfe9ff") } },
        vertexShader: METEOR_VERTEX,
        fragmentShader: METEOR_FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.meteorLines.renderOrder = -17;
    this.meteorLines.frustumCulled = false;
    this.group.add(this.meteorLines);
    for (let k = 0; k < METEOR_SLOTS; k++) {
      this.meteors.push({ active: false, t: 0, dur: 1, start: new THREE.Vector3(), dir: new THREE.Vector3(), len: 0.1, speed: 0.5 });
    }
  }

  configure(o: SkyOptions) {
    this.sky.visible = o.intensity > 0.001;
    this.starMaterial.uniforms.uIntensity.value = Math.min(1, o.intensity * 1.4);
    this.nebulaMaterial.uniforms.uIntensity.value = o.intensity;
    this.nebulaMaterial.uniforms.uColorA.value.copy(o.nebulaA);
    this.nebulaMaterial.uniforms.uColorB.value.copy(o.nebulaB);
    this.aurora.visible = o.aurora > 0.001;
    for (const m of this.auroraMaterials) {
      m.uniforms.uIntensity.value = o.aurora;
      m.uniforms.uColorA.value.copy(o.auroraA);
      m.uniforms.uColorB.value.copy(o.auroraB);
    }
    this.shootingStars = o.shootingStars;
    this.meteorLines.visible = o.shootingStars;
  }

  /** Suit la caméra : le ciel reste à l'infini, les couches proches glissent un peu (parallaxe). */
  update(camera: THREE.Camera, target: THREE.Vector3, dt: number) {
    this.nebula.position.copy(camera.position);
    this.aurora.position.copy(camera.position);
    this.meteorLines.position.copy(camera.position);
    for (const l of this.layers) {
      l.points.position.copy(camera.position).lerp(target, l.parallax);
    }
    if (this.shootingStars) this.updateMeteors(dt);
  }

  /** Une étoile filante toutes les 3 à 9 s environ ; tête brillante, traînée qui s'efface. */
  private updateMeteors(dt: number) {
    const r = this.rand;
    this.nextMeteor -= dt;
    if (this.nextMeteor <= 0) {
      this.nextMeteor = 3 + r() * 6;
      const m = this.meteors.find((x) => !x.active);
      if (m) {
        const d = new THREE.Vector3(r() * 2 - 1, 0.25 + r() * 0.75, r() * 2 - 1).normalize();
        const tangent = new THREE.Vector3(r() * 2 - 1, -0.3 - r() * 0.7, r() * 2 - 1).cross(d).normalize();
        Object.assign(m, { active: true, t: 0, dur: 0.7 + r() * 0.6, len: 0.1 + r() * 0.12, speed: 0.35 + r() * 0.35 });
        m.start.copy(d);
        m.dir.copy(tangent);
      }
    }
    this.meteorAlpha.fill(0);
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    this.meteors.forEach((m, k) => {
      if (!m.active) return;
      m.t += dt;
      const life = m.t / m.dur;
      if (life >= 1) {
        m.active = false;
        return;
      }
      const fade = Math.sin(life * Math.PI); // apparaît puis s'éteint
      const along = m.speed * life;
      const at = (s: number, out: THREE.Vector3) =>
        out.copy(m.start).addScaledVector(m.dir, along - s).normalize().multiplyScalar(METEOR_RADIUS);
      for (let j = 0; j < METEOR_POINTS - 1; j++) {
        const v = (k * (METEOR_POINTS - 1) + j) * 2;
        const s0 = (j / (METEOR_POINTS - 1)) * m.len;
        const s1 = ((j + 1) / (METEOR_POINTS - 1)) * m.len;
        at(s0, p);
        at(s1, q);
        this.meteorPos.set([p.x, p.y, p.z, q.x, q.y, q.z], v * 3);
        this.meteorAlpha[v] = fade * (1 - j / (METEOR_POINTS - 1)) * 1.6;
        this.meteorAlpha[v + 1] = fade * (1 - (j + 1) / (METEOR_POINTS - 1)) * 1.6;
      }
    });
    const g = this.meteorLines.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
  }

  dispose() {
    this.nebula.geometry.dispose();
    this.nebulaMaterial.dispose();
    for (const l of this.layers) l.points.geometry.dispose();
    this.starMaterial.dispose();
    for (const mesh of this.aurora.children as THREE.Mesh[]) mesh.geometry.dispose();
    for (const m of this.auroraMaterials) m.dispose();
    this.meteorLines.geometry.dispose();
    (this.meteorLines.material as THREE.Material).dispose();
  }
}
