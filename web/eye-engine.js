(function () {
  "use strict";

  // =========================================================================
  // Constants & Theme Palettes
  // =========================================================================
  var VALID_MODES = ["human", "slit", "auto"];
  var VALID_THEMES = ["crimson", "toxic", "cyber", "amber", "violet"];

  // 24-level monotonic optical-density ASCII ramp (indices 0..23) + 8 cyber-horror glitch scramble glyphs (indices 24..31)
  var ASCII_RAMP = " .'`^,:;-~=+*xvcok#%&8W@";
  var GLITCH_GLYPHS = "/\\|!X01?";
  var ATLAS_CHARS = ASCII_RAMP + GLITCH_GLYPHS;
  var RAMP_COUNT = ASCII_RAMP.length;
  var ATLAS_COUNT = ATLAS_CHARS.length;

  var THEMES = {
    crimson: {
      title: "01 CRIMSON EYE",
      // Strict pure blood-crimson & blazing scarlet with incandescent rose-scarlet highlights (zero orange/yellow drift!)
      dark: [0.52, 0.008, 0.020],
      mid: [0.92, 0.026, 0.044],
      bright: [1.0, 0.110, 0.115],
      sclera: [1.0, 0.44, 0.42],
      spec: [1.0, 0.94, 0.94]
    },
    toxic: {
      title: "02 TOXIC EYE",
      dark: [0.02, 0.44, 0.05],
      mid: [0.08, 0.94, 0.14],
      bright: [0.34, 1.0, 0.22],
      sclera: [0.78, 1.0, 0.52],
      spec: [0.95, 1.0, 0.86]
    },
    cyber: {
      title: "03 CYBER EYE",
      dark: [0.03, 0.20, 0.62],
      mid: [0.04, 0.66, 1.0],
      bright: [0.16, 0.88, 1.0],
      sclera: [0.72, 0.94, 1.0],
      spec: [0.96, 0.99, 1.0]
    },
    amber: {
      title: "04 AMBER EYE",
      dark: [0.56, 0.18, 0.01],
      mid: [1.0, 0.44, 0.03],
      bright: [1.0, 0.68, 0.09],
      sclera: [1.0, 0.88, 0.50],
      spec: [1.0, 0.97, 0.86]
    },
    violet: {
      title: "05 VIOLET EYE",
      dark: [0.38, 0.04, 0.60],
      mid: [0.76, 0.12, 1.0],
      bright: [0.92, 0.34, 1.0],
      sclera: [0.96, 0.76, 1.0],
      spec: [0.99, 0.94, 1.0]
    }
  };

  // =========================================================================
  // Math Helpers
  // =========================================================================
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpVec3(out, a, b, t) {
    out[0] = a[0] + (b[0] - a[0]) * t;
    out[1] = a[1] + (b[1] - a[1]) * t;
    out[2] = a[2] + (b[2] - a[2]) * t;
  }

  function smoothstep(edge0, edge1, x) {
    var t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
  }

  function randRange(lo, hi) {
    return lo + Math.random() * (hi - lo);
  }

  function normalizeHex(val) {
    if (val === null || val === undefined) return "";
    var s = String(val).trim();
    if (!s) return "";
    if (s.charAt(0) === "#") s = s.slice(1);
    if (/^[0-9a-fA-F]{3}$/.test(s)) {
      s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
    }
    if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
    return "#" + s.toLowerCase();
  }

  function hexToRgb01(hex) {
    var h = hex.charAt(0) === "#" ? hex.slice(1) : hex;
    return [
      parseInt(h.slice(0, 2), 16) / 255.0,
      parseInt(h.slice(2, 4), 16) / 255.0,
      parseInt(h.slice(4, 6), 16) / 255.0
    ];
  }

  function rgb01ToHex(rgb) {
    function ch(v) {
      var n = clamp(Math.round(v * 255), 0, 255);
      return (n < 16 ? "0" : "") + n.toString(16);
    }
    return "#" + ch(rgb[0]) + ch(rgb[1]) + ch(rgb[2]);
  }

  function rgbToHsv(r, g, b) {
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var d = max - min;
    var h = 0.0;
    var s = max === 0 ? 0.0 : d / max;
    var v = max;
    if (d !== 0) {
      if (max === r) {
        h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      } else if (max === g) {
        h = ((b - r) / d + 2) / 6;
      } else {
        h = ((r - g) / d + 4) / 6;
      }
    }
    return [h, s, v];
  }

  function hsvToRgb(h, s, v) {
    h = ((h % 1.0) + 1.0) % 1.0;
    s = clamp(s, 0.0, 1.0);
    v = clamp(v, 0.0, 1.0);
    var i = Math.floor(h * 6);
    var f = h * 6 - i;
    var p = v * (1 - s);
    var q = v * (1 - f * s);
    var t = v * (1 - (1 - f) * s);
    switch (i % 6) {
      case 0: return [v, t, p];
      case 1: return [q, v, p];
      case 2: return [p, v, t];
      case 3: return [p, q, v];
      case 4: return [t, p, v];
      default: return [v, p, q];
    }
  }

  // Derive a vivid, hue-accurate 5-stop eye palette from any #RRGGBB hex color
  function deriveCustomPalette(hex) {
    var rgb = hexToRgb01(hex);
    var hsv = rgbToHsv(rgb[0], rgb[1], rgb[2]);
    var h = hsv[0];
    var s = hsv[1];
    var v = hsv[2];

    var isAchromatic = s < 0.14;
    if (isAchromatic) {
      // Ice white / bone / ghost silver — crisp contrast across all 5 stops
      var tintS = clamp(s, 0.0, 0.14);
      var peakV = clamp(Math.max(v, 0.84), 0.84, 1.0);
      return {
        title: "CUSTOM " + hex.toUpperCase(),
        dark: hsvToRgb(h, clamp(tintS * 1.3, 0.0, 0.18), peakV * 0.42),
        mid: hsvToRgb(h, tintS, peakV * 0.82),
        bright: hsvToRgb(h, tintS * 0.75, peakV * 0.96),
        sclera: hsvToRgb(h, tintS * 0.45, 1.0),
        spec: [1.0, 1.0, 1.0]
      };
    }

    // Vivid chromatic pick: keep exact hue, boost low-value picks so they glow like phosphor,
    // and separate dark/mid/bright/sclera/spec cleanly so veins, iris crypts & highlights pop!
    var effS = clamp(Math.max(s, 0.74), 0.74, 1.0);
    var baseV = clamp(Math.max(v, 0.78), 0.78, 1.0);
    // Subtle warm/bright sclera tint so vivid mid-hue iris & dark veins stand out crisply
    var scleraS = clamp(effS * 0.44, 0.22, 0.56);
    var brightS = clamp(effS * 0.85, 0.58, 0.94);

    return {
      title: "CUSTOM " + hex.toUpperCase(),
      dark: hsvToRgb(h, clamp(effS * 1.05, 0.0, 1.0), clamp(baseV * 0.52, 0.34, 0.56)),
      mid: hsvToRgb(h, effS, clamp(baseV * 0.95, 0.76, 0.98)),
      bright: hsvToRgb(h, brightS, 1.0),
      sclera: hsvToRgb(h, scleraS, 1.0),
      spec: hsvToRgb(h, clamp(effS * 0.09, 0.0, 0.12), 1.0)
    };
  }

  // =========================================================================
  // WebGL2 Shaders
  // =========================================================================
  var VERTEX_SHADER_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
out vec2 v_uv;
void main() {
  vec2 p = POS[gl_VertexID];
  v_uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

  var FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform vec2 u_resolution;
uniform vec2 u_grid;
uniform float u_time;
uniform vec2 u_gaze;
uniform float u_blink;
uniform float u_slit;
uniform float u_dilation;
uniform float u_scale;
uniform float u_pulse;
uniform float u_squint;
uniform float u_morphBurst;
uniform float u_glitch;
uniform float u_glitchSeed;
uniform float u_slitFlash;
uniform float u_rage;
uniform vec2 u_shake;

uniform vec3 u_colDark;
uniform vec3 u_colMid;
uniform vec3 u_colBright;
uniform vec3 u_colSclera;
uniform vec3 u_colSpec;

uniform sampler2D u_atlas;
uniform float u_rampCount;
uniform float u_atlasCount;
uniform float u_emberIntensity;

// --- Fast Procedural Noise ---
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.04 + vec2(13.7, 7.3);
    a *= 0.5;
  }
  return v;
}

float ridgedFbm(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    float n = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
    v += a * n * n;
    p = rot * p * 2.12 + vec2(5.1, 11.4);
    a *= 0.48;
  }
  return v;
}

// Seamless 360-degree polar FBM on the iris circle (zero seam at +-PI)
float polarFbm(float ang, float rad, float freqA, float freqR, float seed) {
  vec2 ring = vec2(cos(ang), sin(ang)) * freqA;
  return fbm3(ring + vec2(rad * freqR + seed, seed * 1.37 - rad * freqR * 0.5));
}

// Pure scarlet-crimson ramp for eyelids, iris & reptilian fire (strictly RED/SCARLET — zero orange/yellow drift!)
vec3 scarletRamp(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.0);
  vec3 c1 = u_colDark * 0.46;
  vec3 c2 = u_colDark;
  vec3 c3 = u_colMid;
  vec3 c4 = u_colBright;
  vec3 c5 = mix(u_colBright, u_colSclera, 0.36);

  vec3 col = mix(c0, c1, smoothstep(0.00, 0.14, t));
  col = mix(col, c2, smoothstep(0.14, 0.36, t));
  col = mix(col, c3, smoothstep(0.36, 0.66, t));
  col = mix(col, c4, smoothstep(0.66, 0.90, t));
  col = mix(col, c5, smoothstep(0.90, 1.00, t));
  return col;
}

// Sclera luminance ramp: deep blood-crimson shadows -> blazing scarlet midtones -> luminous rose-white lit core!
vec3 scleraRamp(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c1 = u_colDark * 0.78;
  vec3 c2 = u_colMid;
  vec3 c3 = u_colBright;
  vec3 c4 = u_colSclera;
  vec3 c5 = mix(u_colSclera, u_colSpec, 0.64);

  vec3 col = mix(vec3(0.0), c1, smoothstep(0.00, 0.16, t));
  col = mix(col, c2, smoothstep(0.16, 0.44, t));
  col = mix(col, c3, smoothstep(0.44, 0.68, t));
  col = mix(col, c4, smoothstep(0.68, 0.88, t));
  col = mix(col, c5, smoothstep(0.88, 1.00, t));
  return col;
}

// --- Eyelid Curves (Sleek Intense Predatory Almond Silhouette matching Ref 93ec2c47.jpg & 00:01-00:13) ---
void evalEyelids(float x, out float upperY, out float lowerY, out float uOpen, out float lOpen, out float almondEnv) {
  float W = 1.08;
  float nx = clamp(x / W, -1.0, 1.0);
  float ax = abs(nx);

  // Sleek wide almond silhouette tapering sharply to realistic inner tear-duct (-W) and outer temporal corner (+W)
  float base = max(0.0, 1.0 - pow(ax, 1.78));
  almondEnv = pow(base, 0.72);

  // Human ocular asymmetry: nasal corner (-W) dips gently into caruncle, outer temporal (+W) lifts cleanly
  float cornerTilt = 0.052 * nx - 0.018 * base;
  float medialPeak = 1.0 - 0.105 * nx + 0.042 * exp(-pow((nx + 0.16) / 0.34, 2.0));
  float lowerTilt = 1.0 + 0.090 * nx;

  // Dynamic gaze-follow + expressive focus squint + FURIOUS ANGRY SCOWL (u_rage)
  float angrySlant = u_rage * (-0.175 * smoothstep(0.55, -0.78, nx) - 0.055 + 0.045 * smoothstep(0.18, 0.88, nx));
  float angryLower = u_rage * (0.075 * pow(base, 0.82) + 0.020 * smoothstep(-0.2, 0.7, nx));

  float gazeLiftU = u_gaze.y * (u_gaze.y > 0.0 ? 0.068 : 0.125) - u_squint * 0.032 + angrySlant;
  float gazeLiftL = u_gaze.y * 0.032 + u_squint * 0.022 + angryLower;

  // Upper lid naturally overhangs the top ~16% of the iris & lower lid kisses the bottom (exact ref 00:02-00:13!)
  uOpen = (0.352 + gazeLiftU) * pow(base, 0.72) * medialPeak + cornerTilt;
  lOpen = (-0.278 + gazeLiftL) * pow(base, 0.84) * lowerTilt + cornerTilt;
  // Ensure angry glare never accidentally seals shut when not blinking
  uOpen = max(uOpen, lOpen + 0.160 * pow(base, 0.80));

  // Closed eyelid seam (slightly below center with natural gentle downward arch)
  float seamY = -0.072 - 0.036 * base + cornerTilt;

  // Upper lid drops ~75% of travel, lower lid rises ~25%, sealing cleanly at u_blink = 1
  float b = clamp(u_blink, -0.05, 1.0);
  upperY = mix(uOpen, seamY, b);
  lowerY = mix(lOpen, seamY, max(0.0, b));
}

// --- Fine Organic Branching Sclera Blood Vessels (Crisp Filaments -> Engorged Fury Arteries in Rage!) ---
float evalVeins(vec2 localXY, float irisR) {
  float limbusStart = mix(0.405, 0.34, u_rage);
  float limbusEnd = mix(0.495, 0.43, u_rage);
  float limbusFade = smoothstep(limbusStart, limbusEnd, irisR);
  if (limbusFade <= 0.001) return 0.0;

  // Two-stage domain warp so vessels meander and fork organically like ref 00:02, 00:03, 00:12
  vec2 w1 = vec2(
    fbm3(localXY * 3.8 + vec2(1.7, 3.1)) - 0.5,
    fbm3(localXY * 3.8 + vec2(8.6, 5.2)) - 0.5
  );
  vec2 q = localXY + w1 * 0.21;
  vec2 w2 = vec2(
    fbm3(q * 8.0 + vec2(4.2, 1.3)) - 0.5,
    fbm3(q * 8.0 + vec2(2.9, 9.4)) - 0.5
  );
  vec2 qFine = q + w2 * 0.07;

  // Crisp primary crimson vessels fanning inward from inner & outer corners
  vec2 dLeft = q - vec2(-1.10, -0.03);
  vec2 dRight = q - vec2(1.10, 0.025);
  float angL = atan(dLeft.y, dLeft.x);
  float angR = atan(dRight.y, dRight.x);

  // Keep vessels sharp filamentous channels even in rage (never flooding entire sclera into solid black!)
  float trunkExp = mix(11.0, 6.8, u_rage);
  float forkExp = mix(13.5, 8.2, u_rage);
  float trunkL = pow(max(0.0, 1.0 - abs(sin(angL * 4.4 + fbm3(q * 4.2) * 4.6))), trunkExp);
  float trunkR = pow(max(0.0, 1.0 - abs(sin(angR * 4.2 + fbm3(q * 4.1 + 3.7) * 4.6))), trunkExp);

  // Secondary bifurcating tributaries
  float forkL = pow(max(0.0, 1.0 - abs(sin(angL * 9.5 + fbm3(qFine * 6.4 + 1.5) * 4.2))), forkExp);
  float forkR = pow(max(0.0, 1.0 - abs(sin(angR * 9.2 + fbm3(qFine * 6.2 + 5.8) * 4.2))), forkExp);

  float sideMaskL = smoothstep(0.24 + 0.14 * u_rage, -0.14, localXY.x);
  float sideMaskR = smoothstep(-0.24 - 0.14 * u_rage, 0.14, localXY.x);
  float vessels = (trunkL * 1.25 + forkL * 0.85) * sideMaskL + (trunkR * 1.25 + forkR * 0.85) * sideMaskR;

  // Fine branching capillary web (crisp ridged filaments, keeping bright sclera islands clearly visible!)
  float cap1 = pow(clamp(ridgedFbm(qFine * 6.5 + vec2(3.2, 1.7)), 0.0, 1.0), mix(4.2, 3.0, u_rage));
  float cap2 = pow(clamp(ridgedFbm(qFine * 13.0 + vec2(8.4, 6.1)), 0.0, 1.0), mix(5.4, 3.8, u_rage));
  float rageCap = u_rage * pow(clamp(ridgedFbm(qFine * 11.5 + vec2(u_time * 0.28, -u_time * 0.20)), 0.0, 1.0), 3.6) * 0.72;

  float cornerBoost = smoothstep(0.42, 0.84, irisR);
  float capWeight = mix(0.40 + 0.52 * cornerBoost, 0.68 + 0.28 * cornerBoost, u_rage);
  float total = (vessels * (1.15 + 0.35 * u_rage) + (cap1 * 0.66 + cap2 * 0.42) * capWeight + rageCap) * limbusFade;
  return clamp(total, 0.0, 1.0);
}

