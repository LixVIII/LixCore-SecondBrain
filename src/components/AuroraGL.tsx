import { useEffect, useRef, useState } from "react";

/**
 * Aurore boréale rendue en temps réel par la carte graphique (shader WebGL original) :
 * voiles de lumière qui ondulent et se replient, rayons verticaux, ciel étoilé, lac qui
 * reflète l'aurore avec des vaguelettes, montagnes en silhouette.
 *
 * Économie : rendu à demi-résolution, 30 images/s au plus, arrêt quand l'app est en
 * arrière-plan (html.is-idle / fenêtre cachée) ; image figée en mode économie.
 * `bare` : seulement les voiles, fond transparent (effet du thème personnalisé).
 */
const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uBare;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}

// Voiles : plusieurs couches, bord bas net et lumineux, rayons verticaux, plis qui ondulent
vec3 aurora(vec2 p, float t) {
  vec3 col = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float sway = (fbm(vec2(p.y * 1.6 + fi * 3.1, t * 0.05 + fi)) - 0.5) * 0.45;
    float x = p.x + sway;
    float base = 0.5 + fi * 0.055 + 0.09 * sin(x * 1.6 + t * 0.07 + fi * 1.9) + 0.07 * (fbm(vec2(x * 1.3 + fi * 7.0, t * 0.04)) - 0.5);
    float d = p.y - base;
    float body = d < 0.0 ? exp(d * 70.0) : exp(-d * (3.2 + fi * 1.1));
    float rays = pow(noise(vec2(x * 60.0 + fi * 13.0, t * 0.4 + fi)), 2.2) * 0.9 + pow(noise(vec2(x * 19.0 + fi * 5.0, t * 0.22)), 3.0) * 0.7;
    float folds = smoothstep(0.28, 0.78, fbm(vec2(x * 2.4 + fi * 11.0, t * 0.09)));
    float a = body * (0.3 + rays) * folds;
    vec3 c = mix(vec3(0.3, 1.0, 0.55), vec3(0.15, 0.9, 0.85), smoothstep(0.0, 0.12, d));
    c = mix(c, vec3(0.62, 0.36, 1.0), smoothstep(0.1, 0.38, d));
    col += c * a * (0.62 - fi * 0.1);
  }
  return col;
}

