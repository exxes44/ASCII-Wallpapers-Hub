/* Dark Fantasy ASCII Knight & Gothic Castle — 60-180 FPS Strictly-ASCII WebGL2 Engine
 * Ultra-fast 4-pass GPU architecture:
 *   Pass 1 (cols x rows Cell FBO, ~34k px): All parallax, cape wind, Sobel edges, FBM clouds/mist, embers & color grading (60x faster!)
 *   Pass 2 (Full-res ASCII FBO): 2-tap monospace glyph atlas rasterization (strictly ASCII!)
 *   Pass 3 (Half-res Bloom FBO): Fast 9-tap phosphor blur
 *   Pass 4 (Full-res Composite): Hue-preserving phosphor bloom + custom bgColor + optional CRT scanlines
 * Exposes unified window.AsciiEye API (0..1 cursor contract) for seamless WebView2 host interop.
 */
(function () {
  "use strict";

  // 24-level monotonic optical-density ASCII ramp (0..23) + 8 eldritch glitch scramble glyphs (24..31)
  const ASCII_RAMP = " .'`^,:;-~=+*xvcok#%&8W@";
  const GLITCH_GLYPHS = "/\\|!X01?";
  const ATLAS_CHARS = ASCII_RAMP + GLITCH_GLYPHS;
  const RAMP_COUNT = ASCII_RAMP.length;
  const ATLAS_COUNT = ATLAS_CHARS.length;

  const THEMES = {
    crimson: {
      name: "Кровавая луна",
      accent: "#e6192e",
      bg: "#060306",
      isNativePlate: true
    },
    violet: {
      name: "Аметистовое затмение",
      accent: "#a855f7",
      bg: "#06030c",
      isNativePlate: false
    },
    frost: {
      name: "Ледяная цитадель",
      accent: "#38bdf8",
      bg: "#03080f",
      isNativePlate: false
    },
    toxic: {
      name: "Проклятый изумруд",
      accent: "#22c55e",
      bg: "#030906",
      isNativePlate: false
    },
    amber: {
      name: "Пепел и золото",
      accent: "#f59e0b",
      bg: "#090603",
      isNativePlate: false
    }
  };

  const THEME_ORDER = ["crimson", "violet", "frost", "toxic", "amber"];

  const state = {
    theme: "crimson",
    accentColor: "",      // "" = use preset accent
    bgColor: "",          // "" = use preset bg
    scale: 1.0,           // 0.8..1.3
    retro: false,         // false = ~296 cols crisp HD ASCII; true = ~166 cols chunky terminal ASCII + CRT
    intensity: 1.0,       // 0.4..1.5
    paused: false,
    renderer: "webgl2-ascii",
    imageLoaded: false,
    fps: 60
  };

  const cursor = {
    targetX: 0,
    targetY: 0,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0
  };

  const fx = {
    lightning: 0.0,
    emberSurge: 0.0,
    shimmer: 0.0,
    eclipse: 0.0,
    nextAutoLightning: 14 + Math.random() * 16
  };

  let canvas = document.getElementById("knight-canvas");
  let width = window.innerWidth || 1920;
  let height = window.innerHeight || 1080;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  let gl = null;
  let ctx2d = null;
  let cellProg = null;
  let rasterProg = null;
  let blurProg = null;
  let compProg = null;
  let uCell = null;
  let uRaster = null;
  let uBlur = null;
  let uComp = null;
  let vao = null;

  let texImage = null;
  let texAtlas = null;

  // Pass 1 FBO: tiny cols x rows cell buffer
  let cellFbo = null;
  let cellTex = null;
  let cellW = 0;
  let cellH = 0;

  // Pass 2 FBO: full-res crisp ASCII raster buffer
  let sceneFbo = null;
  let sceneTex = null;
  let fboW = 0;
  let fboH = 0;

  // Pass 3 FBO: half-res phosphor bloom buffer
  let bloomFbo = null;
  let bloomTex = null;
  let bloomW = 0;
  let bloomH = 0;

  let artworkImg = null;
  let artworkAspect = 16 / 9;

  // Offscreen sampler for pure-ASCII Canvas2D fallback
  let sampleCanvas2d = null;
  let sampleCtx2d = null;

  let firstFrameSent = false;
  let animTime = 0;
  let lastNow = performance.now();
  let fpsFrames = 0;
  let fpsAccum = 0;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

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
    return [
      ((n >> 16) & 255) / 255,
      ((n >> 8) & 255) / 255,
      (n & 255) / 255
    ];
  }

  function getActiveThemeObj() {
    return THEMES[state.theme] || THEMES.crimson;
  }

  function getEffectiveAccentHex() {
    return state.accentColor || getActiveThemeObj().accent;
  }

  function getEffectiveBgHex() {
    return state.bgColor || getActiveThemeObj().bg;
  }

  function syncBodyBg() {
    document.body.style.backgroundColor = getEffectiveBgHex();
  }

  function notifyFirstFrame() {
    if (firstFrameSent) return;
    firstFrameSent = true;
    try {
      if (window.chrome && window.chrome.webview && typeof window.chrome.webview.postMessage === "function") {
        window.chrome.webview.postMessage("first-frame");
      }
    } catch (_) {
      // Ignore outside WebView2
    }
  }

  // =========================================================================
  // Bold Monospace 24-Glyph + 8-Glitch ASCII Texture Atlas (32x44 per glyph)
  // =========================================================================
  function createGlyphAtlasCanvas() {
    const gw = 32;
    const gh = 44;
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

  // =========================================================================
  // Shared Fullscreen Triangle Vertex Shader (bottom-up FBO UV + top-down screen UV)
  // =========================================================================
  const VERT_SRC = `#version 300 es
  precision highp float;
  const vec2 POS[3] = vec2[3](
    vec2(-1.0, -1.0),
    vec2( 3.0, -1.0),
    vec2(-1.0,  3.0)
  );
  out vec2 v_uv;     // top-down (0,0) top-left -> (1,1) bottom-right
  out vec2 v_fboUV;  // bottom-up (0,0) bottom-left -> (1,1) top-right (matches WebGL FBO)
  void main() {
    vec2 p = POS[gl_VertexID];
    v_uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
    v_fboUV = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
  }`;

  // =========================================================================
  // Pass 1 (cols x rows Cell FBO): Scene Simulation, Color Grading & Glyph Selection
  // Runs ONLY ~34,336 fragments/frame (60x faster than full-res!)
  // =========================================================================
  const CELL_FRAG_SRC = `#version 300 es
  precision highp float;

  in vec2 v_uv;
  out vec4 fragColor; // rgb = vivid emissive cell color, a = glyphIdx / 255.0 (0 = empty void)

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
    if (screenAspect > imgAspect) {
      p.y *= imgAspect / screenAspect;
    } else {
      p.x *= screenAspect / imgAspect;
    }
    p /= zoom;
    return p + 0.5;
  }

  float estimateDepth(vec2 uv) {
    float fgLeft = smoothstep(0.56, 0.24, uv.x) * smoothstep(0.10, 0.42, uv.y);
    float fgRight = smoothstep(0.76, 0.96, uv.x) * smoothstep(0.45, 0.78, uv.y);
    float midCastle = smoothstep(0.36, 0.62, uv.x) * smoothstep(0.08, 0.36, uv.y) * 0.48;
    return clamp(max(max(fgLeft, fgRight), midCastle), 0.08, 1.0);
  }

  vec2 capeWindOffset(vec2 uv, float t, float windPower) {
    float leftEdge = smoothstep(0.075, 0.135, uv.x);
    float anchorRight = smoothstep(0.285, 0.185, uv.x);
    float topEdge = smoothstep(0.33, 0.46, uv.y);
    float botEdge = smoothstep(0.755, 0.64, uv.y);
    float diagTop = smoothstep(0.0, 0.14, (uv.y - 0.32) - (0.26 - uv.x) * 0.85);
    float mask = leftEdge * anchorRight * topEdge * botEdge * diagTop;

    float distFromAnchor = clamp(length((uv - vec2(0.27, 0.34)) * vec2(3.6, 2.2)), 0.0, 1.0);
    float amp = mask * (0.32 + 0.68 * distFromAnchor) * windPower;

    float phase1 = uv.x * 32.0 + uv.y * 14.0 + t * 3.3;
    float phase2 = uv.x * 54.0 - uv.y * 22.0 + t * 5.1;
    float gust = 0.72 + 0.28 * sin(t * 0.85 + uv.y * 3.0);

    float dx = (sin(phase1) * 0.0044 + cos(phase2) * 0.0018) * amp * gust;
    float dy = (cos(phase1 * 0.92 + 0.7) * 0.0058 + sin(phase2 * 0.85) * 0.0022) * amp * gust;
    return vec2(dx, dy);
  }

  vec3 boostAccent(vec3 c) {
    float mx = max(c.r, max(c.g, c.b));
    float mn = min(c.r, min(c.g, c.b));
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec3 res = c;
    if (mx < 0.62 && mx > 0.001) {
      res *= (0.62 / mx);
    }
    float sat = (mx - mn) / max(mx, 0.001);
    if (sat < 0.35 && mx > 0.05) {
      res = mix(vec3(lum), res, 1.18);
    }
    return clamp(res, 0.0, 1.0);
  }

  vec2 sampleAsciiEmber(vec2 cellIdx, vec2 grid, float t, float speed, float densityBoost, vec2 parallaxShift) {
    vec2 p = cellIdx + parallaxShift * grid;
    float driftX = t * speed * 11.0;
    float driftY = t * speed * 18.0;

    vec2 c1 = floor(vec2(p.x + driftX + sin(p.y * 0.09 + t * 1.1) * 2.2, p.y + driftY));
    float h1 = hash12(c1 + vec2(11.3, 37.9));
    float thresh1 = clamp(0.9922 - 0.0055 * densityBoost, 0.976, 0.997);

    vec2 c2 = floor(vec2(p.x * 1.15 + driftX * 0.58 + cos(p.y * 0.07 - t * 0.8) * 1.6, p.y * 1.15 + driftY * 0.62));
    float h2 = hash12(c2 + vec2(73.1, 19.4));
    float thresh2 = clamp(0.9932 - 0.0045 * densityBoost, 0.980, 0.997);

    float hit = 0.0;
    float seed = 0.0;
    if (h1 > thresh1) {
      hit = (h1 - thresh1) / max(0.0001, 1.0 - thresh1);
      seed = hash12(c1 + vec2(5.1, 9.7));
    } else if (h2 > thresh2) {
      hit = ((h2 - thresh2) / max(0.0001, 1.0 - thresh2)) * 0.85;
      seed = hash12(c2 + vec2(29.7, 4.3));
    }
    if (hit > 0.01) {
      float flick = 0.52 + 0.48 * sin(t * (5.2 + 7.5 * seed) + seed * 38.0);
      return vec2(clamp(hit * flick * 1.35, 0.0, 1.0), seed);
    }
    return vec2(0.0, 0.0);
  }

  void main() {
    if (u_texReady < 0.5) {
      fragColor = vec4(0.0);
      return;
    }

    vec2 grid = u_grid;
    vec2 cellIdx = floor(v_uv * grid);
    vec2 cellScreenUV = (cellIdx + 0.5) / grid;
    float cellHash = hash12(cellIdx);

    // Subtle horizontal slice jitter during glitch burst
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

    float depth = estimateDepth(baseUV);
    vec2 parallax = -u_cursor * mix(0.0025, 0.021, depth);
    vec2 uv = baseUV + parallax;

    float windSpeed = 0.85 + 0.55 * u_intensity + 0.65 * u_emberSurge;
    vec2 capeShift = capeWindOffset(uv, u_time * windSpeed, 0.82 + 0.55 * u_intensity + 0.72 * u_emberSurge);
    vec2 sampleUV = clamp(uv + capeShift, 0.002, 0.998);

    // 5-tap local unsharp + Sobel silhouette edge enhancement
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

    float redExcess = max(0.0, src.r - 0.5 * (src.g + src.b));
    float crimsonMask = smoothstep(0.022, 0.25, redExcess);

    vec2 moonCenter = vec2(0.597, 0.242);
    vec2 moonDelta = (sampleUV - moonCenter) * vec2(u_imgAspect, 1.0);
    float moonDist = length(moonDelta);
    float moonDisk = smoothstep(0.185, 0.152, moonDist);
    float moonHaloZone = smoothstep(0.50, 0.11, moonDist);

    float inCastle =
      smoothstep(0.56, 0.62, sampleUV.x) * smoothstep(0.89, 0.84, sampleUV.x) *
      smoothstep(0.16, 0.22, sampleUV.y) * smoothstep(0.74, 0.66, sampleUV.y);
    float yellowRatio = src.g / max(src.r, 0.001);
    float warmWindow = inCastle *
      smoothstep(0.195, 0.24, moonDist) *
      smoothstep(0.30, 0.62, src.r) *
      smoothstep(0.22, 0.48, src.g) *
      smoothstep(0.55, 0.72, yellowRatio) *
      smoothstep(0.28, 0.14, src.b);

    vec3 accent = boostAccent(u_accent);
    vec3 accentDeep = accent * 0.42;
    vec3 accentMid = accent * 1.15;
    vec3 accentBright = mix(accent, vec3(1.0, 0.96, 0.94), 0.72);

    vec3 col;
    if (u_nativePlate < 0.5) {
      float moonTone = mix(lum, pow(max(lum, 0.0001), 0.88), moonDisk * 0.6);
      vec3 mappedAccent = moonTone < 0.54
        ? mix(accentDeep, accentMid, smoothstep(0.03, 0.54, moonTone))
        : mix(accentMid, accentBright, smoothstep(0.54, 0.94, moonTone));

      vec3 steel = vec3(lum * 0.94, lum * 0.98, lum * 1.08);
      vec3 tintedSteel = mix(steel, steel * (0.64 + 0.66 * accent), 0.34);

      float gradeMix = clamp(crimsonMask * 1.10 + moonDisk * smoothstep(0.16, 0.40, lum) * 0.86, 0.0, 1.0);
      col = mix(tintedSteel, mappedAccent, gradeMix);

      vec3 winCol = mix(vec3(1.0, 0.84, 0.45), accentBright, 0.25);
      col = mix(col, winCol * (0.9 + 0.4 * lum), warmWindow * 0.82);
    } else {
      // Rich vivid crimson blood-moon palette preserving deep scarlet saturation
      col = src;
      col.r = min(1.0, col.r * 1.14);
      col.gb *= mix(1.0, 0.88, crimsonMask * (1.0 - smoothstep(0.70, 0.95, lum)));
    }

    // Castle spire window torch flicker
    if (warmWindow > 0.02) {
      float flick = 0.72 + 0.28 * sin(u_time * (5.5 + cellHash * 6.5) + cellHash * 31.4);
      vec3 torchGlow = mix(vec3(1.0, 0.78, 0.36), accentBright, 0.22);
      col += torchGlow * warmWindow * flick * 0.48 * (0.65 + 0.35 * u_intensity);
    }

    // Pulsing lunar corona & drifting storm clouds
    float tFlow = u_time * (0.65 + 0.45 * u_intensity);
    float breathe = 0.5 + 0.5 * sin(u_time * 0.95);
    float eclipseMod = 1.0 - u_eclipse * 0.55;

    float spireOcc = inCastle * smoothstep(0.24, 0.10, lum);
    float moonVis = 1.0 - spireOcc * 0.88;
    float knightMask = smoothstep(0.44, 0.34, sampleUV.x) * smoothstep(0.14, 0.26, sampleUV.y) * smoothstep(0.18, 0.08, lum);
    float skyArea = smoothstep(0.62, 0.12, sampleUV.y) * (1.0 - spireOcc * 0.9) * (1.0 - knightMask * 0.85);

    float corona = exp(-moonDist * 4.5) * (0.14 + 0.10 * breathe + 0.24 * u_lightning) * moonVis * eclipseMod;
    col += accent * corona * (0.65 + 0.45 * u_intensity);

    vec2 cloudUV = (baseUV - u_cursor * 0.004) * vec2(u_imgAspect * 1.4, 1.8);
    float c1 = fbm3(cloudUV * 1.35 + vec2(tFlow * 0.055, -tFlow * 0.008));
    float c2 = fbm3(cloudUV * 2.65 + vec2(tFlow * 0.095,  tFlow * 0.012));
    float cloudDensity = smoothstep(0.44, 0.86, c1 * 0.65 + c2 * 0.35);

    col *= (1.0 - cloudDensity * moonDisk * moonVis * 0.36 * (0.6 + 0.4 * u_intensity));
    col += mix(accent, accentBright, 0.32) * cloudDensity * moonHaloZone * skyArea * (0.18 + 0.12 * breathe) * (0.65 + 0.4 * u_intensity) * eclipseMod;

    // Storm lightning flash
    if (u_lightning > 0.005) {
      float boltZone = smoothstep(0.68, 0.0, sampleUV.y) * (0.45 + 0.55 * cloudDensity);
      float skyClear = (1.0 - spireOcc * 0.78) * (1.0 - knightMask * 0.72);
      vec3 flashCol = mix(accentBright, vec3(0.95, 0.97, 1.0), 0.45);
      col += flashCol * u_lightning * boltZone * skyClear * 0.75;
      col += accent * u_lightning * smoothstep(0.10, 0.45, lum) * 0.22;
    }

    // Drifting volumetric valley mist
    vec2 mistParallax = baseUV - u_cursor * 0.011;
    float valleyBand = smoothstep(0.50, 0.78, mistParallax.y) * smoothstep(1.06, 0.84, mistParallax.y);
    float abyssFocus = 0.40 + 0.60 * (smoothstep(0.32, 0.56, mistParallax.x) * smoothstep(0.96, 0.74, mistParallax.x));
    float fgClear = 1.0 - smoothstep(0.45, 0.28, sampleUV.x) * smoothstep(0.62, 0.80, sampleUV.y) * 0.68;

    float m1 = fbm3(vec2(mistParallax.x * 3.1 + tFlow * 0.075, mistParallax.y * 4.8));
    float m2 = fbm3(vec2(mistParallax.x * 5.6 + tFlow * 0.135, mistParallax.y * 7.2 - tFlow * 0.02));
    float mist = smoothstep(0.40, 0.88, m1 * 0.62 + m2 * 0.38) * valleyBand * abyssFocus * fgClear;
    float mistAmt = mist * (0.24 + 0.20 * u_intensity) * (1.0 + 0.35 * u_lightning);
    vec3 mistCol = mix(vec3(0.28, 0.30, 0.35), accent * 0.85, 0.48);
    col = max(col, mistCol * mistAmt * 1.15);
    col += accent * mistAmt * 0.16;

    // Optical density energy with edge/silhouette lift & crater preservation
    float colLum = dot(col, LUMA);
    float colPeak = max(col.r, max(col.g, col.b));
    float baseEnergy = mix(colLum, colPeak, 0.48);

    float subjectMask = smoothstep(0.038, 0.13, baseEnergy);
    float midShadowLift = pow(clamp(baseEnergy, 0.0, 1.0), 0.80) * 0.96;
    float sharpBoost = max(localDetail, 0.0) * 1.45 * (0.50 + 0.50 * moonDisk) + edgeMag * 0.92 * subjectMask;

    float energy = mix(baseEnergy, midShadowLift, 0.68) + sharpBoost;
    if (moonDisk > 0.05) {
      float moonCraterEnergy = 0.28 + 0.66 * smoothstep(0.16, 0.96, baseEnergy) + localDetail * 1.95;
      energy = mix(energy, moonCraterEnergy, moonDisk * 0.84);
    }
    energy = clamp(energy * 1.05, 0.0, 0.985);

    // Subtle steel/stone highlight pop without washing out crimson saturation
    float steelHighlight = subjectMask * (1.0 - moonDisk) * (1.0 - crimsonMask * 0.65);
    col = mix(col, pow(max(col, vec3(0.0001)), vec3(0.84)), steelHighlight * 0.55);
    col += mix(vec3(0.90, 0.92, 1.0), accentBright, 0.50) * edgeMag * subjectMask * 0.36;

    // Twinkling ASCII stars & rising glowing ASCII embers
    float specialChar = -1.0;
    float isSpark = 0.0;

    float upperSky = smoothstep(0.42, 0.04, sampleUV.y) * smoothstep(0.13, 0.03, baseEnergy) * (1.0 - moonDisk) * (1.0 - spireOcc);
    if (upperSky > 0.05) {
      vec2 starCell = floor(cellIdx + u_cursor * 1.2);
      float sh = hash12(starCell + vec2(91.7, 13.3));
      if (sh > 0.992) {
        float tw = 0.42 + 0.58 * sin(u_time * (1.8 + sh * 4.0) + sh * 60.0);
        if (tw > 0.25) {
          vec3 starCol = mix(vec3(0.90, 0.94, 1.0), accentBright, 0.35);
          col = max(col, starCol * tw * upperSky * (0.82 + 0.30 * u_intensity));
          energy = max(energy, 0.45 * tw);
          specialChar = (sh > 0.997) ? 12.0 : ((sh > 0.9945) ? 11.0 : 1.0);
          isSpark = 1.0;
        }
      }
    }

    float emberZone = smoothstep(0.0, 0.32, cellScreenUV.y) * 0.72 + 0.28;
    float emberBoost = (0.55 + 0.65 * u_intensity) * (1.0 + 1.35 * u_emberSurge);
    float eSpeed = 0.68 + 0.42 * u_intensity + 0.55 * u_emberSurge;
    vec2 em = sampleAsciiEmber(cellIdx, grid, u_time, eSpeed, emberBoost, -u_cursor * 0.024);
    if (em.x > 0.14) {
      float eInt = clamp(em.x * emberZone * (0.85 + 0.35 * u_intensity), 0.0, 1.0);
      vec3 sparkCol = mix(accentMid, mix(accentBright, vec3(1.0, 0.95, 0.80), 0.52), smoothstep(0.32, 0.92, eInt));
      col = max(col, sparkCol * (0.95 + 0.45 * eInt));
      energy = max(energy, clamp(0.42 + 0.54 * eInt, 0.0, 0.98));
      specialChar = (em.y < 0.32) ? 1.0 : ((em.y < 0.62) ? 6.0 : ((em.y < 0.84) ? 11.0 : 12.0));
      isSpark = 1.0;
    }

    // Clean dark sky void cutoff (keeps background uncluttered & lets custom bgColor shine cleanly)
    if (energy < 0.068 && specialChar < 0.0) {
      fragColor = vec4(0.0);
      return;
    }

    float shaped = pow(clamp((energy - 0.05) / 0.935, 0.0, 1.0), 0.90);
    float dither = (cellHash - 0.5) * 1.15 * smoothstep(0.10, 0.92, shaped);
    float glyphIdx = floor(clamp(shaped * (u_rampCount - 0.35) + dither, 1.0, u_rampCount - 0.001));
    if (specialChar >= 0.0) {
      glyphIdx = clamp(specialChar, 1.0, u_rampCount - 1.0);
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

    // Encode glyphIdx in alpha channel (1..31 -> 1/255..31/255)
    fragColor = vec4(clamp(vividCol, 0.0, 1.0), glyphIdx / 255.0);
  }`;

  // =========================================================================
  // Pass 2 (Full-res ASCII FBO): Ultra-Fast 2-Tap Monospace Glyph Rasterizer
  // =========================================================================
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
    // Sample precomputed cell data (1 tap!)
    vec4 cell = texture(u_cellTex, v_fboUV);
    float glyphIdx = floor(cell.a * 255.0 + 0.5);
    if (glyphIdx < 0.5) {
      fragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }

    vec2 localUV = fract(v_uv * u_grid);
    vec2 atlasUV = vec2((glyphIdx + localUV.x) / u_atlasCount, localUV.y);
    float glyphAlpha = texture(u_atlas, atlasUV).r;

    float rowGap = smoothstep(0.0, 0.12, localUV.y) * smoothstep(1.0, 0.88, localUV.y);
    float sig = clamp(glyphAlpha * 1.66 * (0.86 + 0.14 * rowGap), 0.0, 1.0);

    fragColor = vec4(cell.rgb * sig, 1.0);
  }`;

  // =========================================================================
  // Pass 3 (Half-res Bloom FBO): Fast 9-Tap Phosphor Glow Blur
  // =========================================================================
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

  // =========================================================================
  // Pass 4 (Full-res Screen): Fast 2-Tap Phosphor Bloom Composite + Custom BG + CRT
  // =========================================================================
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

    float bloomGain = 0.58 + 0.22 * u_lightning;
    vec3 combined = u_bg * vig + (base * 1.38 + bloom * bloomGain) * vig;

    // Hue-preserving highlight roll-off
    float peak = max(combined.r, max(combined.g, combined.b));
    vec3 outCol = combined;
    if (peak > 0.86) {
      float compressed = 0.86 + 0.14 * (1.0 - exp(-(peak - 0.86) * 2.3));
      outCol = combined * (compressed / peak);
    }

    // Crisp CRT scanlines when Coarse Terminal ASCII mode (retro = true) is active
    if (u_retro > 0.5) {
      float scan = 0.86 + 0.14 * sin(v_uv.y * u_res.y * 1.5708);
      outCol *= scan;
      float crtVig = clamp(1.0 - dot(vigUV * 0.76, vigUV * 0.76) * 0.22, 0.72, 1.0);
      outCol *= crtVig;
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
      cellW = cols;
      cellH = rows;
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, cellTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    if (fboW !== pw || fboH !== ph) {
      fboW = pw;
      fboH = ph;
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
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: "high-performance",
        preserveDrawingBuffer: false
      });
      if (!gl) return false;

      cellProg = linkProgram(VERT_SRC, CELL_FRAG_SRC);
      rasterProg = linkProgram(VERT_SRC, RASTER_FRAG_SRC);
      blurProg = linkProgram(VERT_SRC, BLUR_FRAG_SRC);
      compProg = linkProgram(VERT_SRC, COMP_FRAG_SRC);

      vao = gl.createVertexArray();
      gl.bindVertexArray(vao);

      // Unit 0: source artwork
      texImage = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texImage);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([6, 3, 6, 255]));

      // Unit 1: bold monospace 24-glyph + 8-glitch ASCII atlas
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

      // Unit 2: tiny cell-grid FBO (NEAREST so glyph indices never interpolate!)
      const cObj = makeFboTexture(2, gl.NEAREST);
      cellFbo = cObj.fbo;
      cellTex = cObj.tex;

      // Unit 3: full-res crisp ASCII FBO
      const sObj = makeFboTexture(3, gl.LINEAR);
      sceneFbo = sObj.fbo;
      sceneTex = sObj.tex;

      // Unit 4: half-res phosphor bloom FBO
      const bObj = makeFboTexture(4, gl.LINEAR);
      bloomFbo = bObj.fbo;
      bloomTex = bObj.tex;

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
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    if (gl) {
      const [cols, rows] = computeGridDims(pw, ph);
      allocateFbos(pw, ph, cols, rows);
    }
  }

  // =========================================================================
  // Pure-ASCII Canvas2D Fallback Renderer (NEVER draws raw pixels!)
  // =========================================================================
  const fallbackEmbers = Array.from({ length: 42 }, (_, i) => ({
    x: (i * 0.137 + 0.07) % 1,
    y: (i * 0.293 + 0.11) % 1,
    ch: [".", ":", "+", "*"][i % 4],
    s: 0.03 + (i % 5) * 0.014,
    p: i * 1.7
  }));

  function renderCanvas2D(dt) {
    if (!ctx2d) return;
    const pw = canvas.width;
    const ph = canvas.height;
    const bgHex = getEffectiveBgHex();
    const accentRgb = hexToRgb01(getEffectiveAccentHex(), "#e6192e");
    const themeObj = getActiveThemeObj();
    const isNative = themeObj.isNativePlate && !state.accentColor;

    ctx2d.fillStyle = bgHex;
    ctx2d.fillRect(0, 0, pw, ph);

    const cols = state.retro ? 132 : 200;
    const cW = pw / cols;
    const cH = cW * 1.44;
    const rows = Math.max(30, Math.floor(ph / cH));

    if (artworkImg && state.imageLoaded && sampleCtx2d) {
      if (sampleCanvas2d.width !== cols || sampleCanvas2d.height !== rows) {
        sampleCanvas2d.width = cols;
        sampleCanvas2d.height = rows;
      }

      const screenAspect = pw / Math.max(1, ph);
      const zoom = clamp(state.scale, 0.8, 1.3) * 1.05;
      let drawW = cols * zoom;
      let drawH = rows * zoom;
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
          const sr = data[idx] / 255;
          const sg = data[idx + 1] / 255;
          const sb = data[idx + 2] / 255;
          const lum = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
          if (lum < 0.055) continue;

          let cr = sr, cg = sg, cb = sb;
          if (!isNative) {
            const redExcess = Math.max(0, sr - 0.5 * (sg + sb));
            const mask = clamp((redExcess - 0.02) / 0.24, 0, 1);
            const ar = clamp(accentRgb[0] * (0.4 + 1.1 * lum), 0, 1);
            const ag = clamp(accentRgb[1] * (0.4 + 1.1 * lum), 0, 1);
            const ab = clamp(accentRgb[2] * (0.4 + 1.1 * lum), 0, 1);
            cr = lum * (1 - mask) + ar * mask;
            cg = lum * (1 - mask) + ag * mask;
            cb = lum * (1 - mask) + ab * mask;
          }

          const gIdx = clamp(Math.floor(Math.pow(lum, 0.9) * (RAMP_COUNT - 1)), 1, RAMP_COUNT - 1);
          ctx2d.fillStyle = `rgb(${Math.round(cr * 255)},${Math.round(cg * 255)},${Math.round(cb * 255)})`;
          ctx2d.fillText(ASCII_RAMP.charAt(gIdx), (c + 0.5) * cW, py);
        }
      }

      const accentHex = getEffectiveAccentHex();
      ctx2d.fillStyle = accentHex;
      for (let i = 0; i < fallbackEmbers.length; i++) {
        const e = fallbackEmbers[i];
        e.y -= dt * e.s * (0.7 + 0.5 * state.intensity);
        e.x -= dt * e.s * 0.35;
        if (e.y < -0.05) { e.y = 1.05; e.x = (e.x + 0.37) % 1; }
        if (e.x < -0.05) e.x = 1.05;
        ctx2d.globalAlpha = clamp((0.45 + 0.45 * Math.sin(animTime * 4 + e.p)) * state.intensity, 0, 1);
        ctx2d.fillText(e.ch, e.x * pw, e.y * ph);
      }
      ctx2d.restore();
    }
  }

  // =========================================================================
  // WebGL2 Ultra-Fast 4-Pass Cell-Grid ASCII + Half-Res Phosphor Bloom
  // =========================================================================
  function renderWebGL2() {
    if (!gl || !cellProg || !rasterProg || !blurProg || !compProg) return;

    const pw = canvas.width;
    const ph = canvas.height;
    const [cols, rows] = computeGridDims(pw, ph);
    allocateFbos(pw, ph, cols, rows);

    const themeObj = getActiveThemeObj();
    const accentRgb = hexToRgb01(getEffectiveAccentHex(), "#e6192e");
    const bgRgb = hexToRgb01(getEffectiveBgHex(), "#060306");
    const isNative = themeObj.isNativePlate && !state.accentColor ? 1.0 : 0.0;

    gl.bindVertexArray(vao);

    // PASS 1: Tiny Cell-Grid FBO (cols x rows — ~34k fragments!)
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
    gl.uniform1f(uCell.u_lightning, fx.lightning);
    gl.uniform1f(uCell.u_emberSurge, fx.emberSurge);
    gl.uniform1f(uCell.u_shimmer, fx.shimmer);
    gl.uniform1f(uCell.u_eclipse, fx.eclipse);
    gl.uniform1f(uCell.u_texReady, state.imageLoaded ? 1.0 : 0.0);
    gl.uniform1f(uCell.u_rampCount, RAMP_COUNT);
    gl.uniform1f(uCell.u_atlasCount, ATLAS_COUNT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // PASS 2: Full-Res 2-Tap ASCII Glyph Rasterizer
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
    gl.viewport(0, 0, pw, ph);
    gl.useProgram(rasterProg);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, cellTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, texAtlas);

    gl.uniform1i(uRaster.u_cellTex, 2);
    gl.uniform1i(uRaster.u_atlas, 1);
    gl.uniform2f(uRaster.u_grid, cols, rows);
    gl.uniform1f(uRaster.u_atlasCount, ATLAS_COUNT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // PASS 3: Half-Res 9-Tap Phosphor Bloom Blur
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFbo);
    gl.viewport(0, 0, bloomW, bloomH);
    gl.useProgram(blurProg);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);

    gl.uniform1i(uBlur.u_scene, 3);
    gl.uniform2f(uBlur.u_texel, 1.0 / Math.max(1, pw), 1.0 / Math.max(1, ph));
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // PASS 4: Full-Res Composite to Screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, pw, ph);
    gl.useProgram(compProg);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, bloomTex);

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

    const stiffness = 26.0;
    const damping = 9.5;
    const ax = (cursor.targetX - cursor.x) * stiffness - cursor.vx * damping;
    const ay = (cursor.targetY - cursor.y) * stiffness - cursor.vy * damping;
    cursor.vx += ax * dt;
    cursor.vy += ay * dt;
    cursor.x = clamp(cursor.x + cursor.vx * dt, -1.0, 1.0);
    cursor.y = clamp(cursor.y + cursor.vy * dt, -1.0, 1.0);

    fx.lightning = Math.max(0, fx.lightning - dt * 2.2);
    fx.emberSurge = Math.max(0, fx.emberSurge - dt * 0.45);
    fx.shimmer = Math.max(0, fx.shimmer - dt * 1.9);
    fx.eclipse = Math.max(0, fx.eclipse - dt * 1.4);

    fx.nextAutoLightning -= dt;
    if (fx.nextAutoLightning <= 0) {
      fx.lightning = Math.max(fx.lightning, 0.34 + Math.random() * 0.22);
      fx.nextAutoLightning = 16 + Math.random() * 22;
    }
  }

  function tick(now) {
    const rawDt = (now - lastNow) * 0.001;
    lastNow = now;
    const dt = clamp(rawDt, 0.001, 0.05);

    fpsFrames++;
    fpsAccum += rawDt;
    if (fpsAccum >= 0.5) {
      state.fps = Math.round(fpsFrames / fpsAccum);
      fpsFrames = 0;
      fpsAccum = 0;
    }

    if (!state.paused) {
      stepSimulation(dt);
    }

    if (gl) {
      renderWebGL2();
    } else {
      renderCanvas2D(state.paused ? 0 : dt);
    }

    if (state.imageLoaded && !firstFrameSent) {
      notifyFirstFrame();
    }

    requestAnimationFrame(tick);
  }

  function loadArtwork() {
    const img = new Image();
    img.decoding = "async";
    img.onload = function () {
      artworkImg = img;
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        artworkAspect = img.naturalWidth / img.naturalHeight;
      }
      uploadTexture(img);
      state.imageLoaded = true;
      if (gl) renderWebGL2();
      else renderCanvas2D(0);
      notifyFirstFrame();
    };
    img.onerror = function () {
      if (img.src.endsWith(".jpg")) {
        img.src = "assets/dark-knight.png";
      } else {
        notifyFirstFrame();
      }
    };
    img.src = "assets/dark-knight.jpg";
    setTimeout(notifyFirstFrame, 450);
  }

  // =========================================================================
  // Public Unified API (window.AsciiEye)
  // =========================================================================
  function setTheme(name) {
    let key = typeof name === "string" ? name.trim().toLowerCase() : "crimson";
    if (key === "cyber") key = "frost";
    if (!THEMES[key]) key = "crimson";
    state.theme = key;
    syncBodyBg();
  }

  function setAccentColor(hex) {
    state.accentColor = normalizeHex(hex);
  }

  function setBgColor(hex) {
    state.bgColor = normalizeHex(hex);
    syncBodyBg();
  }

  function setScale(val) {
    const n = parseFloat(val);
    if (!isNaN(n)) state.scale = clamp(n, 0.8, 1.3);
  }

  function setRetro(flag) {
    state.retro = flag === true || flag === 1 || flag === "1" || flag === "true";
  }

  function setIntensity(val) {
    const n = parseFloat(val);
    if (!isNaN(n)) state.intensity = clamp(n, 0.4, 1.5);
  }

  function setPaused(flag) {
    state.paused = Boolean(flag);
  }

  function setCursor(nx, ny) {
    const x = parseFloat(nx);
    const y = parseFloat(ny);
    if (isFinite(x)) cursor.targetX = clamp(x, 0.0, 1.0) * 2.0 - 1.0;
    if (isFinite(y)) cursor.targetY = clamp(y, 0.0, 1.0) * 2.0 - 1.0;
  }

  function triggerRage() {
    fx.lightning = 1.0;
    fx.emberSurge = 1.0;
    setTimeout(() => {
      if (!state.paused) fx.lightning = Math.max(fx.lightning, 0.65);
    }, 150);
  }

  function triggerGlitch() {
    fx.shimmer = 1.0;
    fx.lightning = Math.max(fx.lightning, 0.55);
    fx.emberSurge = Math.max(fx.emberSurge, 0.6);
  }

  function triggerBlink() {
    fx.eclipse = 1.0;
    fx.lightning = Math.max(fx.lightning, 0.42);
    fx.emberSurge = Math.max(fx.emberSurge, 0.45);
  }

  function getState() {
    const [cols, rows] = computeGridDims(canvas.width || width, canvas.height || height);
    return {
      wallpaperId: "knight",
      strictAscii: true,
      cols: cols,
      rows: rows,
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
      fps: state.fps,
      renderer: state.renderer,
      imageLoaded: state.imageLoaded,
      width: width,
      height: height
    };
  }

  window.AsciiEye = {
    setCursor: setCursor,
    setTheme: setTheme,
    setEyeColor: setAccentColor,
    setAccentColor: setAccentColor,
    setBgColor: setBgColor,
    setScale: setScale,
    setRetro: setRetro,
    setIntensity: setIntensity,
    setPaused: setPaused,
    setMode: function () {},
    setHudVisible: function () {},
    setClickToBlink: function () {},
    triggerBlink: triggerBlink,
    triggerGlitch: triggerGlitch,
    triggerRage: triggerRage,
    getState: getState
  };

  function parseQueryParams() {
    const q = new URLSearchParams(window.location.search);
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
    const nx = e.clientX / Math.max(1, window.innerWidth);
    const ny = e.clientY / Math.max(1, window.innerHeight);
    setCursor(nx, ny);
  }, { passive: true });

  window.addEventListener("keydown", function (e) {
    if (e.key === "t" || e.key === "T") {
      const idx = (THEME_ORDER.indexOf(state.theme) + 1) % THEME_ORDER.length;
      state.accentColor = "";
      state.bgColor = "";
      setTheme(THEME_ORDER[idx]);
    } else if (e.key === "p" || e.key === "P") {
      setRetro(!state.retro);
    } else if (e.key === "r" || e.key === "R" || e.key === " ") {
      triggerRage();
    } else if (e.key === "g" || e.key === "G") {
      triggerGlitch();
    }
  });

  window.addEventListener("resize", resize);

  parseQueryParams();
  syncBodyBg();
  if (!initWebGL2()) {
    initCanvas2D();
  }
  resize();
  loadArtwork();
  requestAnimationFrame(tick);
})();