// --- Evaluate Eye Color (rgb) + True Optical ASCII Density (a) + Pupil Occlusion (out) ---
vec4 evalEye(vec2 p, float cellHash, out float pupilOcc) {
  pupilOcc = 0.0;
  float W = 1.08;
  float nx = clamp(p.x / W, -1.0, 1.0);

  float upperY, lowerY, uOpen, lOpen, almondEnv;
  evalEyelids(p.x, upperY, lowerY, uOpen, lOpen, almondEnv);

  // Horizontal bounds of pointed almond opening
  float horizDist = W - abs(p.x);
  float dTop = upperY - p.y;
  float dBot = p.y - lowerY;
  float apertureDist = min(min(dTop, dBot), horizDist * 0.72);
  float openMask = smoothstep(0.0, 0.015, apertureDist) * (1.0 - smoothstep(0.95, 1.0, u_blink));

  // -----------------------------------------------------------------------
  // 1. EYEBALL INTERIOR (3D Spherical Projection)
  // -----------------------------------------------------------------------
  vec3 eyeCol = vec3(0.0);
  float eyeDen = 0.0;
  if (openMask > 0.001) {
    float R_ball = 1.04;
    vec2 sp = p / R_ball;
    float r2 = dot(sp, sp);
    float z = sqrt(max(0.05, 1.0 - min(0.95, r2)));
    vec3 N_eye = normalize(vec3(sp.x, sp.y, z));

    // Rotate eyeball normal inversely by gaze yaw & pitch -> true 3D foreshortening
    float yaw = u_gaze.x * 0.56;
    float pitch = u_gaze.y * 0.36;

    float cy = cos(-yaw), sy = sin(-yaw);
    float cp = cos(-pitch), spitch = sin(-pitch);

    vec3 rotY = vec3(
      N_eye.x * cy + N_eye.z * sy,
      N_eye.y,
      -N_eye.x * sy + N_eye.z * cy
    );
    vec3 localN = vec3(
      rotY.x,
      rotY.y * cp + rotY.z * spitch,
      -rotY.y * spitch + rotY.z * cp
    );

    vec2 irisP = localN.xy;
    float irisR = length(irisP);
    float irisAng = atan(irisP.y, irisP.x);

    // Effective slit factor blends auto/slit mode with rare eerie slit-flicker glitch micro-flashes
    float effSlit = clamp(max(u_slit, u_slitFlash), 0.0, 1.0);

    // --- 3D SPHERICAL SCLERA (Dramatic curved lighting: deep crimson corners -> glowing rose-scarlet core!) ---
    vec3 lightDir = normalize(vec3(-0.08, 0.12, 0.99));
    float ndl = clamp(dot(N_eye, lightDir), 0.0, 1.0);
    float edgeShade = smoothstep(0.05, 0.84, z);
    float scleraMottle = 0.86 + 0.22 * fbm3(irisP * 4.4 + vec2(2.3, 6.1));

    // Broad glowing sclera spherical bulge peaking cleanly on the exposed side (matching ref 00:02, 00:03, 00:12!)
    float coreLight = pow(ndl * edgeShade, 1.30);
    float scleraVal = clamp((0.34 + 0.72 * coreLight) * scleraMottle, 0.0, 0.98);
    // Reptilian mode deepens sclera contrast so the huge blazing red iris dominates (ref 00:08-00:10)
    float scleraFinalVal = mix(scleraVal, scleraVal * 0.74 + 0.06 * u_pulse, effSlit * 0.62);
    vec3 scleraBase = scleraRamp(scleraFinalVal);
    float scleraDen = clamp(mix(0.30, 0.94, scleraFinalVal), 0.18, 0.95);

    // BLOODSHOT FLOODING DURING RAGE: vivid blazing arterial crimson sclera (stays bright & furious, NEVER black!)
    if (u_rage > 0.005) {
      float floodPulse = 0.94 + 0.16 * sin(u_time * 9.5 + irisR * 6.0);
      vec3 bloodFloodCol = mix(u_colMid * 0.96, u_colBright * 1.15, clamp(coreLight * 0.85 + 0.18 * scleraMottle, 0.0, 1.0)) * floodPulse;
      scleraBase = mix(scleraBase, bloodFloodCol, clamp(u_rage * 0.80, 0.0, 0.82));
      scleraDen = mix(scleraDen, clamp(0.62 + 0.34 * coreLight * floodPulse, 0.54, 0.95), u_rage * 0.78);
    }

    // Fleshy crimson inner tear duct (caruncle) + plica fold tucked into nasal corner (p.x < -0.78)
    float caruncleMask = smoothstep(-0.78, -1.04, p.x) * exp(-pow((p.y + 0.044) / 0.095, 2.0));
    float plicaRidge = exp(-pow((p.x + 0.82) / 0.028, 2.0)) * exp(-pow((p.y + 0.032) / 0.13, 2.0));
    vec3 caruncleCol = mix(u_colDark * 0.78, u_colMid * 0.96, 0.5 + 0.5 * vnoise(p * 16.0));
    float cMix = clamp(caruncleMask * 0.82 + plicaRidge * 0.40, 0.0, 0.86);
    scleraBase = mix(scleraBase, caruncleCol, cMix);
    scleraDen = mix(scleraDen, 0.48, cMix * 0.65);

    // Organic branching bloodshot veins + pulsing capillary throb moving with 3D eyeball
    float veins = evalVeins(irisP, irisR);
    float rageThrob = u_rage * (0.18 + 0.14 * sin(u_time * 13.0));
    float veinPulse = 0.96 + 0.16 * u_pulse + 0.36 * effSlit + 0.12 * u_glitch + rageThrob;
    float veinBlend = clamp(veins * (0.90 + 0.12 * u_rage) * veinPulse, 0.0, 0.90);
    // Rich dark arterial crimson veins (distinct dark channels popping sharply against glowing sclera!)
    vec3 veinCol = mix(u_colDark * 0.42, u_colMid * 0.68, 0.32 + 0.24 * (1.0 - veins));
    veinCol = mix(veinCol, u_colDark * 0.36, u_rage * 0.60 + effSlit * 0.30);
    vec3 scleraCol = mix(scleraBase, veinCol, veinBlend);
    scleraDen = mix(scleraDen, mix(0.34, 0.26, u_rage * 0.45 + effSlit * 0.45), veinBlend * 0.78);

    // --- PUPIL GEOMETRY (Computed before iris so human iris fibers stretch elastically from real pupil rim!) ---
    float rageTremor = u_rage * (0.007 * sin(u_time * 39.0) + 0.004 * cos(u_time * 63.0));
    float R_pupil = max(0.066, 0.172 * u_dilation * mix(1.0, 0.54, u_rage) + rageTremor);
    float dCircle = irisR - R_pupil;

    // Razor-sharp narrow lancet reptilian vertical slit sitting cleanly INSIDE the massive blazing iris (ref 00:08-00:10!)
    float slitH = 0.300 * (0.91 + 0.09 * u_dilation);
    float slitW = max(0.015, 0.036 * (0.76 + 0.26 * u_dilation) * mix(1.0, 0.56, u_rage) + rageTremor * 0.35);
    float syNorm = clamp(abs(irisP.y) / slitH, 0.0, 1.0);
    float halfW = slitW * pow(max(0.0, 1.0 - syNorm * syNorm), 1.55);
    float dxSlit = abs(irisP.x) - halfW;
    float dySlit = abs(irisP.y) - slitH;
    float dSlit = (dySlit > 0.0)
      ? length(vec2(abs(irisP.x), dySlit))
      : max(dxSlit, dySlit * 0.35);

    float dPupil = mix(dCircle, dSlit, smoothstep(0.0, 1.0, effSlit));

    // --- IRIS (Expands massively in reptilian mode so lids clip top & bottom just like ref 00:08-00:10!) ---
    float R_iris = mix(0.415, 0.505, effSlit);
    float rn = irisR / R_iris;
    float irisMask = 1.0 - smoothstep(0.956, 1.010, rn);

    // Normalized radial coordinate from pupil edge (0.0) to limbus (1.0)
    float rnSpan = clamp((irisR - R_pupil * 0.94) / max(0.06, R_iris - R_pupil * 0.94), 0.0, 1.0);

    // --- HYPER-DETAILED REFERENCE HUMAN IRIS (Bold Irregular Dark Radial Crypt Canyons + Jagged Collarette + Blazing Scarlet Spokes!) ---
    float morphSwirl = (u_morphBurst + u_slitFlash * 0.55) * (1.25 - rn * 0.7) * 0.85;
    float warpLow = (polarFbm(irisAng, rnSpan, 2.0, 1.0, 2.1) - 0.5) * 0.42;
    float warpMed = (polarFbm(irisAng, rnSpan, 4.8, 1.5, 11.4) - 0.5) * 0.18;
    float a = irisAng + warpLow + warpMed + morphSwirl;

    // Multi-scale polar stromal bundles
    float bundleWide  = polarFbm(a, rnSpan * 0.20, 3.8, 0.35, 7.3);
    float bundleMed   = polarFbm(a, rnSpan * 0.35, 8.8, 0.65, 19.4);
    float bundleFine  = polarFbm(a, rnSpan * 0.60, 18.0, 1.05, 31.7);
    float bundleMicro = polarFbm(a, rnSpan * 0.85, 34.0, 1.55, 67.2);

    // Bold primary radial trabecular ridges + finer fibrous filaments (matching ref 00:02, 00:03, 00:07, 00:13!)
    float majorRib = 0.5 + 0.5 * cos(a * 15.0 + bundleWide * 5.2 + sin(rnSpan * 4.5) * 0.32);
    float medRib   = 0.5 + 0.5 * cos(a * 29.0 - bundleMed * 4.4 + rnSpan * 2.2);
    float fineRib  = 0.5 + 0.5 * cos(a * 58.0 + bundleFine * 4.8);
    float spokeFibers = clamp(
      pow(majorRib, 0.72) * 0.50 + pow(medRib, 0.82) * 0.28 + fineRib * 0.14 + smoothstep(0.28, 0.80, bundleMicro) * 0.18,
      0.0, 1.0
    );

    // Subtle living luminous shimmer gliding along the radial iris fibers
    float fiberShimmer = (0.5 + 0.5 * sin(irisAng * 3.0 - u_time * 1.15 + rnSpan * 5.0 + bundleWide * 2.6))
      * (0.65 + 0.35 * sin(irisAng * 7.0 + u_time * 0.85))
      * spokeFibers;

    // SHARP, BOLD, IRREGULAR RADIAL STROMAL CRYPT CANYONS carving crisp dark wedges into a BLAZING SCARLET iris (ref 00:02, 00:03, 00:07, 00:13!)
    float canyonMod = smoothstep(0.25, 0.78, bundleWide * 0.65 + bundleMed * 0.35);
    float deepTrough1 = pow(clamp(1.0 - majorRib, 0.0, 1.0), 3.15);
    float deepTrough2 = pow(clamp(1.0 - medRib, 0.0, 1.0), 3.85);
    float ridgeFissure = pow(clamp(1.0 - abs(polarFbm(a, rnSpan * 0.16, 4.6, 0.28, 42.1) * 2.0 - 1.0), 0.0, 1.0), 4.2);

    // Primary bold radial clefts cutting inward from the limbus toward the scalloped collarette while preserving bright blazing trabecular spokes!
    float outerCryptEnv = smoothstep(0.24 + 0.16 * bundleWide, 0.44 + 0.16 * bundleWide, rnSpan);
    float outerCanyons = outerCryptEnv * smoothstep(0.30, 0.74, deepTrough1 * (0.85 + 0.38 * canyonMod) + ridgeFissure * 0.34);
    float midCanyons = smoothstep(0.18, 0.36, rnSpan) * (1.0 - smoothstep(0.76, 0.94, rnSpan))
      * smoothstep(0.40, 0.80, deepTrough2 * 0.82 + (1.0 - bundleMed) * 0.30);
    float ruffNotches = exp(-pow((rnSpan - 0.08) / 0.065, 2.0)) * pow(clamp(1.0 - medRib, 0.0, 1.0), 2.8) * 0.42;
    float cryptCut = clamp(outerCanyons * 0.88 + midCanyons * 0.54 + ruffNotches, 0.0, 0.84);

    // Delicate concentric contraction furrows in outer third of iris
    float furrow1 = exp(-pow((rnSpan - 0.62 - 0.04 * (bundleWide - 0.5)) / 0.017, 2.0)) * smoothstep(0.42, 0.78, bundleMed);
    float furrow2 = exp(-pow((rnSpan - 0.77 + 0.035 * (bundleMed - 0.5)) / 0.015, 2.0)) * smoothstep(0.46, 0.80, bundleWide);
    float furrows = clamp((furrow1 + furrow2 * 0.82) * 0.34, 0.0, 0.38);

    // Iconic bright scalloped collarette ring encircling the pupil (exact ref 00:03, 00:07, 00:13!)
    float colRadius = 0.22 + 0.082 * (bundleWide - 0.5) + 0.040 * (bundleMed - 0.5);
    float collarette = exp(-pow((rnSpan - colRadius) / 0.115, 2.0)) * (0.82 + 0.48 * majorRib);
    float colFlecks = exp(-pow((rnSpan - colRadius) / 0.040, 2.0)) * smoothstep(0.48, 0.86, bundleMicro * (0.55 + 0.68 * majorRib));

    // Crisp feathered dark limbal ring framing the outer iris
    float limbalStart = 0.85 + 0.044 * (bundleWide - 0.5) - 0.048 * deepTrough1;
    float limbalDark = smoothstep(limbalStart, 0.985, rn);

    // 3D optical concave iris bowl illumination (brightest on lower-right opposite upper-left catchlight!)
    float subLight = smoothstep(-0.38, 0.90, dot(normalize(irisP + vec2(0.0001)), vec2(0.48, -0.56))) * (1.0 - limbalDark);

    // Blazing scarlet-crimson iris ridges contrasting dramatically against crisp dark radial crypts (full rich ASCII range!)
    float rageIrisWave = u_rage * (0.16 + 0.14 * (0.5 + 0.5 * sin(rn * 18.0 - u_time * 13.0 + bundleWide * 4.0)));
    float irisBaseVal = 0.64 + 0.38 * spokeFibers + 0.36 * collarette + 0.22 * subLight + 0.14 * fiberShimmer + 0.16 * u_morphBurst + rageIrisWave;
    float irisVal = clamp(
      irisBaseVal
      * (1.0 - 0.82 * cryptCut)
      * (1.0 - furrows)
      * mix(1.0, 0.06, limbalDark),
      0.0, 1.0
    );
    vec3 humanIris = scarletRamp(irisVal) * (1.10 + 0.20 * ndl + 0.18 * u_rage);
    float humanIrisDen = clamp(irisVal * 0.98 + colFlecks * 0.14, 0.0, 0.99);
    // Luminous scarlet-rose micro-flecks sparking along the jagged collarette ridge
    vec3 fleckCol = mix(u_colBright * 1.18, u_colSclera, 0.36);
    humanIris = mix(humanIris, max(humanIris, fleckCol), colFlecks * (1.0 - cryptCut) * (0.60 + 0.28 * u_rage));

    // --- FIERCE BLAZING REPTILIAN VERTICAL-SLIT IRIS (Molten Fiery Crimson Orb matching Ref 00:08-00:10!) ---
    float swirlAng = irisAng + 0.18 * sin(rn * 6.5 - u_time * 2.4) + 0.16 * (bundleWide - 0.5) + morphSwirl;
    float flameTurb1 = polarFbm(swirlAng, rn * 1.45 - u_time * 0.52, 4.4, 1.8, 13.7);
    float flameTurb2 = polarFbm(swirlAng, rn * 2.80 - u_time * 0.78, 10.2, 2.4, 27.3);
    float reptSpokes = 0.5 + 0.5 * cos(irisAng * 26.0 + flameTurb1 * 4.8);
    float reptScales = ridgedFbm(vec2(irisP.x * 15.0, irisP.y * 10.0 - u_time * 0.25) + vec2(flameTurb1 * 1.3));
    float flameTendrils = smoothstep(0.10, 0.85, flameTurb1 * 0.40 + flameTurb2 * 0.32 + reptSpokes * 0.28 + reptScales * 0.24);

    // Blazing incandescent crimson core radiating from the vertical slit -> rich fiery textured outer limbus!
    float slitLimbal = smoothstep(0.82, 0.995, rn);
    float slitRadialFalloff = 1.0 - 0.22 * pow(clamp(rn, 0.0, 1.0), 1.45);
    float slitVal = clamp(
      (0.78 * slitRadialFalloff + 0.34 * flameTendrils + 0.16 * subLight + 0.16 * u_morphBurst + 0.12 * u_rage)
      * (0.97 + 0.12 * u_pulse)
      * mix(1.0, 0.18, slitLimbal),
      0.0, 1.0
    );
    vec3 slitIris = scarletRamp(clamp(slitVal * 1.08, 0.0, 1.0)) * (1.16 + 0.18 * ndl);
    float slitIrisDen = clamp(0.22 + slitVal * 0.77, 0.0, 0.99);

    vec3 irisCol = mix(humanIris, slitIris, effSlit);
    float irisDen = mix(humanIrisDen, slitIrisDen, effSlit);

    // Hot glowing inner corona hugging the pupil / vertical slit edge
    float innerRingWidth = mix(0.032, 0.052, effSlit);
    float innerJitter = 0.78 + 0.38 * bundleFine;
    float innerRing = exp(-pow(max(0.0, dPupil) / innerRingWidth, 1.40)) * smoothstep(-0.004, 0.008, dPupil);
    vec3 coronaCol = mix(u_colBright * 1.18, mix(u_colBright, u_colSclera, 0.42) * 1.20, effSlit);
    float coronaAmt = innerRing * mix(0.46 * innerJitter, 0.92, effSlit) * (0.92 + 0.14 * u_pulse);
    irisCol = mix(irisCol, max(irisCol, coronaCol), coronaAmt);
    irisDen = max(irisDen, coronaAmt * 0.98);

    // Pitch-black pupil / vertical slit interior (keep pitch-black even on custom colored backgrounds!)
    float pupilMask = 1.0 - smoothstep(-0.004, 0.007, dPupil);
    irisCol = mix(irisCol, vec3(0.0), pupilMask);
    irisDen *= (1.0 - pupilMask);
    pupilOcc = pupilMask * irisMask * openMask;

    // Composite iris over sclera
    eyeCol = mix(scleraCol, irisCol, irisMask);
    eyeDen = mix(scleraDen, irisDen, irisMask);

    // --- CRISP STUDIO WINDOW 2x2 CATCHLIGHT + PINPOINT GLINT (Ref 93ec2c47.jpg, 00:03, 00:12, 00:13) ---
    float humanSpecFade = 1.0 - smoothstep(0.08, 0.65, effSlit);
    if (humanSpecFade > 0.001) {
      vec2 specP = irisP - vec2(-0.125, 0.118) + u_gaze * 0.020;
      vec2 spRot = mat2(0.960, -0.280, 0.280, 0.960) * specP;
      // Gentle corneal dome barrel curvature
      spRot.y -= spRot.x * spRot.x * 0.72;
      vec2 boxDist = abs(spRot) - vec2(0.068, 0.050);
      float mainBox = 1.0 - smoothstep(0.0, 0.009, max(boxDist.x, boxDist.y));
      // Subtle clean bright mullions (keep >= 0.64 so it reads as a crisp bright softbox window, never dark broken gaps!)
      float hMullion = mix(0.62, 1.0, smoothstep(0.002, 0.008, abs(spRot.y - 0.004)));
      float vMullion = mix(0.72, 1.0, smoothstep(0.002, 0.008, abs(spRot.x)));
      float specMain = mainBox * hMullion * vMullion;

      // Iconic crisp secondary pinpoint glint near upper-right edge of pupil (ref 00:12, 00:13!)
      vec2 pinPos = irisP - vec2(0.115, 0.062) + u_gaze * 0.015;
      float pinDot = exp(-dot(pinPos, pinPos) * 1900.0);
      float pinLower = exp(-dot(irisP - vec2(0.160, -0.115), irisP - vec2(0.160, -0.115)) * 1200.0);

      float specTotal = clamp((specMain * 0.98 + pinDot * 0.90 + pinLower * 0.42) * humanSpecFade, 0.0, 1.0);
      specTotal *= (1.0 - smoothstep(0.38, 0.45, irisR));
      vec3 catchCol = mix(u_colSclera, u_colSpec, 0.86);
      eyeCol = mix(eyeCol, catchCol, specTotal);
      eyeDen = max(eyeDen, specTotal * 0.99);
    }

    // --- SLEEK SUBTLE UPPER-SLIT CORNEAL GLINT IN REPTILIAN MODE (Matching Ref 00:08 & 00:09!) ---
    if (effSlit > 0.08) {
      vec2 rSpecP = irisP - vec2(-0.018, 0.118) + u_gaze * 0.016;
      vec2 rRot = mat2(0.98, -0.18, 0.18, 0.98) * rSpecP;
      // Sleek curved crescent/bar glint right at the top-left of the vertical slit (NO bulky square patch!)
      vec2 rBar = abs(rRot) - vec2(0.026, 0.010);
      float reptGlint = 1.0 - smoothstep(0.0, 0.007, max(rBar.x, rBar.y));
      float reptPin = exp(-dot(irisP - vec2(0.036, -0.065), irisP - vec2(0.036, -0.065)) * 2800.0);
      float rSpec = clamp((reptGlint * 0.92 + reptPin * 0.45) * smoothstep(0.08, 0.65, effSlit), 0.0, 1.0);
      vec3 rCatchCol = mix(u_colSclera, u_colSpec, 0.88);
      eyeCol = mix(eyeCol, rCatchCol, rSpec);
      eyeDen = max(eyeDen, rSpec * 0.98);
    }

    // --- DELICATE LOWER-EYELID WATERLINE WET MENISCUS GLINT ---
    float meniscusLine = exp(-pow((dBot - 0.014) / 0.008, 2.0)) * smoothstep(0.14, 0.45, horizDist);
    float meniscusShimmer = 0.55 + 0.45 * sin(p.x * 12.0 - u_time * 1.4 + u_gaze.x * 4.0);
    float meniscusMask = meniscusLine * meniscusShimmer * (0.36 + 0.44 * smoothstep(0.25, 0.95, 1.0 - abs(nx))) * (1.0 - effSlit * 0.42);
    eyeCol = mix(eyeCol, mix(u_colSclera, u_colSpec, 0.55), clamp(meniscusMask * 0.48, 0.0, 0.52));
    eyeDen = max(eyeDen, meniscusMask * 0.72);

    // --- ANATOMICAL UPPER-EYELID CAST SHADOW + SUBTLE EYELASH TICKS + CORNER AO ---
    float upperAO = smoothstep(0.0, 0.145, dTop);
    float lashTickNoise = 0.5 + 0.5 * sin(p.x * 64.0 + fbm3(vec2(p.x * 11.0, 1.7)) * 4.5);
    float lashFringe = (1.0 - smoothstep(0.0, 0.042, dTop)) * smoothstep(0.34, 0.82, lashTickNoise) * (1.0 - max(0.0, u_blink));
    float lowerAO = smoothstep(0.0, 0.022, dBot);
    float cornerAO = smoothstep(0.0, 0.16, horizDist);
    float totalAO = mix(0.12, 1.0, pow(upperAO, 0.84)) * (1.0 - 0.50 * lashFringe) * mix(0.74, 1.0, lowerAO) * mix(0.22, 1.0, cornerAO);
    eyeCol *= totalAO;
    eyeDen *= mix(0.35, 1.0, totalAO);
  }

  // -----------------------------------------------------------------------
  // 2. HYPER-DETAILED ANATOMICAL SCULPTED EYELIDS, ORBITAL CREASE & ORGANIC SKIN STIPPLE
  // -----------------------------------------------------------------------
  vec3 lidCol = vec3(0.0);
  float lidDen = 0.0;
  if (openMask < 0.999) {
    float absX = abs(p.x);
    float socketEnv = smoothstep(W * 1.15, W * 0.36, absX);
    float lidWidthScale = mix(0.24, 1.0, almondEnv);

    // Multi-frequency organic skin texture & dappled ASCII stipple (matching ref 93ec2c47.jpg & 00:01-00:13!)
    float skinNoise = fbm3(p * vec2(4.4, 11.0) + vec2(4.1, 1.9));
    float skinPore  = fbm3(p * vec2(12.5, 22.0) + vec2(9.3, 3.7));
    float skinMicro = vnoise(p * vec2(20.0, 34.0) + vec2(2.7, 8.3));
    float skinGrain = 0.74 + 0.16 * skinPore + 0.09 * sin(p.y * 68.0 + skinNoise * 5.0) + 0.07 * skinMicro;

    // --- UPPER EYELID (Crisp dark lash edge -> pretarsal lid -> crisp narrow orbital crease -> organically dappled hood!) ---
    float dUp = p.y - upperY; // > 0 above upper lid margin
    if (dUp > -0.014) {
      float hoodDepth = mix(0.235 * lidWidthScale + 0.030, 0.44 * (0.45 + 0.55 * almondEnv), max(0.0, u_blink));
      float uT = clamp(dUp / max(0.04, hoodDepth), 0.0, 1.95);

      // Dark lash-line tucked tightly along upper eyelid margin
      float lashLine = smoothstep(0.006, 0.026, dUp);

      // Subtle shaded pretarsal skin rim right above the lashes
      float pretarsal = exp(-pow((uT - 0.14) / 0.11, 2.0)) * mix(0.46, 0.88, max(0.0, u_blink));

      // Crisp narrow anatomical orbital crease (NO huge empty black moat!)
      float creasePos = mix(0.32, 0.58, max(0.0, u_blink));
      float creaseDepth = mix(0.76, 0.20, max(0.0, u_blink)) * (0.82 + 0.18 * smoothstep(-0.3, 0.5, nx));
      float creaseGroove = 1.0 - creaseDepth * exp(-pow((uT - creasePos) / 0.072, 2.0));
      float upperMicroFold = 1.0 - 0.24 * (1.0 - max(0.0, u_blink)) * exp(-pow((uT - 0.76) / 0.068, 2.0));

      // Organically sculpted upper hood fading smoothly upward via natural skin texture into pure black
      float hoodRidge = exp(-pow((uT - 0.56) / 0.30, 2.0)) * (1.0 - smoothstep(0.78, 1.38, uT));
      float browStipple = exp(-pow((uT - 1.18) / 0.36, 2.0)) * 0.30 * smoothstep(0.38, 0.82, skinNoise * 0.65 + skinPore * 0.35) * (1.0 - max(0.0, u_blink));

      // Sculpted blazing scarlet upper hood arch (peaking cleanly at #%&8W with rich organic skin texture!)
      float archLight = mix(1.18, 1.28, max(0.0, u_blink)) * (0.54 + 0.58 * almondEnv) * (1.06 - 0.14 * nx) * (1.0 + 0.16 * u_rage);
      float upVal = clamp(((pretarsal + hoodRidge * 0.94) * creaseGroove * upperMicroFold + browStipple) * lashLine * socketEnv * archLight * skinGrain, 0.0, 0.96);

      // Full sculpted glowing scarlet spherical closed-eyelid dome during blink (matches ref 00:00!)
      float blinkDome = max(0.0, u_blink) * exp(-dot((p - vec2(0.0, 0.02)) * vec2(1.04, 2.1), (p - vec2(0.0, 0.02)) * vec2(1.04, 2.1))) * lashLine * smoothstep(-0.01, 0.04, dUp);
      upVal = max(upVal, blinkDome * 0.94 * skinGrain);

      vec3 uCol = scarletRamp(upVal);
      float uAlpha = smoothstep(0.032, 0.15, upVal);
      lidCol = max(lidCol, uCol * uAlpha);
      lidDen = max(lidDen, upVal * uAlpha * 0.94);
    }

    // --- LOWER EYELID (Slim taut lower rim + crisp infraorbital groove + delicate stippled tear-trough like 93ec2c47.jpg!) ---
    float dLo = lowerY - p.y; // > 0 below lower lid margin
    if (dLo > -0.014) {
      float loDepth = 0.150 * lidWidthScale + 0.022;
      float lT = clamp(dLo / max(0.035, loDepth), 0.0, 2.25);

      float lowerLash = smoothstep(0.003, 0.015, dLo);
      float lowerRim = exp(-pow(max(0.0, lT - 0.14) / 0.34, 2.0));
      float underFold = 1.0 - 0.44 * exp(-pow((lT - 0.60) / 0.13, 2.0));
      float lowerSoftFade = 1.0 - smoothstep(0.66, 1.32, lT);

      // Iconic scattered under-eye tear-trough / orbital shadow stipple fading organically into pure black
      float tearTrough = exp(-pow((lT - 1.25) / 0.44, 2.0)) * 0.38 * smoothstep(0.34, 0.78, skinNoise * 0.65 + skinPore * 0.35);

      float loVal = clamp((lowerRim * underFold * lowerSoftFade + tearTrough) * lowerLash * socketEnv * (0.68 + 0.52 * almondEnv) * skinGrain, 0.0, 0.92);
      vec3 lCol = scarletRamp(loVal);
      float lAlpha = smoothstep(0.028, 0.14, loVal);
      lidCol = max(lidCol, lCol * lAlpha);
      lidDen = max(lidDen, loVal * lAlpha * 0.92);
    }

    // Subtle organic crimson corner wrap around nasal tear-duct & outer temporal canthus
    float cornerY = 0.048 * sign(p.x);
    float cornerShade = exp(-pow((absX - W * 0.96) / 0.11, 2.0)) * exp(-pow((p.y - cornerY) / 0.070, 2.0));
    lidCol = max(lidCol, u_colDark * 0.82 * cornerShade * (1.0 - openMask));
    lidDen = max(lidDen, 0.34 * cornerShade * (1.0 - openMask));

    // Organic stippled/dithered ASCII dissipation into #000000 black at dark outer skin fringes
    if (lidDen > 0.008 && lidDen < 0.34) {
      float organicEdge = (cellHash - 0.5) * 0.17 + (skinNoise - 0.5) * 0.10;
      float dither = smoothstep(0.035, 0.31, lidDen + organicEdge);
      lidCol *= dither;
      lidDen *= dither;
    }
  }

  vec3 col = mix(lidCol, eyeCol, openMask);
  float den = mix(lidDen, eyeDen, openMask);

  // Subtle heartbeat/vascular glow modulation across entire eye
  float pulseGain = 0.96 + 0.055 * u_pulse;
  col *= pulseGain;
  den = clamp(den * pulseGain, 0.0, 1.0);

  return vec4(col, den);
}

