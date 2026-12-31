# ASCII Wallpapers Hub

Нативная программа живых **строго ASCII-обоев** для **Windows 10 / 11**, живущая в системном трее. Включает два интерактивных **WebGL2 GPU-шейдера** (без видео и сырых картинок), аккуратное меню управления с выбором цветов и умную работу сразу на нескольких мониторах.

<p align="center">
  <img src="docs/demo.gif" alt="ASCII Wallpapers Live Demo" width="100%">
</p>

---

## Что внутри

### 1. ASCII-Глаз (до 180 FPS)
- 24-уровневая шкала оптической плотности глифов (` .'\`^,:;-~=+*xvcok#%&8W@`) и 2-проходный фосфорный bloom.
- Плавный 3D-трекинг курсора, микросаккады, моргание (автоматическое, двойное и по клику на рабочий стол), рептилоидный авто-морф с искрами, CRT-гличи и кровавая ярость с тряской экрана от круговых движений мышью.
- **Умный взгляд на 2+ мониторах (`SmartAll`):** активный монитор следит 1-в-1, неактивный делает короткий взгляд к границе и мягко патрулирует свой экран.
- **Свои цвета:** 5 пресетов + произвольный выбор **цвета глаза** и **цвета фона** в реальном времени.

### 2. ASCII Рыцарь и Замок (64–82 FPS)
- 4-проходный WebGL2 ASCII-рендер (режим высокой детализации `296×116` и крупный терминальный CRT ASCII `166×65`).
- Тёмный рыцарь с мечом, развевающийся плащ, готический замок со шпилями, плывущие облака и туман, огромная луна, поднимающиеся ASCII-искры, 3D-параллакс от курсора и вспышка молнии.
- **5 тем** (*Кровавая луна*, *Аметистовое затмение*, *Ледяная цитадель*, *Проклятый изумруд*, *Пепел и золото*) + произвольный выбор **цвета луны/акцента** и **цвета неба/фона**.

### 3. Аккуратное меню в трее
- Открывается по **левому клику** на иконку глаза в системном трее (`410×672`, без лишнего значка в панели задач).
- Живое переключение обоев и цветов сразу на все мониторы без мерцания, автопауза в полноэкранных играх (0% нагрузки на GPU) и быстрый автозапуск Windows.

---

## Скриншоты

| ASCII Рыцарь и Замок (Багровый) | ASCII Рыцарь (Аметист) |
| :---: | :---: |
| ![ASCII Рыцарь и Замок](docs/screenshots/knight-crimson.png) | ![ASCII Рыцарь Аметист](docs/screenshots/knight-violet.png) |

| ASCII Рыцарь (Ледяная цитадель) | ASCII-Глаз (свои цвета) |
| :---: | :---: |
| ![ASCII Рыцарь Лёд](docs/screenshots/knight-frost.png) | ![ASCII Глаз кастомный цвет](docs/screenshots/eye-custom-color.png) |

| Меню в трее (ASCII-Глаз) | Меню в трее (Рыцарь и Замок) |
| :---: | :---: |
| <img src="docs/screenshots/tray-menu-eye.png" width="320" alt="Меню — ASCII-Глаз"> | <img src="docs/screenshots/tray-menu-knight.png" width="320" alt="Меню — Рыцарь и Замок"> |

<details>
<summary>Ещё скриншоты режимов ASCII-Глаза</summary>

| Покой | Слежение за курсором |
| :---: | :---: |
| ![Багровый глаз](docs/screenshots/crimson-human.png) | ![Слежение за курсором](docs/screenshots/gaze-tracking.png) |

| Рептилоидный режим | Кровавая ярость |
| :---: | :---: |
| ![Рептилоидный режим](docs/screenshots/reptilian-slit.png) | ![Кровавая ярость](docs/screenshots/bloodshot-rage.png) |

| CRT-глич | Терминальный HUD |
| :---: | :---: |
| ![CRT-глич](docs/screenshots/crt-glitch.png) | ![HUD](docs/screenshots/hud-mode.png) |

</details>

---

## Установка и запуск (Windows 10 / 11)

> **Требования:** Windows 10 / 11 (x64, включая 24H2 / 25H2 / 26H2) и стандартный **Microsoft Edge WebView2 Runtime** (уже встроен в Windows 11). Дополнительная установка `.NET SDK`, `Python` или `Node.js` не требуется.

```powershell
git clone https://github.com/exxes44/ascii-eye-wallpaper.git
cd ascii-eye-wallpaper
.\Start-Wallpaper.bat
```

- При первом запуске `Start-Wallpaper.bat` автоматически скачает библиотеки WebView2 из NuGet, соберёт `host\bin\AsciiEyeWallpaper.exe` (~96 КБ) через встроенный `csc.exe` и запустит программу в трее.
- **Левый клик по иконке в трее** — открыть/скрыть меню управления.
- **Правый клик по иконке** — быстрое меню (*Открыть меню*, *Обои*, *Мониторы*, *Пауза*, *Автозапуск*, *Выход*).
- **Остановка:** `Stop-Wallpaper.bat` или пункт **Выход**.

### Пересборка хоста
```powershell
powershell -ExecutionPolicy Bypass -File .\host\build.ps1
```

### Lively Wallpaper / Wallpaper Engine
Папка `web/` полностью автономна: можно импортировать `web/index.html` (ASCII-Глаз) или `web/knight.html` (ASCII Рыцарь и Замок).

---

## Структура проекта

```text
ascii-eye-wallpaper/
├── web/
│   ├── index.html / eye-engine.js       # ASCII-Глаз (WebGL2 + 2-pass bloom + ярость + гличи)
│   ├── knight.html / knight-engine.js   # ASCII Рыцарь и Замок (4-pass strict-ASCII WebGL2)
│   ├── menu.html / menu.css / menu.js   # Минималистичное меню управления в трее
│   └── assets/                          # Мастер-арт и миниатюры для меню
├── host/
│   ├── build.ps1                        # Сборка AsciiEyeWallpaper.exe через csc.exe
│   └── src/                             # C# WinForms + Edge WebView2 хост (MenuForm, DesktopEmbedder, SmartGazeEngine)
├── docs/                                # GIF-демо и скриншоты для README
├── Start-Wallpaper.bat                  # Сборка (при необходимости) и запуск
├── Stop-Wallpaper.bat                   # Корректная остановка
└── LICENSE                              # MIT
```

## Лицензия

[MIT](LICENSE)
