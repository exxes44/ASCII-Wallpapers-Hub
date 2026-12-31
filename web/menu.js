/* SeaWallPaperHub — Tray Control Menu Bridge & UI Controller */
(function () {
  "use strict";

  const WALLPAPERS = [
    { id: "eye",        title: "ASCII-Глаз",       thumb: "assets/thumb-eye.png",        kind: "eye" },
    { id: "knight",     title: "Рыцарь и Замок",   thumb: "assets/thumb-knight.jpg",     kind: "scene", defaultTheme: "crimson", accentLabel: "Цвет луны",    bgLabel: "Цвет неба", fxLabel: "Вспышка молнии" },
    { id: "lighthouse", title: "Штормовой Маяк",   thumb: "assets/thumb-lighthouse.jpg", kind: "scene", defaultTheme: "frost",   accentLabel: "Цвет луча",    bgLabel: "Цвет шторма", fxLabel: "Штормовая молния" },
    { id: "samurai",    title: "Неоновый Ронин",   thumb: "assets/thumb-samurai.jpg",    kind: "scene", defaultTheme: "frost",   accentLabel: "Цвет неона",   bgLabel: "Цвет ночи", fxLabel: "Кибер-глич" },
    { id: "astronaut",  title: "Горизонт Событий", thumb: "assets/thumb-astronaut.jpg",  kind: "scene", defaultTheme: "violet",  accentLabel: "Цвет диска",   bgLabel: "Цвет космоса", fxLabel: "Импульс горизонта" },
    { id: "wolf",       title: "Северный Волк",    thumb: "assets/thumb-wolf.jpg",       kind: "scene", defaultTheme: "toxic",   accentLabel: "Цвет сияния",  bgLabel: "Цвет неба", fxLabel: "Вспышка авроры" },
    { id: "street",     title: "Ночной Токио",     thumb: "assets/thumb-street.jpg",     kind: "scene", defaultTheme: "crimson", accentLabel: "Цвет неона",   bgLabel: "Цвет улицы", fxLabel: "Вспышка фар" },
    { id: "campfire",   title: "Ночной Костёр",    thumb: "assets/thumb-campfire.jpg",   kind: "scene", defaultTheme: "amber",   accentLabel: "Цвет пламени", bgLabel: "Цвет леса", fxLabel: "Порыв искр" }
  ];

  const EYE_PRESETS = [
    { id: "crimson", label: "Багровый", color: "#ff3018", bg: "#000000" },
    { id: "toxic",   label: "Ядовитый", color: "#44ff33", bg: "#000000" },
    { id: "cyber",   label: "Кибер",    color: "#18d8ff", bg: "#000000" },
    { id: "amber",   label: "Янтарь",   color: "#ff9d14", bg: "#000000" },
    { id: "violet",  label: "Аметист",  color: "#c44dff", bg: "#000000" }
  ];

  const SCENE_PRESETS = [
    { id: "crimson", label: "Багровый",     color: "#e6192e", bg: "#060306" },
    { id: "violet",  label: "Затмение",     color: "#a855f7", bg: "#06030c" },
    { id: "frost",   label: "Ледяной циан", color: "#38bdf8", bg: "#03080f" },
    { id: "toxic",   label: "Изумруд",      color: "#22c55e", bg: "#030906" },
    { id: "amber",   label: "Янтарный жар", color: "#f59e0b", bg: "#090603" }
  ];

  const state = {
    WallpaperId: "eye",
    Mode: "auto",
    Theme: "crimson",
    EyeColor: "",
    BgColor: "#000000",
    Scale: 1.0,
    HudVisible: false,
    ClickToBlink: true,
    KnightTheme: "crimson",
    KnightAccentColor: "",
    KnightBgColor: "#060306",
    KnightRetro: false,
    KnightIntensity: 1.0,
    MultiMonitorMode: "SmartAll",
    PauseOnFullscreen: true,
    AutoStart: false,
    Paused: false,
    Monitors: null
  };

  const el = {
    titlebar: document.getElementById("titlebar"),
    statusBadge: document.getElementById("status-badge"),
    statusText: document.getElementById("status-text"),
    btnHide: document.getElementById("btn-hide"),
    wallpaperGrid: document.getElementById("wallpaper-grid"),
    presetLabel: document.getElementById("active-preset-label"),
    presetRow: document.getElementById("preset-row"),
    slotAccent: document.getElementById("slot-accent"),
    slotBg: document.getElementById("slot-bg"),
    orbAccent: document.getElementById("orb-accent"),
    orbBg: document.getElementById("orb-bg"),
    pickerAccent: document.getElementById("picker-accent"),
    pickerBg: document.getElementById("picker-bg"),
    labelAccent: document.getElementById("label-accent"),
    labelBg: document.getElementById("label-bg"),
    hexAccent: document.getElementById("hex-accent"),
    hexBg: document.getElementById("hex-bg"),
    resetAccent: document.getElementById("reset-accent"),
    resetBg: document.getElementById("reset-bg"),
    panelEye: document.getElementById("panel-eye"),
    panelKnight: document.getElementById("panel-knight"),
    scenePanelName: document.getElementById("scene-panel-name"),
    eyeModeGroup: document.getElementById("eye-mode-group"),
    eyeScale: document.getElementById("eye-scale"),
    eyeScaleVal: document.getElementById("eye-scale-val"),
    toggleHud: document.getElementById("toggle-hud"),
    toggleClickBlink: document.getElementById("toggle-click-blink"),
    actBlink: document.getElementById("act-blink"),
    actGlitch: document.getElementById("act-glitch"),
    actRage: document.getElementById("act-rage"),
    knightScale: document.getElementById("knight-scale"),
    knightScaleVal: document.getElementById("knight-scale-val"),
    knightIntensity: document.getElementById("knight-intensity"),
    knightIntensityVal: document.getElementById("knight-intensity-val"),
    toggleRetro: document.getElementById("toggle-retro"),
    actLightning: document.getElementById("act-lightning"),
    actLightningLabel: document.getElementById("act-lightning-label"),
    selectMonitor: document.getElementById("select-monitor"),
    toggleFullscreen: document.getElementById("toggle-fullscreen"),
    toggleAutostart: document.getElementById("toggle-autostart"),
    btnPause: document.getElementById("btn-pause"),
    btnPauseText: document.getElementById("btn-pause-text"),
    iconPause: document.getElementById("icon-pause"),
    iconPlay: document.getElementById("icon-play"),
    btnExit: document.getElementById("btn-exit")
  };

  function postToHost(payload) {
    try {
      if (window.chrome && window.chrome.webview && typeof window.chrome.webview.postMessage === "function") {
        window.chrome.webview.postMessage(JSON.stringify(payload));
      }
    } catch (_) {}
  }

  function sendUpdate(patch) {
    Object.assign(state, patch);
    render();
    postToHost({ type: "update", patch });
  }

  function sendAction(action) { postToHost({ type: "action", action }); }

  function normalizeHex(val, fallback) {
    if (typeof val !== "string") return fallback;
    const s = val.trim();
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : fallback;
  }

  function hexToRgb(hex) {
    const clean = normalizeHex(hex, "#e03e52").slice(1);
    const num = parseInt(clean, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  function setUiAccent(hex) {
    const [r, g, b] = hexToRgb(hex);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let ar = r, ag = g, ab = b;
    if (lum < 72) {
      const boost = (72 - lum) * 1.1;
      ar = Math.min(255, Math.round(r + boost));
      ag = Math.min(255, Math.round(g + boost));
      ab = Math.min(255, Math.round(b + boost));
    }
    const root = document.documentElement.style;
    root.setProperty("--accent", `rgb(${ar}, ${ag}, ${ab})`);
    root.setProperty("--accent-rgb", `${ar}, ${ag}, ${ab}`);
  }

  function updateSliderFill(inputEl) {
    const min = parseFloat(inputEl.min), max = parseFloat(inputEl.max), val = parseFloat(inputEl.value);
    const pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
    inputEl.style.setProperty("--pct", pct.toFixed(1) + "%");
  }

  function getActiveWallpaper() {
    return WALLPAPERS.find((w) => w.id === state.WallpaperId) || WALLPAPERS[0];
  }

  function isSceneMode() { return getActiveWallpaper().kind === "scene"; }
  function getActivePresets() { return isSceneMode() ? SCENE_PRESETS : EYE_PRESETS; }

  function getActivePresetObj() {
    const list = getActivePresets();
    const key = isSceneMode() ? state.KnightTheme : state.Theme;
    return list.find((p) => p.id === key) || list[0];
  }

  function buildWallpaperCards() {
    el.wallpaperGrid.innerHTML = "";
    WALLPAPERS.forEach((wp) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wp-card";
      btn.dataset.wallpaper = wp.id;
      btn.innerHTML =
        `<div class="wp-card__media"><img src="${wp.thumb}" alt="${wp.title}" class="wp-card__img" draggable="false" /></div>` +
        `<div class="wp-card__footer"><span class="wp-card__title">${wp.title}</span>` +
        `<span class="wp-card__check" aria-hidden="true"><svg viewBox="0 0 12 12" width="10" height="10" fill="none"><path d="M2.4 6.2 4.9 8.7 9.6 3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span></div>`;

      btn.addEventListener("click", () => {
        if (state.WallpaperId === wp.id) return;
        if (wp.kind === "scene") {
          const defPreset = SCENE_PRESETS.find((p) => p.id === wp.defaultTheme) || SCENE_PRESETS[0];
          sendUpdate({
            WallpaperId: wp.id,
            KnightTheme: defPreset.id,
            KnightAccentColor: "",
            KnightBgColor: defPreset.bg
          });
        } else {
          sendUpdate({ WallpaperId: "eye" });
        }
      });
      el.wallpaperGrid.appendChild(btn);
    });
  }

  function renderPresets() {
    const list = getActivePresets();
    const sceneMode = isSceneMode();
    const activeTheme = sceneMode ? state.KnightTheme : state.Theme;
    const customAccent = sceneMode ? state.KnightAccentColor : state.EyeColor;

    el.presetRow.innerHTML = "";
    list.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-swatch" + (!customAccent && activeTheme === p.id ? " is-active" : "");
      btn.style.setProperty("--swatch-color", p.color);
      btn.title = p.label;
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-label", p.label);
      btn.setAttribute("aria-checked", String(!customAccent && activeTheme === p.id));

      const dot = document.createElement("span");
      dot.className = "preset-swatch__dot";
      btn.appendChild(dot);

      btn.addEventListener("click", () => {
        if (sceneMode) {
          sendUpdate({ KnightTheme: p.id, KnightAccentColor: "", KnightBgColor: p.bg });
        } else {
          sendUpdate({ Theme: p.id, EyeColor: "" });
        }
      });
      el.presetRow.appendChild(btn);
    });
  }

  function renderMonitors() {
    if (!Array.isArray(state.Monitors) || state.Monitors.length === 0) {
      el.selectMonitor.value = state.MultiMonitorMode || "SmartAll";
      return;
    }
    const current = state.MultiMonitorMode || "SmartAll";
    el.selectMonitor.innerHTML = "";
    const count = state.Monitors.length;
    [
      { value: "SmartAll", label: count > 1 ? `Умный взгляд (${count} монитора)` : "Умный взгляд" },
      { value: "SyncedAll", label: "Синхронно на всех" }
    ].forEach((o) => {
      const opt = document.createElement("option");
      opt.value = o.value; opt.textContent = o.label;
      el.selectMonitor.appendChild(opt);
    });
    state.Monitors.forEach((m, idx) => {
      const opt = document.createElement("option");
      opt.value = typeof m === "string" ? m : (m.id || `monitor:${idx}`);
      opt.textContent = typeof m === "string" ? `Монитор ${idx + 1}` : (m.label || `Монитор ${idx + 1}${m.primary ? " (основной)" : ""}`);
      el.selectMonitor.appendChild(opt);
    });
    el.selectMonitor.value = current;
  }

  function render() {
    const wp = getActiveWallpaper();
    const sceneMode = wp.kind === "scene";
    const preset = getActivePresetObj();

    el.wallpaperGrid.querySelectorAll(".wp-card").forEach((card) => {
      const active = card.dataset.wallpaper === wp.id;
      card.classList.toggle("is-active", active);
      card.setAttribute("aria-pressed", String(active));
    });

    el.panelEye.classList.toggle("is-hidden", sceneMode);
    el.panelKnight.classList.toggle("is-hidden", !sceneMode);

    if (sceneMode) {
      el.scenePanelName.textContent = wp.title;
      el.actLightningLabel.textContent = wp.fxLabel || "Вспышка молнии";
    }

    renderPresets();
    const customAccent = sceneMode ? state.KnightAccentColor : state.EyeColor;
    const activeAccent = normalizeHex(customAccent, preset.color);
    const defaultBg = sceneMode ? preset.bg : "#000000";
    const activeBg = normalizeHex(sceneMode ? state.KnightBgColor : state.BgColor, defaultBg);

    setUiAccent(activeAccent);
    el.presetLabel.textContent = customAccent ? "Свой цвет" : preset.label;
    el.labelAccent.textContent = sceneMode ? (wp.accentLabel || "Цвет акцента") : "Цвет глаза";
    el.labelBg.textContent = sceneMode ? (wp.bgLabel || "Цвет фона") : "Цвет фона";

    el.orbAccent.style.background = activeAccent;
    el.pickerAccent.value = activeAccent;
    el.hexAccent.textContent = customAccent ? activeAccent : "Пресет";
    el.slotAccent.classList.toggle("is-custom", Boolean(customAccent));

    el.orbBg.style.background = activeBg;
    el.pickerBg.value = activeBg;
    el.hexBg.textContent = activeBg;
    el.slotBg.classList.toggle("is-custom", activeBg.toLowerCase() !== defaultBg.toLowerCase());

    el.eyeModeGroup.querySelectorAll(".segmented__btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.mode === state.Mode);
    });

    const eyeScalePct = Math.round(Math.max(0.7, Math.min(1.3, Number(state.Scale) || 1.0)) * 100);
    el.eyeScale.value = String(eyeScalePct);
    el.eyeScaleVal.textContent = eyeScalePct + "%";
    updateSliderFill(el.eyeScale);

    el.toggleHud.checked = Boolean(state.HudVisible);
    el.toggleClickBlink.checked = Boolean(state.ClickToBlink);

    const knightScalePct = Math.round(Math.max(0.85, Math.min(1.25, Number(state.Scale) || 1.0)) * 100);
    el.knightScale.value = String(knightScalePct);
    el.knightScaleVal.textContent = knightScalePct + "%";
    updateSliderFill(el.knightScale);

    const intensityPct = Math.round(Math.max(0.4, Math.min(1.5, Number(state.KnightIntensity) || 1.0)) * 100);
    el.knightIntensity.value = String(intensityPct);
    el.knightIntensityVal.textContent = intensityPct + "%";
    updateSliderFill(el.knightIntensity);

    el.toggleRetro.checked = Boolean(state.KnightRetro);

    renderMonitors();
    el.toggleFullscreen.checked = Boolean(state.PauseOnFullscreen);
    el.toggleAutostart.checked = Boolean(state.AutoStart);

    const paused = Boolean(state.Paused);
    el.statusBadge.classList.toggle("is-paused", paused);
    el.statusText.textContent = paused ? "На паузе" : "Активно";
    el.btnPause.classList.toggle("is-paused", paused);
    el.btnPauseText.textContent = paused ? "Продолжить" : "Пауза";
    el.iconPause.classList.toggle("is-hidden", paused);
    el.iconPlay.classList.toggle("is-hidden", !paused);
  }

  function createThrottled(fn, ms) {
    let lastTime = 0, timer = null, pendingArgs = null;
    return function (...args) {
      const now = performance.now(), remaining = ms - (now - lastTime);
      pendingArgs = args;
      if (remaining <= 0) {
        if (timer) { clearTimeout(timer); timer = null; }
        lastTime = now; fn(...pendingArgs); pendingArgs = null;
      } else if (!timer) {
        timer = setTimeout(() => {
          timer = null; lastTime = performance.now();
          if (pendingArgs) { fn(...pendingArgs); pendingArgs = null; }
        }, remaining);
      }
    };
  }

  el.titlebar.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    sendAction("drag");
  });
  el.btnHide.addEventListener("click", () => sendAction("hide"));
  window.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); sendAction("hide"); } });

  const pushAccentColor = createThrottled((hex) => sendUpdate(isSceneMode() ? { KnightAccentColor: hex } : { EyeColor: hex }), 40);
  const pushBgColor = createThrottled((hex) => sendUpdate(isSceneMode() ? { KnightBgColor: hex } : { BgColor: hex }), 40);

  el.pickerAccent.addEventListener("input", (e) => pushAccentColor(e.target.value));
  el.pickerAccent.addEventListener("change", (e) => sendUpdate(isSceneMode() ? { KnightAccentColor: e.target.value } : { EyeColor: e.target.value }));
  el.pickerBg.addEventListener("input", (e) => pushBgColor(e.target.value));
  el.pickerBg.addEventListener("change", (e) => sendUpdate(isSceneMode() ? { KnightBgColor: e.target.value } : { BgColor: e.target.value }));

  el.resetAccent.addEventListener("click", (e) => {
    e.stopPropagation();
    sendUpdate(isSceneMode() ? { KnightAccentColor: "" } : { EyeColor: "" });
  });
  el.resetBg.addEventListener("click", (e) => {
    e.stopPropagation();
    sendUpdate(isSceneMode() ? { KnightBgColor: getActivePresetObj().bg } : { BgColor: "#000000" });
  });

  el.eyeModeGroup.querySelectorAll(".segmented__btn").forEach((btn) => {
    btn.addEventListener("click", () => sendUpdate({ Mode: btn.dataset.mode }));
  });

  const pushScale = createThrottled((val) => sendUpdate({ Scale: Number((val / 100).toFixed(2)) }), 36);
  el.eyeScale.addEventListener("input", (e) => { el.eyeScaleVal.textContent = e.target.value + "%"; updateSliderFill(el.eyeScale); pushScale(parseFloat(e.target.value)); });
  el.toggleHud.addEventListener("change", (e) => sendUpdate({ HudVisible: e.target.checked }));
  el.toggleClickBlink.addEventListener("change", (e) => sendUpdate({ ClickToBlink: e.target.checked }));
  el.actBlink.addEventListener("click", () => sendAction("blink"));
  el.actGlitch.addEventListener("click", () => sendAction("glitch"));
  el.actRage.addEventListener("click", () => sendAction("rage"));

  el.knightScale.addEventListener("input", (e) => { el.knightScaleVal.textContent = e.target.value + "%"; updateSliderFill(el.knightScale); pushScale(parseFloat(e.target.value)); });
  const pushIntensity = createThrottled((val) => sendUpdate({ KnightIntensity: Number((val / 100).toFixed(2)) }), 36);
  el.knightIntensity.addEventListener("input", (e) => { el.knightIntensityVal.textContent = e.target.value + "%"; updateSliderFill(el.knightIntensity); pushIntensity(parseFloat(e.target.value)); });
  el.toggleRetro.addEventListener("change", (e) => sendUpdate({ KnightRetro: e.target.checked }));
  el.actLightning.addEventListener("click", () => sendAction("rage"));

  el.selectMonitor.addEventListener("change", (e) => sendUpdate({ MultiMonitorMode: e.target.value }));
  el.toggleFullscreen.addEventListener("change", (e) => sendUpdate({ PauseOnFullscreen: e.target.checked }));
  el.toggleAutostart.addEventListener("change", (e) => sendUpdate({ AutoStart: e.target.checked }));
  el.btnPause.addEventListener("click", () => sendUpdate({ Paused: !state.Paused }));
  el.btnExit.addEventListener("click", () => sendAction("exit"));

  const CANONICAL_KEYS = Object.keys(state).reduce((map, key) => { map[key.toLowerCase()] = key; return map; }, {});

  function applyState(incoming) {
    let obj = incoming;
    if (typeof incoming === "string") { try { obj = JSON.parse(incoming); } catch (_) { return; } }
    if (!obj || typeof obj !== "object") return;
    Object.keys(obj).forEach((k) => {
      const targetKey = CANONICAL_KEYS[k.toLowerCase()];
      if (targetKey !== undefined && obj[k] !== undefined) state[targetKey] = obj[k];
    });
    render();
  }

  window.MenuApp = { setState: applyState, getState: () => Object.assign({}, state) };

  const params = new URLSearchParams(window.location.search);
  const wpParam = params.get("wallpaper");
  if (wpParam && WALLPAPERS.some((w) => w.id === wpParam)) {
    state.WallpaperId = wpParam;
    const wp = getActiveWallpaper();
    if (wp.kind === "scene" && wp.defaultTheme) state.KnightTheme = wp.defaultTheme;
  }

  buildWallpaperCards();
  render();
  postToHost({ type: "ready" });
})();