void main() {
  // Apply smooth organic screen-shake displacement in eye space (0 when calm, seismic tremor during rage!)
  vec2 shakenUV = v_uv + u_shake;
  // Snap to exact ASCII cell coordinates
  vec2 cellPos = shakenUV * u_grid;
  vec2 cellIdx = floor(cellPos);
  vec2 localUV = fract(cellPos);

  // --- CYBER-HORROR / CRT ASCII GLITCH & REPTILIAN DISTORTED SCANLINE DISPLACEMENT ---
  float glitchSlice = 0.0;
  float glitchSpark = 0.0;
  float glitchColShift = 0.0;
  float gTick = floor(u_time * 24.0) + u_glitchSeed * 19.7;
  // Subtle continuous scanline micro-distortion in reptilian mode (matches "DISTORTED" in ref 00:08-00:10!)
  float effGlitch = max(u_glitch, u_slit * 0.24 * (0.55 + 0.45 * sin(u_time * 6.5)));

  if (effGlitch > 0.01) {
    float bandA = floor(cellIdx.y * 0.22);
    float bandB = floor(cellIdx.y * 0.48 + 3.0);
    float rA = hash21(vec2(bandA, gTick));
    float rB = hash21(vec2(bandB, gTick * 1.37 + 7.1));
    float rowNoise = hash21(vec2(cellIdx.y, gTick * 0.83));

    if (rA > 0.87 - 0.14 * effGlitch) {
      float dir = (hash21(vec2(bandA + 13.0, gTick)) > 0.5) ? 1.0 : -1.0;
      glitchColShift += dir * floor(1.5 + 7.0 * effGlitch * hash21(vec2(bandA + 5.0, gTick)));
      glitchSlice = 1.0;
    }
    if (rB > 0.92 - 0.09 * effGlitch) {
      float dir2 = (hash21(vec2(bandB + 29.0, gTick)) > 0.5) ? 1.0 : -1.0;
      glitchColShift += dir2 * floor(1.5 + 4.5 * effGlitch);
      glitchSlice = 1.0;
    }
    if (u_glitch > 0.05 && glitchSlice > 0.5 && rowNoise > 0.72) {
      glitchSpark = u_glitch * (0.45 + 0.55 * hash21(vec2(cellIdx.x * 0.25, gTick)));
    }
  }

  vec2 sampleIdx = vec2(cellIdx.x + glitchColShift, cellIdx.y);
  vec2 cellUV = (sampleIdx + 0.5) / u_grid;

  float aspect = u_resolution.x / max(1.0, u_resolution.y);
  // Responsive fit so eye stays centered & well-proportioned on 16:9, 21:9, or narrow windows (~12.5% sleeker default footprint)
  float fit = min(1.0, aspect / 1.42) * 0.875;
  vec2 p = (cellUV - 0.5) * 2.0;
  p.x *= aspect;
  p /= max(0.25, fit * u_scale);

  float cellHash = hash21(sampleIdx);
  float pupilOcc = 0.0;
  vec4 eyeRes = evalEye(p, cellHash, pupilOcc);
  vec3 col = eyeRes.rgb;
  float energy = eyeRes.a;

  // --- SUBTLE CRT VERTICAL SCANLINE SIGNAL SWEEP ---
  float scanPos = 1.0 - fract(u_time * 0.145);
  float scanDist = abs(v_uv.y - scanPos);
  float scanBar = exp(-pow(scanDist / 0.042, 2.0));
  float eyePresence = smoothstep(0.04, 0.22, energy);
  col += (u_colMid * 0.10 + u_colBright * 0.04) * scanBar * eyePresence * (0.60 + 2.0 * u_glitch);
  energy = clamp(energy + scanBar * eyePresence * 0.05, 0.0, 1.0);

  // Apply crisp hot scarlet-white edge spark inside active horizontal glitch tear bands
  if (glitchSpark > 0.01 && eyePresence > 0.05) {
    vec3 tearCol = mix(u_colBright * 1.22, u_colSpec, clamp(glitchSpark * 0.58, 0.0, 0.72));
    col = mix(col, max(col, tearCol), clamp(glitchSpark * 0.72, 0.0, 0.82));
    energy = max(energy, clamp(glitchSpark * 0.92, 0.0, 0.98));
  }

  // --- O(1) PROCEDURAL CELL-SPACE EMBER STORM (Zero Loop Overhead -> 180+ FPS! Clean #000000 in calm human mode; erupts in Reptilian/Glitch/Rage!) ---
  float emberCharOverride = -1.0;
  float isEmber = 0.0;
  float emberPresence = clamp(u_emberIntensity, 0.0, 1.0);
  if (emberPresence > 0.015 && energy < 0.25) {
    float ellipR = length(vec2(p.x / 1.18, p.y / 0.62));
    // Embers orbit & drift from outer eye silhouette across the black void (matching ref 00:08-00:10!)
    float emberZone = smoothstep(0.76, 1.08, ellipR) * (1.0 - smoothstep(1.95, 2.65, ellipR));
    if (emberZone > 0.01) {
      // Layer 1: rising bright sparks drifting gently upward & slightly outward
      vec2 drift1 = vec2(sin(u_time * 0.55 + cellIdx.y * 0.07) * 1.4, -u_time * 4.2);
      vec2 eCell1 = floor(cellIdx + drift1);
      float h1 = hash21(eCell1 + vec2(17.3, 41.9));
      float sparkThresh1 = mix(0.9992, 0.986, emberPresence);
      // Layer 2: slower drifting embers at a different cadence for organic depth
      vec2 drift2 = vec2(cos(u_time * 0.38 + cellIdx.x * 0.05) * 1.1, -u_time * 2.1);
      vec2 eCell2 = floor(cellIdx + drift2);
      float h2 = hash21(eCell2 + vec2(83.1, 12.7));
      float sparkThresh2 = mix(0.9994, 0.989, emberPresence);

      float emberHit = 0.0;
      float eSeed = 0.0;
      if (h1 > sparkThresh1) {
        emberHit = (h1 - sparkThresh1) / max(0.0001, 1.0 - sparkThresh1);
        eSeed = hash21(eCell1 + vec2(5.1, 9.7));
      } else if (h2 > sparkThresh2) {
        emberHit = ((h2 - sparkThresh2) / max(0.0001, 1.0 - sparkThresh2)) * 0.85;
        eSeed = hash21(eCell2 + vec2(31.4, 2.3));
      }

      if (emberHit > 0.02) {
        float flicker = 0.52 + 0.48 * sin(u_time * (5.5 + 8.0 * eSeed) + eSeed * 42.0);
        float intensity = clamp(emberHit * emberZone * emberPresence * flicker * 1.35, 0.0, 1.0);
        if (intensity > 0.14) {
          vec3 sparkCol = mix(u_colMid * 1.05, mix(u_colBright, u_colSpec, 0.42), smoothstep(0.35, 0.95, intensity));
          col = max(col, sparkCol * (0.85 + 0.45 * intensity));
          energy = max(energy, clamp(0.42 + 0.55 * intensity, 0.0, 0.98));
          // Pick crisp spark punctuation: '.', ':', '+', '*' (indices 1, 6, 11, 12)
          emberCharOverride = (eSeed < 0.35) ? 1.0 : ((eSeed < 0.65) ? 6.0 : ((eSeed < 0.86) ? 11.0 : 12.0));
          isEmber = 1.0;
        }
      }
    }
  }

  // Clean background / pitch-black pupil cutoff (alpha carries pupil occlusion into bloom composite pass!)
  if (energy < 0.042 && emberCharOverride < 0.0) {
    fragColor = vec4(0.0, 0.0, 0.0, pupilOcc);
    return;
  }

  // Map true anatomical tonal density smoothly across the ENTIRE 24-char optical ASCII ramp (NO @ saturation!)
  float shaped = pow(clamp(energy, 0.0, 1.0), 0.90);
  float texJitter = (cellHash - 0.5) * 1.25 * smoothstep(0.18, 0.94, shaped);
  float glyphIdx = floor(clamp(shaped * (u_rampCount - 0.20) + texJitter, 1.0, u_rampCount - 0.001));
  if (emberCharOverride >= 0.0) {
    glyphIdx = clamp(emberCharOverride, 1.0, u_rampCount - 1.0);
  }

  // --- ASCII GLYPH SCRAMBLE / SIGNAL CORRUPTION DURING GLITCH BURSTS ---
  if (u_glitch > 0.02 && isEmber < 0.5) {
    float scrambleRng = hash21(vec2(cellIdx.x * 1.13 + cellIdx.y * 7.31, gTick));
    float scrambleProb = (glitchSlice > 0.5) ? (0.50 * u_glitch) : (0.14 * u_glitch * smoothstep(0.18, 0.65, energy));
    if (scrambleRng < scrambleProb) {
      float pick = hash21(vec2(cellIdx.y * 3.7 + cellIdx.x, gTick * 1.9));
      if (pick < 0.68) {
        glyphIdx = u_rampCount + floor(hash21(vec2(cellIdx.x + 19.0, gTick + cellIdx.y)) * (u_atlasCount - u_rampCount));
      } else {
        glyphIdx = (u_rampCount - 6.0) + floor(hash21(vec2(cellIdx.y + 41.0, gTick + cellIdx.x)) * 6.0);
      }
    }
  }
  glyphIdx = clamp(glyphIdx, 1.0, u_atlasCount - 1.0);

  // Sample crisp bold monospace ASCII glyph from texture atlas (flip Y for canvas texture orientation)
  vec2 atlasUV = vec2((glyphIdx + localUV.x) / u_atlasCount, 1.0 - localUV.y);
  float glyphAlpha = texture(u_atlas, atlasUV).r;

  // Crisp CRT horizontal row scanline separation so every ASCII row reads razor-sharp like ref 93ec2c47.jpg!
  float rowGap = smoothstep(0.0, 0.13, localUV.y) * smoothstep(1.0, 0.87, localUV.y);

  // Hue-preserving vivid emissive output with subtle phosphor punch while keeping every ASCII character tack-sharp!
  float cMax = max(col.r, max(col.g, col.b));
  vec3 vividCol = cMax > 0.001 ? col * (min(1.0, cMax * 1.20) / cMax) : col;
  float phosphorFloor = (1.0 - isEmber) * smoothstep(0.45, 0.96, energy) * 0.092;
  vec3 outCol = vividCol * clamp((glyphAlpha * 1.62 + phosphorFloor) * (0.86 + 0.14 * rowGap), 0.0, 1.0);

  fragColor = vec4(outCol, pupilOcc);
}
`;

  // Post-process Hue-Preserving Emissive Phosphor Bloom Shader
  // Keeps ASCII characters tack-sharp, preserves exact hue, and composites cleanly onto any custom u_bgColor!
  var BLOOM_FRAGMENT_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_scene;
uniform vec2 u_texel;
uniform float u_glitch;
uniform float u_rage;
uniform float u_time;
uniform vec3 u_bgColor;

void main() {
  vec4 sample0 = texture(u_scene, v_uv);
  vec3 base = sample0.rgb;
  float pupilOcc = sample0.a;

  // Subtle horizontal CRT signal ghosting during active glitch bursts OR furious rage tremors (0 when calm)
  float tremorSplit = max(u_glitch, u_rage * 0.48 * (0.5 + 0.5 * sin(u_time * 31.0)));
  if (tremorSplit > 0.02) {
    float jitter = (fract(sin(floor(v_uv.y * 90.0) * 12.9898 + floor(u_time * 24.0) * 78.233) * 43758.5453) - 0.5);
    float shiftPx = jitter * (5.0 * u_glitch + 3.2 * u_rage);
    vec3 ghostL = texture(u_scene, v_uv - vec2(u_texel.x * shiftPx, 0.0)).rgb;
    vec3 ghostR = texture(u_scene, v_uv + vec2(u_texel.x * shiftPx, 0.0)).rgb;
    base = mix(base, vec3(max(base.r, ghostL.r * 1.06), base.g * 0.85 + ghostR.g * 0.35, max(base.b, ghostR.b * 1.1)), 0.42 * tremorSplit);
  }

  // Dual-radius 16-tap circular phosphor bloom (tight crisp glow + soft CRT aura)
  vec3 innerGlow = vec3(0.0);
  vec3 outerGlow = vec3(0.0);

  const vec2 DIRS[8] = vec2[8](
    vec2( 1.0,  0.0), vec2(-1.0,  0.0), vec2( 0.0,  1.0), vec2( 0.0, -1.0),
    vec2( 0.7071,  0.7071), vec2(-0.7071,  0.7071), vec2( 0.7071, -0.7071), vec2(-0.7071, -0.7071)
  );

  for (int i = 0; i < 8; i++) {
    vec2 d = DIRS[i];
    vec3 s1 = texture(u_scene, v_uv + d * u_texel * 2.4).rgb;
    vec3 s2 = texture(u_scene, v_uv + d * u_texel * 5.2).rgb;
    vec3 s3 = texture(u_scene, v_uv + d * u_texel * 11.0).rgb;
    innerGlow += s1 * 0.65 + s2 * 0.35;
    outerGlow += s2 * 0.45 + s3 * 0.55;
  }
  innerGlow /= 8.0;
  outerGlow /= 8.0;

  vec3 bloom = innerGlow * (0.42 + 0.15 * u_rage) + outerGlow * (0.24 + 0.10 * u_rage);

  // Seamless custom background compositing:
  // - When u_bgColor is #000000, bgLayer is pure vec3(0.0) (bit-for-bit identical to default obsidian black!)
  // - When custom u_bgColor is chosen, void & soft eyelid edges blend cleanly into u_bgColor while pupil stays pitch-black!
  vec3 bgLayer = mix(u_bgColor, u_bgColor * 0.06, pupilOcc);
  vec3 emissive = base * 1.42 + bloom * (1.0 - pupilOcc * 0.65);

  // Hue-preserving additive emissive composite!
  vec3 combined = bgLayer + emissive;
  float peak = max(combined.r, max(combined.g, combined.b));
  vec3 outCol = combined;
  if (peak > 0.85) {
    float compressed = 0.85 + 0.15 * (1.0 - exp(-(peak - 0.85) * 2.2));
    outCol = combined * (compressed / peak);
  }

  // Clean zero floor ONLY when background is pure black (so dark custom backgrounds like #07040c stay intact!)
  float bgMax = max(u_bgColor.r, max(u_bgColor.g, u_bgColor.b));
  if (bgMax < 0.004) {
    float maxOut = max(outCol.r, max(outCol.g, outCol.b));
    outCol *= smoothstep(0.008, 0.024, maxOut);
  }

  fragColor = vec4(clamp(outCol, 0.0, 1.0), 1.0);
}
`;

  // =========================================================================
  // Bold Monospace Glyph Atlas Generator (Offline, Zero External Assets)
  // =========================================================================
  function createGlyphAtlasCanvas() {
    var cellW = 32;
    var cellH = 44;
    var canvas = document.createElement("canvas");
    canvas.width = cellW * ATLAS_COUNT;
    canvas.height = cellH;
    var ctx = canvas.getContext("2d");

    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#ffffff";
    ctx.lineJoin = "round";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // Bold crisp monospace strokes with subtle light reinforcement so glyphs blaze brightly while staying tack-sharp!
    ctx.font = '800 34px "Cascadia Mono", "Consolas", "Lucida Console", "Courier New", monospace';

    for (var i = 0; i < ATLAS_COUNT; i++) {
      var ch = ATLAS_CHARS.charAt(i);
      if (ch !== " ") {
        var cx = i * cellW + cellW * 0.5;
        var cy = cellH * 0.52;
        ctx.lineWidth = i >= 16 ? 0.55 : 0.35;
        ctx.strokeText(ch, cx, cy);
        ctx.fillText(ch, cx, cy);
      }
    }
    return canvas;
  }

  // =========================================================================
  // WebGL2 Renderer (2-Pass: Crisp ASCII Scene + Emissive Phosphor Bloom)
  // =========================================================================
  function WebGL2EyeRenderer(canvas) {
    var gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance"
    });
    if (!gl) {
      return null;
    }

    function compile(type, src) {
      var sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        var log = gl.getShaderInfoLog(sh);
        gl.deleteShader(sh);
        console.error("[AsciiEye] Shader compile error:", log);
        return null;
      }
      return sh;
    }

    function linkProgram(vsSrc, fsSrc) {
      var vs = compile(gl.VERTEX_SHADER, vsSrc);
      var fs = compile(gl.FRAGMENT_SHADER, fsSrc);
      if (!vs || !fs) return null;
      var p = gl.createProgram();
      gl.attachShader(p, vs);
      gl.attachShader(p, fs);
      gl.linkProgram(p);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        console.error("[AsciiEye] Program link error:", gl.getProgramInfoLog(p));
        gl.deleteProgram(p);
        return null;
      }
      return p;
    }

    var prog = linkProgram(VERTEX_SHADER_SRC, FRAGMENT_SHADER_SRC);
    var bloomProg = linkProgram(VERTEX_SHADER_SRC, BLOOM_FRAGMENT_SRC);
    if (!prog || !bloomProg) return null;

    var vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    // Upload bold ASCII glyph atlas texture (unit 0)
    var atlasCanvas = createGlyphAtlasCanvas();
    var atlasTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // Offscreen scene FBO + texture (unit 1) for crisp ASCII + emissive phosphor bloom composite
    var sceneFbo = gl.createFramebuffer();
    var sceneTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    var u = {
      resolution: gl.getUniformLocation(prog, "u_resolution"),
      grid: gl.getUniformLocation(prog, "u_grid"),
      time: gl.getUniformLocation(prog, "u_time"),
      gaze: gl.getUniformLocation(prog, "u_gaze"),
      blink: gl.getUniformLocation(prog, "u_blink"),
      slit: gl.getUniformLocation(prog, "u_slit"),
      dilation: gl.getUniformLocation(prog, "u_dilation"),
      scale: gl.getUniformLocation(prog, "u_scale"),
      pulse: gl.getUniformLocation(prog, "u_pulse"),
      squint: gl.getUniformLocation(prog, "u_squint"),
      morphBurst: gl.getUniformLocation(prog, "u_morphBurst"),
      glitch: gl.getUniformLocation(prog, "u_glitch"),
      glitchSeed: gl.getUniformLocation(prog, "u_glitchSeed"),
      slitFlash: gl.getUniformLocation(prog, "u_slitFlash"),
      rage: gl.getUniformLocation(prog, "u_rage"),
      shake: gl.getUniformLocation(prog, "u_shake"),
      colDark: gl.getUniformLocation(prog, "u_colDark"),
      colMid: gl.getUniformLocation(prog, "u_colMid"),
      colBright: gl.getUniformLocation(prog, "u_colBright"),
      colSclera: gl.getUniformLocation(prog, "u_colSclera"),
      colSpec: gl.getUniformLocation(prog, "u_colSpec"),
      atlas: gl.getUniformLocation(prog, "u_atlas"),
      rampCount: gl.getUniformLocation(prog, "u_rampCount"),
      atlasCount: gl.getUniformLocation(prog, "u_atlasCount"),
      emberIntensity: gl.getUniformLocation(prog, "u_emberIntensity")
    };

    var uBloom = {
      scene: gl.getUniformLocation(bloomProg, "u_scene"),
      texel: gl.getUniformLocation(bloomProg, "u_texel"),
      glitch: gl.getUniformLocation(bloomProg, "u_glitch"),
      rage: gl.getUniformLocation(bloomProg, "u_rage"),
      time: gl.getUniformLocation(bloomProg, "u_time"),
      bgColor: gl.getUniformLocation(bloomProg, "u_bgColor")
    };

    gl.useProgram(prog);
    gl.uniform1i(u.atlas, 0);
    gl.uniform1f(u.rampCount, RAMP_COUNT);
    gl.uniform1f(u.atlasCount, ATLAS_COUNT);

    gl.useProgram(bloomProg);
    gl.uniform1i(uBloom.scene, 1);

    var gridCols = 240;
    var gridRows = 96;
    var fboW = 0;
    var fboH = 0;

    return {
      kind: "webgl2",
      resize: function (pw, ph, cssW, cssH) {
        if (pw !== fboW || ph !== fboH) {
          fboW = pw;
          fboH = ph;
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, sceneTex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, pw, ph, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }
        gl.viewport(0, 0, pw, ph);
        // Crisp photographic high-detail ASCII matrix (~320 cols x 127 rows at 1920x1080 -> every glyph tack-sharp!)
        var targetCellW = clamp(cssW / 320, 4.4, 6.8);
        var targetCellH = targetCellW * 1.42;
        gridCols = clamp(Math.floor(cssW / targetCellW), 180, 380);
        gridRows = clamp(Math.floor(cssH / targetCellH), 78, 175);
      },
      render: function (s) {
        gl.bindVertexArray(vao);

        // Pass 1: Render razor-sharp ASCII grid into offscreen sceneFbo
        gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(prog);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, atlasTex);
        gl.uniform2f(u.resolution, canvas.width, canvas.height);
        gl.uniform2f(u.grid, gridCols, gridRows);
        gl.uniform1f(u.time, s.time);
        gl.uniform2f(u.gaze, s.gazeX, s.gazeY);
        gl.uniform1f(u.blink, s.blink);
        gl.uniform1f(u.slit, s.slit);
        gl.uniform1f(u.dilation, s.dilation);
        gl.uniform1f(u.scale, s.scale);
        gl.uniform1f(u.pulse, s.pulse);
        gl.uniform1f(u.squint, s.squint);
        gl.uniform1f(u.morphBurst, s.morphBurst);
        gl.uniform1f(u.glitch, s.glitch);
        gl.uniform1f(u.glitchSeed, s.glitchSeed);
        gl.uniform1f(u.slitFlash, s.slitFlash);
        gl.uniform1f(u.rage, s.rage);
        gl.uniform2f(u.shake, s.shakeX, s.shakeY);
        gl.uniform3fv(u.colDark, s.colors.dark);
        gl.uniform3fv(u.colMid, s.colors.mid);
        gl.uniform3fv(u.colBright, s.colors.bright);
        gl.uniform3fv(u.colSclera, s.colors.sclera);
        gl.uniform3fv(u.colSpec, s.colors.spec);
        gl.uniform1f(u.emberIntensity, s.emberIntensity);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        // Pass 2: Composite crisp ASCII scene + hue-preserving emissive phosphor bloom to screen
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(bloomProg);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, sceneTex);
        gl.uniform2f(uBloom.texel, 1.0 / Math.max(1, canvas.width), 1.0 / Math.max(1, canvas.height));
        gl.uniform1f(uBloom.glitch, s.glitch);
        gl.uniform1f(uBloom.rage, s.rage);
        gl.uniform1f(uBloom.time, s.time);
        gl.uniform3fv(uBloom.bgColor, s.bgColor);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    };
  }

  // =========================================================================
  // Canvas2D Fallback Renderer (Zero-Blank-Screen Safety Net if WebGL2 Unavailable)
  // =========================================================================
  function Canvas2DEyeRenderer(canvas) {
    var ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return null;

    var cols = 128;
    var rows = 54;
    var cellW = 10;
    var cellH = 15;

    function rgbStr(r, g, b) {
      return (
        "rgb(" +
        clamp(Math.round(r * 255), 0, 255) +
        "," +
        clamp(Math.round(g * 255), 0, 255) +
        "," +
        clamp(Math.round(b * 255), 0, 255) +
        ")"
      );
    }

    return {
      kind: "canvas2d",
      resize: function (pw, ph, cssW, cssH) {
        cols = clamp(Math.floor(cssW / 12), 72, 144);
        rows = clamp(Math.floor(cssH / 18), 32, 68);
        cellW = pw / cols;
        cellH = ph / rows;
      },
      render: function (s) {
        var w = canvas.width;
        var h = canvas.height;
        var aspect = w / Math.max(1, h);
        var fit = Math.min(1.0, aspect / 1.42) * 0.875;
        var invScale = 1.0 / Math.max(0.25, fit * s.scale);

        var bg = s.bgColor || [0, 0, 0];
        ctx.fillStyle = rgbStr(bg[0], bg[1], bg[2]);
        ctx.fillRect(0, 0, w, h);

        ctx.save();
        ctx.translate(-s.shakeX * w, s.shakeY * h);

        var fontSize = Math.max(8, Math.round(cellH * 0.92));
        ctx.font = '700 ' + fontSize + 'px "Cascadia Mono", "Consolas", "Courier New", monospace';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        var cDark = s.colors.dark;
        var cMid = s.colors.mid;
        var cBright = s.colors.bright;
        var cSclera = s.colors.sclera;
        var cSpec = s.colors.spec;

        var yaw = s.gazeX * 0.54;
        var pitch = s.gazeY * 0.38;
        var cy = Math.cos(-yaw), sy = Math.sin(-yaw);
        var cp = Math.cos(-pitch), sp = Math.sin(-pitch);

        var rage = s.rage || 0;
        var R_iris = lerp(0.355, 0.475, s.slit);
        var R_pupil = Math.max(0.068, 0.140 * s.dilation * lerp(1.0, 0.55, rage));
        var slitH = 0.335 * (0.88 + 0.12 * s.dilation);
        var slitW = 0.052 * (0.72 + 0.34 * s.dilation) * lerp(1.0, 0.58, rage);
        var W = 1.08;

        for (var row = 0; row < rows; row++) {
          var v = 1.0 - (row + 0.5) / rows;
          var py = (v - 0.5) * 2.0 * invScale;
          var drawY = (row + 0.5) * cellH;

          for (var col = 0; col < cols; col++) {
            var u = (col + 0.5) / cols;
            var px = (u - 0.5) * 2.0 * aspect * invScale;

            var nx = clamp(px / W, -1.0, 1.0);
            var base = Math.max(0.0, 1.0 - Math.pow(Math.abs(nx), 1.72));
            var cornerTilt = 0.045 * nx - 0.02 * base;
            var angrySlant = rage * (-0.19 * smoothstep(0.55, -0.78, nx) - 0.08 + 0.045 * smoothstep(0.18, 0.88, nx));
            var angryLower = rage * (0.095 * Math.pow(base, 0.82));
            var uOpen = (0.43 + s.gazeY * 0.08 + angrySlant) * Math.pow(base, 0.95) + cornerTilt;
            var lOpen = (-0.34 + s.gazeY * 0.03 + angryLower) * Math.pow(base, 1.02) + cornerTilt;
            uOpen = Math.max(uOpen, lOpen + 0.16 * Math.pow(base, 0.85));
            var seamY = -0.095 - 0.045 * base + cornerTilt;
            var upperY = lerp(uOpen, seamY, s.blink);
            var lowerY = lerp(lOpen, seamY, s.blink);

            var dTop = upperY - py;
            var dBot = py - lowerY;
            var horizDist = W - Math.abs(px);
            var inEye = dTop > 0 && dBot > 0 && horizDist > 0 && s.blink < 0.96;

            var inPupil = false;
            var r = 0, g = 0, b = 0;
            if (inEye) {
              var sx = px / 0.94, sy2 = py / 0.94;
              var z = Math.sqrt(Math.max(0.05, 1.0 - Math.min(0.95, sx * sx + sy2 * sy2)));
              var invL = 1.0 / Math.sqrt(sx * sx + sy2 * sy2 + z * z);
              var ex = sx * invL, ey = sy2 * invL, ez = z * invL;

              var rx = ex * cy + ez * sy;
              var rz = -ex * sy + ez * cy;
              var lx = rx;
              var ly = ey * cp + rz * sp;

              var irisR = Math.hypot(lx, ly);
              var rn = irisR / R_iris;
              var ao = lerp(0.22, 1.0, smoothstep(0.0, 0.14, dTop)) * lerp(0.35, 1.0, smoothstep(0.0, 0.15, horizDist));

              if (rn < 1.0) {
                var ang = Math.atan2(ly, lx);
                var spokes = 0.5 + 0.5 * Math.cos(ang * 24.0 + Math.sin(rn * 12.0) * 0.4);
                var limbal = smoothstep(0.78, 0.96, rn);

                var dCircle = irisR - R_pupil;
                var syN = clamp(Math.abs(ly) / slitH, 0.0, 1.0);
                var hw = slitW * Math.pow(Math.max(0.0, 1.0 - syN * syN), 1.95);
                var dSlit = Math.abs(ly) > slitH ? Math.hypot(Math.abs(lx), Math.abs(ly) - slitH) : Math.abs(lx) - hw;
                var dPupil = lerp(dCircle, dSlit, s.slit);

                if (dPupil < 0.0) {
                  r = g = b = 0;
                  inPupil = true;
                } else {
                  var f = lerp(spokes, 1.0 - rn * 0.45, s.slit);
                  r = lerp(cMid[0], cBright[0], f) * lerp(1.0, 0.18, limbal * (1.0 - s.slit * 0.6));
                  g = lerp(cMid[1], cBright[1], f) * lerp(1.0, 0.18, limbal * (1.0 - s.slit * 0.6));
                  b = lerp(cMid[2], cBright[2], f) * lerp(1.0, 0.18, limbal * (1.0 - s.slit * 0.6));
                }

                // Specular highlight (human mode only)
                if (s.slit < 0.5) {
                  var dxS = lx + 0.108, dyS = ly - 0.102;
                  if (Math.abs(dxS) < 0.042 && Math.abs(dyS) < 0.032) {
                    r = cSpec[0]; g = cSpec[1]; b = cSpec[2];
                  }
                }
              } else {
                var ndl = clamp(ex * -0.22 + ey * 0.28 + ez * 0.93, 0.0, 1.0);
                var vein = Math.pow(Math.max(0.0, 1.0 - Math.abs(Math.sin(Math.atan2(ly, lx) * 8.0 + irisR * 5.0))), 10.0) * smoothstep(0.36, 0.54, irisR);
                var sh = smoothstep(0.18, 0.85, ndl * z);
                var sr = lerp(lerp(cMid[0], cSclera[0], sh), cMid[0] * 0.9, rage * 0.8);
                var sg = lerp(lerp(cMid[1], cSclera[1], sh), cMid[1] * 0.6, rage * 0.8);
                var sb = lerp(lerp(cMid[2], cSclera[2], sh), cMid[2] * 0.6, rage * 0.8);
                r = lerp(sr, cDark[0], clamp(vein * (0.72 + 0.35 * rage), 0, 0.96));
                g = lerp(sg, cDark[1], clamp(vein * (0.72 + 0.35 * rage), 0, 0.96));
                b = lerp(sb, cDark[2], clamp(vein * (0.72 + 0.35 * rage), 0, 0.96));
              }
              r *= ao; g *= ao; b *= ao;
            } else {
              var env = Math.exp(-Math.pow(Math.abs(px) / 0.96, 2.35));
              var dUp = py - upperY;
              var dLo = lowerY - py;
              var lidLum = 0;
              if (dUp > 0.02) {
                lidLum = Math.exp(-Math.pow((dUp - 0.18) / 0.15, 2.0)) * env * 0.75;
              } else if (dLo > 0.015) {
                lidLum = Math.exp(-Math.pow((dLo - 0.06) / 0.07, 2.0)) * env * 0.8;
              }
              if (lidLum > 0.04) {
                r = lerp(cDark[0], cBright[0], lidLum);
                g = lerp(cDark[1], cBright[1], lidLum);
                b = lerp(cDark[2], cBright[2], lidLum);
              }
            }

            if (inPupil) {
              ctx.fillStyle = rgbStr(bg[0] * 0.06, bg[1] * 0.06, bg[2] * 0.06);
              ctx.fillRect(col * cellW, row * cellH, Math.ceil(cellW), Math.ceil(cellH));
            } else {
              var lum = 0.299 * r + 0.587 * g + 0.114 * b;
              if (lum >= 0.04) {
                var idx = clamp(Math.floor(Math.pow(clamp(lum, 0, 1), 0.85) * RAMP_COUNT), 1, RAMP_COUNT - 1);
                ctx.fillStyle = rgbStr(r, g, b);
                ctx.fillText(ASCII_RAMP.charAt(idx), (col + 0.5) * cellW, drawY);
              }
            }
          }
        }
        ctx.restore();
      }
    };
  }

  // =========================================================================
  // Main Eye Engine
  // =========================================================================
  function init() {
    var canvas = document.getElementById("eye-canvas");
    var hudEl = document.getElementById("hud");
    var hudTitleEl = document.getElementById("hud-title");
    var hudStatusEl = document.getElementById("hud-status");
    var hudFpsEl = document.getElementById("hud-fps");
    var hudResEl = document.getElementById("hud-res");
    var hudActivityEl = document.getElementById("hud-activity");
    var hudModeEl = document.getElementById("hud-mode");
    var hudThemeEl = document.getElementById("hud-theme");
    var hudScaleEl = document.getElementById("hud-scale");

    var stageEl = document.getElementById("stage");
    var renderer = WebGL2EyeRenderer(canvas) || Canvas2DEyeRenderer(canvas);

    // --- State ---
    var state = {
      mode: "auto",
      theme: "crimson",
      eyeColor: "",
      bgColor: "#000000",
      hudVisible: false,
      scale: 1.0,
      paused: false,
      targetFps: 0,
      fps: 60,
      gazeX: 0.0,
      gazeY: 0.0,
      rage: 0.0
    };

    // Physics & animation internal variables
    var time = 0.0;
    var rafId = 0;
    var fpsTimerId = 0;
    var lastFrameTs = 0;
    var lastDrawTs = 0;
    var renderedFrameCount = 0;
    var notifiedFirstFrame = false;

    // Cursor & Gaze Spring Physics
    var cursorNX = 0.5;
    var cursorNY = 0.5;
    var hasCursorInput = false;
    var lastCursorMoveTime = -99.0;
    var cursorSpeed = 0.0;

    var gazeVelX = 0.0;
    var gazeVelY = 0.0;

    // Idle Micro-Saccades
    var idleTargetX = 0.0;
    var idleTargetY = 0.0;
    var nextSaccadeTime = 1.4;
    var microJitterX = 0.0;
    var microJitterY = 0.0;
    var nextMicroTime = 0.35;

    // Pupil Dilation
    var dilation = 1.0;
    var dilationTarget = 1.0;
    var dilationPulseBoost = 0.0;

    // Blink State Machine
    // Phases: 'open' -> 'closing' -> 'hold' -> 'opening'
    var blinkPhase = "open";
    var blinkProgress = 0.0;
    var blinkValue = 0.0;
    var nextAutoBlinkTime = randRange(2.4, 5.0);
    var pendingDoubleBlink = false;

    // Slit Morph, Living Micro-Expressions & Periodic Cyber-Horror CRT Glitch System
    var slitAmount = 0.0;
    var autoCycleTimer = 0.0;
    var autoPhaseDuration = 7.8; // Initial human window before first reptilian glitch-morph (matches ref ~8s!)
    var autoMidSlitGlitchDone = false;
    var autoInSlit = false;
    var squint = 0.0;
    var morphBurst = 0.0;
    var blinkSparkSurge = 0.0;

    var glitchTimer = 0.0;
    var glitchDuration = 0.0;
    var glitchPeak = 0.0;
    var glitchValue = 0.0;
    var glitchSeed = 1.0;
    var nextAutoGlitchTime = randRange(5.2, 10.8);
    var slitFlashActive = false;
    var slitFlashPeak = 0.0;
    var slitFlashValue = 0.0;
    var lastWhipGlitchTime = -10.0;

    // Circular-Motion Cursor Rage / Bloodshot Fury Detector
    var cursorTrail = [];
    var rageLevel = 0.0;
    var rageOverride = null; // null = auto gesture mode, number 0..1 = manual hold override
    var rageBurstTimer = 0.0;
    var rageHoldTimer = 0.0;
    var wasEnragedForBlink = false;
    var nextRageGlitchTime = 0.0;
    var shakeX = 0.0;
    var shakeY = 0.0;

    // Smoothly interpolated theme / custom eye RGB stops & background RGB
    var customPalette = null;
    var activeColors = {
      dark: THEMES.crimson.dark.slice(),
      mid: THEMES.crimson.mid.slice(),
      bright: THEMES.crimson.bright.slice(),
      sclera: THEMES.crimson.sclera.slice(),
      spec: THEMES.crimson.spec.slice()
    };
    var targetBgColor = [0.0, 0.0, 0.0];
    var activeBgColor = [0.0, 0.0, 0.0];

    // FPS tracking
    var fpsAccum = 0.0;
    var fpsFrames = 0;
    var lastHudUpdate = 0.0;

    // --- Canvas Resize Handling ---
    var cssW = window.innerWidth || 1920;
    var cssH = window.innerHeight || 1080;

    function handleResize() {
      cssW = Math.max(1, window.innerWidth || 1920);
      cssH = Math.max(1, window.innerHeight || 1080);
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var pw = Math.round(cssW * dpr);
      var ph = Math.round(cssH * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      if (renderer) {
        renderer.resize(pw, ph, cssW, cssH);
      }
      if (hudResEl) {
        hudResEl.textContent = cssW + "x" + cssH;
      }
    }

    // --- HUD Sync ---
    function syncHudVisibility() {
      if (!hudEl) return;
      if (state.hudVisible) {
        hudEl.classList.remove("hud--hidden");
        hudEl.setAttribute("aria-hidden", "false");
      } else {
        hudEl.classList.add("hud--hidden");
        hudEl.setAttribute("aria-hidden", "true");
      }
    }

    function syncBgDom() {
      var bg = state.bgColor || "#000000";
      document.documentElement.style.backgroundColor = bg;
      document.body.style.backgroundColor = bg;
      if (stageEl) stageEl.style.backgroundColor = bg;
      if (canvas) canvas.style.backgroundColor = bg;
    }

    function syncHudMeta() {
      document.body.setAttribute("data-theme", state.theme);
      if (customPalette) {
        var accentHex = rgb01ToHex(customPalette.mid);
        var brightHex = rgb01ToHex(customPalette.sclera);
        var rM = Math.round(customPalette.mid[0] * 255);
        var gM = Math.round(customPalette.mid[1] * 255);
        var bM = Math.round(customPalette.mid[2] * 255);
        document.body.style.setProperty("--hud-accent", accentHex);
        document.body.style.setProperty("--hud-bright", brightHex);
        document.body.style.setProperty("--hud-dim", "rgba(" + rM + ", " + gM + ", " + bM + ", 0.70)");
        document.body.style.setProperty("--hud-glow", "rgba(" + rM + ", " + gM + ", " + bM + ", 0.50)");
      } else {
        document.body.style.removeProperty("--hud-accent");
        document.body.style.removeProperty("--hud-bright");
        document.body.style.removeProperty("--hud-dim");
        document.body.style.removeProperty("--hud-glow");
      }
      if (!hudEl) return;
      var tDef = customPalette || THEMES[state.theme] || THEMES.crimson;
      if (hudTitleEl) hudTitleEl.textContent = tDef.title;
      if (hudModeEl) hudModeEl.textContent = "MODE " + state.mode.toUpperCase();
      if (hudThemeEl) hudThemeEl.textContent = state.eyeColor ? ("COLOR " + state.eyeColor.toUpperCase()) : ("THEME " + state.theme.toUpperCase());
      if (hudScaleEl) hudScaleEl.textContent = "SCALE " + state.scale.toFixed(2);
    }

    function updateDynamicHud() {
      if (!state.hudVisible) return;
      if (hudFpsEl) hudFpsEl.textContent = Math.round(state.fps) + " FPS";
      if (hudStatusEl) {
        if (rageLevel > 0.35) {
          hudStatusEl.textContent = glitchValue > 0.25 ? "FURY // GLITCH" : "FURY // BLOODSHOT";
        } else if (glitchValue > 0.25) {
          hudStatusEl.textContent = slitFlashValue > 0.2 ? "GLITCH // SLIT-FLASH" : "SIGNAL // GLITCH";
        } else if (blinkValue > 0.45) {
          hudStatusEl.textContent = "BLINK";
        } else if (slitAmount > 0.6) {
          hudStatusEl.textContent = "SLIT // DISTORTED";
        } else if (slitAmount > 0.08) {
          hudStatusEl.textContent = "MORPHING";
        } else if (dilation > 1.16) {
          hudStatusEl.textContent = "DILATE";
        } else {
          hudStatusEl.textContent = "TRACKING";
        }
      }
      if (hudActivityEl) {
        var idle = !hasCursorInput || (time - lastCursorMoveTime > 2.6);
        hudActivityEl.textContent = idle ? "AUTOPILOT" : "INTERACTIVE";
      }
    }

    // --- Periodic Cyber-Horror Glitch Control ---
    function startGlitch(intensity, allowSlitFlash) {
      var peak = clamp(intensity !== undefined && isFinite(Number(intensity)) ? Number(intensity) : 1.0, 0.2, 1.5);
      glitchPeak = Math.max(glitchPeak * 0.5, peak);
      glitchDuration = randRange(0.16, 0.30) * (0.8 + 0.25 * clamp(peak, 0.5, 1.3));
      glitchTimer = glitchDuration;
      glitchSeed = Math.random() * 100.0;
      nextAutoGlitchTime = time + randRange(5.5, 11.8);

      // ~1 in 4 full glitch bursts in human mode triggers a brief eerie vertical slit-pupil micro-flash!
      if (allowSlitFlash && state.mode === "human" && slitAmount < 0.2 && Math.random() < 0.26) {
        slitFlashActive = true;
        slitFlashPeak = randRange(0.62, 0.86);
      } else if (!allowSlitFlash && intensity >= 1.05 && state.mode === "human") {
        slitFlashActive = true;
        slitFlashPeak = 0.78;
      } else {
        slitFlashActive = false;
        slitFlashPeak = 0.0;
      }
    }

    function updateGlitch(dt) {
      if (glitchTimer > 0.0) {
        glitchTimer -= dt;
        var norm = clamp(glitchTimer / Math.max(0.001, glitchDuration), 0.0, 1.0);
        // Crisp multi-pulse cyber stutter envelope (sharp attack, lively mid-stutter, clean snap-out)
        var env = Math.sin(norm * Math.PI);
        var stutter = 0.68 + 0.32 * Math.sin((1.0 - norm) * Math.PI * 5.0);
        glitchValue = clamp(env * stutter * glitchPeak, 0.0, 1.25);

        if (slitFlashActive) {
          var flashEnv = Math.sin(norm * Math.PI);
          slitFlashValue = clamp(flashEnv * flashEnv * slitFlashPeak, 0.0, 0.92);
        } else {
          slitFlashValue *= Math.exp(-dt * 18.0);
        }

        if (glitchTimer <= 0.0) {
          glitchTimer = 0.0;
          glitchPeak = 0.0;
          glitchValue = 0.0;
          slitFlashActive = false;
          slitFlashValue = 0.0;
        }
      } else {
        glitchValue = 0.0;
        slitFlashValue = 0.0;
        if (time >= nextAutoGlitchTime) {
          startGlitch(randRange(0.75, 1.10), true);
        }
      }
    }

    // --- Circular Cursor Motion Rage / Bloodshot Fury Update ---
    function updateRage(dt) {
      // Prune samples older than 1.5s from rolling gesture window
      var cutoff = time - 1.5;
      while (cursorTrail.length > 0 && cursorTrail[0].t < cutoff) {
        cursorTrail.shift();
      }

      if (rageOverride !== null) {
        rageLevel = lerp(rageLevel, rageOverride, 1.0 - Math.exp(-dt * 14.0));
        if (Math.abs(rageLevel - rageOverride) < 0.002) rageLevel = rageOverride;
      } else if (rageBurstTimer > 0.0) {
        rageBurstTimer = Math.max(0.0, rageBurstTimer - dt);
        rageLevel = lerp(rageLevel, 1.0, 1.0 - Math.exp(-dt * 8.0));
        rageHoldTimer = 0.45;
        wasEnragedForBlink = true;
      } else {
        // Evaluate signed angular winding around recent motion centroid
        var isCircling = false;
        var extraSpeed = 0.0;
        if (cursorTrail.length >= 10 && time - lastCursorMoveTime < 0.40) {
          var cx = 0.0, cy = 0.0;
          var n = cursorTrail.length;
          for (var i = 0; i < n; i++) {
            cx += cursorTrail[i].x;
            cy += cursorTrail[i].y;
          }
          cx /= n;
          cy /= n;

          var sumR = 0.0;
          for (var j = 0; j < n; j++) {
            sumR += Math.hypot(cursorTrail[j].x - cx, cursorTrail[j].y - cy);
          }
          var avgR = sumR / n;

          // Require reasonable circle radius (0.035..0.48) so micro-jitter & huge straight swipes never false-trigger
          if (avgR >= 0.035 && avgR <= 0.48) {
            var signedWinding = 0.0;
            var minValidR = avgR * 0.28;
            var prevAng = Math.atan2(cursorTrail[0].y - cy, cursorTrail[0].x - cx);
            var prevValid = Math.hypot(cursorTrail[0].x - cx, cursorTrail[0].y - cy) >= minValidR;

            for (var k = 1; k < n; k++) {
              var rk = Math.hypot(cursorTrail[k].x - cx, cursorTrail[k].y - cy);
              var valid = rk >= minValidR;
              var ang = Math.atan2(cursorTrail[k].y - cy, cursorTrail[k].x - cx);
              if (valid && prevValid) {
                var da = ang - prevAng;
                if (da > Math.PI) da -= Math.PI * 2.0;
                else if (da < -Math.PI) da += Math.PI * 2.0;
                signedWinding += da;
              }
              prevAng = ang;
              prevValid = valid;
            }

            var absWinding = Math.abs(signedWinding);
            // Require >= ~1.1 full loops (~2.2 * PI rad) in either CW or CCW direction!
            if (absWinding >= Math.PI * 2.2) {
              isCircling = true;
              extraSpeed = clamp((absWinding - Math.PI * 2.2) / (Math.PI * 2.0), 0.0, 1.5);
            }
          }
        }

        if (isCircling) {
          rageLevel = clamp(rageLevel + dt * (0.95 + 0.85 * extraSpeed), 0.0, 1.0);
          rageHoldTimer = 0.85;
          if (rageLevel > 0.5) wasEnragedForBlink = true;
        } else if (rageHoldTimer > 0.0) {
          rageHoldTimer = Math.max(0.0, rageHoldTimer - dt);
        } else if (rageLevel > 0.0) {
          var prevRage = rageLevel;
          // Smooth ~4.0s cooldown decay back to calm
          rageLevel = Math.max(0.0, rageLevel - dt / 4.0);
          // Subtle calming blink as fury subsides
          if (wasEnragedForBlink && prevRage >= 0.28 && rageLevel < 0.28) {
            wasEnragedForBlink = false;
            startBlink(false);
          }
        }
      }

      state.rage = rageLevel;

      // Multi-harmonic organic screen micro-shake (~5-13px at 1080p scaled by rage^1.5; 0 when calm!)
      if (rageLevel > 0.02) {
        var shakeAmpPx = 12.5 * Math.pow(rageLevel, 1.5);
        var hx = 0.52 * Math.sin(time * 53.7) + 0.31 * Math.cos(time * 89.3 + 1.1) + 0.17 * Math.sin(time * 137.1 + 2.4);
        var hy = 0.50 * Math.cos(time * 47.9 + 0.7) + 0.32 * Math.sin(time * 83.1 + 1.9) + 0.18 * Math.cos(time * 131.3 + 0.3);
        shakeX = (hx * shakeAmpPx) / Math.max(320, cssW);
        shakeY = (hy * shakeAmpPx) / Math.max(240, cssH);

        // Punchier CRT-ASCII rage glitches while enraged!
        if (rageLevel > 0.55 && time >= nextRageGlitchTime && glitchTimer <= 0.0) {
          nextRageGlitchTime = time + randRange(0.75, 1.65);
          startGlitch(clamp(0.72 + 0.45 * rageLevel, 0.7, 1.25), true);
        }
      } else {
        shakeX = 0.0;
        shakeY = 0.0;
      }
    }

    // --- Blink Control ---
    function startBlink(allowDouble) {
      if (blinkPhase === "open" || blinkPhase === "opening") {
        blinkPhase = "closing";
        blinkProgress = Math.max(0.0, blinkValue); // smoothly continue if already partially closed
        pendingDoubleBlink = Boolean(allowDouble && Math.random() < 0.19);
        blinkSparkSurge = Math.min(0.65, blinkSparkSurge + 0.42);
      }
    }

    function updateBlink(dt) {
      if (blinkPhase === "open") {
        blinkValue = 0.0;
        if (time >= nextAutoBlinkTime) {
          startBlink(true);
        }
        return;
      }

      if (blinkPhase === "closing") {
        // Fast realistic lid snap (~82ms)
        blinkProgress += dt / 0.082;
        if (blinkProgress >= 1.0) {
          blinkProgress = 1.0;
          blinkValue = 1.0;
          blinkPhase = "hold";
          blinkProgress = 0.0;
        } else {
          blinkValue = blinkProgress * blinkProgress;
        }
      } else if (blinkPhase === "hold") {
        // Brief physiological squeeze (~34ms)
        blinkValue = 1.0;
        blinkProgress += dt / 0.034;
        if (blinkProgress >= 1.0) {
          blinkPhase = "opening";
          blinkProgress = 0.0;
        }
      } else if (blinkPhase === "opening") {
        // Smooth natural opening (~170ms) with subtle organic wide-eyed rebound settle
        blinkProgress += dt / 0.17;
        if (blinkProgress >= 1.0) {
          blinkProgress = 0.0;
          blinkValue = 0.0;
          blinkPhase = "open";
          if (pendingDoubleBlink) {
            pendingDoubleBlink = false;
            nextAutoBlinkTime = time + randRange(0.16, 0.28);
          } else {
            nextAutoBlinkTime = time + randRange(2.8, 6.4);
            // Occasional subtle post-blink cyber twitch (~14% chance)
            if (glitchTimer <= 0.0 && Math.random() < 0.14) {
              startGlitch(randRange(0.38, 0.58), false);
            }
          }
        } else {
          var inv = 1.0 - blinkProgress;
          var rebound = -0.045 * Math.sin(blinkProgress * Math.PI) * smoothstep(0.45, 0.95, blinkProgress);
          blinkValue = inv * inv * (3.0 - 2.0 * inv) + rebound;
        }
      }
    }

    // --- Main Simulation Step ---
    function step(dt) {
      time += dt;

      // 1. Update Mode & Slit Morph (with reference-matched glitch-rip reptilian transformations!)
      var slitTarget = 0.0;
      if (state.mode === "slit") {
        slitTarget = 1.0;
      } else if (state.mode === "human") {
        slitTarget = 0.0;
      } else {
        // Auto mode: ~9.5-13.5s hyper-detailed human eye <-> ~4.8-6.4s reptilian vertical-slit eye,
        // snapping via a sharp horizontal CRT glitch rip + ember burst just like reference video 00:08-00:11!
        autoCycleTimer += dt;
        if (autoInSlit && !autoMidSlitGlitchDone && autoCycleTimer >= autoPhaseDuration * 0.52) {
          autoMidSlitGlitchDone = true;
          if (glitchTimer <= 0.0) {
            startGlitch(randRange(0.72, 1.02), false);
          }
        }
        if (autoCycleTimer >= autoPhaseDuration) {
          autoCycleTimer = 0.0;
          autoInSlit = !autoInSlit;
          autoMidSlitGlitchDone = false;
          autoPhaseDuration = autoInSlit ? randRange(4.8, 6.4) : randRange(9.5, 13.5);
          // Iconic reference horizontal glitch rip right at the human <-> reptilian snap!
          startGlitch(autoInSlit ? 1.18 : 0.96, false);
          morphBurst = Math.max(morphBurst, 0.95);
          blinkSparkSurge = Math.min(0.85, blinkSparkSurge + 0.55);
        }
        slitTarget = autoInSlit ? 1.0 : 0.0;
      }
      var prevSlit = slitAmount;
      // Snappy electric predator transition (~180ms during glitch tear) matching reference 00:08!
      var morphSpeed = state.mode === "auto" ? 11.5 : 6.2;
      var morphRate = 1.0 - Math.exp(-dt * morphSpeed);
      slitAmount = lerp(slitAmount, slitTarget, morphRate);
      if (Math.abs(slitAmount - slitTarget) < 0.0005) slitAmount = slitTarget;
      // Cinematic swirl & ember burst impulse while actively morphing between Human and Reptilian modes
      var slitVel = Math.abs(slitAmount - prevSlit) / Math.max(0.001, dt);
      var burstTarget = clamp(slitVel * 0.55, 0.0, 1.0);
      morphBurst = lerp(morphBurst, burstTarget, 1.0 - Math.exp(-dt * 6.5));

      // 2. Smooth Theme / Custom Eye & Background RGB Interpolation
      var targetTheme = customPalette || THEMES[state.theme] || THEMES.crimson;
      var colRate = 1.0 - Math.exp(-dt * 10.5);
      lerpVec3(activeColors.dark, activeColors.dark, targetTheme.dark, colRate);
      lerpVec3(activeColors.mid, activeColors.mid, targetTheme.mid, colRate);
      lerpVec3(activeColors.bright, activeColors.bright, targetTheme.bright, colRate);
      lerpVec3(activeColors.sclera, activeColors.sclera, targetTheme.sclera, colRate);
      lerpVec3(activeColors.spec, activeColors.spec, targetTheme.spec, colRate);
      lerpVec3(activeBgColor, activeBgColor, targetBgColor, colRate);

      // 3. Gaze Target (Cursor Tracking vs Idle Micro-Saccades)
      var isIdle = !hasCursorInput || (time - lastCursorMoveTime > 2.6);

      // Physiological micro-saccade tremor (subtle even while staring!)
      if (time >= nextMicroTime) {
        nextMicroTime = time + randRange(0.28, 0.95);
        var amp = isIdle ? 0.055 : 0.018;
        microJitterX = randRange(-amp, amp);
        microJitterY = randRange(-amp * 0.7, amp * 0.7);
      }

      var targetX, targetY;
      if (isIdle) {
        if (time >= nextSaccadeTime) {
          nextSaccadeTime = time + randRange(1.2, 3.2);
          // Natural human gaze points (biased toward horizontal scanning like reference video)
          var r = Math.random();
          if (r < 0.25) {
            idleTargetX = randRange(-0.18, 0.18);
            idleTargetY = randRange(-0.12, 0.12);
          } else {
            idleTargetX = randRange(-0.78, 0.78);
            idleTargetY = randRange(-0.42, 0.36);
          }
          // Occasional reflexive dilation on sudden gaze shift
          dilationPulseBoost = Math.min(0.28, dilationPulseBoost + randRange(0.06, 0.16));
        }
        targetX = clamp(idleTargetX + microJitterX, -1.0, 1.0);
        targetY = clamp(idleTargetY + microJitterY, -1.0, 1.0);
      } else {
        // Map normalized screen [0..1] to gaze [-1..1] (Y inverted: top of screen = +1 look UP)
        var rawX = (cursorNX - 0.5) * 2.0;
        var rawY = -(cursorNY - 0.5) * 2.0;
        // Soft radial compression so corners don't over-rotate past eyeball socket
        var len = Math.hypot(rawX, rawY);
        var mapped = len > 0.001 ? Math.tanh(len * 1.15) / len : 1.0;
        targetX = clamp(rawX * mapped + microJitterX, -1.0, 1.0);
        targetY = clamp(rawY * mapped + microJitterY, -1.0, 1.0);
      }

      // 2nd-order spring-damped gaze physics (crisp ballistic saccade + zero robotic lag)
      var stiffness = isIdle ? 42.0 : 86.0;
      var damping = isIdle ? 11.5 : 15.2;
      var ax = (targetX - state.gazeX) * stiffness - gazeVelX * damping;
      var ay = (targetY - state.gazeY) * stiffness - gazeVelY * damping;
      gazeVelX += ax * dt;
      gazeVelY += ay * dt;
      state.gazeX = clamp(state.gazeX + gazeVelX * dt, -1.0, 1.0);
      state.gazeY = clamp(state.gazeY + gazeVelY * dt, -1.0, 1.0);

      // 4. Dynamic Pupil Dilation (reacts to cursor proximity, velocity + subtle autonomic hippus)
      cursorSpeed *= Math.exp(-dt * 5.0);
      dilationPulseBoost *= Math.exp(-dt * 2.8);

      var distCenter = Math.hypot(cursorNX - 0.5, cursorNY - 0.5) * 2.0;
      // Looking straight at the center / close proximity triggers intense constriction-focus;
      // sudden fast cursor movement or peripheral threat triggers dilation!
      var proximityEffect = hasCursorInput && !isIdle ? lerp(-0.18, 0.14, smoothstep(0.08, 0.85, distCenter)) : 0.0;
      var speedEffect = clamp(cursorSpeed * 0.24, 0.0, 0.34);
      var hippus = Math.sin(time * 1.35) * 0.065 + Math.sin(time * 3.1) * 0.025;
      dilationTarget = clamp(1.0 + proximityEffect + speedEffect + dilationPulseBoost + hippus, 0.58, 1.42);
      dilation = lerp(dilation, dilationTarget, 1.0 - Math.exp(-dt * 5.8));

      // Expressive subtle focus squint (close hover near eye center or sudden cursor movement + slow idle breathing)
      var closeHover = hasCursorInput && !isIdle ? (1.0 - smoothstep(0.08, 0.55, distCenter)) : 0.0;
      var squintTarget = clamp(closeHover * 0.55 + clamp(cursorSpeed * 0.22, 0.0, 0.45) + 0.14 * Math.sin(time * 0.85), -0.18, 0.85);
      squint = lerp(squint, squintTarget, 1.0 - Math.exp(-dt * 4.8));

      // 5. Blink, Circular Rage & Periodic Glitch State Machines
      updateBlink(dt);
      updateRage(dt);
      updateGlitch(dt);
      blinkSparkSurge *= Math.exp(-dt * 3.2);

      // 6. O(1) GPU Embers / Sparks (Pure clean #000000 in calm human mode like ref 00:01-00:07; erupts in reptilian/rage/glitch!)
      var emberIntensity = clamp(slitAmount + slitFlashValue * 0.9 + morphBurst * 0.85 + glitchValue * 0.65 + rageLevel * 0.85 + blinkSparkSurge * 0.35, 0.0, 1.0);

      // 7. Gentle Vascular / Heartbeat Pulse (accelerates & intensifies furiously during rage!)
      var beatRate = lerp(1.1, 2.35, rageLevel);
      var beatPhase = (time * beatRate) % 1.0;
      var beat1 = Math.exp(-Math.pow((beatPhase - 0.14) / 0.07, 2.0));
      var beat2 = Math.exp(-Math.pow((beatPhase - 0.30) / 0.09, 2.0)) * 0.62;
      var pulse = clamp(0.25 + (0.55 + 0.30 * rageLevel) * (beat1 + beat2) + 0.2 * Math.sin(time * 0.7), 0.0, 1.0);

      // 8. Render Frame
      if (renderer) {
        renderer.render({
          time: time,
          gazeX: state.gazeX,
          gazeY: state.gazeY,
          blink: blinkValue,
          slit: slitAmount,
          dilation: dilation,
          scale: state.scale,
          pulse: pulse,
          squint: squint,
          morphBurst: morphBurst,
          glitch: glitchValue,
          glitchSeed: glitchSeed,
          slitFlash: slitFlashValue,
          rage: rageLevel,
          shakeX: shakeX,
          shakeY: shakeY,
          colors: activeColors,
          bgColor: activeBgColor,
          emberIntensity: emberIntensity
        });
        renderedFrameCount++;
        if (!notifiedFirstFrame && renderedFrameCount >= 2) {
          notifiedFirstFrame = true;
          try {
            if (window.chrome && window.chrome.webview && window.chrome.webview.postMessage) {
              window.chrome.webview.postMessage("first-frame");
            }
          } catch (e) {
            // Non-WebView2 host (browser / Lively / Wallpaper Engine)
          }
        }
      }
    }

    function scheduleNextFrame(frameStartTs) {
      if (state.paused) return;
      var cap = state.targetFps;
      if (cap > 0 && cap <= 45) {
        var intervalMs = 1000.0 / cap;
        var elapsed = (window.performance ? performance.now() : Date.now()) - frameStartTs;
        var waitMs = Math.max(4, Math.floor(intervalMs - elapsed - 3));
        fpsTimerId = window.setTimeout(function () {
          fpsTimerId = 0;
          if (!state.paused) {
            rafId = window.requestAnimationFrame(frameLoop);
          }
        }, waitMs);
      } else {
        rafId = window.requestAnimationFrame(frameLoop);
      }
    }

    function frameLoop(ts) {
      rafId = 0;
      if (state.paused) {
        return;
      }
      var cap = state.targetFps;
      if (cap > 45 && lastDrawTs > 0) {
        var minInterval = 1000.0 / cap;
        if (ts - lastDrawTs < minInterval - 1.5) {
          rafId = window.requestAnimationFrame(frameLoop);
          return;
        }
      }
      lastDrawTs = ts;

      if (!lastFrameTs) lastFrameTs = ts;
      var rawDt = (ts - lastFrameTs) * 0.001;
      lastFrameTs = ts;

      // Guard against huge dt jumps on tab switch / unpause while preserving real-time speed at 15-30 FPS
      var dt = clamp(rawDt, 0.001, 0.085);

      // Smooth FPS measurement
      if (rawDt > 0.0005 && rawDt < 0.5) {
        fpsAccum += rawDt;
        fpsFrames++;
        if (fpsAccum >= 0.35) {
          state.fps = Math.round(fpsFrames / fpsAccum);
          fpsAccum = 0.0;
          fpsFrames = 0;
        }
      }

      step(dt);

      if (state.hudVisible && ts - lastHudUpdate > 120) {
        lastHudUpdate = ts;
        updateDynamicHud();
      }

      scheduleNextFrame(ts);
    }

    function startLoop() {
      if (!rafId && !fpsTimerId && !state.paused) {
        lastFrameTs = 0;
        lastDrawTs = 0;
        rafId = window.requestAnimationFrame(frameLoop);
      }
    }

    function stopLoop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (fpsTimerId) {
        window.clearTimeout(fpsTimerId);
        fpsTimerId = 0;
      }
    }

    // =========================================================================
    // Public API: window.AsciiEye
    // =========================================================================
    function setCursor(nx, ny) {
      var x = Number(nx);
      var y = Number(ny);
      if (!isFinite(x) || !isFinite(y)) return;
      x = clamp(x, 0.0, 1.0);
      y = clamp(y, 0.0, 1.0);

      if (hasCursorInput) {
        var dist = Math.hypot(x - cursorNX, y - cursorNY);
        cursorSpeed = Math.min(2.5, cursorSpeed + dist * 6.5);
        // Subtle micro-glitch twitch on sharp rapid cursor whip (rate-limited so it never spams)
        if (dist > 0.26 && time - lastWhipGlitchTime > 2.2 && glitchTimer <= 0.0) {
          lastWhipGlitchTime = time;
          startGlitch(randRange(0.35, 0.52), false);
        }
      }
      cursorNX = x;
      cursorNY = y;
      hasCursorInput = true;
      lastCursorMoveTime = time;

      // Record sample into circular-motion gesture trail (dedup tiny <0.006 jitters)
      var lastPt = cursorTrail.length > 0 ? cursorTrail[cursorTrail.length - 1] : null;
      if (!lastPt || Math.hypot(x - lastPt.x, y - lastPt.y) >= 0.006 || time - lastPt.t >= 0.04) {
        cursorTrail.push({ x: x, y: y, t: time });
        if (cursorTrail.length > 140) cursorTrail.shift();
      }
    }

    function setMode(mode) {
      var m = String(mode || "").toLowerCase().trim();
      if (VALID_MODES.indexOf(m) === -1) return false;
      var changed = state.mode !== m;
      state.mode = m;
      if (m === "auto" && changed) {
        autoCycleTimer = 0.0;
        autoInSlit = false;
        autoMidSlitGlitchDone = false;
        autoPhaseDuration = 7.8;
      }
      syncHudMeta();
      return true;
    }

    function setTheme(theme) {
      var t = String(theme || "").toLowerCase().trim();
      if (VALID_THEMES.indexOf(t) === -1) return false;
      state.theme = t;
      state.eyeColor = "";
      customPalette = null;
      syncHudMeta();
      return true;
    }

    function setEyeColor(hex) {
      var norm = normalizeHex(hex);
      if (norm === null) return false;
      state.eyeColor = norm;
      customPalette = norm ? deriveCustomPalette(norm) : null;
      syncHudMeta();
      return true;
    }

    function setBgColor(hex) {
      if (hex === "" || hex === null || hex === undefined) {
        state.bgColor = "#000000";
        targetBgColor = [0.0, 0.0, 0.0];
        syncBgDom();
        return true;
      }
      var norm = normalizeHex(hex);
      if (!norm) return false;
      state.bgColor = norm;
      targetBgColor = hexToRgb01(norm);
      syncBgDom();
      return true;
    }

    function setHudVisible(visible) {
      state.hudVisible = Boolean(visible);
      syncHudVisibility();
      if (state.hudVisible) {
        updateDynamicHud();
      }
    }

    function setScale(val) {
      var s = Number(val);
      if (!isFinite(s)) return false;
      state.scale = clamp(s, 0.5, 1.5);
      syncHudMeta();
      return true;
    }

    function setPaused(paused) {
      var next = Boolean(paused);
      if (state.paused === next) return;
      state.paused = next;
      if (document.body) {
        document.body.classList.toggle("is-paused", state.paused);
      }
      if (state.paused) {
        stopLoop();
      } else {
        startLoop();
      }
    }

    function setTargetFps(fps) {
      var n = Number(fps);
      if (!isFinite(n) || n <= 0) n = 0;
      else n = clamp(Math.round(n), 5, 240);
      if (state.targetFps === n) return true;
      state.targetFps = n;
      if (document.body) {
        document.body.classList.toggle("is-eco", n > 0 && n <= 45);
      }
      // Wake immediately when switching from throttled sleep back to full speed!
      if (!state.paused && fpsTimerId) {
        window.clearTimeout(fpsTimerId);
        fpsTimerId = 0;
        lastDrawTs = 0;
        rafId = window.requestAnimationFrame(frameLoop);
      }
      return true;
    }

    function triggerBlink() {
      startBlink(false);
    }

    function triggerGlitch(intensity) {
      startGlitch(intensity !== undefined ? intensity : 1.0, true);
    }

    function setRage(level) {
      if (level === null || level === undefined) {
        rageOverride = null;
        return true;
      }
      var v = Number(level);
      if (!isFinite(v)) return false;
      rageOverride = clamp(v, 0.0, 1.0);
      rageLevel = rageOverride;
      state.rage = rageLevel;
      return true;
    }

    function triggerRage(durationMs) {
      var ms = Number(durationMs);
      if (!isFinite(ms) || ms <= 0) ms = 4000;
      rageOverride = null;
      rageBurstTimer = clamp(ms / 1000.0, 0.4, 15.0);
      rageLevel = Math.max(rageLevel, 0.85);
      state.rage = rageLevel;
      startGlitch(0.95, false);
    }

    function getState() {
      return {
        mode: state.mode,
        theme: state.theme,
        eyeColor: state.eyeColor,
        bgColor: state.bgColor,
        hudVisible: state.hudVisible,
        scale: state.scale,
        paused: state.paused,
        targetFps: state.targetFps,
        fps: state.fps,
        gazeX: Number(state.gazeX.toFixed(4)),
        gazeY: Number(state.gazeY.toFixed(4)),
        slit: Number(slitAmount.toFixed(4)),
        rage: Number(state.rage.toFixed(4))
      };
    }

    function setSlitNow(val) {
      var v = clamp(Number(val), 0.0, 1.0);
      if (!isFinite(v)) return false;
      slitAmount = v;
      autoInSlit = v > 0.5;
      autoCycleTimer = 0.0;
      return true;
    }

    window.AsciiEye = {
      setCursor: setCursor,
      setMode: setMode,
      setTheme: setTheme,
      setEyeColor: setEyeColor,
      setBgColor: setBgColor,
      setHudVisible: setHudVisible,
      setScale: setScale,
      setPaused: setPaused,
      setTargetFps: setTargetFps,
      triggerBlink: triggerBlink,
      triggerGlitch: triggerGlitch,
      setRage: setRage,
      triggerRage: triggerRage,
      setSlitNow: setSlitNow,
      getState: getState
    };

    // =========================================================================
    // Lively Wallpaper & Wallpaper Engine Property Listeners
    // =========================================================================
    window.livelyPropertyListener = function (name, val) {
      if (name === "mode") {
        if (typeof val === "number") {
          setMode(VALID_MODES[clamp(Math.round(val), 0, VALID_MODES.length - 1)]);
        } else {
          setMode(val);
        }
      } else if (name === "theme") {
        if (typeof val === "number") {
          setTheme(VALID_THEMES[clamp(Math.round(val), 0, VALID_THEMES.length - 1)]);
        } else {
          setTheme(val);
        }
      } else if (name === "eyeColor") {
        setEyeColor(val);
      } else if (name === "bgColor") {
        setBgColor(val);
      } else if (name === "scale") {
        setScale(val);
      } else if (name === "hudVisible") {
        setHudVisible(Boolean(val));
      } else if (name === "triggerBlink") {
        triggerBlink();
      }
    };

    window.wallpaperPropertyListener = {
      applyUserProperties: function (properties) {
        if (!properties) return;
        if (properties.mode && properties.mode.value !== undefined) {
          setMode(properties.mode.value);
        }
        if (properties.theme && properties.theme.value !== undefined) {
          setTheme(properties.theme.value);
        }
        if (properties.eyeColor && properties.eyeColor.value !== undefined) {
          setEyeColor(properties.eyeColor.value);
        }
        if (properties.bgColor && properties.bgColor.value !== undefined) {
          setBgColor(properties.bgColor.value);
        }
        if (properties.scale && properties.scale.value !== undefined) {
          setScale(properties.scale.value);
        }
        if (properties.hudVisible && properties.hudVisible.value !== undefined) {
          setHudVisible(Boolean(properties.hudVisible.value));
        }
      },
      setPaused: function (isPaused) {
        setPaused(Boolean(isPaused));
      }
    };

    // =========================================================================
    // URL Query Parameters (?mode=...&theme=...&eyeColor=...&bgColor=...&hud=0|1&scale=...)
    // =========================================================================
    function applyQueryParams() {
      try {
        var params = new URLSearchParams(window.location.search || "");
        if (params.has("mode")) setMode(params.get("mode"));
        if (params.has("theme")) setTheme(params.get("theme"));
        if (params.has("eyeColor")) setEyeColor(params.get("eyeColor"));
        if (params.has("bgColor")) setBgColor(params.get("bgColor"));
        if (params.has("scale")) setScale(parseFloat(params.get("scale")));
        if (params.has("hud")) {
          var h = String(params.get("hud")).toLowerCase();
          setHudVisible(h === "1" || h === "true" || h === "yes" || h === "on");
        }
      } catch (e) {
        // Ignore malformed URLSearchParams in restricted contexts
      }
    }

    // =========================================================================
    // Native Mouse, Touch & Keyboard Listeners
    // =========================================================================
    window.addEventListener(
      "mousemove",
      function (e) {
        var w = Math.max(1, window.innerWidth);
        var h = Math.max(1, window.innerHeight);
        setCursor(e.clientX / w, e.clientY / h);
      },
      { passive: true }
    );

    window.addEventListener(
      "mousedown",
      function (e) {
        var w = Math.max(1, window.innerWidth);
        var h = Math.max(1, window.innerHeight);
        setCursor(e.clientX / w, e.clientY / h);
        dilationPulseBoost = Math.min(0.32, dilationPulseBoost + 0.18);
        triggerBlink();
      },
      { passive: true }
    );

    window.addEventListener(
      "touchmove",
      function (e) {
        if (!e.touches || !e.touches.length) return;
        var t = e.touches[0];
        setCursor(t.clientX / Math.max(1, window.innerWidth), t.clientY / Math.max(1, window.innerHeight));
      },
      { passive: true }
    );

    window.addEventListener(
      "touchstart",
      function (e) {
        if (e.touches && e.touches.length) {
          var t = e.touches[0];
          setCursor(t.clientX / Math.max(1, window.innerWidth), t.clientY / Math.max(1, window.innerHeight));
        }
        triggerBlink();
      },
      { passive: true }
    );

    window.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      var k = (e.key || "").toLowerCase();
      if (k === "1") {
        setMode("human");
      } else if (k === "2") {
        setMode("slit");
      } else if (k === "3") {
        setMode("auto");
      } else if (k === "t") {
        var idx = VALID_THEMES.indexOf(state.theme);
        setTheme(VALID_THEMES[(idx + 1) % VALID_THEMES.length]);
      } else if (k === "h") {
        setHudVisible(!state.hudVisible);
      } else if (k === "g") {
        triggerGlitch(1.0);
      } else if (k === "r") {
        triggerRage(4000);
      } else if (e.code === "Space" || k === " ") {
        e.preventDefault();
        triggerBlink();
      }
    });

    window.addEventListener("resize", handleResize);

    // --- Boot ---
    applyQueryParams();
    // Snap initial interpolated theme/custom colors & background immediately so first frame has zero flash!
    var initTheme = customPalette || THEMES[state.theme] || THEMES.crimson;
    activeColors.dark = initTheme.dark.slice();
    activeColors.mid = initTheme.mid.slice();
    activeColors.bright = initTheme.bright.slice();
    activeColors.sclera = initTheme.sclera.slice();
    activeColors.spec = initTheme.spec.slice();
    activeBgColor = targetBgColor.slice();
    if (state.mode === "slit") {
      slitAmount = 1.0;
    }

    syncBgDom();
    syncHudVisibility();
    syncHudMeta();
    handleResize();
    startLoop();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
