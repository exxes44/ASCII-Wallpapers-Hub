/* ASCII Wallpaper Hub — Multi-Scene 60-180 FPS Strictly-ASCII WebGL2 Engine
 * Supports 7 bespoke dark atmospheric illustrations (knight, lighthouse, samurai, astronaut, wolf, street, campfire),
 * each with tailored GPU animations, universal hue-preserving color grading, and 100% strict monospace ASCII output.
 * Ultra-fast 4-pass GPU architecture:
 *   Pass 1 (cols x rows Cell FBO, ~34k px): Parallax, scene-specific FX, Sobel edges, clouds/mist, particles & color grading
 *   Pass 2 (Full-res ASCII FBO): 2-tap monospace glyph atlas rasterization (strictly ASCII!)
 *   Pass 3 (Half-res Bloom FBO): Fast 9-tap phosphor blur
 *   Pass 4 (Full-res Composite): Hue-preserving phosphor bloom + custom bgColor + optional CRT scanlines
 */
(function () {
  "use strict";

  // 24-level monotonic optical-density ASCII ramp (0..23) + 8 glitch scramble glyphs (24..31)
  const ASCII_RAMP = " .'`^,:;-~=+*xvcok#%&8W@";
  const GLITCH_GLYPHS = "/\\|!X01?";
  const ATLAS_CHARS = ASCII_RAMP + GLITCH_GLYPHS;
  const RAMP_COUNT = ASCII_RAMP.length;
  const ATLAS_COUNT = ATLAS_CHARS.length;

  const SCENES = {
    knight: {
      id: "knight",
      name: "Рыцарь и Замок",
      src: "assets/dark-knight.jpg",
      defaultTheme: "crimson",
      mode: 0,
      focus: [0.597, 0.242]
    },
    lighthouse: {
      id: "lighthouse",
      name: "Штормовой Маяк",
      src: "assets/scene-lighthouse.jpg",
      defaultTheme: "frost",
      mode: 1,
      focus: [0.646, 0.145]
    },
    samurai: {
      id: "samurai",
      name: "Неоновый Ронин",
      src: "assets/scene-samurai.jpg",
      defaultTheme: "frost",
      mode: 2,
      focus: [0.41, 0.64]
    },
    astronaut: {
      id: "astronaut",
      name: "Горизонт Событий",
      src: "assets/scene-astronaut.jpg",
      defaultTheme: "violet",
      mode: 3,
      focus: [0.65, 0.44]
    },
    wolf: {
      id: "wolf",
      name: "Северный Волк",
      src: "assets/scene-wolf.jpg",
      defaultTheme: "toxic",
      mode: 4,
      focus: [0.672, 0.212]
    },
    street: {
      id: "street",
      name: "Ночной Токио",
      src: "assets/scene-street.jpg",
      defaultTheme: "crimson",
      mode: 5,
      focus: [0.35, 0.65]
    },
    campfire: {
      id: "campfire",
      name: "Ночной Костёр",
      src: "assets/scene-campfire.jpg",
      defaultTheme: "amber",
      mode: 6,
      focus: [0.585, 0.67]
    }
  };

  const THEMES = {
    crimson: { name: "Багровый",     accent: "#e6192e", bg: "#060306" },
    violet:  { name: "Затмение",     accent: "#a855f7", bg: "#06030c" },
    frost:   { name: "Ледяной циан", accent: "#38bdf8", bg: "#03080f" },
    toxic:   { name: "Изумруд",      accent: "#22c55e", bg: "#030906" },
    amber:   { name: "Янтарный жар", accent: "#f59e0b", bg: "#090603" }
  };

  const THEME_ORDER = ["crimson", "violet", "frost", "toxic", "amber"];

  const state = {
    scene: "knight",
    theme: "crimson",
    accentColor: "",
    bgColor: "",
    scale: 1.0,
    retro: false,
    intensity: 1.0,
    paused: false,
    targetFps: 0,
    renderer: "webgl2-ascii",
    imageLoaded: false,
    fps: 60
  };

  let rafId = 0;
  let fpsTimerId = 0;
  let lastDrawTs = 0;

  const cursor = { targetX: 0, targetY: 0, x: 0, y: 0, vx: 0, vy: 0 };
  const fx = { lightning: 0.0, emberSurge: 0.0, shimmer: 0.0, eclipse: 0.0, nextAutoLightning: 15 + Math.random() * 18 };

  let canvas = document.getElementById("knight-canvas");
  let width = window.innerWidth || 1920;
  let height = window.innerHeight || 1080;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  let gl = null;
  let ctx2d = null;
  let cellProg = null, rasterProg = null, blurProg = null, compProg = null;
  let uCell = null, uRaster = null, uBlur = null, uComp = null;
  let vao = null;
  let texImage = null, texAtlas = null;
  let cellFbo = null, cellTex = null, cellW = 0, cellH = 0;
  let sceneFbo = null, sceneTex = null, fboW = 0, fboH = 0;
  let bloomFbo = null, bloomTex = null, bloomW = 0, bloomH = 0;

  let artworkImg = null;
  let artworkAspect = 16 / 9;
  const imageCache = {};
  let loadGeneration = 0;

  let sampleCanvas2d = null;
  let sampleCtx2d = null;

  let firstFrameSent = false;
  let animTime = 0;
  let lastNow = performance.now();
  let fpsFrames = 0;
  let fpsAccum = 0;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function normalizeHex(hex) {
    if (typeof hex !== "string") return "";
    let s = hex.trim();
    if (!s) return "";
    if (s[0] !== "#") s = "#" + s;
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
    return "";
  }

  function hexToRgb01(hex, fallback) {
    const clean = normalizeHex(hex) || fallback;
    const n = parseInt(clean.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function getActiveSceneObj() { return SCENES[state.scene] || SCENES.knight; }
  function getActiveThemeObj() { return THEMES[state.theme] || THEMES.crimson; }
  function getEffectiveAccentHex() { return state.accentColor || getActiveThemeObj().accent; }
  function getEffectiveBgHex() { return state.bgColor || getActiveThemeObj().bg; }
  function syncBodyBg() { document.body.style.backgroundColor = getEffectiveBgHex(); }

  function notifyFirstFrame() {
    if (firstFrameSent) return;
    firstFrameSent = true;
    try {
      if (window.chrome && window.chrome.webview && typeof window.chrome.webview.postMessage === "function") {
        window.chrome.webview.postMessage("first-frame");
      }
    } catch (_) {}
  }

  function createGlyphAtlasCanvas() {
    const gw = 32, gh = 44;
    const atlas = document.createElement("canvas");
    atlas.width = gw * ATLAS_COUNT;
    atlas.height = gh;
    const ctx = atlas.getContext("2d");
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, atlas.width, atlas.height);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#ffffff";
    ctx.lineJoin = "round";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = '800 34px "Cascadia Mono", "Consolas", "Lucida Console", "Courier New", monospace';
    for (let i = 0; i < ATLAS_COUNT; i++) {
      const ch = ATLAS_CHARS.charAt(i);
      if (ch !== " ") {
        const cx = i * gw + gw * 0.5;
        const cy = gh * 0.52;
        ctx.lineWidth = i >= 16 ? 0.55 : 0.35;
        ctx.strokeText(ch, cx, cy);
        ctx.fillText(ch, cx, cy);
      }
    }
    return atlas;
  }

  const VERT_SRC = `#version 300 es
  precision highp float;
  const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  out vec2 v_uv;
  out vec2 v_fboUV;
  void main() {
    vec2 p = POS[gl_VertexID];
    v_uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
    v_fboUV = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
  }`;

  // Pass 1: Scene-aware animation + universal hue-preserving color grading + ASCII glyph selection
  const CELL_FRAG_SRC = `#version 300 es
  precision highp float;

  in vec2 v_uv;
  out vec4 fragColor;

  uniform sampler2D u_tex;
  uniform vec2 u_res;
  uniform vec2 u_grid;
  uniform float u_imgAspect;
  uniform float u_time;
  uniform vec2 u_cursor;
  uniform float u_scale;
  uniform float u_intensity;
  uniform vec3 u_accent;
  uniform float u_nativePlate;
  uniform float u_sceneMode;
  uniform vec2 u_focus;
  uniform float u_lightning;
  uniform float u_emberSurge;
  uniform float u_shimmer;
  uniform float u_eclipse;
  uniform float u_texReady;
  uniform float u_rampCount;
  uniform float u_atlasCount;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash12(i + vec2(0.0, 0.0)), hash12(i + vec2(1.0, 0.0)), u.x),
      mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm3(vec2 p) {
    float v = 0.0;
    float a = 0.54;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = rot * p * 2.04 + vec2(13.7, 7.1);
      a *= 0.5;
    }
    return v;
  }

  vec2 fitCoverUV(vec2 uv, float screenAspect, float imgAspect, float zoom) {
    vec2 p = uv - 0.5;
    if (screenAspect > imgAspect) p.y *= imgAspect / screenAspect;
    else p.x *= screenAspect / imgAspect;
    p /= zoom;
    return p + 0.5;
  }

  vec3 boostAccent(vec3 c) {
    float mx = max(c.r, max(c.g, c.b));
    float mn = min(c.r, min(c.g, c.b));
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec3 res = c;
    if (mx < 0.66 && mx > 0.001) res *= (0.66 / mx);
    float sat = (mx - mn) / max(mx, 0.001);
    if (sat < 0.35 && mx > 0.05) res = mix(vec3(lum), res, 1.18);
    return clamp(res, 0.0, 1.0);
  }

  // Rising embers (knight, campfire)
  vec2 sampleRisingEmber(vec2 cellIdx, vec2 grid, float t, float speed, float densityBoost, vec2 parallaxShift, float swayAmt) {
    vec2 p = cellIdx + parallaxShift * grid;
    float driftX = t * speed * 9.5;
    float driftY = t * speed * 17.5;
    vec2 c1 = floor(vec2(p.x + driftX + sin(p.y * 0.09 + t * 1.1) * swayAmt, p.y + driftY));
    float h1 = hash12(c1 + vec2(11.3, 37.9));
    float thresh1 = clamp(0.9924 - 0.0052 * densityBoost, 0.976, 0.997);
    vec2 c2 = floor(vec2(p.x * 1.15 + driftX * 0.58 + cos(p.y * 0.07 - t * 0.8) * (swayAmt * 0.75), p.y * 1.15 + driftY * 0.62));
    float h2 = hash12(c2 + vec2(73.1, 19.4));
    float thresh2 = clamp(0.9934 - 0.0042 * densityBoost, 0.980, 0.997);
    float hit = 0.0, seed = 0.0;
    if (h1 > thresh1) { hit = (h1 - thresh1) / max(0.0001, 1.0 - thresh1); seed = hash12(c1 + vec2(5.1, 9.7)); }
    else if (h2 > thresh2) { hit = ((h2 - thresh2) / max(0.0001, 1.0 - thresh2)) * 0.85; seed = hash12(c2 + vec2(29.7, 4.3)); }
    if (hit > 0.01) {
      float flick = 0.52 + 0.48 * sin(t * (5.2 + 7.5 * seed) + seed * 38.0);
      return vec2(clamp(hit * flick * 1.35, 0.0, 1.0), seed);
    }
    return vec2(0.0);
  }

  // Falling diagonal ASCII rain (lighthouse, samurai, street)
  vec2 sampleFallingRain(vec2 cellIdx, float t, float speed, float densityBoost) {
    float slant = cellIdx.x + cellIdx.y * 0.24;
    float colId = floor(slant);
    float colRng = hash12(vec2(colId, 41.7));
    float dropSpeed = speed * (26.0 + 18.0 * colRng);
    float yPos = cellIdx.y - t * dropSpeed + colRng * 120.0;
    float streakId = floor(yPos * 0.14);
    float h = hash12(vec2(colId, streakId + 17.3));
    float thresh = clamp(0.976 - 0.016 * densityBoost, 0.93, 0.99);
    if (h > thresh) {
      float seg = fract(yPos * 0.14);
      if (seg < 0.42) {
        float fade = smoothstep(0.0, 0.35, seg) * smoothstep(0.42, 0.28, seg);
        return vec2(clamp(fade * 1.4, 0.0, 1.0), colRng);
      }
    }
    return vec2(0.0);
  }

  // Gentle falling snow / frost (wolf)
  vec2 sampleSnow(vec2 cellIdx, float t, float speed, float densityBoost) {
    vec2 p = vec2(cellIdx.x - t * speed * 4.5 + sin(cellIdx.y * 0.12 + t * 1.4) * 2.4, cellIdx.y - t * speed * 7.5);
    vec2 c = floor(p);
    float h = hash12(c + vec2(53.2, 17.9));
    float thresh = clamp(0.9915 - 0.005 * densityBoost, 0.975, 0.996);
    if (h > thresh) {
      float b = (h - thresh) / max(0.0001, 1.0 - thresh);
      return vec2(clamp(0.45 + 0.55 * b, 0.0, 1.0), hash12(c + vec2(3.1, 7.7)));
    }
    return vec2(0.0);
  }

  void main() {
    if (u_texReady < 0.5) {
      fragColor = vec4(0.0);
      return;
    }

    int mode = int(floor(u_sceneMode + 0.5));
    vec2 grid = u_grid;
    vec2 cellIdx = floor(v_uv * grid);
    vec2 cellScreenUV = (cellIdx + 0.5) / grid;
    float cellHash = hash12(cellIdx);

    // Glitch slice shift
    float gTick = floor(u_time * 22.0);
    float sliceRow = floor(cellIdx.y * 0.25);
    float sliceRng = hash12(vec2(sliceRow, gTick));
    float glitchSlice = step(1.0 - 0.30 * u_shimmer, sliceRng) * step(0.02, u_shimmer);
    if (glitchSlice > 0.5) {
      float shiftCols = floor((hash12(vec2(sliceRow + 17.0, gTick)) - 0.5) * 14.0 * u_shimmer);
      cellScreenUV.x = clamp(cellScreenUV.x + shiftCols / grid.x, 0.001, 0.999);
    }

    float screenAspect = u_res.x / max(u_res.y, 1.0);
    float zoom = clamp(u_scale, 0.8, 1.3) * 1.055;
    vec2 baseUV = fitCoverUV(cellScreenUV, screenAspect, u_imgAspect, zoom);

    // Multi-plane foreground depth estimate for 3D mouse parallax
    float fgBottom = smoothstep(0.28, 0.85, baseUV.y);
    float fgSide = (mode == 1)
      ? smoothstep(0.35, 0.72, baseUV.x) * smoothstep(0.15, 0.55, baseUV.y)
      : smoothstep(0.56, 0.22, baseUV.x) * smoothstep(0.15, 0.55, baseUV.y);
    float depth = clamp(max(fgBottom * 0.75, fgSide), 0.10, 1.0);
    vec2 parallax = -u_cursor * mix(0.003, 0.020, depth);
    vec2 uv = baseUV + parallax;

    // Scene-localized UV animation (cape wind, coat wind, heat shimmer, wave motion)
    vec2 animShift = vec2(0.0);
    float tFlow = u_time * (0.70 + 0.45 * u_intensity);
    if (mode == 0) {
      // Knight's tattered cape wind wave
      float mask = smoothstep(0.075, 0.135, uv.x) * smoothstep(0.285, 0.185, uv.x)
                 * smoothstep(0.33, 0.46, uv.y) * smoothstep(0.755, 0.64, uv.y);
      float wSpeed = 0.85 + 0.55 * u_intensity + 0.65 * u_emberSurge;
      float ph = uv.x * 32.0 + uv.y * 14.0 + u_time * wSpeed * 3.3;
      animShift = vec2(sin(ph) * 0.0042, cos(ph * 0.92) * 0.0056) * mask * (0.85 + 0.5 * u_intensity);
    } else if (mode == 2) {
      // Cyberpunk ronin coat hem wind flutter
      float mask = smoothstep(0.16, 0.23, uv.x) * smoothstep(0.34, 0.27, uv.x)
                 * smoothstep(0.50, 0.60, uv.y) * smoothstep(0.76, 0.68, uv.y);
      float ph = uv.x * 36.0 + uv.y * 16.0 + u_time * 3.8;
      animShift = vec2(sin(ph) * 0.0038, cos(ph) * 0.0032) * mask * (0.8 + 0.5 * u_intensity);
    } else if (mode == 1) {
      // Subtle ocean wave heave on bottom water
      float waterMask = smoothstep(0.68, 0.84, uv.y) * smoothstep(0.75, 0.48, uv.x);
      animShift = vec2(sin(uv.y * 28.0 + tFlow * 2.6) * 0.0035, cos(uv.x * 22.0 + tFlow * 2.2) * 0.0025) * waterMask * u_intensity;
    } else if (mode == 6) {
      // Campfire heat shimmer rising above flame
      vec2 fd = (uv - u_focus) * vec2(u_imgAspect, 1.0);
      float heatZone = smoothstep(0.32, 0.02, abs(fd.x)) * smoothstep(0.12, -0.04, fd.y) * smoothstep(-0.42, -0.10, fd.y);
      animShift = vec2(sin(uv.y * 44.0 - u_time * 8.5) * 0.0032, 0.0) * heatZone * u_intensity;
    }

    vec2 sampleUV = clamp(uv + animShift, 0.002, 0.998);

    // 5-tap local unsharp + Sobel silhouette edge boost
    vec2 stepUV = vec2(1.0 / (grid.x * 0.92), 1.0 / (grid.y * 0.92));
    vec3 src  = texture(u_tex, sampleUV).rgb;
    vec3 srcL = texture(u_tex, clamp(sampleUV - vec2(stepUV.x, 0.0), 0.001, 0.999)).rgb;
    vec3 srcR = texture(u_tex, clamp(sampleUV + vec2(stepUV.x, 0.0), 0.001, 0.999)).rgb;
    vec3 srcU = texture(u_tex, clamp(sampleUV - vec2(0.0, stepUV.y), 0.001, 0.999)).rgb;
    vec3 srcD = texture(u_tex, clamp(sampleUV + vec2(0.0, stepUV.y), 0.001, 0.999)).rgb;

    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
    float lum  = dot(src, LUMA);
    float lumL = dot(srcL, LUMA);
    float lumR = dot(srcR, LUMA);
    float lumU = dot(srcU, LUMA);
    float lumD = dot(srcD, LUMA);
    float lumAvg = 0.25 * (lumL + lumR + lumU + lumD);
    float localDetail = lum - lumAvg;
    float edgeMag = length(vec2(lumR - lumL, lumD - lumU));

    // Universal chroma detection so ANY scene recolors cleanly to ANY preset or custom hex
    float maxCh = max(src.r, max(src.g, src.b));
    float minCh = min(src.r, min(src.g, src.b));
    float chroma = maxCh - minCh;
    float chromaMask = smoothstep(0.028, 0.24, chroma);
    float brightGlowMask = smoothstep(0.42, 0.88, lum);

    vec3 accent = boostAccent(u_accent);
    vec3 accentDeep = accent * 0.40;
    vec3 accentMid = accent * 1.15;
    vec3 accentBright = mix(accent, vec3(1.0, 0.96, 0.95), 0.74);

    vec3 col;
    if (u_nativePlate < 0.5) {
      float tone = pow(max(lum, 0.0001), 0.90);
      vec3 mappedAccent = tone < 0.54
        ? mix(accentDeep, accentMid, smoothstep(0.03, 0.54, tone))
        : mix(accentMid, accentBright, smoothstep(0.54, 0.94, tone));

      vec3 steel = vec3(lum * 0.94, lum * 0.98, lum * 1.06);
      vec3 tintedSteel = mix(steel, steel * (0.66 + 0.64 * accent), 0.36);

      float gradeMix = clamp(chromaMask * 1.08 + brightGlowMask * 0.72, 0.0, 1.0);
      col = mix(tintedSteel, mappedAccent, gradeMix);
    } else {
      // Preserve authentic master plate colors with slight saturation punch
      col = mix(vec3(lum), src, 1.14);
      col = clamp(col * 1.06, 0.0, 1.0);
    }

    // Scene-specific living atmospheric FX
    float breathe = 0.5 + 0.5 * sin(u_time * 1.05);
    vec2 focusDelta = (sampleUV - u_focus) * vec2(u_imgAspect, 1.0);
    float focusDist = length(focusDelta);
    float focusMask = smoothstep(0.22, 0.02, focusDist);

    if (mode == 0) {
      // KNIGHT: lunar corona, clouds, valley mist
      float corona = exp(-focusDist * 4.5) * (0.14 + 0.10 * breathe + 0.24 * u_lightning) * (1.0 - u_eclipse * 0.5);
      col += accent * corona * (0.65 + 0.45 * u_intensity);
      float c1 = fbm3((baseUV - u_cursor * 0.004) * vec2(2.4, 2.2) + vec2(tFlow * 0.06, -tFlow * 0.01));
      float mistBand = smoothstep(0.52, 0.80, baseUV.y) * smoothstep(1.04, 0.82, baseUV.y);
      float mist = smoothstep(0.42, 0.86, fbm3(vec2(baseUV.x * 3.4 + tFlow * 0.08, baseUV.y * 5.0))) * mistBand;
      col += accent * (c1 * smoothstep(0.55, 0.10, baseUV.y) * 0.12 + mist * 0.22) * u_intensity;
    } else if (mode == 1) {
      // LIGHTHOUSE: sweeping pulsing beacon beam + crashing spray mist + storm clouds
      float beamAngle = atan(focusDelta.y, -focusDelta.x); // pointing left
      float targetAngle = 0.26 + sin(u_time * 0.65) * 0.14;
      float inBeam = exp(-pow((beamAngle - targetAngle) / 0.24, 2.0)) * step(0.0, -focusDelta.x) * exp(-focusDist * 1.25);
      float beamPulse = 0.72 + 0.28 * sin(u_time * 1.8) + 0.45 * u_lightning;
      col += mix(accent, accentBright, 0.55) * inBeam * beamPulse * (0.34 + 0.22 * u_intensity);
      col += accentBright * exp(-focusDist * 9.0) * (0.28 + 0.18 * breathe) * u_intensity;
      float spray = smoothstep(0.60, 0.90, baseUV.y) * smoothstep(0.46, 0.88, fbm3(vec2(baseUV.x * 4.0 + tFlow * 0.16, baseUV.y * 5.0)));
      col += mix(vec3(0.7, 0.8, 0.9), accentBright, 0.45) * spray * 0.22 * u_intensity;
    } else if (mode == 2) {
      // SAMURAI: pulsing katana & skyline neon flicker + misty city glow
      float katanaZone = smoothstep(0.30, 0.42, sampleUV.x) * smoothstep(0.56, 0.44, sampleUV.x) * smoothstep(0.50, 0.76, sampleUV.y);
      float pulse = 0.5 + 0.5 * sin(u_time * 3.4 + sampleUV.x * 18.0);
      col += accentBright * katanaZone * brightGlowMask * pulse * 0.30 * u_intensity;
      float cityMist = smoothstep(0.45, 0.88, baseUV.y) * smoothstep(0.48, 0.86, fbm3(vec2(baseUV.x * 3.2 - tFlow * 0.06, baseUV.y * 4.2)));
      col += accent * cityMist * 0.18 * u_intensity;
    } else if (mode == 3) {
      // ASTRONAUT BLACK HOLE: rotating luminous accretion disk swirl + photon ring pulse
      float ang = atan(focusDelta.y, focusDelta.x);
      float swirl = 0.5 + 0.5 * sin(ang * 5.0 - u_time * (1.8 + 0.8 * u_intensity) + focusDist * 14.0);
      float ringBand = smoothstep(0.46, 0.20, focusDist) * smoothstep(0.08, 0.16, focusDist);
      col += mix(accent, accentBright, 0.45) * ringBand * brightGlowMask * swirl * 0.36 * u_intensity;
      col += accent * exp(-abs(focusDist - 0.19) * 14.0) * (0.16 + 0.14 * breathe) * u_intensity;
    } else if (mode == 4) {
      // NORDIC WOLF: flowing aurora borealis wave across upper sky + moon glow + valley mist
      float skyZone = smoothstep(0.52, 0.08, baseUV.y);
      float auroraWave = sin(baseUV.x * 7.5 + u_time * 0.75 + fbm3(baseUV * 3.2 + vec2(tFlow * 0.08, 0.0)) * 3.6);
      float aurora = smoothstep(0.15, 0.92, 0.5 + 0.5 * auroraWave) * skyZone * smoothstep(0.10, 0.55, lum + chroma);
      col += mix(accent, accentBright, 0.38) * aurora * (0.28 + 0.18 * breathe) * u_intensity;
      col += accentBright * exp(-focusDist * 8.0) * (0.16 + 0.10 * breathe);
      float valleyFog = smoothstep(0.56, 0.88, baseUV.y) * smoothstep(0.46, 0.86, fbm3(vec2(baseUV.x * 3.2 + tFlow * 0.07, baseUV.y * 5.0)));
      col += mix(vec3(0.5, 0.6, 0.7), accent, 0.45) * valleyFog * 0.18 * u_intensity;
    } else if (mode == 5) {
      // NOIR TOKYO STREET: flickering taillights/reflections + rising grate steam
      float puddleZone = smoothstep(0.68, 0.98, sampleUV.y);
      float refRipple = 0.5 + 0.5 * sin(sampleUV.y * 55.0 - u_time * 4.2 + sampleUV.x * 16.0);
      col += accent * puddleZone * chromaMask * refRipple * 0.28 * u_intensity;
      vec2 steamDelta = (sampleUV - vec2(0.64, 0.66)) * vec2(u_imgAspect, 1.0);
      float steamZone = exp(-dot(steamDelta * vec2(3.0, 2.2), steamDelta * vec2(3.0, 2.2)));
      float steam = smoothstep(0.42, 0.85, fbm3(vec2(sampleUV.x * 6.0, sampleUV.y * 5.0 + tFlow * 0.35))) * steamZone;
      col += mix(vec3(0.65, 0.70, 0.78), accentBright, 0.32) * steam * 0.32 * u_intensity;
    } else if (mode == 6) {
      // CAMPFIRE SANCTUARY: lively firelight flicker + warm radial rim pulse
      float fireFlick = 0.65 + 0.35 * sin(u_time * 7.8) * cos(u_time * 4.3 + 1.1);
      float fireGlow = exp(-focusDist * 3.4) * fireFlick * (0.22 + 0.18 * u_intensity);
      col += mix(accent, accentBright, 0.42) * fireGlow * (0.35 + 0.65 * smoothstep(0.06, 0.45, lum));
    }

    // Universal dramatic flash / storm surge
    if (u_lightning > 0.005) {
      float flashArea = smoothstep(0.76, 0.0, sampleUV.y) * 0.75 + 0.25;
      vec3 flashCol = mix(accentBright, vec3(0.95, 0.97, 1.0), 0.45);
      col += flashCol * u_lightning * flashArea * (0.30 + 0.55 * smoothstep(0.08, 0.55, lum));
    }

    // Optical density energy with edge & silhouette enhancement
    float colLum = dot(col, LUMA);
    float colPeak = max(col.r, max(col.g, col.b));
    float baseEnergy = mix(colLum, colPeak, 0.46);
    float subjectMask = smoothstep(0.036, 0.13, baseEnergy);
    float midShadowLift = pow(clamp(baseEnergy, 0.0, 1.0), 0.80) * 0.96;
    float sharpBoost = max(localDetail, 0.0) * 1.48 + edgeMag * 0.95 * subjectMask;
    float energy = clamp((mix(baseEnergy, midShadowLift, 0.66) + sharpBoost) * 1.04, 0.0, 0.985);

    col += mix(vec3(0.88, 0.92, 1.0), accentBright, 0.52) * edgeMag * subjectMask * 0.34;

    // Scene-specific ASCII particles (stars, embers, rain, snow)
    float specialChar = -1.0;
    float isSpark = 0.0;

    // Twinkling ASCII stars in upper dark sky (knight, astronaut, wolf, campfire)
    if (mode == 0 || mode == 3 || mode == 4 || mode == 6) {
      float starSky = (mode == 3)
        ? smoothstep(0.14, 0.02, baseEnergy) * smoothstep(0.24, 0.42, focusDist)
        : smoothstep(0.46, 0.04, sampleUV.y) * smoothstep(0.13, 0.03, baseEnergy);
      if (starSky > 0.05) {
        vec2 starCell = floor(cellIdx + u_cursor * 1.2);
        float sh = hash12(starCell + vec2(91.7, 13.3));
        float stThresh = (mode == 3 || mode == 6) ? 0.987 : 0.992;
        if (sh > stThresh) {
          float tw = 0.42 + 0.58 * sin(u_time * (1.8 + sh * 4.2) + sh * 60.0);
          if (tw > 0.22) {
            vec3 starCol = mix(vec3(0.92, 0.95, 1.0), accentBright, 0.38);
            col = max(col, starCol * tw * starSky * (0.85 + 0.30 * u_intensity));
            energy = max(energy, 0.48 * tw);
            specialChar = (sh > 0.997) ? 12.0 : ((sh > 0.9935) ? 11.0 : 1.0);
            isSpark = 1.0;
          }
        }
      }
    }

    float pBoost = (0.55 + 0.65 * u_intensity) * (1.0 + 1.35 * u_emberSurge);
    float pSpeed = 0.70 + 0.45 * u_intensity + 0.55 * u_emberSurge;

    if (mode == 0 || mode == 6 || mode == 3) {
      // Rising embers / campfire sparks / cosmic dust
      float sway = (mode == 6) ? 3.4 : 2.1;
      float boostMul = (mode == 6) ? 1.45 : ((mode == 3) ? 0.85 : 1.0);
      vec2 em = sampleRisingEmber(cellIdx, grid, u_time, pSpeed * (mode == 3 ? 0.45 : 1.0), pBoost * boostMul, -u_cursor * 0.024, sway);
      float zone = (mode == 6) ? smoothstep(0.45, 0.05, abs(cellScreenUV.x - 0.57)) * 0.75 + 0.25 : 1.0;
      if (em.x * zone > 0.14) {
        float eInt = clamp(em.x * zone * (0.88 + 0.35 * u_intensity), 0.0, 1.0);
        vec3 sparkCol = mix(accentMid, mix(accentBright, vec3(1.0, 0.95, 0.82), 0.52), smoothstep(0.32, 0.92, eInt));
        col = max(col, sparkCol * (0.95 + 0.45 * eInt));
        energy = max(energy, clamp(0.44 + 0.52 * eInt, 0.0, 0.98));
        specialChar = (em.y < 0.32) ? 1.0 : ((em.y < 0.62) ? 6.0 : ((em.y < 0.84) ? 11.0 : 12.0));
        isSpark = 1.0;
      }
    } else if (mode == 1 || mode == 2 || mode == 5) {
      // Diagonal falling ASCII rain
      vec2 rn = sampleFallingRain(cellIdx, u_time, pSpeed, pBoost);
      if (rn.x > 0.12) {
        vec3 rainCol = mix(vec3(0.68, 0.80, 0.92), accentBright, 0.58);
        col = max(col, rainCol * rn.x * (0.72 + 0.32 * u_intensity));
        energy = max(energy, clamp(0.36 + 0.42 * rn.x, 0.0, 0.90));
        specialChar = (rn.y > 0.5) ? 24.0 : 26.0; // '/' or '|' from atlas
        isSpark = 1.0;
      }
    } else if (mode == 4) {
      // Gentle falling Nordic snow / frost
      vec2 sn = sampleSnow(cellIdx, u_time, pSpeed, pBoost);
      if (sn.x > 0.14) {
        vec3 snowCol = mix(vec3(0.88, 0.95, 1.0), accentBright, 0.35);
        col = max(col, snowCol * sn.x * (0.78 + 0.25 * u_intensity));
        energy = max(energy, clamp(0.38 + 0.46 * sn.x, 0.0, 0.92));
        specialChar = (sn.y > 0.65) ? 12.0 : ((sn.y > 0.3) ? 11.0 : 1.0);
        isSpark = 1.0;
      }
    }

    if (energy < 0.064 && specialChar < 0.0) {
      fragColor = vec4(0.0);
      return;
    }

    float shaped = pow(clamp((energy - 0.048) / 0.938, 0.0, 1.0), 0.90);
    float dither = (cellHash - 0.5) * 1.15 * smoothstep(0.10, 0.92, shaped);
    float glyphIdx = floor(clamp(shaped * (u_rampCount - 0.35) + dither, 1.0, u_rampCount - 0.001));
    if (specialChar >= 0.0) {
      glyphIdx = clamp(specialChar, 1.0, u_atlasCount - 1.0);
    }

    if (u_shimmer > 0.02 && isSpark < 0.5) {
      float scrambleRng = hash12(vec2(cellIdx.x * 1.13 + cellIdx.y * 7.31, gTick));
      float scrambleProb = (glitchSlice > 0.5) ? (0.52 * u_shimmer) : (0.14 * u_shimmer * smoothstep(0.16, 0.62, energy));
      if (scrambleRng < scrambleProb) {
        glyphIdx = u_rampCount + floor(hash12(vec2(cellIdx.x + 19.0, gTick + cellIdx.y)) * (u_atlasCount - u_rampCount));
      }
    }
    glyphIdx = clamp(glyphIdx, 1.0, u_atlasCount - 1.0);

    float cMax = max(col.r, max(col.g, col.b));
    vec3 vividCol = cMax > 0.001 ? col * (min(1.0, cMax * 1.24) / cMax) : col;
    fragColor = vec4(clamp(vividCol, 0.0, 1.0), glyphIdx / 255.0);
  }`;

  const RASTER_FRAG_SRC = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  in vec2 v_fboUV;
  out vec4 fragColor;
  uniform sampler2D u_cellTex;
  uniform sampler2D u_atlas;
  uniform vec2 u_grid;
  uniform float u_atlasCount;
  void main() {
    vec4 cell = texture(u_cellTex, v_fboUV);
    float glyphIdx = floor(cell.a * 255.0 + 0.5);
    if (glyphIdx < 0.5) { fragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
    vec2 localUV = fract(v_uv * u_grid);
    vec2 atlasUV = vec2((glyphIdx + localUV.x) / u_atlasCount, localUV.y);
    float glyphAlpha = texture(u_atlas, atlasUV).r;
    float rowGap = smoothstep(0.0, 0.12, localUV.y) * smoothstep(1.0, 0.88, localUV.y);
    float sig = clamp(glyphAlpha * 1.66 * (0.86 + 0.14 * rowGap), 0.0, 1.0);
    fragColor = vec4(cell.rgb * sig, 1.0);
  }`;

  const BLUR_FRAG_SRC = `#version 300 es
  precision highp float;
  in vec2 v_fboUV;
  out vec4 fragColor;
  uniform sampler2D u_scene;
  uniform vec2 u_texel;
  void main() {
    vec3 acc = texture(u_scene, v_fboUV).rgb * 0.20;
    const vec2 DIRS[8] = vec2[8](
      vec2( 1.0,  0.0), vec2(-1.0,  0.0), vec2( 0.0,  1.0), vec2( 0.0, -1.0),
      vec2( 0.7071,  0.7071), vec2(-0.7071,  0.7071), vec2( 0.7071, -0.7071), vec2(-0.7071, -0.7071)
    );
    for (int i = 0; i < 8; i++) {
      vec2 d = DIRS[i];
      vec3 s1 = texture(u_scene, v_fboUV + d * u_texel * 3.0).rgb;
      vec3 s2 = texture(u_scene, v_fboUV + d * u_texel * 7.5).rgb;
      acc += (s1 * 0.62 + s2 * 0.38) * 0.10;
    }
    fragColor = vec4(acc, 1.0);
  }`;

  const COMP_FRAG_SRC = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  in vec2 v_fboUV;
  out vec4 fragColor;
  uniform sampler2D u_scene;
  uniform sampler2D u_bloom;
  uniform vec2 u_texel;
  uniform vec2 u_res;
  uniform vec3 u_bg;
  uniform float u_retro;
  uniform float u_shimmer;
  uniform float u_lightning;
  uniform float u_time;
  void main() {
    vec3 base = texture(u_scene, v_fboUV).rgb;
    vec3 bloom = texture(u_bloom, v_fboUV).rgb;
    float split = max(u_shimmer, u_lightning * 0.25);
    if (split > 0.02) {
      float jitter = fract(sin(floor(v_uv.y * 92.0) * 12.9898 + floor(u_time * 24.0) * 78.233) * 43758.5453) - 0.5;
      float shiftPx = jitter * (5.0 * u_shimmer + 2.2 * u_lightning);
      vec3 gL = texture(u_scene, v_fboUV - vec2(u_texel.x * shiftPx, 0.0)).rgb;
      vec3 gR = texture(u_scene, v_fboUV + vec2(u_texel.x * shiftPx, 0.0)).rgb;
      base = mix(base, vec3(max(base.r, gL.r * 1.06), base.g * 0.88 + gR.g * 0.30, max(base.b, gR.b * 1.10)), 0.42 * split);
    }
    vec2 vigUV = v_uv * 2.0 - 1.0;
    float vig = clamp(1.0 - dot(vigUV * vec2(0.54, 0.70), vigUV * vec2(0.54, 0.70)) * 0.34, 0.66, 1.02);
    float bloomGain = 0.56 + 0.22 * u_lightning;
    vec3 combined = u_bg * vig + (base * 1.38 + bloom * bloomGain) * vig;
    float peak = max(combined.r, max(combined.g, combined.b));
    vec3 outCol = combined;
    if (peak > 0.86) {
      float compressed = 0.86 + 0.14 * (1.0 - exp(-(peak - 0.86) * 2.3));
      outCol = combined * (compressed / peak);
    }
    if (u_retro > 0.5) {
      float scan = 0.86 + 0.14 * sin(v_uv.y * u_res.y * 1.5708);
      outCol *= scan * clamp(1.0 - dot(vigUV * 0.76, vigUV * 0.76) * 0.22, 0.72, 1.0);
    }
    fragColor = vec4(clamp(outCol, 0.0, 1.0), 1.0);
  }`;

  function compileShader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error("Shader compile error: " + log);
    }
    return sh;
  }

  function linkProgram(vsSrc, fsSrc) {
    const vs = compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(p);
      gl.deleteProgram(p);
      throw new Error("Program link error: " + log);
    }
    return p;
  }

  function makeFboTexture(unit, filter) {
    const fbo = gl.createFramebuffer();
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex };
  }

  function allocateFbos(pw, ph, cols, rows) {
    if (!gl) return;
    if (cellW !== cols || cellH !== rows) {
      cellW = cols; cellH = rows;
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, cellTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    if (fboW !== pw || fboH !== ph) {
      fboW = pw; fboH = ph;
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, sceneTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, pw, ph, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      bloomW = Math.max(1, pw >> 1);
      bloomH = Math.max(1, ph >> 1);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, bloomTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, bloomW, bloomH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
  }

  function initWebGL2() {
    try {
      gl = canvas.getContext("webgl2", {
        alpha: false, antialias: false, depth: false, stencil: false,
        powerPreference: "high-performance", preserveDrawingBuffer: false
      });
      if (!gl) return false;

      cellProg = linkProgram(VERT_SRC, CELL_FRAG_SRC);
      rasterProg = linkProgram(VERT_SRC, RASTER_FRAG_SRC);
      blurProg = linkProgram(VERT_SRC, BLUR_FRAG_SRC);
      compProg = linkProgram(VERT_SRC, COMP_FRAG_SRC);

      vao = gl.createVertexArray();
      gl.bindVertexArray(vao);

      texImage = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texImage);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([6, 3, 6, 255]));

      const atlasCanvas = createGlyphAtlasCanvas();
      texAtlas = gl.createTexture();
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texAtlas);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      const cObj = makeFboTexture(2, gl.NEAREST); cellFbo = cObj.fbo; cellTex = cObj.tex;
      const sObj = makeFboTexture(3, gl.LINEAR); sceneFbo = sObj.fbo; sceneTex = sObj.tex;
      const bObj = makeFboTexture(4, gl.LINEAR); bloomFbo = bObj.fbo; bloomTex = bObj.tex;

      uCell = {
        u_tex: gl.getUniformLocation(cellProg, "u_tex"),
        u_res: gl.getUniformLocation(cellProg, "u_res"),
        u_grid: gl.getUniformLocation(cellProg, "u_grid"),
        u_imgAspect: gl.getUniformLocation(cellProg, "u_imgAspect"),
        u_time: gl.getUniformLocation(cellProg, "u_time"),
        u_cursor: gl.getUniformLocation(cellProg, "u_cursor"),
        u_scale: gl.getUniformLocation(cellProg, "u_scale"),
        u_intensity: gl.getUniformLocation(cellProg, "u_intensity"),
        u_accent: gl.getUniformLocation(cellProg, "u_accent"),
        u_nativePlate: gl.getUniformLocation(cellProg, "u_nativePlate"),
        u_sceneMode: gl.getUniformLocation(cellProg, "u_sceneMode"),
        u_focus: gl.getUniformLocation(cellProg, "u_focus"),
        u_lightning: gl.getUniformLocation(cellProg, "u_lightning"),
        u_emberSurge: gl.getUniformLocation(cellProg, "u_emberSurge"),
        u_shimmer: gl.getUniformLocation(cellProg, "u_shimmer"),
        u_eclipse: gl.getUniformLocation(cellProg, "u_eclipse"),
        u_texReady: gl.getUniformLocation(cellProg, "u_texReady"),
        u_rampCount: gl.getUniformLocation(cellProg, "u_rampCount"),
        u_atlasCount: gl.getUniformLocation(cellProg, "u_atlasCount")
      };
      uRaster = {
        u_cellTex: gl.getUniformLocation(rasterProg, "u_cellTex"),
        u_atlas: gl.getUniformLocation(rasterProg, "u_atlas"),
        u_grid: gl.getUniformLocation(rasterProg, "u_grid"),
        u_atlasCount: gl.getUniformLocation(rasterProg, "u_atlasCount")
      };
      uBlur = {
        u_scene: gl.getUniformLocation(blurProg, "u_scene"),
        u_texel: gl.getUniformLocation(blurProg, "u_texel")
      };
      uComp = {
        u_scene: gl.getUniformLocation(compProg, "u_scene"),
        u_bloom: gl.getUniformLocation(compProg, "u_bloom"),
        u_texel: gl.getUniformLocation(compProg, "u_texel"),
        u_res: gl.getUniformLocation(compProg, "u_res"),
        u_bg: gl.getUniformLocation(compProg, "u_bg"),
        u_retro: gl.getUniformLocation(compProg, "u_retro"),
        u_shimmer: gl.getUniformLocation(compProg, "u_shimmer"),
        u_lightning: gl.getUniformLocation(compProg, "u_lightning"),
        u_time: gl.getUniformLocation(compProg, "u_time")
      };

      state.renderer = "webgl2-ascii";
      return true;
    } catch (err) {
      console.warn("WebGL2 unavailable, falling back to pure-ASCII Canvas2D:", err);
      gl = null;
      return false;
    }
  }

  function initCanvas2D() {
    ctx2d = canvas.getContext("2d", { alpha: false });
    if (!ctx2d && canvas.parentNode) {
      const fresh = canvas.cloneNode(false);
      canvas.parentNode.replaceChild(fresh, canvas);
      canvas = fresh;
      ctx2d = canvas.getContext("2d", { alpha: false });
    }
    sampleCanvas2d = document.createElement("canvas");
    sampleCtx2d = sampleCanvas2d.getContext("2d", { willReadFrequently: true });
    state.renderer = "canvas2d-ascii";
  }

  function uploadTexture(img) {
    if (!gl || !texImage) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texImage);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  }

  function computeGridDims(pw, ph) {
    const targetCols = state.retro ? 166 : 296;
    const cols = Math.max(80, Math.round(targetCols));
    const cellWpx = pw / cols;
    const cellHpx = cellWpx * 1.44;
    const rows = Math.max(40, Math.round(ph / cellHpx));
    return [cols, rows];
  }

  function resize() {
    width = window.innerWidth || 1920;
    height = window.innerHeight || 1080;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.round(width * dpr));
    const ph = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    if (gl) {
      const [cols, rows] = computeGridDims(pw, ph);
      allocateFbos(pw, ph, cols, rows);
    }
  }

  function renderCanvas2D() {
    if (!ctx2d) return;
    const pw = canvas.width, ph = canvas.height;
    const bgHex = getEffectiveBgHex();
    const accentRgb = hexToRgb01(getEffectiveAccentHex(), "#e6192e");
    const sceneObj = getActiveSceneObj();
    const isNative = state.theme === sceneObj.defaultTheme && !state.accentColor;

    ctx2d.fillStyle = bgHex;
    ctx2d.fillRect(0, 0, pw, ph);

    const cols = state.retro ? 132 : 200;
    const cW = pw / cols, cH = cW * 1.44;
    const rows = Math.max(30, Math.floor(ph / cH));

    if (artworkImg && state.imageLoaded && sampleCtx2d) {
      if (sampleCanvas2d.width !== cols || sampleCanvas2d.height !== rows) {
        sampleCanvas2d.width = cols; sampleCanvas2d.height = rows;
      }
      const screenAspect = pw / Math.max(1, ph);
      const zoom = clamp(state.scale, 0.8, 1.3) * 1.05;
      let drawW = cols * zoom, drawH = rows * zoom;
      if (screenAspect > artworkAspect) drawH = (drawW / artworkAspect) * (cW / cH);
      else drawW = drawH * artworkAspect * (cH / cW);
      const ox = (cols - drawW) * 0.5 - cursor.x * cols * 0.015;
      const oy = (rows - drawH) * 0.5 - cursor.y * rows * 0.015;

      sampleCtx2d.fillStyle = "#000000";
      sampleCtx2d.fillRect(0, 0, cols, rows);
      sampleCtx2d.drawImage(artworkImg, ox, oy, drawW, drawH);
      const data = sampleCtx2d.getImageData(0, 0, cols, rows).data;

      ctx2d.save();
      ctx2d.font = `700 ${Math.max(7, Math.round(cH * 0.96))}px "Cascadia Mono", "Consolas", monospace`;
      ctx2d.textAlign = "center";
      ctx2d.textBaseline = "middle";
      for (let r = 0; r < rows; r++) {
        const py = (r + 0.5) * cH;
        for (let c = 0; c < cols; c++) {
          const idx = (r * cols + c) * 4;
          const sr = data[idx] / 255, sg = data[idx + 1] / 255, sb = data[idx + 2] / 255;
          const lum = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
          if (lum < 0.055) continue;
          let cr = sr, cg = sg, cb = sb;
          if (!isNative) {
            const chroma = Math.max(sr, sg, sb) - Math.min(sr, sg, sb);
            const mask = clamp((chroma - 0.025) / 0.24, 0, 1);
            cr = lum * (1 - mask) + clamp(accentRgb[0] * (0.4 + 1.1 * lum), 0, 1) * mask;
            cg = lum * (1 - mask) + clamp(accentRgb[1] * (0.4 + 1.1 * lum), 0, 1) * mask;
            cb = lum * (1 - mask) + clamp(accentRgb[2] * (0.4 + 1.1 * lum), 0, 1) * mask;
          }
          const gIdx = clamp(Math.floor(Math.pow(lum, 0.9) * (RAMP_COUNT - 1)), 1, RAMP_COUNT - 1);
          ctx2d.fillStyle = `rgb(${Math.round(cr * 255)},${Math.round(cg * 255)},${Math.round(cb * 255)})`;
          ctx2d.fillText(ASCII_RAMP.charAt(gIdx), (c + 0.5) * cW, py);
        }
      }
      ctx2d.restore();
    }
  }

  function renderWebGL2() {
    if (!gl || !cellProg || !rasterProg || !blurProg || !compProg) return;
    const pw = canvas.width, ph = canvas.height;
    const [cols, rows] = computeGridDims(pw, ph);
    allocateFbos(pw, ph, cols, rows);

    const sceneObj = getActiveSceneObj();
    const accentRgb = hexToRgb01(getEffectiveAccentHex(), "#e6192e");
    const bgRgb = hexToRgb01(getEffectiveBgHex(), "#060306");
    const isNative = state.theme === sceneObj.defaultTheme && !state.accentColor ? 1.0 : 0.0;

    gl.bindVertexArray(vao);

    gl.bindFramebuffer(gl.FRAMEBUFFER, cellFbo);
    gl.viewport(0, 0, cols, rows);
    gl.useProgram(cellProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texImage);

    gl.uniform1i(uCell.u_tex, 0);
    gl.uniform2f(uCell.u_res, pw, ph);
    gl.uniform2f(uCell.u_grid, cols, rows);
    gl.uniform1f(uCell.u_imgAspect, artworkAspect);
    gl.uniform1f(uCell.u_time, animTime);
    gl.uniform2f(uCell.u_cursor, cursor.x, cursor.y);
    gl.uniform1f(uCell.u_scale, state.scale);
    gl.uniform1f(uCell.u_intensity, state.intensity);
    gl.uniform3f(uCell.u_accent, accentRgb[0], accentRgb[1], accentRgb[2]);
    gl.uniform1f(uCell.u_nativePlate, isNative);
    gl.uniform1f(uCell.u_sceneMode, sceneObj.mode);
    gl.uniform2f(uCell.u_focus, sceneObj.focus[0], sceneObj.focus[1]);
    gl.uniform1f(uCell.u_lightning, fx.lightning);
    gl.uniform1f(uCell.u_emberSurge, fx.emberSurge);
    gl.uniform1f(uCell.u_shimmer, fx.shimmer);
    gl.uniform1f(uCell.u_eclipse, fx.eclipse);
    gl.uniform1f(uCell.u_texReady, state.imageLoaded ? 1.0 : 0.0);
    gl.uniform1f(uCell.u_rampCount, RAMP_COUNT);
    gl.uniform1f(uCell.u_atlasCount, ATLAS_COUNT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
    gl.viewport(0, 0, pw, ph);
    gl.useProgram(rasterProg);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, cellTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texAtlas);
    gl.uniform1i(uRaster.u_cellTex, 2);
    gl.uniform1i(uRaster.u_atlas, 1);
    gl.uniform2f(uRaster.u_grid, cols, rows);
    gl.uniform1f(uRaster.u_atlasCount, ATLAS_COUNT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFbo);
    gl.viewport(0, 0, bloomW, bloomH);
    gl.useProgram(blurProg);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.uniform1i(uBlur.u_scene, 3);
    gl.uniform2f(uBlur.u_texel, 1.0 / Math.max(1, pw), 1.0 / Math.max(1, ph));
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, pw, ph);
    gl.useProgram(compProg);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, bloomTex);
    gl.uniform1i(uComp.u_scene, 3);
    gl.uniform1i(uComp.u_bloom, 4);
    gl.uniform2f(uComp.u_texel, 1.0 / Math.max(1, pw), 1.0 / Math.max(1, ph));
    gl.uniform2f(uComp.u_res, pw, ph);
    gl.uniform3f(uComp.u_bg, bgRgb[0], bgRgb[1], bgRgb[2]);
    gl.uniform1f(uComp.u_retro, state.retro ? 1.0 : 0.0);
    gl.uniform1f(uComp.u_shimmer, fx.shimmer);
    gl.uniform1f(uComp.u_lightning, fx.lightning);
    gl.uniform1f(uComp.u_time, animTime);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function stepSimulation(dt) {
    animTime += dt;
    const stiffness = 26.0, damping = 9.5;
    cursor.vx += ((cursor.targetX - cursor.x) * stiffness - cursor.vx * damping) * dt;
    cursor.vy += ((cursor.targetY - cursor.y) * stiffness - cursor.vy * damping) * dt;
    cursor.x = clamp(cursor.x + cursor.vx * dt, -1.0, 1.0);
    cursor.y = clamp(cursor.y + cursor.vy * dt, -1.0, 1.0);

    fx.lightning = Math.max(0, fx.lightning - dt * 2.2);
    fx.emberSurge = Math.max(0, fx.emberSurge - dt * 0.45);
    fx.shimmer = Math.max(0, fx.shimmer - dt * 1.9);
    fx.eclipse = Math.max(0, fx.eclipse - dt * 1.4);

    fx.nextAutoLightning -= dt;
    if (fx.nextAutoLightning <= 0) {
      fx.lightning = Math.max(fx.lightning, 0.30 + Math.random() * 0.22);
      fx.nextAutoLightning = 16 + Math.random() * 22;
    }
  }

  function scheduleNextTick(frameStartTs) {
    if (state.paused) return;
    const cap = state.targetFps;
    if (cap > 0 && cap <= 45) {
      const intervalMs = 1000.0 / cap;
      const elapsed = performance.now() - frameStartTs;
      const waitMs = Math.max(4, Math.floor(intervalMs - elapsed - 3));
      fpsTimerId = window.setTimeout(function () {
        fpsTimerId = 0;
        if (!state.paused) {
          rafId = requestAnimationFrame(tick);
        }
      }, waitMs);
    } else {
      rafId = requestAnimationFrame(tick);
    }
  }

  function startLoop() {
    if (!rafId && !fpsTimerId && !state.paused) {
      lastNow = performance.now();
      lastDrawTs = 0;
      rafId = requestAnimationFrame(tick);
    }
  }

  function stopLoop() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (fpsTimerId) { clearTimeout(fpsTimerId); fpsTimerId = 0; }
  }

  function renderOnceIfPaused() {
    if (!state.paused) return;
    if (gl) renderWebGL2(); else renderCanvas2D();
  }

  function tick(now) {
    rafId = 0;
    if (state.paused) return;

    const cap = state.targetFps;
    if (cap > 45 && lastDrawTs > 0 && (now - lastDrawTs) < (1000.0 / cap) - 1.5) {
      rafId = requestAnimationFrame(tick);
      return;
    }
    lastDrawTs = now;

    const rawDt = (now - lastNow) * 0.001;
    lastNow = now;
    const dt = clamp(rawDt, 0.001, 0.085);

    if (rawDt > 0.0005 && rawDt < 0.5) {
      fpsFrames++; fpsAccum += rawDt;
      if (fpsAccum >= 0.4) { state.fps = Math.round(fpsFrames / fpsAccum); fpsFrames = 0; fpsAccum = 0; }
    }

    stepSimulation(dt);
    if (gl) renderWebGL2(); else renderCanvas2D();
    if (state.imageLoaded && !firstFrameSent) notifyFirstFrame();
    scheduleNextTick(now);
  }

  function applyLoadedImage(img) {
    artworkImg = img;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) artworkAspect = img.naturalWidth / img.naturalHeight;
    uploadTexture(img);
    state.imageLoaded = true;
    if (gl) renderWebGL2(); else renderCanvas2D();
    notifyFirstFrame();
  }

  function loadSceneArtwork(sceneId) {
    const sceneObj = SCENES[sceneId] || SCENES.knight;
    const myGen = ++loadGeneration;

    if (imageCache[sceneObj.id]) {
      applyLoadedImage(imageCache[sceneObj.id]);
      return;
    }

    const img = new Image();
    img.decoding = "async";
    img.onload = function () {
      imageCache[sceneObj.id] = img;
      if (myGen !== loadGeneration) return;
      applyLoadedImage(img);
    };
    img.onerror = function () {
      if (myGen !== loadGeneration) return;
      notifyFirstFrame();
    };
    img.src = sceneObj.src;
    setTimeout(notifyFirstFrame, 500);
  }

  function setScene(sceneId) {
    const key = typeof sceneId === "string" ? sceneId.trim().toLowerCase() : "knight";
    const resolved = SCENES[key] ? key : "knight";
    if (state.scene === resolved && state.imageLoaded) return;
    state.scene = resolved;
    loadSceneArtwork(resolved);
  }

  function setTheme(name) {
    let key = typeof name === "string" ? name.trim().toLowerCase() : "crimson";
    if (key === "cyber") key = "frost";
    if (!THEMES[key]) key = "crimson";
    state.theme = key;
    syncBodyBg();
    renderOnceIfPaused();
  }

  function setAccentColor(hex) { state.accentColor = normalizeHex(hex); renderOnceIfPaused(); }
  function setBgColor(hex) { state.bgColor = normalizeHex(hex); syncBodyBg(); renderOnceIfPaused(); }
  function setScale(val) { const n = parseFloat(val); if (!isNaN(n)) { state.scale = clamp(n, 0.8, 1.3); renderOnceIfPaused(); } }
  function setRetro(flag) { state.retro = flag === true || flag === 1 || flag === "1" || flag === "true"; renderOnceIfPaused(); }
  function setIntensity(val) { const n = parseFloat(val); if (!isNaN(n)) { state.intensity = clamp(n, 0.4, 1.5); renderOnceIfPaused(); } }
  function setPaused(flag) {
    const next = Boolean(flag);
    if (state.paused === next) return;
    state.paused = next;
    if (state.paused) stopLoop();
    else startLoop();
  }
  function setTargetFps(fps) {
    let n = Number(fps);
    if (!isFinite(n) || n <= 0) n = 0;
    else n = clamp(Math.round(n), 5, 240);
    if (state.targetFps === n) return;
    state.targetFps = n;
    if (!state.paused && fpsTimerId) {
      clearTimeout(fpsTimerId);
      fpsTimerId = 0;
      lastDrawTs = 0;
      rafId = requestAnimationFrame(tick);
    }
  }
  function setCursor(nx, ny) {
    const x = parseFloat(nx), y = parseFloat(ny);
    if (isFinite(x)) cursor.targetX = clamp(x, 0.0, 1.0) * 2.0 - 1.0;
    if (isFinite(y)) cursor.targetY = clamp(y, 0.0, 1.0) * 2.0 - 1.0;
  }

  function triggerRage() {
    fx.lightning = 1.0; fx.emberSurge = 1.0;
    setTimeout(() => { if (!state.paused) fx.lightning = Math.max(fx.lightning, 0.65); }, 150);
  }
  function triggerGlitch() { fx.shimmer = 1.0; fx.lightning = Math.max(fx.lightning, 0.55); fx.emberSurge = Math.max(fx.emberSurge, 0.6); }
  function triggerBlink() { fx.eclipse = 1.0; fx.lightning = Math.max(fx.lightning, 0.42); fx.emberSurge = Math.max(fx.emberSurge, 0.45); }

  function getState() {
    const [cols, rows] = computeGridDims(canvas.width || width, canvas.height || height);
    return {
      wallpaperId: state.scene,
      scene: state.scene,
      sceneName: getActiveSceneObj().name,
      strictAscii: true,
      cols, rows,
      theme: state.theme,
      themeName: getActiveThemeObj().name,
      accentColor: state.accentColor,
      eyeColor: state.accentColor,
      effectiveAccentColor: getEffectiveAccentHex(),
      bgColor: getEffectiveBgHex(),
      scale: state.scale,
      retro: state.retro,
      intensity: state.intensity,
      paused: state.paused,
      targetFps: state.targetFps,
      fps: state.fps,
      renderer: state.renderer,
      imageLoaded: state.imageLoaded,
      width, height
    };
  }

  window.AsciiEye = {
    setScene, setCursor, setTheme,
    setEyeColor: setAccentColor,
    setAccentColor, setBgColor, setScale, setRetro, setIntensity, setPaused, setTargetFps,
    setMode: function () {}, setHudVisible: function () {}, setClickToBlink: function () {},
    triggerBlink, triggerGlitch, triggerRage, getState
  };

  function parseQueryParams() {
    const q = new URLSearchParams(window.location.search);
    if (q.has("scene")) {
      const sc = q.get("scene").trim().toLowerCase();
      if (SCENES[sc]) {
        state.scene = sc;
        state.theme = SCENES[sc].defaultTheme;
      }
    }
    if (q.has("theme")) setTheme(q.get("theme"));
    if (q.has("accentColor")) setAccentColor(q.get("accentColor"));
    else if (q.has("eyeColor")) setAccentColor(q.get("eyeColor"));
    if (q.has("bgColor")) setBgColor(q.get("bgColor"));
    if (q.has("scale")) setScale(q.get("scale"));
    if (q.has("retro")) setRetro(q.get("retro"));
    if (q.has("intensity")) setIntensity(q.get("intensity"));
    if (q.has("paused")) setPaused(q.get("paused") === "1" || q.get("paused") === "true");
  }

  window.addEventListener("mousemove", function (e) {
    setCursor(e.clientX / Math.max(1, window.innerWidth), e.clientY / Math.max(1, window.innerHeight));
  }, { passive: true });

  window.addEventListener("keydown", function (e) {
    if (e.key === "t" || e.key === "T") {
      const idx = (THEME_ORDER.indexOf(state.theme) + 1) % THEME_ORDER.length;
      state.accentColor = ""; state.bgColor = ""; setTheme(THEME_ORDER[idx]);
    } else if (e.key === "p" || e.key === "P") { setRetro(!state.retro); }
    else if (e.key === "r" || e.key === "R" || e.key === " ") { triggerRage(); }
    else if (e.key === "g" || e.key === "G") { triggerGlitch(); }
  });

  window.addEventListener("resize", resize);

  parseQueryParams();
  syncBodyBg();
  if (!initWebGL2()) initCanvas2D();
  resize();
  loadSceneArtwork(state.scene);
  startLoop();
})();
