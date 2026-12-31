(function () {
  "use strict";

  // =========================================================================
  // Themes & Color Utilities
  // =========================================================================
  var VALID_THEMES = ["toxic", "frost", "crimson", "violet", "amber"];

  var THEMES = {
    toxic: {
      bg: "#04070a",
      spider: [66, 255, 26],       // #42ff1a vivid acid neon green (ref 00:00-00:10)
      spiderCore: [232, 255, 206], // incandescent white-lime body core
      spiderDark: [18, 128, 12],
      web: [198, 224, 238],        // crisp luminous silver-white / pale-blue web
      webNode: [232, 248, 255],
      webHighlight: [110, 255, 76],
      codeBase: [86, 134, 168],
      codeLit: [152, 238, 182],
      codeStr: [195, 235, 168]
    },
    frost: {
      bg: "#030812",
      spider: [85, 238, 255],      // #55eeff bright ice cyan (ref 00:10-00:15)
      spiderCore: [234, 253, 255],
      spiderDark: [18, 118, 152],
      web: [62, 206, 255],
      webNode: [156, 244, 255],
      webHighlight: [176, 252, 255],
      codeBase: [56, 132, 188],
      codeLit: [142, 238, 255],
      codeStr: [188, 245, 255]
    },
    crimson: {
      bg: "#070306",
      spider: [255, 38, 56],
      spiderCore: [255, 224, 228],
      spiderDark: [135, 12, 24],
      web: [214, 146, 156],
      webNode: [255, 194, 202],
      webHighlight: [255, 86, 102],
      codeBase: [148, 62, 74],
      codeLit: [255, 142, 156],
      codeStr: [255, 196, 178]
    },
    violet: {
      bg: "#06040d",
      spider: [186, 82, 255],
      spiderCore: [244, 224, 255],
      spiderDark: [88, 24, 148],
      web: [174, 140, 224],
      webNode: [228, 204, 255],
      webHighlight: [212, 134, 255],
      codeBase: [112, 86, 166],
      codeLit: [214, 170, 255],
      codeStr: [236, 198, 255]
    },
    amber: {
      bg: "#090603",
      spider: [255, 172, 28],
      spiderCore: [255, 244, 204],
      spiderDark: [142, 78, 10],
      web: [218, 184, 126],
      webNode: [255, 234, 184],
      webHighlight: [255, 204, 78],
      codeBase: [152, 112, 58],
      codeLit: [255, 212, 132],
      codeStr: [255, 234, 176]
    }
  };

  // Authentic monospace code lines matching the reference video's live canvas renderer aesthetic
  var CODE_BLOCKS = [
    [
      "const HSB = 12;",
      "const buckets = Array.from({ length: HSB }, () => []);",
      "const segs = [];",
      "",
      "function addSeg(x1, y1, x2, y2, a) {",
      "  segs.push({ x1, y1, x2, y2, a, b: Math.round(a * HSB) });",
      "}",
      "",
      "function bucketize() {",
      "  for (let b = 0; b < HSB; b++) buckets[b].length = 0;",
      "  for (let i = 0; i < segs.length; i++) {",
      "    const b = Math.min(HSB - 1, segs[i].b);",
      "    buckets[b].push(i);",
      "  }",
      "}",
      "",
      "function drawThreads(c) {",
      "  c.lineWidth = 1;",
      "  for (let b = 0; b < HSB; b++) {",
      "    const list = buckets[b];",
      "    if (!list.length) continue;",
      "    c.beginPath();",
      "    for (let i = 0; i < list.length; i++) {",
      "      const s = segs[list[i]];",
      "      c.moveTo(s.x1, s.y1);",
      "      c.lineTo(s.x2, s.y2);",
      "    }",
      "    c.strokeStyle = 'rgba(255,255,255,' + b / HSB + ')';",
      "    c.stroke();",
      "  }",
      "}"
    ],
    [
      "function drawGlyphs(c, list) {",
      "  c.font = FONT;",
      "  c.textAlign = 'center';",
      "  for (let i = 0; i < list.length; i++) {",
      "    const g = list[i];",
      "    c.fillStyle = g.col;",
      "    c.fillText(g.ch, g.x, g.y);",
      "  }",
      "}",
      "",
      "function solveIK(hx, hy, fx, fy, L1, L2, side) {",
      "  const dx = fx - hx, dy = fy - hy;",
      "  const d = Math.hypot(dx, dy) || 0.001;",
      "  const c = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);",
      "  const base = Math.atan2(dy, dx);",
      "  const knee = base + side * Math.acos(c);",
      "  return { kx: hx + Math.cos(knee) * L1, ky: hy + Math.sin(knee) * L1 };",
      "}",
      "",
      "function stepWeb(nodes, dt) {",
      "  for (let i = 0; i < nodes.length; i++) {",
      "    const n = nodes[i];",
      "    n.vx += (n.rx - n.x) * K_RESTORE * dt;",
      "    n.vy += (n.ry - n.y) * K_RESTORE * dt;",
      "    n.vx *= DAMP; n.vy *= DAMP;",
      "    n.x += n.vx * dt; n.y += n.vy * dt;",
      "  }",
      "}"
    ],
    [
      "const WEB_R = Math.min(innerWidth * 0.42, innerHeight * 0.46);",
      "const g = c.createRadialGradient(cx, cy, 0, cx, cy, r);",
      "g.addColorStop(0.0, 'rgba(66,255,26,0.45)');",
      "g.addColorStop(0.5, 'rgba(66,255,26,0.12)');",
      "g.addColorStop(1.0, 'rgba(0,0,0,0)');",
      "",
      "function stepLeg(leg, dt) {",
      "  if (!leg.stepping) {",
      "    const dist = Math.hypot(leg.x - leg.tx, leg.y - leg.ty);",
      "    if (dist > leg.reach) triggerStep(leg);",
      "    return;",
      "  }",
      "  leg.t = Math.min(1, leg.t + dt / leg.dur);",
      "  const e = smoothstep(0, 1, leg.t);",
      "  leg.x = lerp(leg.sx, leg.tx, e);",
      "  leg.y = lerp(leg.sy, leg.ty, e);",
      "  leg.lift = Math.sin(leg.t * Math.PI) * 18;",
      "  if (leg.t >= 1) pluckWeb(leg.x, leg.y, 14);",
      "}",
      "",
      "function grip(leg) {",
      "  let best = null, bestD = 9e9;",
      "  for (const n of webNodes) {",
      "    const d = Math.hypot(n.x - leg.tx, n.y - leg.ty);",
      "    if (d < bestD) { bestD = d; best = n; }",
      "  }",
      "  return best;",
      "}"
    ]
  ];

  // =========================================================================
  // Math & Color Helpers
  // =========================================================================
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpRgb(out, a, b, t) {
    out[0] = a[0] + (b[0] - a[0]) * t;
    out[1] = a[1] + (b[1] - a[1]) * t;
    out[2] = a[2] + (b[2] - a[2]) * t;
  }

  function smoothstep(e0, e1, x) {
    var t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function randRange(lo, hi) {
    return lo + Math.random() * (hi - lo);
  }

  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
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

  function hexToRgb255(hex) {
    var h = hex.charAt(0) === "#" ? hex.slice(1) : hex;
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16)
    ];
  }

  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var d = max - min;
    var h = 0, s = max === 0 ? 0 : d / max, v = max;
    if (d !== 0) {
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    return [h, s, v];
  }

  function hsvToRgb255(h, s, v) {
    h = ((h % 1) + 1) % 1;
    s = clamp(s, 0, 1);
    v = clamp(v, 0, 1);
    var i = Math.floor(h * 6);
    var f = h * 6 - i;
    var p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    var r, g, b;
    switch (i % 6) {
      case 0: r = v; g = t; b = p; break;
      case 1: r = q; g = v; b = p; break;
      case 2: r = p; g = v; b = t; break;
      case 3: r = p; g = q; b = v; break;
      case 4: r = t; g = p; b = v; break;
      default: r = v; g = p; b = q; break;
    }
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
  }

  function deriveCustomTheme(hex, baseTheme) {
    var rgb = hexToRgb255(hex);
    var hsv = rgbToHsv(rgb[0], rgb[1], rgb[2]);
    var h = hsv[0], s = hsv[1], v = hsv[2];
    var effS = s < 0.14 ? s : clamp(Math.max(s, 0.78), 0.78, 1.0);
    var effV = clamp(Math.max(v, 0.85), 0.85, 1.0);
    return {
      bg: baseTheme.bg,
      spider: hsvToRgb255(h, effS, effV),
      spiderCore: hsvToRgb255(h, clamp(effS * 0.18, 0, 0.22), 1.0),
      spiderDark: hsvToRgb255(h, clamp(effS * 1.05, 0, 1), clamp(effV * 0.45, 0.28, 0.52)),
      web: hsvToRgb255(h, clamp(effS * 0.42, 0.10, 0.58), 0.92),
      webNode: hsvToRgb255(h, clamp(effS * 0.25, 0.06, 0.38), 1.0),
      webHighlight: hsvToRgb255(h, clamp(effS * 0.70, 0, 0.92), 1.0),
      codeBase: hsvToRgb255(h, clamp(effS * 0.48, 0.10, 0.62), 0.58),
      codeLit: hsvToRgb255(h, clamp(effS * 0.38, 0.08, 0.55), 0.96),
      codeStr: hsvToRgb255(h, clamp(effS * 0.25, 0.05, 0.38), 1.0)
    };
  }

  function rgbaStr(rgb, a) {
    return (
      "rgba(" +
      clamp(Math.round(rgb[0]), 0, 255) + "," +
      clamp(Math.round(rgb[1]), 0, 255) + "," +
      clamp(Math.round(rgb[2]), 0, 255) + "," +
      clamp(a, 0, 1).toFixed(3) + ")"
    );
  }

  function rgbStr(rgb) {
    return (
      "rgb(" +
      clamp(Math.round(rgb[0]), 0, 255) + "," +
      clamp(Math.round(rgb[1]), 0, 255) + "," +
      clamp(Math.round(rgb[2]), 0, 255) + ")"
    );
  }

  // =========================================================================
  // Main Spider Wallpaper Engine
  // =========================================================================
  function init() {
    var stageEl = document.getElementById("stage");
    var canvas = document.getElementById("spider-canvas");
    var ctx = canvas.getContext("2d", { alpha: false });

    // Offscreen quarter-res additive phosphor bloom layer for blazing neon spider & web aura
    var glowCanvas = document.createElement("canvas");
    var glowCtx = glowCanvas.getContext("2d");
    // Offscreen static backdrop cache (bg + hub aura + static base code lines -> saves ~85% Canvas2D fillText CPU!)
    var codeBaseCanvas = document.createElement("canvas");
    var codeBaseCtx = codeBaseCanvas.getContext("2d", { alpha: false });
    var codeLinesLayout = []; // pre-computed code line positions for silky smooth radial lighting (0 hard clip edge!)
    var BUCKETS = 6;
    var segBuckets = [];
    for (var biInit = 0; biInit < BUCKETS; biInit++) segBuckets.push([]);
    var excitedSegs = [];

    var state = {
      theme: "toxic",
      accentColor: "",
      bgColor: "",
      scale: 1.0,
      retro: false,
      intensity: 0.78,
      paused: false,
      targetFps: 0,
      fps: 60
    };

    var width = window.innerWidth || 1920;
    var height = window.innerHeight || 1080;
    var dpr = 1;

    var time = 0;
    var rafId = 0;
    var fpsTimerId = 0;
    var lastFrameTs = 0;
    var lastDrawTs = 0;
    var renderedFrames = 0;
    var notifiedFirstFrame = false;
    var fpsAccum = 0;
    var fpsFrames = 0;

    // Color interpolation state
    var customThemeObj = null;
    var activePal = clonePal(THEMES.toxic);
    var activeBgRgb = hexToRgb255(THEMES.toxic.bg);
    var targetBgRgb = activeBgRgb.slice();
    var codeLayerDirty = true;
    var lastCodeRebuildTime = -10;

    // Cursor & Patrol state
    var cursorNX = 0.38;
    var cursorNY = 0.44;
    var cursorX = width * 0.38;
    var cursorY = height * 0.44;
    var prevCursorX = cursorX;
    var prevCursorY = cursorY;
    var hasCursorInput = false;
    var lastCursorMoveTime = -99;

    // Glitch / Electromagnetic Web Shockwave state
    var glitchTimer = 0;
    var glitchDuration = 0;
    var glitchLevel = 0;
    var shockwaves = []; // { x, y, r, maxR, speed, strength }
    var sparks = [];     // { x, y, vx, vy, life, maxLife, ch }

    // =========================================================================
    // Spring-Physics Spider Web
    // =========================================================================
    var SPOKES = 20;
    var RINGS = 14;
    var webHubX = width * 0.58;
    var webHubY = height * 0.55;
    var webMaxR = Math.hypot(width, height) * 0.62;
    var webNodes = [];       // flat array [ring * SPOKES + spoke]
    var hubNode = null;
    var spokeAngles = [];

    function clonePal(p) {
      return {
        bg: p.bg,
        spider: p.spider.slice(),
        spiderCore: p.spiderCore.slice(),
        spiderDark: p.spiderDark.slice(),
        web: p.web.slice(),
        webNode: p.webNode.slice(),
        webHighlight: p.webHighlight.slice(),
        codeBase: p.codeBase.slice(),
        codeLit: p.codeLit.slice(),
        codeStr: p.codeStr.slice()
      };
    }

    function buildWeb() {
      webHubX = width * 0.585;
      webHubY = height * 0.555;
      var minDim = Math.min(width, height);
      webMaxR = Math.hypot(width * 0.62, height * 0.62);

      spokeAngles = [];
      for (var s = 0; s < SPOKES; s++) {
        // Subtle deterministic organic angular irregularity so web looks hand-spun
        var jitter = Math.sin(s * 3.7 + 1.1) * 0.036 + Math.cos(s * 7.3) * 0.018;
        spokeAngles.push((s / SPOKES) * Math.PI * 2 + jitter);
      }

      hubNode = {
        ring: -1,
        spoke: -1,
        rx: webHubX,
        ry: webHubY,
        x: webHubX,
        y: webHubY,
        vx: 0,
        vy: 0,
        glow: 0.45,
        pinned: false
      };

      webNodes = [];
      for (var r = 0; r < RINGS; r++) {
        // Intricate concentric orb-weaver spiral matching ref 00:05-00:14
        var t = (r + 1) / RINGS;
        var baseRadius = minDim * 0.026 + Math.pow(t, 1.46) * (webMaxR - minDim * 0.026);
        for (var sp = 0; sp < SPOKES; sp++) {
          var ang = spokeAngles[sp] + r * 0.006;
          var rJitter = 1.0 + Math.sin(sp * 2.3 + r * 1.4) * 0.032;
          var rad = baseRadius * rJitter;
          var rx = webHubX + Math.cos(ang) * rad;
          var ry = webHubY + Math.sin(ang) * rad;
          webNodes.push({
            ring: r,
            spoke: sp,
            rx: rx,
            ry: ry,
            x: rx,
            y: ry,
            vx: 0,
            vy: 0,
            glow: 0,
            pinned: r === RINGS - 1
          });
        }
      }
    }

    function getWebNode(ring, spoke) {
      var s = ((spoke % SPOKES) + SPOKES) % SPOKES;
      if (ring < 0) return hubNode;
      if (ring >= RINGS) return null;
      return webNodes[ring * SPOKES + s];
    }

    function findNearestWebNode(x, y, maxDist) {
      var best = null;
      var bestD2 = maxDist * maxDist;
      var dh2 = (hubNode.x - x) * (hubNode.x - x) + (hubNode.y - y) * (hubNode.y - y);
      if (dh2 < bestD2) {
        bestD2 = dh2;
        best = hubNode;
      }
      for (var i = 0; i < webNodes.length; i++) {
        var n = webNodes[i];
        var dx = n.x - x;
        var dy = n.y - y;
        var d2 = dx * dx + dy * dy;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = n;
        }
      }
      return best;
    }

    function pluckWeb(x, y, radius, fx, fy, glowBoost) {
      var r2 = radius * radius;
      var all = webNodes;
      for (var i = -1; i < all.length; i++) {
        var n = i === -1 ? hubNode : all[i];
        if (n.pinned) continue;
        var dx = n.x - x;
        var dy = n.y - y;
        var d2 = dx * dx + dy * dy;
        if (d2 < r2) {
          var falloff = 1.0 - Math.sqrt(d2) / radius;
          var f = falloff * falloff;
          n.vx += fx * f;
          n.vy += fy * f;
          n.glow = Math.min(1.5, n.glow + (glowBoost || 0.75) * falloff);
        }
      }
    }

    function spawnSparks(x, y, count, speedScale) {
      var chars = ["*", "+", ".", ":", "'"];
      for (var i = 0; i < count; i++) {
        var a = Math.random() * Math.PI * 2;
        var spd = randRange(35, 130) * (speedScale || 1.0);
        sparks.push({
          x: x,
          y: y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          life: randRange(0.28, 0.75),
          maxLife: 0.75,
          ch: chars[Math.floor(Math.random() * chars.length)]
        });
      }
      if (sparks.length > 96) {
        sparks.splice(0, sparks.length - 96);
      }
    }

    function updateWebPhysics(dt) {
      var kRestore = 24.0;
      var kNeighbor = 13.5;
      var damp = Math.exp(-dt * 4.4);

      // Update expanding shockwave ripples
      for (var w = shockwaves.length - 1; w >= 0; w--) {
        var sw = shockwaves[w];
        var prevR = sw.r;
        sw.r += sw.speed * dt;
        var band = 46;
        for (var ni = -1; ni < webNodes.length; ni++) {
          var wn = ni === -1 ? hubNode : webNodes[ni];
          if (wn.pinned) continue;
          var d = Math.hypot(wn.x - sw.x, wn.y - sw.y);
          if (d >= prevR - band && d <= sw.r + band) {
            var invD = d > 1 ? 1 / d : 0;
            var amp = sw.strength * (1.0 - sw.r / sw.maxR);
            wn.vx += (wn.x - sw.x) * invD * amp * dt * 16;
            wn.vy += (wn.y - sw.y) * invD * amp * dt * 16;
            wn.glow = Math.min(1.6, wn.glow + 0.9 * (1.0 - sw.r / sw.maxR));
          }
        }
        if (sw.r >= sw.maxR) {
          shockwaves.splice(w, 1);
        }
      }

      // Hub spring + subtle breathing
      hubNode.vx += (hubNode.rx - hubNode.x) * (kRestore * 1.4) * dt;
      hubNode.vy += (hubNode.ry - hubNode.y) * (kRestore * 1.4) * dt;
      hubNode.vx *= damp;
      hubNode.vy *= damp;
      hubNode.x += hubNode.vx * dt;
      hubNode.y += hubNode.vy * dt;
      hubNode.glow = Math.max(0.25, hubNode.glow * Math.exp(-dt * 2.4));

      // Ring nodes spring + elastic neighbor propagation
      for (var r = 0; r < RINGS; r++) {
        for (var s = 0; s < SPOKES; s++) {
          var n = webNodes[r * SPOKES + s];
          if (n.pinned) {
            n.glow *= Math.exp(-dt * 2.4);
            continue;
          }

          var fx = (n.rx - n.x) * kRestore;
          var fy = (n.ry - n.y) * kRestore;

          // Neighbor coupling along ring (left/right) and spoke (inner/outer)
          var nL = getWebNode(r, s - 1);
          var nR = getWebNode(r, s + 1);
          var nIn = getWebNode(r - 1, s);
          var nOut = getWebNode(r + 1, s);

          if (nL) {
            fx += ((nL.x - nL.rx) - (n.x - n.rx)) * kNeighbor;
            fy += ((nL.y - nL.ry) - (n.y - n.ry)) * kNeighbor;
          }
          if (nR) {
            fx += ((nR.x - nR.rx) - (n.x - n.rx)) * kNeighbor;
            fy += ((nR.y - nR.ry) - (n.y - n.ry)) * kNeighbor;
          }
          if (nIn) {
            fx += ((nIn.x - nIn.rx) - (n.x - n.rx)) * kNeighbor;
            fy += ((nIn.y - nIn.ry) - (n.y - n.ry)) * kNeighbor;
          }
          if (nOut) {
            fx += ((nOut.x - nOut.rx) - (n.x - n.rx)) * kNeighbor;
            fy += ((nOut.y - nOut.ry) - (n.y - n.ry)) * kNeighbor;
          }

          n.vx = (n.vx + fx * dt) * damp;
          n.vy = (n.vy + fy * dt) * damp;
          n.x += n.vx * dt;
          n.y += n.vy * dt;

          // Clamp extreme displacement so web never tangles
          var ox = n.x - n.rx;
          var oy = n.y - n.ry;
          var od = Math.hypot(ox, oy);
          if (od > 42) {
            n.x = n.rx + (ox / od) * 42;
            n.y = n.ry + (oy / od) * 42;
          }

          n.glow *= Math.exp(-dt * 2.4);
        }
      }

      // Update sparks
      for (var k = sparks.length - 1; k >= 0; k--) {
        var sp = sparks[k];
        sp.life -= dt;
        if (sp.life <= 0) {
          sparks.splice(k, 1);
          continue;
        }
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vx *= Math.exp(-dt * 3.5);
        sp.vy *= Math.exp(-dt * 3.5);
      }
    }

    // =========================================================================
    // Articulated 8-Legged Procedural IK Spider
    // =========================================================================
    // Pair configurations (side: -1 = left, +1 = right)
    // Cleanly fanned 8-leg orb-weaver stance matching ref 00:01-00:15 (ZERO leg crossing!)
    // L1 + L2 ≈ reach * 1.06 gives natural crisp arachnid knee bends strictly inside each leg's angular lane!
    var LEG_SPECS = [
      { pair: 0, side: -1, group: 0, hipFwd: 17, hipSide: -10, restAng: -0.44, reach: 152, L1: 78, L2: 84, kneeBend: -1 },
      { pair: 0, side:  1, group: 1, hipFwd: 17, hipSide:  10, restAng:  0.44, reach: 152, L1: 78, L2: 84, kneeBend:  1 },
      { pair: 1, side: -1, group: 1, hipFwd:  8, hipSide: -13, restAng: -1.04, reach: 142, L1: 73, L2: 78, kneeBend: -1 },
      { pair: 1, side:  1, group: 0, hipFwd:  8, hipSide:  13, restAng:  1.04, reach: 142, L1: 73, L2: 78, kneeBend:  1 },
      { pair: 2, side: -1, group: 0, hipFwd: -1, hipSide: -13, restAng: -1.72, reach: 132, L1: 68, L2: 73, kneeBend:  1 },
      { pair: 2, side:  1, group: 1, hipFwd: -1, hipSide:  13, restAng:  1.72, reach: 132, L1: 68, L2: 73, kneeBend: -1 },
      { pair: 3, side: -1, group: 1, hipFwd: -9, hipSide: -10, restAng: -2.38, reach: 148, L1: 76, L2: 82, kneeBend:  1 },
      { pair: 3, side:  1, group: 0, hipFwd: -9, hipSide:  10, restAng:  2.38, reach: 148, L1: 76, L2: 82, kneeBend: -1 }
    ];

    var spider = {
      x: width * 0.44,
      y: height * 0.44,
      vx: 0,
      vy: 0,
      angle: 0.45,
      angVel: 0,
      bobPhase: 0,
      patrolX: width * 0.45,
      patrolY: height * 0.45,
      nextPatrolTime: 0.5,
      skitterBoost: 0,
      legs: []
    };

    function getSpiderScale() {
      var base = clamp(Math.min(width, height) / 1080, 0.58, 1.35) * 1.14;
      return base * state.scale;
    }

    function computeIdealFoot(spec, leadX, leadY) {
      var sc = getSpiderScale();
      var ang = spider.angle + spec.restAng;
      var reach = spec.reach * sc;
      var ix = spider.x + Math.cos(ang) * reach + leadX;
      var iy = spider.y + Math.sin(ang) * reach + leadY;
      // Gently bias toward nearby web node without ever collapsing neighboring feet together!
      var near = findNearestWebNode(ix, iy, 36 * sc);
      if (near) {
        return { x: lerp(ix, near.x, 0.34), y: lerp(iy, near.y, 0.34), node: near };
      }
      return { x: ix, y: iy, node: null };
    }

    function initSpider() {
      spider.x = width * 0.42;
      spider.y = height * 0.44;
      spider.angle = 2.18; // Graceful diagonal stalking stance facing lower-left across the web (ref 00:05-00:14)
      spider.vx = 0;
      spider.vy = 0;
      spider.patrolX = width * 0.42;
      spider.patrolY = height * 0.44;
      spider.nextPatrolTime = 2.2;

      spider.legs = LEG_SPECS.map(function (spec) {
        var ideal = computeIdealFoot(spec, 0, 0);
        return {
          spec: spec,
          x: ideal.x,
          y: ideal.y,
          sx: ideal.x,
          sy: ideal.y,
          tx: ideal.x,
          ty: ideal.y,
          stepping: false,
          t: 1,
          dur: 0.16,
          lift: 0,
          anchoredNode: ideal.node
        };
      });
    }

    function pickNextPatrolTarget() {
      // Pick an organic patrol waypoint on the mid/inner orb web rings (rings 1..7)
      var ring = Math.floor(randRange(1, Math.min(8, RINGS - 2)));
      var spoke = Math.floor(Math.random() * SPOKES);
      var node = getWebNode(ring, spoke);
      if (node) {
        var padX = width * 0.12;
        var padY = height * 0.14;
        spider.patrolX = clamp(node.rx, padX, width - padX);
        spider.patrolY = clamp(node.ry, padY, height - padY);
      }
    }

    function updateSpider(dt) {
      var sc = getSpiderScale();
      var isIdle = !hasCursorInput || (time - lastCursorMoveTime > 4.0);
      spider.skitterBoost *= Math.exp(-dt * 2.8);

      var goalX, goalY, stopDist;
      if (isIdle) {
        if (time >= spider.nextPatrolTime) {
          pickNextPatrolTarget();
          spider.nextPatrolTime = time + randRange(2.4, 5.2);
        }
        goalX = spider.patrolX;
        goalY = spider.patrolY;
        stopDist = 14 * sc;
      } else {
        goalX = cursorX;
        goalY = cursorY;
        // Stalk close to the cursor and watch menacingly just in front of it!
        stopDist = 52 * sc;
      }

      var dx = goalX - spider.x;
      var dy = goalY - spider.y;
      var dist = Math.hypot(dx, dy);
      var desiredAngle = dist > 6 ? Math.atan2(dy, dx) : spider.angle;

      // Smooth angular steering
      var angDiff = wrapAngle(desiredAngle - spider.angle);
      var turnRate = isIdle ? 4.2 : 7.8;
      spider.angle = wrapAngle(spider.angle + angDiff * (1.0 - Math.exp(-dt * turnRate)));

      // Move body along web toward target
      var maxSpeed = (isIdle ? 135 : 275) * sc * (1.0 + 0.65 * spider.skitterBoost);
      var targetSpeed = 0;
      if (dist > stopDist) {
        targetSpeed = maxSpeed * smoothstep(stopDist, stopDist + 130 * sc, dist);
        // Slightly slow down while making a sharp turn for natural arachnid motion
        targetSpeed *= clamp(1.0 - Math.abs(angDiff) * 0.35, 0.28, 1.0);
      }

      var dirX = dist > 0.01 ? dx / dist : Math.cos(spider.angle);
      var dirY = dist > 0.01 ? dy / dist : Math.sin(spider.angle);
      var accel = 1.0 - Math.exp(-dt * 6.5);
      spider.vx = lerp(spider.vx, dirX * targetSpeed, accel);
      spider.vy = lerp(spider.vy, dirY * targetSpeed, accel);

      spider.x = clamp(spider.x + spider.vx * dt, width * 0.06, width * 0.94);
      spider.y = clamp(spider.y + spider.vy * dt, height * 0.07, height * 0.93);

      var speed = Math.hypot(spider.vx, spider.vy);
      spider.bobPhase += dt * (2.2 + speed * 0.032);

      // Gently depress web right underneath spider body weight
      var bodyNode = findNearestWebNode(spider.x, spider.y, 70 * sc);
      if (bodyNode && !bodyNode.pinned) {
        bodyNode.glow = Math.max(bodyNode.glow, 0.55);
      }

      // Count active stepping legs per alternating gait group (Group 0 vs Group 1)
      var steppingGroup0 = 0;
      var steppingGroup1 = 0;
      for (var i = 0; i < spider.legs.length; i++) {
        if (spider.legs[i].stepping) {
          if (spider.legs[i].spec.group === 0) steppingGroup0++;
          else steppingGroup1++;
        }
      }

      // Step legs with alternating 4+4 spider gait (tighter threshold during turns so legs never twist!)
      var leadX = spider.vx * 0.18;
      var leadY = spider.vy * 0.18;
      var stepThreshold = (Math.abs(angDiff) > 0.25 ? 24 : 32) * sc;

      for (var j = 0; j < spider.legs.length; j++) {
        var leg = spider.legs[j];
        var spec = leg.spec;

        if (leg.stepping) {
          leg.t += dt / leg.dur;
          if (leg.t >= 1.0) {
            leg.t = 1.0;
            leg.stepping = false;
            leg.x = leg.tx;
            leg.y = leg.ty;
            leg.lift = 0;
            // Pluck web spring physics on touchdown!
            var impX = (leg.tx - leg.sx) * 1.45;
            var impY = (leg.ty - leg.sy) * 1.45;
            pluckWeb(leg.x, leg.y, 88 * sc, impX, impY, 0.85);
            if (speed > 65 * sc || spider.skitterBoost > 0.2) {
              spawnSparks(leg.x, leg.y, 2, 0.65);
            }
          } else {
            var e = smoothstep(0, 1, leg.t);
            leg.x = lerp(leg.sx, leg.tx, e);
            leg.y = lerp(leg.sy, leg.ty, e);
            leg.lift = Math.sin(leg.t * Math.PI) * (19 * sc);
          }
        } else {
          // Gently follow anchored web node's elastic oscillation while planted
          if (leg.anchoredNode && !leg.anchoredNode.pinned) {
            leg.x = lerp(leg.x, leg.anchoredNode.x, 0.14);
            leg.y = lerp(leg.y, leg.anchoredNode.y, 0.14);
          }

          var ideal = computeIdealFoot(spec, leadX, leadY);
          var err = Math.hypot(leg.x - ideal.x, leg.y - ideal.y);
          var oppStepping = spec.group === 0 ? steppingGroup1 : steppingGroup0;

          // Allow step when opposite group is planted (or leg is severely overstretched)
          if ((err > stepThreshold && oppStepping === 0) || err > stepThreshold * 1.95) {
            leg.stepping = true;
            leg.t = 0;
            leg.dur = clamp(0.175 - speed * 0.00022, 0.095, 0.185);
            leg.sx = leg.x;
            leg.sy = leg.y;
            leg.tx = ideal.x;
            leg.ty = ideal.y;
            leg.anchoredNode = ideal.node;
            if (spec.group === 0) steppingGroup0++;
            else steppingGroup1++;
          }
        }
      }
    }

    // Analytical 2-bone IK solver with restrained lateral bend + graceful 3D upward arachnid knee arch
    function solveLegIK(hx, hy, fx, fy, L1, L2, bendSign, lift, sc) {
      var dx = fx - hx;
      var dy = fy - hy;
      var rawDist = Math.hypot(dx, dy) || 0.001;
      var maxReach = (L1 + L2) * 0.99;
      var minReach = Math.max(Math.abs(L1 - L2) + 12, (L1 + L2) * 0.62);
      var d = clamp(rawDist, minReach, maxReach);

      var cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
      // Cap lateral knee splay to <= 0.30 rad (~17 deg) so adjacent legs stay cleanly fanned with ZERO crossing!
      var bendAngle = Math.min(Math.acos(cosA), 0.30);
      var baseAng = Math.atan2(dy, dx);
      var kneeAng = baseAng + bendSign * bendAngle;

      // Iconic 3D orb-weaver knee arch rising cleanly above the web plane!
      var archHeight = (14 * (sc || 1)) + lift * 0.72;
      var kx = hx + Math.cos(kneeAng) * L1;
      var ky = hy + Math.sin(kneeAng) * L1 - archHeight;
      // Mid-tibia joint for sleek 3-segment visual taper
      var mx = lerp(kx, fx, 0.54);
      var my = lerp(ky, fy, 0.54) - archHeight * 0.28;
      return { kx: kx, ky: ky, mx: mx, my: my };
    }

    // =========================================================================
    // Monospace Code Background Layout (Smooth Radial Lighting — Zero Hard Clip Edges!)
    // =========================================================================
    function rebuildCodeLayers() {
      codeLinesLayout = [];
      var fontSize = state.retro ? clamp(Math.round(width / 108), 13, 18) : clamp(Math.round(width / 132), 11, 14);
      var lineH = Math.round(fontSize * 1.48);
      var sc = getSpiderScale();
      var hubR = 390 * sc;
      var intens = state.intensity;

      // Arrange 3 crisp staggered code editor panes across screen (matching ref 00:05-00:14)
      var colStarts = [
        { x: Math.round(width * 0.04), yStart: Math.round(height * 0.06), block: 0 },
        { x: Math.round(width * 0.39), yStart: Math.round(height * 0.04), block: 1 },
        { x: Math.round(width * 0.72), yStart: Math.round(height * 0.10), block: 2 }
      ];

      for (var c = 0; c < colStarts.length; c++) {
        var col = colStarts[c];
        var lines = CODE_BLOCKS[col.block];
        var y = col.yStart;
        var idx = 0;
        while (y < height - 12) {
          var line = lines[idx % lines.length];
          if (line.length > 0) {
            var midX = col.x + Math.min(line.length * fontSize * 0.32, width * 0.16);
            var dHub = Math.hypot(midX - webHubX, y - webHubY);
            var gHub = smoothstep(hubR, 40, dHub) * 0.62;
            codeLinesLayout.push({
              text: line,
              x: col.x,
              y: y,
              midX: midX,
              gHub: gHub,
              hasStr: line.indexOf("'") !== -1
            });
          }
          y += lineH;
          idx++;
        }
      }

      // Pre-render static backdrop (bgColor + hub radial aura + base hub-lit code lines) into offscreen canvas!
      var bw = Math.max(1, Math.round(width * dpr));
      var bh = Math.max(1, Math.round(height * dpr));
      if (codeBaseCanvas.width !== bw || codeBaseCanvas.height !== bh) {
        codeBaseCanvas.width = bw;
        codeBaseCanvas.height = bh;
      }
      codeBaseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      codeBaseCtx.fillStyle = rgbStr(activeBgRgb);
      codeBaseCtx.fillRect(0, 0, width, height);

      var bgAura = codeBaseCtx.createRadialGradient(webHubX, webHubY, 20, webHubX, webHubY, Math.max(width, height) * 0.62);
      bgAura.addColorStop(0.0, rgbaStr(activePal.codeBase, 0.13 * intens));
      bgAura.addColorStop(0.55, rgbaStr(activePal.codeBase, 0.04 * intens));
      bgAura.addColorStop(1.0, "rgba(0,0,0,0)");
      codeBaseCtx.fillStyle = bgAura;
      codeBaseCtx.fillRect(0, 0, width, height);

      codeBaseCtx.font = '600 ' + fontSize + 'px "Cascadia Mono", "Consolas", "Lucida Console", "Courier New", monospace';
      codeBaseCtx.textAlign = "left";
      codeBaseCtx.textBaseline = "top";
      for (var li = 0; li < codeLinesLayout.length; li++) {
        var ln = codeLinesLayout[li];
        var baseCol = ln.hasStr ? activePal.codeStr : activePal.codeBase;
        var litCol = ln.hasStr ? activePal.codeStr : activePal.codeLit;
        var cr = lerp(baseCol[0], litCol[0], ln.gHub);
        var cg = lerp(baseCol[1], litCol[1], ln.gHub);
        var cb = lerp(baseCol[2], litCol[2], ln.gHub);
        var alpha = clamp((0.14 + ln.gHub * 0.44) * (0.55 + 0.55 * intens), 0.08, 0.64);
        codeBaseCtx.fillStyle = "rgba(" + Math.round(cr) + "," + Math.round(cg) + "," + Math.round(cb) + "," + alpha.toFixed(3) + ")";
        codeBaseCtx.fillText(ln.text, ln.x, ln.y);
      }

      codeLayerDirty = false;
      lastCodeRebuildTime = time;
    }

    // =========================================================================
    // Rendering Helpers (100% Strictly ASCII Spider + Glowing Web + Bloom)
    // =========================================================================
    function drawAsciiSegment(c, x1, y1, x2, y2, spacing, chars, fontStr, fillCol, glowTarget) {
      var dx = x2 - x1;
      var dy = y2 - y1;
      var len = Math.hypot(dx, dy);
      if (len < 1) return;
      var steps = Math.max(2, Math.floor(len / spacing));
      var ang = Math.atan2(dy, dx);

      // Subtle directional ASCII stroke character bias
      var dirChar = "-";
      var absA = Math.abs(wrapAngle(ang));
      if (absA > 0.42 && absA < 1.15) dirChar = dy * dx >= 0 ? "\\" : "/";
      else if (absA >= 1.15 && absA <= 2.0) dirChar = "|";
      else if (absA > 2.0 && absA < 2.72) dirChar = dy * dx >= 0 ? "\\" : "/";

      c.font = fontStr;
      c.fillStyle = fillCol;
      for (var i = 0; i <= steps; i++) {
        var t = i / steps;
        var px = x1 + dx * t;
        var py = y1 + dy * t;
        var ch = (i % 3 === 1 && chars.length > 1) ? dirChar : chars[i % chars.length];
        c.fillText(ch, px, py);
      }

      if (glowTarget) {
        glowTarget.beginPath();
        glowTarget.moveTo(x1 * 0.25, y1 * 0.25);
        glowTarget.lineTo(x2 * 0.25, y2 * 0.25);
        glowTarget.stroke();
      }
    }

    function drawAsciiSpider(c, gCtx) {
      var sc = getSpiderScale();
      var cosA = Math.cos(spider.angle);
      var sinA = Math.sin(spider.angle);
      var rightX = -sinA;
      var rightY = cosA;

      var bob = Math.sin(spider.bobPhase) * 2.2 * sc;
      var bodyX = spider.x;
      var bodyY = spider.y + bob;

      var glitchJitterX = glitchLevel > 0.05 ? (Math.random() - 0.5) * 14 * glitchLevel : 0;
      var glitchJitterY = glitchLevel > 0.05 ? (Math.random() - 0.5) * 6 * glitchLevel : 0;
      bodyX += glitchJitterX;
      bodyY += glitchJitterY;

      var baseGlyphPx = Math.max(9, Math.round((state.retro ? 13 : 10.6) * sc));
      var legGlyphPx = Math.max(8, Math.round((state.retro ? 11.5 : 9.4) * sc));
      var bodyFont = '800 ' + baseGlyphPx + 'px "Cascadia Mono", "Consolas", "Courier New", monospace';
      var legFont = '800 ' + legGlyphPx + 'px "Cascadia Mono", "Consolas", "Courier New", monospace';
      var jointFont = '900 ' + Math.round(legGlyphPx * 1.15) + 'px "Cascadia Mono", "Consolas", "Courier New", monospace';

      // Subtle dark grounding shadow right beneath spider so its 8 articulated legs & body POP cleanly above the code!
      var bgShadow = c.createRadialGradient(bodyX, bodyY, 8 * sc, bodyX, bodyY, 155 * sc);
      bgShadow.addColorStop(0.0, rgbaStr(activeBgRgb, 0.72));
      bgShadow.addColorStop(0.55, rgbaStr(activeBgRgb, 0.34));
      bgShadow.addColorStop(1.0, "rgba(0,0,0,0)");
      c.fillStyle = bgShadow;
      c.beginPath();
      c.arc(bodyX, bodyY, 155 * sc, 0, Math.PI * 2);
      c.fill();

      c.textAlign = "center";
      c.textBaseline = "middle";

      var legMainCol = rgbStr(activePal.spider);
      var legBrightCol = rgbStr(activePal.spiderCore);
      var legDimCol = rgbaStr(activePal.spider, 0.88);
      var glitchChars = ["/", "\\", "|", "X", "!", "#", "%", "0", "1"];

      // Prepare crisp glow canvas stroke for spider legs
      gCtx.lineCap = "round";
      gCtx.strokeStyle = rgbaStr(activePal.spider, 0.78 * state.intensity);
      gCtx.lineWidth = Math.max(1.8, 3.0 * sc);

      // --- 1. Draw 8 Articulated 3-Segment IK Legs in Crisp Glowing ASCII ---
      for (var i = 0; i < spider.legs.length; i++) {
        var leg = spider.legs[i];
        var spec = leg.spec;

        var hx = bodyX + cosA * (spec.hipFwd * sc) + rightX * (spec.hipSide * sc);
        var hy = bodyY + sinA * (spec.hipFwd * sc) + rightY * (spec.hipSide * sc);
        var fx = leg.x + glitchJitterX * 0.4;
        var fy = leg.y - leg.lift + glitchJitterY * 0.4;

        var ik = solveLegIK(hx, hy, fx, fy, spec.L1 * sc, spec.L2 * sc, spec.kneeBend, leg.lift, sc);

        // Subtle crisp luminous core tendon line underneath ASCII glyphs so all 8 legs read unmistakably!
        c.save();
        c.lineCap = "round";
        c.beginPath();
        c.moveTo(hx, hy);
        c.lineTo(ik.kx, ik.ky);
        c.lineTo(ik.mx, ik.my);
        c.lineTo(fx, fy);
        c.lineWidth = Math.max(2.0, 3.4 * sc);
        c.strokeStyle = rgbaStr(activePal.spider, 0.34);
        c.stroke();
        c.restore();

        var femurChars = glitchLevel > 0.25 ? glitchChars : ["#", "%", "*", "+"];
        var tibiaChars = glitchLevel > 0.25 ? glitchChars : ["*", "+", "=", ":"];
        var tarsusChars = glitchLevel > 0.25 ? glitchChars : ["+", ":", ".", "'"];

        drawAsciiSegment(c, hx, hy, ik.kx, ik.ky, legGlyphPx * 0.66, femurChars, legFont, legMainCol, gCtx);
        drawAsciiSegment(c, ik.kx, ik.ky, ik.mx, ik.my, legGlyphPx * 0.70, tibiaChars, legFont, legMainCol, gCtx);
        drawAsciiSegment(c, ik.mx, ik.my, fx, fy, legGlyphPx * 0.74, tarsusChars, legFont, legDimCol, gCtx);

        // Bright ASCII knee joint highlight & claw tip node
        c.font = jointFont;
        c.fillStyle = legBrightCol;
        c.fillText("@", ik.kx, ik.ky);
        c.font = legFont;
        c.fillStyle = rgbaStr(activePal.spiderCore, 0.95);
        c.fillText(leg.stepping ? "*" : "+", fx, fy);
      }

      // --- 2. Pedipalps / Fangs (Front twitching pincers) ---
      var palpTwitch = Math.sin(time * 9.5) * 0.16;
      for (var ps = -1; ps <= 1; ps += 2) {
        var phx = bodyX + cosA * (24 * sc) + rightX * (ps * 6 * sc);
        var phy = bodyY + sinA * (24 * sc) + rightY * (ps * 6 * sc);
        var pAng = spider.angle + ps * (0.34 + palpTwitch * ps);
        var ptx = phx + Math.cos(pAng) * (19 * sc);
        var pty = phy + Math.sin(pAng) * (19 * sc);
        drawAsciiSegment(c, phx, phy, ptx, pty, legGlyphPx * 0.72, ["+", ":", "*"], legFont, legBrightCol, gCtx);
      }

      // --- 3. Sculpted Two-Part ASCII Body: Teardrop Abdomen + Distinct Cephalothorax ---
      var cellStep = Math.max(5.2, (state.retro ? 7.8 : 6.0) * sc);
      var bodyGlyphs = [" ", ".", ":", "=", "+", "*", "&", "%", "#", "@"];

      // Distinct anatomical spacing: teardrop abdomen (-28*sc) + narrow waist (-6*sc) + rounded cephalothorax (+13*sc)
      var abCx = -28 * sc;
      var abRx = 27 * sc;
      var abRy = 18 * sc;

      var thCx = 13 * sc;
      var thRx = 14.5 * sc;
      var thRy = 12 * sc;

      c.font = bodyFont;
      for (var ly = -24 * sc; ly <= 24 * sc; ly += cellStep) {
        for (var lx = -58 * sc; lx <= 32 * sc; lx += cellStep * 0.86) {
          var abDx = (lx - abCx) / abRx;
          var taper = lx < abCx ? (1.0 - clamp((-abDx) * 0.38, 0, 0.42)) : (1.0 - clamp(abDx * 0.28, 0, 0.32));
          var abDy = ly / (abRy * taper);
          var dAb = Math.sqrt(abDx * abDx + abDy * abDy);

          var thDx = (lx - thCx) / thRx;
          var thDy = ly / thRy;
          var dTh = Math.sqrt(thDx * thDx + thDy * thDy);

          var wDx = (lx + 3 * sc) / (6.5 * sc);
          var wDy = ly / (4.5 * sc);
          var dWaist = Math.sqrt(wDx * wDx + wDy * wDy);

          var d = Math.min(dAb, Math.min(dTh, dWaist));
          if (d > 1.0) continue;

          var dome = Math.sqrt(Math.max(0.05, 1.0 - d * d));
          var dorsalStripe = dAb < 1.0 ? (0.84 + 0.16 * Math.cos(ly * 0.34 / sc) * Math.sin(lx * 0.24 / sc)) : 1.0;
          var shade = clamp(dome * dorsalStripe, 0, 1);

          var wx = bodyX + cosA * lx + rightX * ly;
          var wy = bodyY + sinA * lx + rightY * ly;

          var gIdx = clamp(Math.floor(Math.pow(shade, 0.68) * (bodyGlyphs.length - 1)) + 1, 1, bodyGlyphs.length - 1);
          var ch = (glitchLevel > 0.35 && Math.random() < glitchLevel * 0.28)
            ? glitchChars[Math.floor(Math.random() * glitchChars.length)]
            : bodyGlyphs[gIdx];

          // Luminous neon rim -> bright crisp white-tinted center (preserving legible ASCII glyphs!)
          var coreBlend = smoothstep(0.54, 0.96, shade);
          var rC = lerp(activePal.spider[0], activePal.spiderCore[0], coreBlend);
          var gC = lerp(activePal.spider[1], activePal.spiderCore[1], coreBlend);
          var bC = lerp(activePal.spider[2], activePal.spiderCore[2], coreBlend);
          if (shade < 0.38) {
            rC = lerp(activePal.spiderDark[0], rC, shade / 0.38);
            gC = lerp(activePal.spiderDark[1], gC, shade / 0.38);
            bC = lerp(activePal.spiderDark[2], bC, shade / 0.38);
          }

          c.fillStyle = "rgb(" + Math.round(rC) + "," + Math.round(gC) + "," + Math.round(bC) + ")";
          c.fillText(ch, wx, wy);
        }
      }

      // Bright pinpoint arachnid eye cluster on front of cephalothorax
      c.font = legFont;
      c.fillStyle = "#ffffff";
      for (var ey = -1; ey <= 1; ey += 2) {
        var ex1 = bodyX + cosA * (25.5 * sc) + rightX * (ey * 3.8 * sc);
        var ey1 = bodyY + sinA * (25.5 * sc) + rightY * (ey * 3.8 * sc);
        c.fillText("o", ex1, ey1);
      }

      // Controlled radiant neon phosphor body glow (preserves distinct 2-segment teardrop silhouette!)
      var gxAb = (bodyX + cosA * abCx) * 0.25;
      var gyAb = (bodyY + sinA * abCx) * 0.25;
      var gxTh = (bodyX + cosA * thCx) * 0.25;
      var gyTh = (bodyY + sinA * thCx) * 0.25;

      var gr1 = gCtx.createRadialGradient(gxAb, gyAb, 1, gxAb, gyAb, 17 * sc);
      gr1.addColorStop(0.0, rgbaStr(activePal.spiderCore, 0.72 * state.intensity));
      gr1.addColorStop(0.40, rgbaStr(activePal.spider, 0.56 * state.intensity));
      gr1.addColorStop(1.0, "rgba(0,0,0,0)");
      gCtx.fillStyle = gr1;
      gCtx.beginPath();
      gCtx.arc(gxAb, gyAb, 17 * sc, 0, Math.PI * 2);
      gCtx.fill();

      var gr2 = gCtx.createRadialGradient(gxTh, gyTh, 1, gxTh, gyTh, 12 * sc);
      gr2.addColorStop(0.0, rgbaStr(activePal.spiderCore, 0.68 * state.intensity));
      gr2.addColorStop(0.45, rgbaStr(activePal.spider, 0.50 * state.intensity));
      gr2.addColorStop(1.0, "rgba(0,0,0,0)");
      gCtx.fillStyle = gr2;
      gCtx.beginPath();
      gCtx.arc(gxTh, gyTh, 12 * sc, 0, Math.PI * 2);
      gCtx.fill();
    }

    function drawWeb(c, gCtx) {
      var intens = state.intensity;
      var sc = getSpiderScale();
      var auraR = 230 * sc;
      var cursorAuraR = 175 * sc;

      // Brightness buckets for crisp high-FPS batched strand rendering (reused arrays -> zero GC churn!)
      for (var b = 0; b < BUCKETS; b++) segBuckets[b].length = 0;
      excitedSegs.length = 0;

      function pushSeg(x1, y1, x2, y2, mx, my, isCurved, baseAlpha, nodeGlow, proxSpider) {
        var alpha = clamp((baseAlpha + nodeGlow * 0.45 + proxSpider * 0.35) * (0.45 + 0.75 * intens), 0.05, 0.96);
        var bi = clamp(Math.floor(alpha * (BUCKETS - 0.01)), 0, BUCKETS - 1);
        var item = { x1: x1, y1: y1, x2: x2, y2: y2, mx: mx, my: my, curved: isCurved };
        segBuckets[bi].push(item);
        if (proxSpider > 0.35 || nodeGlow > 0.55) {
          excitedSegs.push(item);
        }
      }

      // 1. Collect Radial Spokes
      for (var s = 0; s < SPOKES; s++) {
        var prev = hubNode;
        for (var r = 0; r < RINGS; r++) {
          var cur = webNodes[r * SPOKES + s];
          var midX = (prev.x + cur.x) * 0.5;
          var midY = (prev.y + cur.y) * 0.5;
          var dSp = Math.hypot(midX - spider.x, midY - spider.y);
          var proxSp = clamp(1.0 - dSp / auraR, 0, 1);
          var dCu = hasCursorInput ? Math.hypot(midX - cursorX, midY - cursorY) : 9999;
          var proxCu = clamp(1.0 - dCu / cursorAuraR, 0, 1) * 0.55;
          var ringFade = 1.0 - (r / RINGS) * 0.45;
          var baseA = 0.24 + 0.32 * ringFade;
          pushSeg(prev.x, prev.y, cur.x, cur.y, midX, midY, false, baseA, Math.max(prev.glow, cur.glow), Math.max(proxSp, proxCu));
          prev = cur;
        }
      }

      // 2. Collect Concentric Rings (with organic slight catenary sag)
      for (var r2 = 0; r2 < RINGS - 1; r2++) {
        var ringFade2 = 1.0 - (r2 / RINGS) * 0.42;
        for (var s2 = 0; s2 < SPOKES; s2++) {
          var a = webNodes[r2 * SPOKES + s2];
          var bNode = webNodes[r2 * SPOKES + ((s2 + 1) % SPOKES)];
          var mX = (a.x + bNode.x) * 0.5;
          var mY = (a.y + bNode.y) * 0.5;
          // Gentle inward/downward catenary sag toward hub
          var toHubX = webHubX - mX;
          var toHubY = webHubY - mY;
          var sag = 0.042;
          var ctrlX = mX + toHubX * sag;
          var ctrlY = mY + toHubY * sag + 1.8;

          var dSp2 = Math.hypot(mX - spider.x, mY - spider.y);
          var proxSp2 = clamp(1.0 - dSp2 / auraR, 0, 1);
          var dCu2 = hasCursorInput ? Math.hypot(mX - cursorX, mY - cursorY) : 9999;
          var proxCu2 = clamp(1.0 - dCu2 / cursorAuraR, 0, 1) * 0.55;
          var baseA2 = 0.18 + 0.30 * ringFade2;
          pushSeg(a.x, a.y, bNode.x, bNode.y, ctrlX, ctrlY, true, baseA2, Math.max(a.glow, bNode.glow), Math.max(proxSp2, proxCu2));
        }
      }

      // Draw batched web threads (bright, crisp luminous radial orb web matching ref 00:05-00:14!)
      c.lineCap = "round";
      for (var bi = 0; bi < BUCKETS; bi++) {
        var list = segBuckets[bi];
        if (!list.length) continue;
        var level = (bi + 0.85) / BUCKETS;
        c.beginPath();
        for (var k = 0; k < list.length; k++) {
          var sg = list[k];
          c.moveTo(sg.x1, sg.y1);
          if (sg.curved) c.quadraticCurveTo(sg.mx, sg.my, sg.x2, sg.y2);
          else c.lineTo(sg.x2, sg.y2);
        }
        c.lineWidth = state.retro ? (bi >= 4 ? 1.8 : 1.2) : (bi >= 4 ? 1.45 : 1.0);
        c.strokeStyle = rgbaStr(activePal.web, clamp(level * 0.82, 0.18, 0.90));
        c.stroke();
      }

      // Draw subtle luminous excited strands tinted by spider aura (keeps spider's 8 legs visually dominant!)
      if (excitedSegs.length > 0) {
        c.beginPath();
        gCtx.beginPath();
        for (var e = 0; e < excitedSegs.length; e++) {
          var es = excitedSegs[e];
          c.moveTo(es.x1, es.y1);
          gCtx.moveTo(es.x1 * 0.25, es.y1 * 0.25);
          if (es.curved) {
            c.quadraticCurveTo(es.mx, es.my, es.x2, es.y2);
            gCtx.quadraticCurveTo(es.mx * 0.25, es.my * 0.25, es.x2 * 0.25, es.y2 * 0.25);
          } else {
            c.lineTo(es.x2, es.y2);
            gCtx.lineTo(es.x2 * 0.25, es.y2 * 0.25);
          }
        }
        c.lineWidth = 1.2;
        c.strokeStyle = rgbaStr(activePal.webHighlight, 0.28 * intens);
        c.stroke();
        gCtx.lineWidth = 1.1;
        gCtx.strokeStyle = rgbaStr(activePal.webHighlight, 0.24 * intens);
        gCtx.stroke();
      }

      // 3. Draw Crisp Luminous ASCII Intersection Nodes (`•`, `+`, `*`, `o`) glowing across all rings like ref 00:05-00:14!
      var nodeFontPx = Math.max(9, Math.round((state.retro ? 13 : 11) * sc));
      c.font = '800 ' + nodeFontPx + 'px "Cascadia Mono", "Consolas", "Courier New", monospace';
      c.textAlign = "center";
      c.textBaseline = "middle";

      for (var ni = -1; ni < webNodes.length; ni++) {
        var nd = ni === -1 ? hubNode : webNodes[ni];
        if (nd.x < -20 || nd.x > width + 20 || nd.y < -20 || nd.y > height + 20) continue;

        var dS = Math.hypot(nd.x - spider.x, nd.y - spider.y);
        var nearSpider = clamp(1.0 - dS / (220 * sc), 0, 1);
        var dC = hasCursorInput ? Math.hypot(nd.x - cursorX, nd.y - cursorY) : 9999;
        var nearCursor = clamp(1.0 - dC / (165 * sc), 0, 1);
        var hubFactor = ni === -1 ? 1.0 : clamp(1.0 - (nd.ring / RINGS) * 0.72, 0.30, 1.0);

        var energy = clamp(hubFactor * 0.68 + nd.glow * 0.65 + nearSpider * 0.45 + nearCursor * 0.35, 0.24, 1.30);
        var ch = energy > 0.96 ? "*" : (energy > 0.68 ? "+" : (energy > 0.40 ? "o" : "·"));

        var mixAmt = clamp(nearSpider * 0.55 + nd.glow * 0.45, 0, 1);
        var nr = lerp(activePal.webNode[0], activePal.webHighlight[0], mixAmt);
        var ng = lerp(activePal.webNode[1], activePal.webHighlight[1], mixAmt);
        var nb = lerp(activePal.webNode[2], activePal.webHighlight[2], mixAmt);
        var na = clamp((0.42 + energy * 0.56) * (0.58 + 0.52 * intens), 0.22, 0.98);

        c.fillStyle = "rgba(" + Math.round(nr) + "," + Math.round(ng) + "," + Math.round(nb) + "," + na.toFixed(3) + ")";
        c.fillText(ch, nd.x, nd.y);

        // Stamp luminous intersection dewdrop glow into quarter-res bloom canvas
        if (energy > 0.44) {
          gCtx.fillStyle = "rgba(" + Math.round(nr) + "," + Math.round(ng) + "," + Math.round(nb) + "," + (energy * 0.58 * intens).toFixed(3) + ")";
          gCtx.beginPath();
          gCtx.arc(nd.x * 0.25, nd.y * 0.25, 1.45 + energy * 1.15, 0, Math.PI * 2);
          gCtx.fill();
        }
      }

      // Draw expanding shockwave ASCII ring sparkles
      if (shockwaves.length > 0) {
        c.font = '800 ' + Math.round(nodeFontPx * 1.2) + 'px "Cascadia Mono", "Consolas", monospace';
        for (var wi = 0; wi < shockwaves.length; wi++) {
          var sw2 = shockwaves[wi];
          var fade = clamp(1.0 - sw2.r / sw2.maxR, 0, 1);
          c.strokeStyle = rgbaStr(activePal.spider, fade * 0.55 * intens);
          c.lineWidth = 1.6;
          c.beginPath();
          c.arc(sw2.x, sw2.y, sw2.r, 0, Math.PI * 2);
          c.stroke();
        }
      }

      // Draw floating ASCII sparks
      if (sparks.length > 0) {
        c.font = '800 ' + nodeFontPx + 'px "Cascadia Mono", "Consolas", monospace';
        for (var si = 0; si < sparks.length; si++) {
          var sp = sparks[si];
          var sa = clamp(sp.life / sp.maxLife, 0, 1);
          c.fillStyle = rgbaStr(activePal.spiderCore, sa * 0.92);
          c.fillText(sp.ch, sp.x, sp.y);
        }
      }
    }

    function drawCodeBackdrop(c) {
      // 1. Blit pre-rendered static base code + bg + hub aura in a single fast drawImage
      c.drawImage(codeBaseCanvas, 0, 0, width, height);

      // 2. Dynamically highlight ONLY the ~10-18 lines inside spider/cursor illumination radius!
      var intens = state.intensity;
      var sc = getSpiderScale();
      var spiderR = 250 * sc;
      var cursorR = 185 * sc;
      var activeCursor = hasCursorInput && (time - lastCursorMoveTime < 5.0);
      var fontSize = state.retro ? clamp(Math.round(width / 108), 13, 18) : clamp(Math.round(width / 132), 11, 14);

      c.save();
      c.font = '600 ' + fontSize + 'px "Cascadia Mono", "Consolas", "Lucida Console", "Courier New", monospace';
      c.textAlign = "left";
      c.textBaseline = "top";

      for (var i = 0; i < codeLinesLayout.length; i++) {
        var ln = codeLinesLayout[i];
        var dxS = ln.midX - spider.x;
        var dyS = ln.y - spider.y;
        var gSp = (Math.abs(dxS) < spiderR && Math.abs(dyS) < spiderR)
          ? smoothstep(spiderR, 30, Math.hypot(dxS, dyS)) * 0.42
          : 0;

        var gCu = 0;
        if (activeCursor) {
          var dxC = ln.midX - cursorX;
          var dyC = ln.y - cursorY;
          if (Math.abs(dxC) < cursorR && Math.abs(dyC) < cursorR) {
            gCu = smoothstep(cursorR, 20, Math.hypot(dxC, dyC)) * 0.35;
          }
        }

        var dynGlow = Math.max(gSp, gCu);
        if (dynGlow <= ln.gHub + 0.025) continue;

        var extra = clamp((dynGlow - ln.gHub) * (0.60 + 0.50 * intens), 0.02, 0.52);
        var litCol = ln.hasStr ? activePal.codeStr : activePal.codeLit;
        c.fillStyle = "rgba(" + Math.round(litCol[0]) + "," + Math.round(litCol[1]) + "," + Math.round(litCol[2]) + "," + extra.toFixed(3) + ")";
        c.fillText(ln.text, ln.x, ln.y);
      }

      c.restore();
    }

    function drawRetroOverlay(c) {
      if (!state.retro) return;
      c.save();
      c.fillStyle = "rgba(0, 0, 0, 0.24)";
      for (var y = 0; y < height; y += 3) {
        c.fillRect(0, y, width, 1);
      }
      // Subtle CRT radial vignette
      var vg = c.createRadialGradient(width * 0.5, height * 0.5, Math.min(width, height) * 0.32, width * 0.5, height * 0.5, Math.hypot(width, height) * 0.56);
      vg.addColorStop(0, "rgba(0,0,0,0)");
      vg.addColorStop(1, "rgba(0,0,0,0.48)");
      c.fillStyle = vg;
      c.fillRect(0, 0, width, height);
      c.restore();
    }

    function renderFrame() {
      // Clear quarter-res phosphor bloom buffer
      glowCtx.clearRect(0, 0, glowCanvas.width, glowCanvas.height);

      // 1. Live Monospace Code Background (blits cached static backdrop + local spider/cursor illumination)
      drawCodeBackdrop(ctx);

      // 2. Interactive Spring-Physics Radial Spider Web + ASCII Intersection Nodes
      drawWeb(ctx, glowCtx);

      // 3. Articulated 8-Legged Procedural IK ASCII Spider
      drawAsciiSpider(ctx, glowCtx);

      // 4. Additive Phosphor Bloom Pass (upscales quarter-res blurred glow onto main canvas -> blazing neon look!)
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.filter = state.retro ? "blur(5px)" : "blur(7px)";
      ctx.globalAlpha = clamp(0.68 + 0.32 * state.intensity + 0.2 * glitchLevel, 0.35, 1.0);
      ctx.drawImage(glowCanvas, 0, 0, width, height);
      ctx.filter = "none";
      ctx.globalAlpha = clamp(0.32 * state.intensity, 0.1, 0.5);
      ctx.drawImage(glowCanvas, 0, 0, width, height);
      ctx.restore();

      // 5. Glitch horizontal scanline tear slices during shockwave / triggerGlitch
      if (glitchLevel > 0.04) {
        var slices = Math.min(6, Math.ceil(glitchLevel * 5));
        for (var i = 0; i < slices; i++) {
          var sy = Math.floor(Math.random() * height);
          var sh = Math.floor(randRange(4, 22));
          var shift = Math.round((Math.random() - 0.5) * 34 * glitchLevel);
          ctx.drawImage(canvas, 0, sy, width, sh, shift, sy, width, sh);
        }
      }

      // 6. Optional Retro CRT Scanlines & Vignette
      drawRetroOverlay(ctx);

      renderedFrames++;
      if (!notifiedFirstFrame && renderedFrames >= 2) {
        notifiedFirstFrame = true;
        try {
          if (window.chrome && window.chrome.webview && window.chrome.webview.postMessage) {
            window.chrome.webview.postMessage("first-frame");
          }
        } catch (e) {
          // Non-WebView2 environment
        }
      }
    }

    // =========================================================================
    // Main Simulation Loop
    // =========================================================================
    function step(dt) {
      time += dt;

      // Smoothly interpolate active theme/custom colors & background
      var baseTheme = THEMES[state.theme] || THEMES.toxic;
      var targetPal = customThemeObj || baseTheme;
      var colRate = 1.0 - Math.exp(-dt * 10.0);

      var prevCodeR = activePal.codeBase[0];
      var prevBgR = activeBgRgb[0];
      var prevBgG = activeBgRgb[1];
      var prevBgB = activeBgRgb[2];
      lerpRgb(activePal.spider, activePal.spider, targetPal.spider, colRate);
      lerpRgb(activePal.spiderCore, activePal.spiderCore, targetPal.spiderCore, colRate);
      lerpRgb(activePal.spiderDark, activePal.spiderDark, targetPal.spiderDark, colRate);
      lerpRgb(activePal.web, activePal.web, targetPal.web, colRate);
      lerpRgb(activePal.webNode, activePal.webNode, targetPal.webNode, colRate);
      lerpRgb(activePal.webHighlight, activePal.webHighlight, targetPal.webHighlight, colRate);
      lerpRgb(activePal.codeBase, activePal.codeBase, targetPal.codeBase, colRate);
      lerpRgb(activePal.codeLit, activePal.codeLit, targetPal.codeLit, colRate);
      lerpRgb(activePal.codeStr, activePal.codeStr, targetPal.codeStr, colRate);
      lerpRgb(activeBgRgb, activeBgRgb, targetBgRgb, colRate);

      // Rebuild offscreen code canvas smoothly if palette or bg shifted significantly (throttled ~12Hz during color drag)
      var bgDelta = Math.abs(activeBgRgb[0] - prevBgR) + Math.abs(activeBgRgb[1] - prevBgG) + Math.abs(activeBgRgb[2] - prevBgB);
      if (codeLayerDirty || ((Math.abs(activePal.codeBase[0] - prevCodeR) > 1.0 || bgDelta > 1.2) && time - lastCodeRebuildTime > 0.08)) {
        rebuildCodeLayers();
      }

      // Glitch decay
      if (glitchTimer > 0) {
        glitchTimer = Math.max(0, glitchTimer - dt);
        glitchLevel = Math.sin((glitchTimer / Math.max(0.001, glitchDuration)) * Math.PI);
      } else {
        glitchLevel = 0;
      }

      // Cursor sweep gently plucks web strands
      var cdx = cursorX - prevCursorX;
      var cdy = cursorY - prevCursorY;
      var cDist = Math.hypot(cdx, cdy);
      if (hasCursorInput && cDist > 2.0) {
        pluckWeb(cursorX, cursorY, 95 * getSpiderScale(), clamp(cdx * 3.8, -160, 160), clamp(cdy * 3.8, -160, 160), 0.55);
      }
      prevCursorX = cursorX;
      prevCursorY = cursorY;

      updateWebPhysics(dt);
      updateSpider(dt);
      renderFrame();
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
      if (cap > 45 && lastDrawTs > 0 && (ts - lastDrawTs) < (1000.0 / cap) - 1.5) {
        rafId = window.requestAnimationFrame(frameLoop);
        return;
      }
      lastDrawTs = ts;

      if (!lastFrameTs) lastFrameTs = ts;
      var rawDt = (ts - lastFrameTs) * 0.001;
      lastFrameTs = ts;
      var dt = clamp(rawDt, 0.001, 0.085);

      if (rawDt > 0.0005 && rawDt < 0.5) {
        fpsAccum += rawDt;
        fpsFrames++;
        if (fpsAccum >= 0.35) {
          state.fps = Math.round(fpsFrames / fpsAccum);
          fpsAccum = 0;
          fpsFrames = 0;
        }
      }

      step(dt);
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

    function syncBgDom() {
      var bgHex = state.bgColor || (THEMES[state.theme] || THEMES.toxic).bg;
      document.documentElement.style.backgroundColor = bgHex;
      document.body.style.backgroundColor = bgHex;
      if (stageEl) stageEl.style.backgroundColor = bgHex;
      targetBgRgb = hexToRgb255(bgHex);
    }

    function handleResize() {
      width = Math.max(320, window.innerWidth || 1920);
      height = Math.max(240, window.innerHeight || 1080);
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      glowCanvas.width = Math.max(64, Math.round(width * 0.25));
      glowCanvas.height = Math.max(64, Math.round(height * 0.25));

      cursorX = cursorNX * width;
      cursorY = cursorNY * height;
      prevCursorX = cursorX;
      prevCursorY = cursorY;

      buildWeb();
      initSpider();
      codeLayerDirty = true;
      rebuildCodeLayers();
    }

    // =========================================================================
    // Public Unified Host API: window.AsciiEye
    // =========================================================================
    function setCursor(x, y) {
      var nx = Number(x);
      var ny = Number(y);
      if (!isFinite(nx) || !isFinite(ny)) return;
      cursorNX = clamp(nx, 0, 1);
      cursorNY = clamp(ny, 0, 1);
      cursorX = cursorNX * width;
      cursorY = cursorNY * height;
      hasCursorInput = true;
      lastCursorMoveTime = time;
    }

    function setTheme(name) {
      var t = String(name || "").toLowerCase().trim();
      if (VALID_THEMES.indexOf(t) === -1) return false;
      state.theme = t;
      state.accentColor = "";
      customThemeObj = null;
      syncBgDom();
      codeLayerDirty = true;
      return true;
    }

    function setAccentColor(hex) {
      var norm = normalizeHex(hex);
      if (norm === null) return false;
      state.accentColor = norm;
      var base = THEMES[state.theme] || THEMES.toxic;
      customThemeObj = norm ? deriveCustomTheme(norm, base) : null;
      codeLayerDirty = true;
      return true;
    }

    function setBgColor(hex) {
      if (hex === "" || hex === null || hex === undefined) {
        state.bgColor = "";
        syncBgDom();
        codeLayerDirty = true;
        return true;
      }
      var norm = normalizeHex(hex);
      if (!norm) return false;
      state.bgColor = norm;
      syncBgDom();
      codeLayerDirty = true;
      return true;
    }

    function setScale(val) {
      var s = Number(val);
      if (!isFinite(s)) return false;
      state.scale = clamp(s, 0.75, 1.25);
      codeLayerDirty = true;
      return true;
    }

    function setRetro(flag) {
      var next = Boolean(flag);
      if (state.retro !== next) {
        state.retro = next;
        codeLayerDirty = true;
      }
      return true;
    }

    function setIntensity(val) {
      var v = Number(val);
      if (!isFinite(v)) return false;
      state.intensity = clamp(v, 0.2, 1.5);
      codeLayerDirty = true;
      return true;
    }

    function setPaused(paused) {
      var next = Boolean(paused);
      if (state.paused === next) return;
      state.paused = next;
      if (state.paused) stopLoop();
      else startLoop();
    }

    function setTargetFps(fps) {
      var n = Number(fps);
      if (!isFinite(n) || n <= 0) n = 0;
      else n = clamp(Math.round(n), 5, 240);
      if (state.targetFps === n) return true;
      state.targetFps = n;
      if (!state.paused && fpsTimerId) {
        window.clearTimeout(fpsTimerId);
        fpsTimerId = 0;
        lastDrawTs = 0;
        rafId = window.requestAnimationFrame(frameLoop);
      }
      return true;
    }

    function triggerGlitch(intensity) {
      var power = clamp(intensity !== undefined && isFinite(Number(intensity)) ? Number(intensity) : 1.0, 0.3, 1.5);
      glitchDuration = 0.26 * clamp(power, 0.7, 1.3);
      glitchTimer = glitchDuration;
      spider.skitterBoost = Math.min(1.0, spider.skitterBoost + 0.85 * power);

      // Electromagnetic web shockwave ripple from spider!
      shockwaves.push({
        x: spider.x,
        y: spider.y,
        r: 18,
        maxR: Math.hypot(width, height) * 0.72,
        speed: 780 * clamp(power, 0.8, 1.3),
        strength: 38 * power
      });
      if (shockwaves.length > 4) shockwaves.shift();

      pluckWeb(spider.x, spider.y, 175 * getSpiderScale(), randRange(-95, 95), randRange(-95, 95), 1.4);
      spawnSparks(spider.x, spider.y, 18, 1.35 * power);
    }

    function triggerBlink() {
      triggerGlitch(0.85);
    }

    function triggerRage() {
      triggerGlitch(1.25);
    }

    function getState() {
      return {
        theme: state.theme,
        accentColor: state.accentColor,
        eyeColor: state.accentColor,
        bgColor: state.bgColor || (THEMES[state.theme] || THEMES.toxic).bg,
        scale: state.scale,
        retro: state.retro,
        intensity: state.intensity,
        paused: state.paused,
        targetFps: state.targetFps,
        fps: state.fps,
        spiderX: Number((spider.x / Math.max(1, width)).toFixed(4)),
        spiderY: Number((spider.y / Math.max(1, height)).toFixed(4)),
        strictAscii: true
      };
    }

    window.AsciiEye = {
      setCursor: setCursor,
      setTheme: setTheme,
      setAccentColor: setAccentColor,
      setEyeColor: setAccentColor,
      setBgColor: setBgColor,
      setScale: setScale,
      setRetro: setRetro,
      setIntensity: setIntensity,
      setPaused: setPaused,
      setTargetFps: setTargetFps,
      triggerGlitch: triggerGlitch,
      triggerBlink: triggerBlink,
      triggerRage: triggerRage,
      getState: getState
    };

    // =========================================================================
    // Query Params, Mouse & Keyboard Handlers
    // =========================================================================
    function applyQueryParams() {
      try {
        var params = new URLSearchParams(window.location.search || "");
        if (params.has("theme")) setTheme(params.get("theme"));
        if (params.has("accentColor")) setAccentColor(params.get("accentColor"));
        else if (params.has("eyeColor")) setAccentColor(params.get("eyeColor"));
        if (params.has("bgColor")) setBgColor(params.get("bgColor"));
        if (params.has("scale")) setScale(parseFloat(params.get("scale")));
        if (params.has("intensity")) setIntensity(parseFloat(params.get("intensity")));
        if (params.has("retro")) {
          var rv = String(params.get("retro")).toLowerCase();
          setRetro(rv === "1" || rv === "true" || rv === "yes" || rv === "on");
        }
      } catch (e) {
        // Ignore malformed params
      }
    }

    window.addEventListener("mousemove", function (e) {
      setCursor(e.clientX / Math.max(1, window.innerWidth), e.clientY / Math.max(1, window.innerHeight));
    }, { passive: true });

    window.addEventListener("mousedown", function (e) {
      setCursor(e.clientX / Math.max(1, window.innerWidth), e.clientY / Math.max(1, window.innerHeight));
      triggerGlitch(0.95);
    }, { passive: true });

    window.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      var k = (e.key || "").toLowerCase();
      if (k >= "1" && k <= "5") {
        setTheme(VALID_THEMES[parseInt(k, 10) - 1]);
      } else if (k === "r") {
        setRetro(!state.retro);
      } else if (k === "g" || e.code === "Space" || k === " ") {
        if (e.code === "Space" || k === " ") e.preventDefault();
        triggerGlitch(1.05);
      }
    });

    window.addEventListener("resize", handleResize);

    // --- Boot ---
    applyQueryParams();
    var initPal = customThemeObj || THEMES[state.theme] || THEMES.toxic;
    activePal = clonePal(initPal);
    syncBgDom();
    activeBgRgb = targetBgRgb.slice();

    handleResize();
    startLoop();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
