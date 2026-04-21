/* =========================================================================
   Lava Lamp — WebGL liquid renderer
   -------------------------------------------------------------------------
   The liquid is simulated as N soft spheres ("blobs") with a simple
   thermodynamics model:
       - heat rises from the bulb at the bottom of the lamp.
       - a blob that is hotter than the ambient temperature is
         positively buoyant and floats upward.
       - as it reaches the cooler top, it loses heat and sinks again.
   Blobs are rendered as 2D metaballs in a single fragment shader,
   producing the characteristic smooth merge/split behaviour of wax.
   ========================================================================= */

'use strict';

// ---------- Configuration -----------------------------------------------

const MAX_BLOBS = 14;      // upper bound — matches shader array length
const NUM_BLOBS = 10;      // actual number of blobs

const DPR_CAP = 2;         // cap devicePixelRatio to avoid excessive GPU load

// World coordinates used by the simulation & shader.
// The canvas is tall, so we normalize y to [-1, 1] and x to [-ASPECT, ASPECT].
// These bounds are replaced at runtime once we know the canvas aspect ratio.
let WORLD_ASPECT = 0.32;   // canvas width / canvas height (updated on resize)

// ---------- Shader sources ----------------------------------------------

const VERTEX_SHADER = /* glsl */ `
  attribute vec2 aPos;
  varying vec2 vUv;
  void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  #define MAX_BLOBS ${MAX_BLOBS}

  uniform vec2  uRes;
  uniform float uTime;
  uniform float uAspect;       // width / height
  uniform float uBulb;         // 0..1 intensity of bulb glow at the bottom
  uniform int   uNumBlobs;
  uniform vec3  uBlobs[MAX_BLOBS];    // xy pos, z radius (in world units)
  uniform float uTemps[MAX_BLOBS];    // 0..1 per-blob temperature (hot cores)

  varying vec2 vUv;

  // --- Hash / noise helpers --------------------------------------------

  float hash12(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float s = 0.0;
    float a = 0.5;
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 4; i++) {
      s += a * vnoise(p);
      p = m * p;
      a *= 0.5;
    }
    return s;
  }

  // ---------------------------------------------------------------------

  void main() {
    // Normalize so y in [-1, 1] and x in [-aspect, aspect].
    vec2 q = (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * uRes.y);

    // Gentle fluid-like warp — small perturbation of sampling coords by
    // a slow FBM field. This sells the "liquid inside glass" feel and
    // avoids any perfectly-circular look.
    float tw = uTime * 0.18;
    vec2 warp = vec2(
      fbm(q * 2.3 + vec2(tw, -tw * 0.7)),
      fbm(q * 2.3 + vec2(-tw * 0.6, tw * 0.9))
    ) - 0.5;
    vec2 qw = q + warp * 0.045;

    // --- Metaball field + gradient + weighted hot core ----------------
    float field = 0.0;
    vec2  grad  = vec2(0.0);
    float hot   = 0.0;     // temperature-weighted field strength
    float wsum  = 0.0;

    for (int i = 0; i < MAX_BLOBS; i++) {
      if (i >= uNumBlobs) break;
      vec3 b = uBlobs[i];
      vec2 d = qw - b.xy;
      float r2 = b.z * b.z;
      float dd = dot(d, d) + 0.0008;
      float k  = r2 / dd;
      field += k;
      grad  += -2.0 * r2 * d / (dd * dd);
      hot  += k * uTemps[i];
      wsum += k;
    }
    float coreTemp = wsum > 0.0001 ? hot / wsum : 0.0;

    // --- Liquid threshold & shape -------------------------------------
    // Soft transition across the metaball iso-surface. A slightly wider
    // band here gives a silky, thick-wax feel instead of hard edges.
    float edge = smoothstep(0.90, 1.12, field);

    // "Depth" inside the blob — used only for a subtle darken at the
    // centers of big blobs so they don't read as flat stickers.
    float depth = smoothstep(1.0, 2.8, field);

    // --- Palette ------------------------------------------------------
    // Real wax reads as a single rich orange-red colour; the only
    // per-blob variation is its temperature (hot → brighter orange,
    // cold → darker burgundy).
    vec3 waxCold = vec3(0.28, 0.04, 0.02);   // cold burgundy wax
    vec3 waxMid  = vec3(0.78, 0.14, 0.03);   // warm wax
    vec3 waxHot  = vec3(1.00, 0.42, 0.10);   // hot lava wax
    float t = clamp(coreTemp * 1.35, 0.0, 1.0);
    vec3 wax = mix(waxCold, waxMid, smoothstep(0.0, 0.55, t));
    wax = mix(wax, waxHot, smoothstep(0.55, 1.0, t));

    // --- Shading ------------------------------------------------------
    // Reconstruct a 2.5D sphere normal from the metaball gradient.
    // |grad| near 0 means we're at a local peak → normal points at viewer.
    vec2  n2     = grad;
    float glen   = length(n2) + 0.0001;
    // Normalize but scale down so near-center pixels stay centred.
    vec2  n2n    = n2 / glen;
    float nxyMag = clamp(glen * 0.28, 0.0, 1.0);  // how "side" we are
    vec2  nxy    = -n2n * nxyMag;
    float nz     = sqrt(max(0.0, 1.0 - nxyMag * nxyMag));
    vec3  N      = vec3(nxy, nz);

    // Key light: warm from upper-left. Fill: cool-ish from right.
    // Bulb fill: strong warm from below, gated by both the bulb pulse
    // and the blob's own heat (hotter blobs glow more from inside).
    vec3 Lkey  = normalize(vec3(-0.40, 0.65, 0.75));
    vec3 Lfill = normalize(vec3( 0.55, 0.20, 0.80));
    vec3 Lbulb = normalize(vec3( 0.00,-1.00, 0.45));

    float ndlK = max(dot(N, Lkey),  0.0);
    float ndlS = max(dot(N, Lfill), 0.0);
    float ndlB = max(dot(N, Lbulb), 0.0);

    // Diffuse shading — lift flat-looking centres without going cartoonish.
    vec3 shaded = wax * (0.55 + 0.55 * ndlK);
    shaded += wax * ndlS * 0.18;
    shaded += vec3(1.0, 0.45, 0.15) * ndlB * 0.25 * uBulb * (0.35 + 0.65 * t);

    // Slight core darken so big blobs don't look like flat plates.
    shaded = mix(shaded, shaded * vec3(0.88, 0.78, 0.72), depth * 0.35);

    // Wax sheen — a soft broad lobe (matte wax) plus a very small tight
    // hotspot. Tight spec only reads on pixels where the surface normal
    // has enough z (i.e. the peak of a blob, not elsewhere) so we don't
    // strew highlights over every merge seam.
    float specBroad = pow(ndlK, 4.0);
    float specTight = pow(ndlK, 60.0) * smoothstep(0.55, 0.9, nz);
    shaded += vec3(1.0, 0.85, 0.55) * specBroad * 0.07;
    shaded += vec3(1.0, 0.95, 0.80) * specTight * 0.12;

    // Sub-surface rim glow — thin warm halo around every blob as light
    // scatters through translucent wax. Hotter blobs glow more.
    float rim = smoothstep(0.45, 1.00, field) *
                (1.0 - smoothstep(1.00, 1.80, field));
    vec3 rimCol = mix(vec3(0.55, 0.10, 0.04),
                      vec3(1.00, 0.45, 0.15),
                      clamp(coreTemp, 0.0, 1.0));
    shaded += rimCol * rim * 0.22;

    // Reuse the shaded colour under the canonical name used below.
    vec3 lava = shaded;

    // --- Background (warm water medium + bulb caustics) --------------
    // Height-based tint: hotter at the bottom (near bulb), cooler above.
    float bulbGrad = smoothstep(-1.2, 0.6, -q.y);

    vec3 mediumLow  = vec3(0.42, 0.11, 0.06);
    vec3 mediumMid  = vec3(0.18, 0.04, 0.04);
    vec3 mediumTop  = vec3(0.08, 0.02, 0.04);
    vec3 medium = mix(mediumTop, mediumMid, smoothstep(-1.0, 0.0, -q.y));
    medium = mix(medium, mediumLow, bulbGrad * uBulb);

    // Bright bulb hotspot near the base
    vec2 bulbP = vec2(0.0, -1.05);
    float bulbD = length(q - bulbP);
    float bulb  = exp(-bulbD * 3.2) * uBulb;
    medium += vec3(1.0, 0.55, 0.22) * bulb * 0.9;
    // Small hard core
    medium += vec3(1.0, 0.85, 0.55) * exp(-bulbD * 10.0) * uBulb * 0.9;

    // Soft vertical "god rays" rising from the bulb — faint heat
    // shimmer through the liquid medium.
    float rays = 0.0;
    for (int k = 0; k < 4; k++) {
      float fk = float(k);
      float offs = 0.14 * sin(uTime * 0.25 + fk * 1.7);
      float xw = (q.x - offs) / 0.16;
      rays += exp(-xw * xw) * (0.5 + 0.5 * sin(uTime * 0.6 + fk * 2.3));
    }
    medium += vec3(1.0, 0.45, 0.18) * rays * bulbGrad * 0.07 * uBulb;

    // Subtle cooling tint at the very top of the bottle
    float topCool = smoothstep(0.4, 1.0, q.y);
    medium = mix(medium, medium * vec3(0.55, 0.6, 0.85), topCool * 0.35);

    // --- Composite ----------------------------------------------------
    vec3 col = mix(medium, lava, edge);
    col += rimCol * rim * 0.35;

    // Subtle "heat haze" wobble on liquid color
    col *= 1.0 + 0.04 * sin(uTime * 0.9 + q.y * 5.5) * edge;

    // Horizontal vignette — inner edges of the glass darken slightly
    float hv = smoothstep(0.9 * uAspect, 0.5 * uAspect, abs(q.x));
    col *= mix(0.78, 1.0, hv);

    // Tiny film grain to defeat banding on GPU
    float grain = (hash12(gl_FragCoord.xy + uTime) - 0.5) * 0.018;
    col += grain;

    // Light tone-mapping (Reinhard-ish) keeps hot cores from clipping hard.
    col = col / (1.0 + col * 0.35);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// ---------- WebGL bootstrapping -----------------------------------------

/** Compile a shader, logging the full info log on failure. */
function compileShader(gl, type, source) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh);
    console.error('Shader compile failed:\n', info, '\nSource:\n', source);
    gl.deleteShader(sh);
    throw new Error('Shader compile failed');
  }
  return sh;
}

/** Link a vertex + fragment pair into a program. */
function linkProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog);
    console.error('Program link failed:\n', info);
    throw new Error('Program link failed');
  }
  return prog;
}

// ---------- Physics ------------------------------------------------------

/** A single wax blob in the simulation. */
class Blob {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.r = 0.18;
    /** 0 = ambient, 1 = maximally hot. Drives buoyancy & palette. */
    this.temp = Math.random() * 0.3;
    /** Small random phase so similar-sized blobs move slightly differently. */
    this.phase = Math.random() * Math.PI * 2;
    /** Per-blob mass proxy — bigger blobs resist heat changes more. */
    this.mass = 0;
  }
}

/** Create the initial blob set, scattered along the bottom of the bottle. */
function createBlobs(count) {
  const blobs = [];
  for (let i = 0; i < count; i++) {
    const b = new Blob();
    // Vary sizes — a small ensemble of distinct globs plus a handful of
    // satellites. Sizes are expressed in world units (y is [-1, 1]).
    let size;
    if (i === 0)       size = 0.15 + Math.random() * 0.03;  // one dominant
    else if (i < 3)    size = 0.10 + Math.random() * 0.03;  // couple mid
    else if (i < 7)    size = 0.07 + Math.random() * 0.03;  // many small
    else               size = 0.05 + Math.random() * 0.02;  // a few tiny
    b.r = size;
    b.mass = size * size;
    // Start positions: spread throughout the bottle height so the first
    // frame already looks populated rather than a pool at the foot.
    const halfAt = Math.max(0.08, bottleHalfWidth(-0.6) - size * 0.7);
    b.x = (Math.random() * 2 - 1) * halfAt;
    b.y = -0.92 + Math.random() * 1.8;
    // Randomize phase of the thermal cycle: some blobs start hot &
    // floating, some start cool & sinking, some are in-between.
    const phase = Math.random();
    if (phase < 0.35)      b.temp = 0.75 + Math.random() * 0.2;  // already rising
    else if (phase < 0.7)  b.temp = 0.15 + Math.random() * 0.2;  // cold/sinking
    else                   b.temp = 0.35 + Math.random() * 0.3;  // in between
    blobs.push(b);
  }
  return blobs;
}

/**
 * Advance the blob simulation by dt seconds.
 * Blobs are kept inside a rounded bottle profile; see bottleHalfWidth().
 */
function stepBlobs(blobs, dt, t) {
  // --- Per-blob forces ------------------------------------------------
  // Each constant below has been tuned together; changing one in
  // isolation will typically break the top/bottom cycle.
  const AMBIENT          = 0.22;   // neutral liquid temperature (slightly cool)
  const BULB_HEAT_RATE   = 2.4;    // how fast the bulb warms a blob at the foot
  const TOP_COOL_RATE    = 1.8;    // how fast a blob at the crown cools
  const AMBIENT_RELAX    = 0.015;  // very slow mid-section relaxation — preserve heat during transit
  const BOTTOM_ZONE      = 0.40;   // distance from bottom considered "bulb heat"
  const TOP_ZONE         = 0.35;   // distance from top considered "cooling"
  const GRAVITY          = 0.38;
  const BUOY             = 1.80;
  const DRAG             = 1.55;

  for (const b of blobs) {
    // Proximity fields: 1 at the bottom (or top), 0 outside the zone.
    const bottomProx = Math.max(0, Math.min(1, (-b.y - (1 - BOTTOM_ZONE)) / BOTTOM_ZONE));
    const topProx    = Math.max(0, Math.min(1, ( b.y - (1 - TOP_ZONE))    / TOP_ZONE));

    // Larger blobs have more thermal mass → change temperature slower.
    const thermalK = 1 / (0.30 + b.mass * 1.0);

    b.temp += (BULB_HEAT_RATE * bottomProx -
               TOP_COOL_RATE  * topProx) * dt * thermalK;
    // Gentle mid-section relaxation prevents a hot blob from carrying
    // its heat forever when it gets stuck mid-column.
    b.temp += (AMBIENT - b.temp) * AMBIENT_RELAX * dt;
    b.temp = Math.max(0, Math.min(1, b.temp));

    // --- Buoyancy vs gravity --------------------------------------
    // Hot blob → positive ay. Cold blob → negative ay.
    // Slight mass penalty: tiny blobs rise a little more eagerly.
    const ay = BUOY * (b.temp - AMBIENT) - GRAVITY * (0.5 + b.mass * 1.2);

    // Small lateral sway so blobs don't rise in perfectly straight lines.
    const sway = 0.10 * Math.sin(t * 0.33 + b.phase) +
                 0.06 * Math.sin(t * 0.81 + b.phase * 1.7) +
                 0.04 * Math.sin(t * 1.70 + b.phase * 2.3);

    b.vx += sway * dt;
    b.vy += ay * dt;

    // Viscous drag — critical for smooth motion. Integrated
    // analytically so the sim stays stable at variable dt.
    const damp = Math.exp(-DRAG * dt);
    b.vx *= damp;
    b.vy *= damp;
  }

  // --- Soft blob-blob interaction ------------------------------------
  // Not hard collision — blobs are supposed to merge visually. We just
  // apply a gentle pressure when two blobs overlap significantly, so
  // they don't all pile up at the exact same spot.
  for (let i = 0; i < blobs.length; i++) {
    for (let j = i + 1; j < blobs.length; j++) {
      const a = blobs[i], b = blobs[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) + 1e-5;
      const overlap = (a.r + b.r) * 0.85 - dist;
      if (overlap > 0) {
        const nx = dx / dist, ny = dy / dist;
        const push = overlap * 3.0;
        a.vx -= nx * push * dt / (a.mass + 0.001);
        a.vy -= ny * push * dt / (a.mass + 0.001);
        b.vx += nx * push * dt / (b.mass + 0.001);
        b.vy += ny * push * dt / (b.mass + 0.001);
        // Heat transfer on contact — slightly equalizes temperatures
        // creating nice mingling where blobs kiss and separate.
        const avg = (a.temp + b.temp) * 0.5;
        a.temp += (avg - a.temp) * 0.6 * dt;
        b.temp += (avg - b.temp) * 0.6 * dt;
      }
    }
  }

  // --- Integrate & clamp inside the bottle ---------------------------
  for (const b of blobs) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    // Vertical bounds
    if (b.y < -1 + b.r * 0.6) {
      b.y = -1 + b.r * 0.6;
      if (b.vy < 0) b.vy *= -0.2;
    }
    if (b.y > 1 - b.r * 0.7) {
      b.y = 1 - b.r * 0.7;
      if (b.vy > 0) b.vy *= -0.2;
    }

    // Horizontal bounds — use the bottle profile so blobs never push
    // into the narrower neck/foot regions.
    const half = bottleHalfWidth(b.y) - b.r * 0.6;
    if (b.x < -half) {
      b.x = -half;
      if (b.vx < 0) b.vx *= -0.3;
    }
    if (b.x > half) {
      b.x = half;
      if (b.vx > 0) b.vx *= -0.3;
    }
  }
}

/**
 * Half-width of the bottle interior at world y in [-1, 1], expressed in
 * world units. Mirrors the SVG clip-path so the physics never pushes a
 * blob into a region that gets clipped off visually.
 */
function bottleHalfWidth(y) {
  // Normalize so top = 0, bottom = 1 (matches SVG coordinate order).
  const u = 1 - (y + 1) * 0.5;
  // Piecewise linear approximation of the SVG silhouette half-width
  // (fraction of bottle width). Values picked to stay just inside the
  // painted silhouette for visual safety.
  // u=0  (top neck):   0.22
  // u=0.2:             0.34
  // u=0.5 (belly):     0.42
  // u=0.8:             0.42
  // u=1  (foot):       0.30
  let halfFrac;
  if (u < 0.2)      halfFrac = 0.22 + (0.34 - 0.22) * (u / 0.2);
  else if (u < 0.5) halfFrac = 0.34 + (0.42 - 0.34) * ((u - 0.2) / 0.3);
  else if (u < 0.8) halfFrac = 0.42;
  else              halfFrac = 0.42 - (0.42 - 0.30) * ((u - 0.8) / 0.2);
  // Convert from “fraction of bottle width” to world units: the bottle
  // spans +-WORLD_ASPECT in x, so full width = 2 * WORLD_ASPECT.
  return halfFrac * 2 * WORLD_ASPECT;
}

// ---------- Renderer wiring ---------------------------------------------

function initLavaLamp() {
  const canvas = document.getElementById('lava');
  if (!canvas) {
    console.error('Canvas #lava not found');
    return;
  }

  // Prefer WebGL 1 for broadest compatibility (no WebGL2 features needed).
  const gl =
    canvas.getContext('webgl', { antialias: true, premultipliedAlpha: false }) ||
    canvas.getContext('experimental-webgl');
  if (!gl) {
    console.error('WebGL not supported');
    canvas.replaceWith(buildCssFallback());
    return;
  }

  const program = linkProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
  gl.useProgram(program);

  // Fullscreen triangle strip.
  const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const uRes      = gl.getUniformLocation(program, 'uRes');
  const uTime     = gl.getUniformLocation(program, 'uTime');
  const uAspect   = gl.getUniformLocation(program, 'uAspect');
  const uBulb     = gl.getUniformLocation(program, 'uBulb');
  const uNumBlobs = gl.getUniformLocation(program, 'uNumBlobs');
  const uBlobs    = gl.getUniformLocation(program, 'uBlobs');
  const uTemps    = gl.getUniformLocation(program, 'uTemps');

  // --- Sizing -------------------------------------------------------
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width  * dpr));
    const h = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width  = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    WORLD_ASPECT = rect.width / rect.height;
  }
  resize();
  window.addEventListener('resize', resize);

  // --- Physics ------------------------------------------------------
  const blobs = createBlobs(NUM_BLOBS);

  // Flat float arrays reused each frame.
  const blobArr = new Float32Array(MAX_BLOBS * 3);
  const tempArr = new Float32Array(MAX_BLOBS);

  // --- Render loop --------------------------------------------------
  let last = performance.now();
  let startTime = last;

  function frame(now) {
    // Cap dt so tab-switches don't explode the sim.
    let dt = (now - last) / 1000;
    if (dt > 1 / 20) dt = 1 / 20;
    last = now;
    const t = (now - startTime) / 1000;

    stepBlobs(blobs, dt, t);

    // Pack blobs + temps
    for (let i = 0; i < MAX_BLOBS; i++) {
      if (i < blobs.length) {
        const b = blobs[i];
        blobArr[i * 3 + 0] = b.x;
        blobArr[i * 3 + 1] = b.y;
        blobArr[i * 3 + 2] = b.r;
        tempArr[i] = b.temp;
      } else {
        blobArr[i * 3 + 0] = 0;
        blobArr[i * 3 + 1] = 2;      // push far off-screen
        blobArr[i * 3 + 2] = 0.0001;
        tempArr[i] = 0;
      }
    }

    // Bulb intensity: slow breathing pulse, plus flicker.
    const pulse = 0.88 + 0.12 * Math.sin(t * 0.6) + 0.03 * Math.sin(t * 7.3);

    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uTime, t);
    gl.uniform1f(uAspect, WORLD_ASPECT);
    gl.uniform1f(uBulb, pulse);
    gl.uniform1i(uNumBlobs, blobs.length);
    gl.uniform3fv(uBlobs, blobArr);
    gl.uniform1fv(uTemps, tempArr);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

/** Minimal CSS-only fallback used when WebGL is unavailable. */
function buildCssFallback() {
  const el = document.createElement('div');
  el.className = 'lava-fallback';
  el.style.cssText = `
    position: absolute; inset: 0;
    background:
      radial-gradient(40% 20% at 50% 90%, #ff7a20 0%, #b4341a 60%, #330707 100%),
      radial-gradient(22% 14% at 35% 60%, #ffa060 0%, #b4341a 55%, transparent 80%),
      radial-gradient(18% 10% at 65% 35%, #ffc080 0%, #b4341a 55%, transparent 80%),
      #1a0608;
    clip-path: url(#bottle-interior);
    -webkit-clip-path: url(#bottle-interior);
  `;
  return el;
}

// Kick off once the DOM is parsed (the script is a module so this is fine).
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initLavaLamp, { once: true });
} else {
  initLavaLamp();
}
