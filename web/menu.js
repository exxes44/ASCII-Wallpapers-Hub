/* Dark Fantasy Wallpaper Hub — Tray Control Menu Bridge & UI Controller */
(function () {
  "use strict";

  const EYE_PRESETS = [
    { id: "crimson", label: "Багровый", short: "Алый", color: "#ff3018", bg: "#000000" },
    { id: "toxic",   label: "Ядовитый", short: "Яд",   color: "#44ff33", bg: "#000000" },
    { id: "cyber",   label: "Кибер",    short: "Кибер",color: "#18d8ff", bg: "#000000" },
    { id: "amber",   label: "Янтарь",   short: "Янт.", color: "#ff9d14", bg: "#000000" },
    { id: "violet",  label: "Аметист",  short: "Фиол.",color: "#c44dff", bg: "#000000" }
  ];

  const KNIGHT_PRESETS = [
    { id: "crimson", label: "Кровавая луна",       short: "Кровь",  color: "#e6192e", bg: "#060306" },
    { id: "violet",  label: "Аметистовое затмение",short: "Затм.",  color: "#a855f7", bg: "#06030c" },
    { id: "frost",   label: "Ледяная цитадель",    short: "Лёд",    color: "#38bdf8", bg: "#03080f" },
    { id: "toxic",   label: "Проклятый изумруд",   short: "Изум.",  color: "#22c55e", bg: "#030906" },
    { id: "amber",   label: "Пепел и золото",      short: "Пепел",  color: "#f59e0b", bg: "#090603" }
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

  // DOM References
  const el = {
    titlebar: document.getElementById("titlebar"),
    statusBadge: document.getElementById("status-badge"),
    statusText: document.getElementById("status-text"),
    btnHide: document.getElementById("btn-hide"),
    cardEye: document.getElementById("wp-card-eye"),
    cardKnight: document.getElementById("wp-card-knight"),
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
    } catch (_) {
      // Standalone browser preview mode
    }
  }

  function sendUpdate(patch) {
    Object.assign(state, patch);
    render();
    postToHost({ type: "update", patch: patch });
  }

  function sendAction(action) {
    postToHost({ type: "action", action: action });
  }

  function normalizeHex(val, fallback) {
    if (typeof val !== "string") return fallback;
    const s = val.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
    return fallback;
  }

  function hexToRgb(hex) {
    const clean = normalizeHex(hex, "#e03e52").slice(1);
    const num = parseInt(clean, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  function setUiAccent(hex) {
    const [r, g, b] = hexToRgb(hex);
    // Keep UI accent readable even if user picks a very dark color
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
    const min = parseFloat(inputEl.min);
    const max = parseFloat(inputEl.max);
    const val = parseFloat(inputEl.value);
    const pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
    inputEl.style.setProperty("--pct", pct.toFixed(1) + "%");
  }

  function getActivePresets() {
    return state.WallpaperId === "knight" ? KNIGHT_PRESETS : EYE_PRESETS;
  }

  function getActivePresetObj() {
    const list = getActivePresets();
    const key = state.WallpaperId === "knight" ? state.KnightTheme : state.Theme;
    return list.find((p) => p.id === key) || list[0];
  }

  function renderPresets() {
    const list = getActivePresets();
    const isKnight = state.WallpaperId === "knight";
    const activeTheme = isKnight ? state.KnightTheme : state.Theme;
    const customAccent = isKnight ? state.KnightAccentColor : state.EyeColor;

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
        if (isKnight) {
          sendUpdate({
            KnightTheme: p.id,
            KnightAccentColor: "",
            KnightBgColor: p.bg
          });
        } else {
          sendUpdate({
            Theme: p.id,
            EyeColor: ""
          });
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
    const baseOpts = [
      { value: "SmartAll", label: count > 1 ? `Умный взгляд (${count} монитора)` : "Умный взгляд" },
      { value: "SyncedAll", label: "Синхронно на всех" }
    ];

    baseOpts.forEach((o) => {
      const opt = document.createElement("option");
      opt.value = o.value;
      opt.textContent = o.label;
      el.selectMonitor.appendChild(opt);
    });

    state.Monitors.forEach((m, idx) => {
      const opt = document.createElement("option");
      const val = typeof m === "string" ? m : (m.id || `monitor:${idx}`);
      const label = typeof m === "string"
        ? `Монитор ${idx + 1}`
        : (m.label || `Монитор ${idx + 1}${m.primary ? " (основной)" : ""}`);
      opt.value = val;
      opt.textContent = label;
      el.selectMonitor.appendChild(opt);
    });

    el.selectMonitor.value = current;
  }

  function render() {
    const isKnight = state.WallpaperId === "knight";
    const preset = getActivePresetObj();

    // Wallpaper cards
    el.cardEye.classList.toggle("is-active", !isKnight);
    el.cardEye.setAttribute("aria-pressed", String(!isKnight));
    el.cardKnight.classList.toggle("is-active", isKnight);
    el.cardKnight.setAttribute("aria-pressed", String(isKnight));

    // Panels
    el.panelEye.classList.toggle("is-hidden", isKnight);
    el.panelKnight.classList.toggle("is-hidden", !isKnight);

    // Color studio
    renderPresets();
    const customAccent = isKnight ? state.KnightAccentColor : state.EyeColor;
    const activeAccent = normalizeHex(customAccent, preset.color);
    const defaultBg = isKnight ? preset.bg : "#000000";
    const activeBg = normalizeHex(isKnight ? state.KnightBgColor : state.BgColor, defaultBg);

    setUiAccent(activeAccent);

    el.presetLabel.textContent = customAccent ? "Свой цвет" : preset.label;
    el.labelAccent.textContent = isKnight ? "Цвет луны" : "Цвет глаза";
    el.labelBg.textContent = isKnight ? "Цвет неба" : "Цвет фона";

    el.orbAccent.style.background = activeAccent;
    el.orbAccent.style.boxShadow = `0 0 10px ${activeAccent}66, inset 0 1px 1px rgba(255,255,255,0.35)`;
    el.pickerAccent.value = activeAccent;
    el.hexAccent.textContent = customAccent ? activeAccent : "Пресет";
    el.slotAccent.classList.toggle("is-custom", Boolean(customAccent));

    el.orbBg.style.background = activeBg;
    el.pickerBg.value = activeBg;
    el.hexBg.textContent = activeBg;
    el.slotBg.classList.toggle("is-custom", activeBg.toLowerCase() !== defaultBg.toLowerCase());

    // Eye scene controls
    const modeBtns = el.eyeModeGroup.querySelectorAll(".segmented__btn");
    modeBtns.forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.mode === state.Mode);
    });

    const eyeScalePct = Math.round(Math.max(0.7, Math.min(1.3, Number(state.Scale) || 1.0)) * 100);
    el.eyeScale.value = String(eyeScalePct);
    el.eyeScaleVal.textContent = eyeScalePct + "%";
    updateSliderFill(el.eyeScale);

    el.toggleHud.checked = Boolean(state.HudVisible);
    el.toggleClickBlink.checked = Boolean(state.ClickToBlink);

    // Knight scene controls
    const knightScalePct = Math.round(Math.max(0.85, Math.min(1.25, Number(state.Scale) || 1.0)) * 100);
    el.knightScale.value = String(knightScalePct);
    el.knightScaleVal.textContent = knightScalePct + "%";
    updateSliderFill(el.knightScale);

    const intensityPct = Math.round(Math.max(0.4, Math.min(1.5, Number(state.KnightIntensity) || 1.0)) * 100);
    el.knightIntensity.value = String(intensityPct);
    el.knightIntensityVal.textContent = intensityPct + "%";
    updateSliderFill(el.knightIntensity);

    el.toggleRetro.checked = Boolean(state.KnightRetro);

    // System controls
    renderMonitors();
    el.toggleFullscreen.checked = Boolean(state.PauseOnFullscreen);
    el.toggleAutostart.checked = Boolean(state.AutoStart);

    // Pause / Status state
    const paused = Boolean(state.Paused);
    el.statusBadge.classList.toggle("is-paused", paused);
    el.statusText.textContent = paused ? "На паузе" : "Активно";
    el.btnPause.classList.toggle("is-paused", paused);
    el.btnPauseText.textContent = paused ? "Продолжить" : "Пауза";
    el.iconPause.classList.toggle("is-hidden", paused);
    el.iconPlay.classList.toggle("is-hidden", !paused);
  }

  // Throttle helper (~40ms) for smooth 60 FPS live color/slider dragging
  function createThrottled(fn, ms) {
    let lastTime = 0;
    let timer = null;
    let pendingArgs = null;
    return function (...args) {
      const now = performance.now();
      const remaining = ms - (now - lastTime);
      pendingArgs = args;
      if (remaining <= 0) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        lastTime = now;
        fn(...pendingArgs);
        pendingArgs = null;
      } else if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          lastTime = performance.now();
          if (pendingArgs) {
            fn(...pendingArgs);
            pendingArgs = null;
          }
        }, remaining);
      }
    };
  }

  // Wire up events
  el.titlebar.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    if (e.target.closest("button")) return;
    sendAction("drag");
  });

  el.btnHide.addEventListener("click", () => sendAction("hide"));

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      sendAction("hide");
    }
  });

  el.cardEye.addEventListener("click", () => {
    if (state.WallpaperId !== "eye") {
      sendUpdate({ WallpaperId: "eye" });
    }
  });

  el.cardKnight.addEventListener("click", () => {
    if (state.WallpaperId !== "knight") {
      sendUpdate({ WallpaperId: "knight" });
    }
  });

  // Color pickers with 40ms throttle on live drag + instant flush on change
  const pushAccentColor = createThrottled((hex) => {
    if (state.WallpaperId === "knight") {
      sendUpdate({ KnightAccentColor: hex });
    } else {
      sendUpdate({ EyeColor: hex });
    }
  }, 40);

  const pushBgColor = createThrottled((hex) => {
    if (state.WallpaperId === "knight") {
      sendUpdate({ KnightBgColor: hex });
    } else {
      sendUpdate({ BgColor: hex });
    }
  }, 40);

  el.pickerAccent.addEventListener("input", (e) => pushAccentColor(e.target.value));
  el.pickerAccent.addEventListener("change", (e) => {
    const hex = e.target.value;
    if (state.WallpaperId === "knight") sendUpdate({ KnightAccentColor: hex });
    else sendUpdate({ EyeColor: hex });
  });

  el.pickerBg.addEventListener("input", (e) => pushBgColor(e.target.value));
  el.pickerBg.addEventListener("change", (e) => {
    const hex = e.target.value;
    if (state.WallpaperId === "knight") sendUpdate({ KnightBgColor: hex });
    else sendUpdate({ BgColor: hex });
  });

  el.resetAccent.addEventListener("click", (e) => {
    e.stopPropagation();
    if (state.WallpaperId === "knight") {
      sendUpdate({ KnightAccentColor: "" });
    } else {
      sendUpdate({ EyeColor: "" });
    }
  });

  el.resetBg.addEventListener("click", (e) => {
    e.stopPropagation();
    if (state.WallpaperId === "knight") {
      const preset = getActivePresetObj();
      sendUpdate({ KnightBgColor: preset.bg });
    } else {
      sendUpdate({ BgColor: "#000000" });
    }
  });

  // Eye controls
  el.eyeModeGroup.querySelectorAll(".segmented__btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      sendUpdate({ Mode: btn.dataset.mode });
    });
  });

  const pushScale = createThrottled((val) => {
    sendUpdate({ Scale: Number((val / 100).toFixed(2)) });
  }, 36);

  el.eyeScale.addEventListener("input", (e) => {
    el.eyeScaleVal.textContent = e.target.value + "%";
    updateSliderFill(el.eyeScale);
    pushScale(parseFloat(e.target.value));
  });

  el.toggleHud.addEventListener("change", (e) => {
    sendUpdate({ HudVisible: e.target.checked });
  });

  el.toggleClickBlink.addEventListener("change", (e) => {
    sendUpdate({ ClickToBlink: e.target.checked });
  });

  el.actBlink.addEventListener("click", () => sendAction("blink"));
  el.actGlitch.addEventListener("click", () => sendAction("glitch"));
  el.actRage.addEventListener("click", () => sendAction("rage"));

  // Knight controls
  el.knightScale.addEventListener("input", (e) => {
    el.knightScaleVal.textContent = e.target.value + "%";
    updateSliderFill(el.knightScale);
    pushScale(parseFloat(e.target.value));
  });

  const pushIntensity = createThrottled((val) => {
    sendUpdate({ KnightIntensity: Number((val / 100).toFixed(2)) });
  }, 36);

  el.knightIntensity.addEventListener("input", (e) => {
    el.knightIntensityVal.textContent = e.target.value + "%";
    updateSliderFill(el.knightIntensity);
    pushIntensity(parseFloat(e.target.value));
  });

  el.toggleRetro.addEventListener("change", (e) => {
    sendUpdate({ KnightRetro: e.target.checked });
  });

  el.actLightning.addEventListener("click", () => sendAction("rage"));

  // System controls
  el.selectMonitor.addEventListener("change", (e) => {
    sendUpdate({ MultiMonitorMode: e.target.value });
  });

  el.toggleFullscreen.addEventListener("change", (e) => {
    sendUpdate({ PauseOnFullscreen: e.target.checked });
  });

  el.toggleAutostart.addEventListener("change", (e) => {
    sendUpdate({ AutoStart: e.target.checked });
  });

  el.btnPause.addEventListener("click", () => {
    sendUpdate({ Paused: !state.Paused });
  });

  el.btnExit.addEventListener("click", () => {
    sendAction("exit");
  });

  // Case-insensitive state merge for seamless host interop
  const CANONICAL_KEYS = Object.keys(state).reduce((map, key) => {
    map[key.toLowerCase()] = key;
    return map;
  }, {});

  function applyState(incoming) {
    let obj = incoming;
    if (typeof incoming === "string") {
      try {
        obj = JSON.parse(incoming);
      } catch (_) {
        return;
      }
    }
    if (!obj || typeof obj !== "object") return;

    Object.keys(obj).forEach((k) => {
      const targetKey = CANONICAL_KEYS[k.toLowerCase()];
      if (targetKey !== undefined && obj[k] !== undefined) {
        state[targetKey] = obj[k];
      }
    });
    render();
  }

  window.MenuApp = {
    setState: applyState,
    getState: () => Object.assign({}, state)
  };

  // Support optional URL query preview param (?wallpaper=knight)
  const params = new URLSearchParams(window.location.search);
  if (params.get("wallpaper") === "knight") {
    state.WallpaperId = "knight";
  }

  render();

  // Notify WebView2 host that menu UI is mounted and ready for live state
  postToHost({ type: "ready" });
})();