float ridge(float x, float h) {
  // sommets marqués : bosses larges + arêtes plus fines
  float big = smoothstep(0.25, 0.85, fbm(vec2(x * 2.8, 3.0)));
  return h + 0.2 * big + 0.03 * fbm(vec2(x * 9.0, 7.0));
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / uRes.y;
  vec2 p = vec2(uv.x * asp, uv.y);
  float t = uTime;

  if (uBare > 0.5) {
    vec3 au = aurora(vec2(p.x, p.y * 0.9 + 0.05), t);
    float a = clamp(max(au.r, max(au.g, au.b)), 0.0, 1.0);
    gl_FragColor = vec4(au, a);
    return;
  }

  float horizon = 0.24;
  vec3 col;
  // Ciel : nuit profonde, lueur verte près de l'horizon
  vec3 sky = mix(vec3(0.012, 0.04, 0.05), vec3(0.003, 0.008, 0.025), smoothstep(horizon, 1.0, uv.y));
  sky += vec3(0.02, 0.1, 0.07) * exp(-(uv.y - horizon) * 7.0);

  if (uv.y > horizon) {
    // Étoiles qui scintillent
    vec2 sp = p * 180.0;
    float h = hash(floor(sp));
    float star = step(0.988, h) * smoothstep(0.45, 0.0, length(fract(sp) - 0.5)) * (0.55 + 0.45 * sin(t * 1.7 + h * 70.0));
    col = sky + vec3(star) * smoothstep(horizon + 0.05, horizon + 0.2, uv.y);
    col += aurora(p, t);
    // Montagnes (chaîne du fond éclairée par l'aurore, puis premier plan)
    float m1 = ridge(p.x, horizon + 0.035);
    float m2 = horizon + 0.008 + 0.07 * smoothstep(0.3, 0.8, fbm(vec2(p.x * 4.5, 11.0)));
    if (uv.y < m1) col = mix(vec3(0.012, 0.035, 0.035), vec3(0.06, 0.2, 0.12), smoothstep(m1 - 0.012, m1, uv.y) * 0.8);
    if (uv.y < m2) col = vec3(0.004, 0.01, 0.012);
  } else {
    // Lac : reflet de l'aurore et des montagnes, troublé par des vaguelettes
    float depth = horizon - uv.y;
    float rip = (noise(vec2(p.x * 9.0, uv.y * 140.0 + t * 0.9)) - 0.5) * 0.025 * (0.3 + depth * 4.0);
    vec2 rp = vec2(p.x + rip, horizon + depth * 1.15);
    vec3 refl = aurora(rp, t) * 0.55;
    float m1 = ridge(rp.x, horizon + 0.035);
    float m2 = horizon + 0.008 + 0.07 * smoothstep(0.3, 0.8, fbm(vec2(rp.x * 4.5, 11.0)));
    if (rp.y < m1) refl = vec3(0.01, 0.03, 0.03);
    if (rp.y < m2) refl = vec3(0.003, 0.008, 0.01);
    col = sky * 0.35 + refl;
    col *= 0.55 + 0.45 * smoothstep(0.0, horizon, uv.y);
    // reflets brillants des vaguelettes
    col += vec3(0.1, 0.35, 0.25) * pow(noise(vec2(p.x * 40.0, uv.y * 260.0 - t * 1.5)), 12.0) * smoothstep(0.0, 0.1, depth);
  }
  col = pow(col, vec3(0.92));
  gl_FragColor = vec4(col, 1.0);
}
`;

export function AuroraGL({ bare = false }: { bare?: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  // Contexte perdu (veille, pilote graphique…) : on recrée tout
  const [gen, setGen] = useState(0);

  useEffect(() => {
    const host = wrap.current;
    if (!host) return;
    // Canvas neuf à chaque montage : un contexte détruit au démontage n'est jamais réutilisé
    const cv = document.createElement("canvas");
    cv.className = `tfx-au-gl ${bare ? "is-bare" : ""}`;
    host.appendChild(cv);
    const gl = cv.getContext("webgl", { premultipliedAlpha: false, alpha: bare, antialias: false, powerPreference: "low-power" });
    if (!gl) {
      cv.remove();
      return;
    }
    let lost = false;
    const onLost = (e: Event) => {
      e.preventDefault();
      lost = true;
      window.setTimeout(() => setGen((g) => g + 1), 500);
    };
    cv.addEventListener("webglcontextlost", onLost);
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error("[aurora]", gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const uRes = gl.getUniformLocation(prog, "uRes");
    const uTime = gl.getUniformLocation(prog, "uTime");
    gl.uniform1f(gl.getUniformLocation(prog, "uBare"), bare ? 1 : 0);
    if (bare) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }

    const SCALE = 0.5; // demi-résolution : 4× moins de calcul, invisible sur un décor flou
    const resize = () => {
      const w = Math.max(1, Math.round(cv.clientWidth * SCALE));
      const h = Math.max(1, Math.round(cv.clientHeight * SCALE));
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
        gl.viewport(0, 0, w, h);
      }
      gl.uniform2f(uRes, w, h);
    };
    const ro = new ResizeObserver(() => {
      resize();
      draw(performance.now());
    });
    ro.observe(cv);
    resize();

    const t0 = performance.now() - 40_000; // départ « en cours » (voiles déjà formés)
    const draw = (now: number) => {
      gl.uniform1f(uTime, (now - t0) / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const root = document.documentElement;
      if (lost || document.hidden || root.classList.contains("is-idle") || root.hasAttribute("data-eco")) return;
      if (now - last < 1000 / 30) return; // 30 images/s
      last = now;
      draw(now);
    };
    draw(performance.now());
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      cv.removeEventListener("webglcontextlost", onLost);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      cv.remove();
    };
  }, [bare, gen]);

  return <div ref={wrap} className="tfx-au-host" aria-hidden />;
}
