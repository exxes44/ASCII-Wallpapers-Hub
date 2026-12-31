/* ASCII Wallpaper Hub — Dynamic Catalog Tray Control Menu Bridge & UI Controller */
(function () {
  "use strict";

  // Built-in fallback catalog (9 strictly-ASCII wallpapers) so menu.html works cleanly standalone
  // and immediately until host pushes live catalog.json via MenuApp.setCatalog() / setState().
  const DEFAULT_CATALOG = [
    { id: "eye",        kind: "procedural",  entry: "index.html",  thumb: "assets/thumb-eye.png",        defaultTheme: "crimson", title: "Алый Глаз",       subtitle: "Слежение · Рептилоид · Ярость" },
    { id: "spider",     kind: "procedural",  entry: "spider.html", thumb: "assets/thumb-spider.jpg",     defaultTheme: "toxic",   title: "ASCII Паук",      subtitle: "Паутина · IK-лапки · Код" },
    { id: "knight",     kind: "illustrated", entry: "knight.html", scene: "knight",     thumb: "assets/thumb-knight.jpg",     defaultTheme: "crimson", title: "Рыцарь и Замок",   subtitle: "Кровавая луна · Туман · Искры" },
    { id: "lighthouse", kind: "illustrated", entry: "knight.html", scene: "lighthouse", thumb: "assets/thumb-lighthouse.jpg", defaultTheme: "frost",   title: "Штормовой Маяк",   subtitle: "Луч маяка · Ливень · Молнии" },
    { id: "samurai",    kind: "illustrated", entry: "knight.html", scene: "samurai",    thumb: "assets/thumb-samurai.jpg",    defaultTheme: "frost",   title: "Неоновый Ронин",   subtitle: "Неоновый дождь · Голограммы · Кибер" },
    { id: "astronaut",  kind: "illustrated", entry: "knight.html", scene: "astronaut",  thumb: "assets/thumb-astronaut.jpg",  defaultTheme: "violet",  title: "Горизонт Событий", subtitle: "Чёрная дыра · Аккреция · Звёзды" },
    { id: "wolf",       kind: "illustrated", entry: "knight.html", scene: "wolf",       thumb: "assets/thumb-wolf.jpg",       defaultTheme: "toxic",   title: "Северный Волк",    subtitle: "Аврора · Снегопад · Север" },
    { id: "street",     kind: "illustrated", entry: "knight.html", scene: "street",     thumb: "assets/thumb-street.jpg",     defaultTheme: "crimson", title: "Ночной Токио",     subtitle: "Мокрый асфальт · Вывески · Пар" },
    { id: "campfire",   kind: "illustrated", entry: "knight.html", scene: "campfire",   thumb: "assets/thumb-campfire.jpg",   defaultTheme: "amber",   title: "Ночной Костёр",    subtitle: "Живое пламя · Светлячки · Лес" }
  ];

  // Contextual Russian labels for known scenes (new remote wallpapers fall back gracefully)
  const SCENE_META = {
    eye:        { accentLabel: "Цвет глаза",   bgLabel: "Цвет фона" },
    spider:     { accentLabel: "Цвет паука",   bgLabel: "Цвет фона",    fxLabel: "Импульс паутины" },
    knight:     { accentLabel: "Цвет луны",    bgLabel: "Цвет неба",    fxLabel: "Вспышка молнии" },
    lighthouse: { accentLabel: "Цвет луча",    bgLabel: "Цвет шторма",  fxLabel: "Штормовая молния" },
    samurai:    { accentLabel: "Цвет неона",   bgLabel: "Цвет ночи",    fxLabel: "Кибер-глич" },
    astronaut:  { accentLabel: "Цвет диска",   bgLabel: "Цвет космоса", fxLabel: "Импульс горизонта" },
    wolf:       { accentLabel: "Цвет сияния",  bgLabel: "Цвет неба",    fxLabel: "Вспышка авроры" },
    street:     { accentLabel: "Цвет неона",   bgLabel: "Цвет улицы",   fxLabel: "Вспышка фар" },
    campfire:   { accentLabel: "Цвет пламени", bgLabel: "Цвет леса",    fxLabel: "Порыв искр" }
  };

  const EYE_PRESETS = [
    { id: "crimson", label: "Багровый", color: "#ff3018", bg: "#000000" },
    { id: "toxic",   label: "Ядовитый", color: "#44ff33", bg: "#000000" },
    { id: "cyber",   label: "Кибер",    color: "#18d8ff", bg: "#000000" },
    { id: "amber",   label: "Янтарь",   color: "#ff9d14", bg: "#000000" },
    { id: "violet",  label: "Аметист",  color: "#c44dff", bg: "#000000" }
  ];

  const SPIDER_PRESETS = [
    { id: "toxic",   label: "Кислотный",    color: "#42ff1a", bg: "#04070a" },
    { id: "frost",   label: "Ледяной циан", color: "#55eeff", bg: "#03080f" },
    { id: "crimson", label: "Багровый",     color: "#e6192e", bg: "#060306" },
    { id: "violet",  label: "Затмение",     color: "#a855f7", bg: "#06030c" },
    { id: "amber",   label: "Янтарный жар", color: "#f59e0b", bg: "#090603" }
  ];

  const SCENE_PRESETS = [
    { id: "crimson", label: "Багровый",     color: "#e6192e", bg: "#060306" },
    { id: "violet",  label: "Затмение",     color: "#a855f7", bg: "#06030c" },
    { id: "frost",   label: "Ледяной циан", color: "#38bdf8", bg: "#03080f" },
    { id: "toxic",   label: "Изумруд",      color: "#22c55e", bg: "#030906" },
    { id: "amber",   label: "Янтарный жар", color: "#f59e0b", bg: "#090603" }
  ];

  let catalog = DEFAULT_CATALOG.slice();
  let lastCatalogSig = "";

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
    AutoUpdateWallpapers: true,
    Paused: false,
    Monitors: null,
    UpdateStatus: {
      state: "idle",
      message: "Актуально",
      newCount: 0,
      appUpdateAvailable: false,
      latestTag: "",
      releaseUrl: ""
    }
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
    eyePanelName: document.getElementById("eye-panel-name"),
    panelSpider: document.getElementById("panel-spider"),
    spiderPanelName: document.getElementById("spider-panel-name"),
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
    spiderScale: document.getElementById("spider-scale"),
    spiderScaleVal: document.getElementById("spider-scale-val"),
    spiderIntensity: document.getElementById("spider-intensity"),
    spiderIntensityVal: document.getElementById("spider-intensity-val"),
    toggleSpiderRetro: document.getElementById("toggle-spider-retro"),
    actSpiderPulse: document.getElementById("act-spider-pulse"),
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
    toggleAutoUpdate: document.getElementById("toggle-autoupdate"),
    updateStatusText: document.getElementById("update-status-text"),
    btnOpenRelease: document.getElementById("btn-open-release"),
    btnCheckUpdates: document.getElementById("btn-check-updates"),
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

  function sendAction(action) {
    postToHost({ type: "action", action });
  }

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
    const min = parseFloat(inputEl.min);
    const max = parseFloat(inputEl.max);
    const val = parseFloat(inputEl.value);
    const pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
    inputEl.style.setProperty("--pct", pct.toFixed(1) + "%");
  }

  function normalizeCatalogEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    const get = (k1, k2) => raw[k1] !== undefined ? raw[k1] : raw[k2];
    const id = String(get("id", "Id") || "").trim().toLowerCase();
    if (!id) return null;
    const entry = String(get("entry", "Entry") || (id === "eye" ? "index.html" : "knight.html")).trim();
    const kind = String(get("kind", "Kind") || (id === "eye" || id === "spider" ? "procedural" : "illustrated")).trim().toLowerCase();
    const scene = String(get("scene", "Scene") || (kind === "illustrated" ? id : "")).trim();
    const thumb = String(get("thumb", "Thumb") || (id === "eye" ? "assets/thumb-eye.png" : `assets/thumb-${id}.jpg`)).trim();
    const defaultTheme = String(get("defaultTheme", "DefaultTheme") || (id === "spider" ? "toxic" : "crimson")).trim().toLowerCase();
    const title = String(get("title", "Title") || id).trim();
    const subtitle = String(get("subtitle", "Subtitle") || "").trim();
    return { id, kind, entry, scene, thumb, defaultTheme, title, subtitle };
  }

  function setCatalog(list) {
    if (!Array.isArray(list) || list.length === 0) return;
    const next = list.map(normalizeCatalogEntry).filter(Boolean);
    if (next.length === 0) return;
    const sig = next.map((w) => `${w.id}|${w.title}|${w.thumb}|${w.defaultTheme}`).join(";");
    catalog = next;
    if (sig !== lastCatalogSig) {
      lastCatalogSig = sig;
      buildWallpaperCards();
    }
    render();
  }

  function getActiveWallpaper() {
    return catalog.find((w) => w.id === state.WallpaperId) || catalog[0] || DEFAULT_CATALOG[0];
  }

  function isEyeMode(wp) {
    const w = wp || getActiveWallpaper();
    return w.id === "eye" || w.entry === "index.html";
  }

  function isSpiderMode(wp) {
    const w = wp || getActiveWallpaper();
    return w.id === "spider" || w.entry === "spider.html";
  }

  function getActivePresets(wp) {
    const w = wp || getActiveWallpaper();
    if (isEyeMode(w)) return EYE_PRESETS;
    if (isSpiderMode(w)) return SPIDER_PRESETS;
    return SCENE_PRESETS;
  }

  function getActivePresetObj(wp) {
    const w = wp || getActiveWallpaper();
    const list = getActivePresets(w);
    const key = isEyeMode(w) ? state.Theme : state.KnightTheme;
    return list.find((p) => p.id === key) || list[0];
  }

  function buildWallpaperCards() {
    const prevScroll = el.wallpaperGrid.scrollTop;
    el.wallpaperGrid.innerHTML = "";

    catalog.forEach((wp) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wp-card";
      btn.dataset.wallpaper = wp.id;
      if (wp.subtitle) btn.title = `${wp.title} — ${wp.subtitle}`;

      const media = document.createElement("div");
      media.className = "wp-card__media";
      const img = document.createElement("img");
      img.src = wp.thumb;
      img.alt = wp.title;
      img.className = "wp-card__img";
      img.draggable = false;
      media.appendChild(img);

      const footer = document.createElement("div");
      footer.className = "wp-card__footer";
      const titleSpan = document.createElement("span");
      titleSpan.className = "wp-card__title";
      titleSpan.textContent = wp.title;

      const checkSpan = document.createElement("span");
      checkSpan.className = "wp-card__check";
      checkSpan.setAttribute("aria-hidden", "true");
      checkSpan.innerHTML = `<svg viewBox="0 0 12 12" width="10" height="10" fill="none"><path d="M2.4 6.2 4.9 8.7 9.6 3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

      footer.appendChild(titleSpan);
      footer.appendChild(checkSpan);
      btn.appendChild(media);
      btn.appendChild(footer);

      btn.addEventListener("click", () => {
        if (state.WallpaperId === wp.id) return;
        if (isEyeMode(wp)) {
          sendUpdate({ WallpaperId: wp.id });
        } else {
          const presets = isSpiderMode(wp) ? SPIDER_PRESETS : SCENE_PRESETS;
          const defPreset = presets.find((p) => p.id === wp.defaultTheme) || presets[0];
          sendUpdate({
            WallpaperId: wp.id,
            KnightTheme: defPreset.id,
            KnightAccentColor: "",
            KnightBgColor: defPreset.bg
          });
        }
      });

      el.wallpaperGrid.appendChild(btn);
    });

    el.wallpaperGrid.scrollTop = prevScroll;
  }

  function renderPresets(wp) {
    const list = getActivePresets(wp);
    const eyeMode = isEyeMode(wp);
    const activeTheme = eyeMode ? state.Theme : state.KnightTheme;
    const customAccent = eyeMode ? state.EyeColor : state.KnightAccentColor;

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
        if (eyeMode) {
          sendUpdate({ Theme: p.id, EyeColor: "" });
        } else {
          sendUpdate({ KnightTheme: p.id, KnightAccentColor: "", KnightBgColor: p.bg });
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
      opt.value = o.value;
      opt.textContent = o.label;
      el.selectMonitor.appendChild(opt);
    });
    state.Monitors.forEach((m, idx) => {
      const opt = document.createElement("option");
      opt.value = typeof m === "string" ? m : (m.id || `monitor:${idx}`);
      opt.textContent = typeof m === "string"
        ? `Монитор ${idx + 1}`
        : (m.label || `Монитор ${idx + 1}${m.primary ? " (основной)" : ""}`);
      el.selectMonitor.appendChild(opt);
    });
    el.selectMonitor.value = current;
  }

  function renderUpdateStatus() {
    el.toggleAutoUpdate.checked = Boolean(state.AutoUpdateWallpapers);

    const u = state.UpdateStatus || {};
    const st = String(u.state || "idle").toLowerCase();
    const isBusy = st === "checking" || st === "updating";
    const hasAppUpdate = Boolean(u.appUpdateAvailable) && Boolean(u.latestTag || u.releaseUrl);

    el.btnCheckUpdates.disabled = isBusy;
    el.btnCheckUpdates.textContent = isBusy ? "..." : "Проверить";

    if (hasAppUpdate) {
      const tag = u.latestTag ? String(u.latestTag) : "новая версия";
      el.btnOpenRelease.textContent = `Доступна ${tag}`;
      el.btnOpenRelease.classList.remove("is-hidden");
      el.updateStatusText.classList.add("is-hidden");
      return;
    }

    el.btnOpenRelease.classList.add("is-hidden");
    el.updateStatusText.classList.remove("is-hidden", "is-ok", "is-busy", "is-warn");

    let label = u.message || "Актуально";
    if (st === "checking") {
      label = "Проверка...";
      el.updateStatusText.classList.add("is-busy");
    } else if (st === "updating") {
      label = "Загрузка...";
      el.updateStatusText.classList.add("is-busy");
    } else if (st === "updated") {
      label = u.newCount > 0 ? `Обновлено (+${u.newCount})` : "Обновлено";
      el.updateStatusText.classList.add("is-ok");
    } else if (st === "up-to-date" || st === "idle") {
      label = u.message || "Актуально";
    } else if (st === "offline" || st === "error") {
      label = st === "offline" ? "Офлайн" : (u.message || "Ошибка");
      el.updateStatusText.classList.add("is-warn");
    }
    el.updateStatusText.textContent = label;
    el.updateStatusText.title = label;
  }

  function render() {
    const wp = getActiveWallpaper();
    const eyeMode = isEyeMode(wp);
    const spiderMode = isSpiderMode(wp);
    const sceneMode = !eyeMode && !spiderMode;
    const preset = getActivePresetObj(wp);
    const meta = SCENE_META[wp.id] || {};

    el.wallpaperGrid.querySelectorAll(".wp-card").forEach((card) => {
      const active = card.dataset.wallpaper === wp.id;
      card.classList.toggle("is-active", active);
      card.setAttribute("aria-pressed", String(active));
    });

    el.panelEye.classList.toggle("is-hidden", !eyeMode);
    el.panelSpider.classList.toggle("is-hidden", !spiderMode);
    el.panelKnight.classList.toggle("is-hidden", !sceneMode);

    if (eyeMode) {
      el.eyePanelName.textContent = wp.title;
    } else if (spiderMode) {
      el.spiderPanelName.textContent = wp.title;
    } else {
      el.scenePanelName.textContent = wp.title;
      el.actLightningLabel.textContent = meta.fxLabel || "Импульс эффекта";
    }

    renderPresets(wp);
    const customAccent = eyeMode ? state.EyeColor : state.KnightAccentColor;
    const activeAccent = normalizeHex(customAccent, preset.color);
    const defaultBg = eyeMode ? "#000000" : preset.bg;
    const activeBg = normalizeHex(eyeMode ? state.BgColor : state.KnightBgColor, defaultBg);

    setUiAccent(activeAccent);
    el.presetLabel.textContent = customAccent ? "Свой цвет" : preset.label;
    el.labelAccent.textContent = meta.accentLabel || (eyeMode ? "Цвет глаза" : "Цвет акцента");
    el.labelBg.textContent = meta.bgLabel || "Цвет фона";

    el.orbAccent.style.background = activeAccent;
    el.pickerAccent.value = activeAccent;
    el.hexAccent.textContent = customAccent ? activeAccent : "Пресет";
    el.slotAccent.classList.toggle("is-custom", Boolean(customAccent));

    el.orbBg.style.background = activeBg;
    el.pickerBg.value = activeBg;
    el.hexBg.textContent = activeBg;
    el.slotBg.classList.toggle("is-custom", activeBg.toLowerCase() !== defaultBg.toLowerCase());

    // Eye controls
    el.eyeModeGroup.querySelectorAll(".segmented__btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.mode === state.Mode);
    });
    const eyeScalePct = Math.round(Math.max(0.7, Math.min(1.3, Number(state.Scale) || 1.0)) * 100);
    el.eyeScale.value = String(eyeScalePct);
    el.eyeScaleVal.textContent = eyeScalePct + "%";
    updateSliderFill(el.eyeScale);
    el.toggleHud.checked = Boolean(state.HudVisible);
    el.toggleClickBlink.checked = Boolean(state.ClickToBlink);

    // Spider controls
    const spiderScalePct = Math.round(Math.max(0.75, Math.min(1.25, Number(state.Scale) || 1.0)) * 100);
    el.spiderScale.value = String(spiderScalePct);
    el.spiderScaleVal.textContent = spiderScalePct + "%";
    updateSliderFill(el.spiderScale);

    const spiderIntPct = Math.round(Math.max(0.2, Math.min(1.0, Number(state.KnightIntensity) || 1.0)) * 100);
    el.spiderIntensity.value = String(spiderIntPct);
    el.spiderIntensityVal.textContent = spiderIntPct + "%";
    updateSliderFill(el.spiderIntensity);
    el.toggleSpiderRetro.checked = Boolean(state.KnightRetro);

    // Illustrated scene controls
    const knightScalePct = Math.round(Math.max(0.85, Math.min(1.25, Number(state.Scale) || 1.0)) * 100);
    el.knightScale.value = String(knightScalePct);
    el.knightScaleVal.textContent = knightScalePct + "%";
    updateSliderFill(el.knightScale);

    const intensityPct = Math.round(Math.max(0.4, Math.min(1.5, Number(state.KnightIntensity) || 1.0)) * 100);
    el.knightIntensity.value = String(intensityPct);
    el.knightIntensityVal.textContent = intensityPct + "%";
    updateSliderFill(el.knightIntensity);
    el.toggleRetro.checked = Boolean(state.KnightRetro);

    // System, monitors & updates
    renderMonitors();
    el.toggleFullscreen.checked = Boolean(state.PauseOnFullscreen);
    el.toggleAutostart.checked = Boolean(state.AutoStart);
    renderUpdateStatus();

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
        lastTime = now;
        fn(...pendingArgs);
        pendingArgs = null;
      } else if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          lastTime = performance.now();
          if (pendingArgs) { fn(...pendingArgs); pendingArgs = null; }
        }, remaining);
      }
    };
  }

  // Titlebar drag & hide
  el.titlebar.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    sendAction("drag");
  });
  el.btnHide.addEventListener("click", () => sendAction("hide"));
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); sendAction("hide"); }
  });

  // Color pickers
  const pushAccentColor = createThrottled((hex) => sendUpdate(isEyeMode() ? { EyeColor: hex } : { KnightAccentColor: hex }), 40);
  const pushBgColor = createThrottled((hex) => sendUpdate(isEyeMode() ? { BgColor: hex } : { KnightBgColor: hex }), 40);

  el.pickerAccent.addEventListener("input", (e) => pushAccentColor(e.target.value));
  el.pickerAccent.addEventListener("change", (e) => sendUpdate(isEyeMode() ? { EyeColor: e.target.value } : { KnightAccentColor: e.target.value }));
  el.pickerBg.addEventListener("input", (e) => pushBgColor(e.target.value));
  el.pickerBg.addEventListener("change", (e) => sendUpdate(isEyeMode() ? { BgColor: e.target.value } : { KnightBgColor: e.target.value }));

  el.resetAccent.addEventListener("click", (e) => {
    e.stopPropagation();
    sendUpdate(isEyeMode() ? { EyeColor: "" } : { KnightAccentColor: "" });
  });
  el.resetBg.addEventListener("click", (e) => {
    e.stopPropagation();
    sendUpdate(isEyeMode() ? { BgColor: "#000000" } : { KnightBgColor: getActivePresetObj().bg });
  });

  // Eye controls
  el.eyeModeGroup.querySelectorAll(".segmented__btn").forEach((btn) => {
    btn.addEventListener("click", () => sendUpdate({ Mode: btn.dataset.mode }));
  });
  const pushScale = createThrottled((val) => sendUpdate({ Scale: Number((val / 100).toFixed(2)) }), 36);
  const pushIntensity = createThrottled((val) => sendUpdate({ KnightIntensity: Number((val / 100).toFixed(2)) }), 36);

  el.eyeScale.addEventListener("input", (e) => {
    el.eyeScaleVal.textContent = e.target.value + "%";
    updateSliderFill(el.eyeScale);
    pushScale(parseFloat(e.target.value));
  });
  el.toggleHud.addEventListener("change", (e) => sendUpdate({ HudVisible: e.target.checked }));
  el.toggleClickBlink.addEventListener("change", (e) => sendUpdate({ ClickToBlink: e.target.checked }));
  el.actBlink.addEventListener("click", () => sendAction("blink"));
  el.actGlitch.addEventListener("click", () => sendAction("glitch"));
  el.actRage.addEventListener("click", () => sendAction("rage"));

  // Spider controls
  el.spiderScale.addEventListener("input", (e) => {
    el.spiderScaleVal.textContent = e.target.value + "%";
    updateSliderFill(el.spiderScale);
    pushScale(parseFloat(e.target.value));
  });
  el.spiderIntensity.addEventListener("input", (e) => {
    el.spiderIntensityVal.textContent = e.target.value + "%";
    updateSliderFill(el.spiderIntensity);
    pushIntensity(parseFloat(e.target.value));
  });
  el.toggleSpiderRetro.addEventListener("change", (e) => sendUpdate({ KnightRetro: e.target.checked }));
  el.actSpiderPulse.addEventListener("click", () => postToHost({ type: "triggerGlitch" }));

  // Illustrated scene controls
  el.knightScale.addEventListener("input", (e) => {
    el.knightScaleVal.textContent = e.target.value + "%";
    updateSliderFill(el.knightScale);
    pushScale(parseFloat(e.target.value));
  });
  el.knightIntensity.addEventListener("input", (e) => {
    el.knightIntensityVal.textContent = e.target.value + "%";
    updateSliderFill(el.knightIntensity);
    pushIntensity(parseFloat(e.target.value));
  });
  el.toggleRetro.addEventListener("change", (e) => sendUpdate({ KnightRetro: e.target.checked }));
  el.actLightning.addEventListener("click", () => sendAction("rage"));

  // System & Auto-Update controls
  el.selectMonitor.addEventListener("change", (e) => sendUpdate({ MultiMonitorMode: e.target.value }));
  el.toggleFullscreen.addEventListener("change", (e) => sendUpdate({ PauseOnFullscreen: e.target.checked }));
  el.toggleAutostart.addEventListener("change", (e) => sendUpdate({ AutoStart: e.target.checked }));

  el.toggleAutoUpdate.addEventListener("change", (e) => {
    const val = Boolean(e.target.checked);
    state.AutoUpdateWallpapers = val;
    renderUpdateStatus();
    postToHost({ type: "setAutoUpdate", value: val });
  });

  el.btnCheckUpdates.addEventListener("click", () => {
    state.UpdateStatus = Object.assign({}, state.UpdateStatus, { state: "checking", message: "Проверка..." });
    renderUpdateStatus();
    postToHost({ type: "checkUpdates" });
  });

  el.btnOpenRelease.addEventListener("click", () => {
    postToHost({ type: "openReleaseUrl" });
  });

  el.btnPause.addEventListener("click", () => sendUpdate({ Paused: !state.Paused }));
  el.btnExit.addEventListener("click", () => sendAction("exit"));

  // Case-insensitive host state hydration
  const CANONICAL_KEYS = Object.keys(state).reduce((map, key) => {
    map[key.toLowerCase()] = key;
    return map;
  }, {});

  function applyState(incoming) {
    let obj = incoming;
    if (typeof incoming === "string") {
      try { obj = JSON.parse(incoming); } catch (_) { return; }
    }
    if (!obj || typeof obj !== "object") return;

    if (Array.isArray(obj.catalog) && obj.catalog.length > 0) {
      setCatalog(obj.catalog);
    } else if (Array.isArray(obj.Catalog) && obj.Catalog.length > 0) {
      setCatalog(obj.Catalog);
    }

    Object.keys(obj).forEach((k) => {
      const lower = k.toLowerCase();
      if (lower === "catalog") return;
      if (lower === "autoupdate" || lower === "autoupdatewallpapers") {
        state.AutoUpdateWallpapers = Boolean(obj[k]);
        return;
      }
      if (lower === "updatestatus" && obj[k] && typeof obj[k] === "object") {
        state.UpdateStatus = Object.assign({}, state.UpdateStatus, obj[k]);
        return;
      }
      const targetKey = CANONICAL_KEYS[lower];
      if (targetKey !== undefined && obj[k] !== undefined) {
        state[targetKey] = obj[k];
      }
    });
    render();
  }

  window.MenuApp = {
    setState: applyState,
    setCatalog: setCatalog,
    getState: () => Object.assign({}, state, { catalog: catalog.slice() })
  };

  // Support optional URL query preview param (?wallpaper=spider|knight|eye)
  const params = new URLSearchParams(window.location.search);
  const wpParam = params.get("wallpaper");
  if (wpParam && catalog.some((w) => w.id === wpParam)) {
    state.WallpaperId = wpParam;
    const wp = getActiveWallpaper();
    if (!isEyeMode(wp) && wp.defaultTheme) {
      state.KnightTheme = wp.defaultTheme;
      const preset = getActivePresetObj(wp);
      state.KnightBgColor = preset.bg;
    }
  }

  lastCatalogSig = catalog.map((w) => `${w.id}|${w.title}|${w.thumb}|${w.defaultTheme}`).join(";");
  buildWallpaperCards();
  render();
  postToHost({ type: "ready" });
})();
