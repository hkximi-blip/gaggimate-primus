# 咖啡发电 · GaggiMate Web UI v2（WPM Primus KD360S / KD360X）

为惠家 WPM Primus 咖啡机重做的网页端：浅色极简仪表盘、中文优先、手机端可用。固件不动也能用——数据存手机，机器只负责萃取。

## 基于版本（分叉基线）

- 上游仓库：[`phuctr687-commits/gaggimate-primus`](https://github.com/phuctr687-commits/gaggimate-primus)（其本身是 [GaggiMate](https://github.com/jniebuhr/gaggimate) 向 WPM Primus 的移植）
- 分叉点：上游 commit `99a1298e781664cf7856c292767d9dfe9a00dc5d`（2026-12-28，feat(primus): flow limit cap configurable in WebUI）
- 本分支 `v2-hybrid` 相对分叉点只改了 `web/` 前端与根目录 `DESIGN.md` / `CHANGELOG-DESIGN.md`（160 个文件）；**固件、控制逻辑、数据结构、接口协议均未修改**。上游在分叉点之后的新提交（如 2026-12-31 的 `6c73424`）尚未合并，合并前需逐项评估。
- 当前版本：v1.2.0（标签 `v1.2`）已封版；封版后新增手机端模式、一键自检与性能测试向导骨架，位于 `v2-hybrid` 最新提交。

## 功能

七个页面，浅色默认（深色/跟随系统可切换），左侧窄图标轨带中文标签：

- **首页**：待机仪表盘（水温、目标液重、A/B/C 方案槽点按选方案）、萃取时曲线放大为主屏、六指标、热水/开始萃取/冲洗三键、开萃前一句话建议、主题快捷切换。
- **豆仓**：咖啡豆库存（赏味期/养豆天数/剩余克数/一杯扣减），拍照或截图 OCR 自动填表（浏览器本地识别，不上传图片），数据存浏览器 localStorage，可 JSON 导出/导入备份。
- **方案**：萃取方案编辑，六种泵模式（关闭/功率/压力/流量/保持压力/保持流量），离线草稿编辑不依赖机器连接，AI 推荐方案（经前端结构校验与危险值拦截后展示，需人工确认后方可保存/同步，绝不自动下发萃取指令），全阶段参数校验，导入同样校验。
- **历史**：萃取记录，SCA 风味轮（两级，本项目特色）、好喝程度评分、阶段颜色分区、拖动游标、首滴时间标记（对齐液重曲线拐点）、通道效应本地检测徽标。
- **分析**：曲线分析，阶段色带、拖动查看每秒数据、AI 曲线解读（无 Key 时本地规则并标注）。
- **统计**：萃取统计与趋势，AI 趋势洞察只用真实聚合数据。
- **设置**：常规/咖啡机/校准/插件/Bluetooth/系统与更新/AI/手机连接。AI 设置支持多家服务商预设，Key 只存浏览器 localStorage，用量与费用估算、月预算拦截、用途开关；AI 只给建议，永不自动改参数或开始萃取。

## 使用方式 A：手机端免刷机模式（推荐，固件不动）

不想刷机也能用新界面：

1. 把单文件 HTML（`咖啡发电-手机端.html`，由 `web/` 单文件模式构建）存到手机本地打开；
2. 手机与咖啡机连同一 Wi-Fi；
3. 设置 → 手机连接，填机器局域网 IP 或 `gaggimate.local`，点测试并连接。

豆仓、草稿、AI 设置等数据全存手机浏览器，机器固件一点不动。萃取控制走 WebSocket；固件未发 CORS 头，个别设置读取/文件下载可能被浏览器跨域拦截，页面会明示。注意：若单文件 HTML 通过 HTTPS 托管（如 GitHub Pages），浏览器会拦截对局域网 HTTP 机器的请求，请下载到本地打开或用 HTTP 访问。也可以刷入固件后用机器自带网页（见下方上游安装说明），或以 PWA 方式添加到主屏幕（中文名「咖啡发电」）。

## 一键开机自检

首页或设置 → 手机连接可一键自检，依次只读检查 12 项：机器连接、状态帧、水温/压力读数、方案读取、设置读取、蓝牙称、本地存储、AI 配置，以及能力位图、温度/压力零点、水箱、蒸汽锅炉、蓝牙称、秤延迟（S1–S6）。逐项给出通过/警告/失败/跳过/不适用及原因；自检异常或未全部结束时不会给出「可以开萃」结论。只读，不触发泵与加热。

性能测试向导（温度/压力/流量/秤/flow-ff，P1–P5）目前为骨架：可查看每步做法、判据与安全要求，开始按钮禁用、标注待真机，逐项开启前需完成真机验收。
> **⚠️ 安全警告**：执行器测试（如盲碗测 OPV）涉及高压高温，严禁在未完全理解安全规范前盲目手动测试；必须分步进行、保留安全中止、确保泄压回路畅通并随时准备切断电源。

## 使用方式 B：刷入完整固件（可选）

网页端嵌在固件里，刷机走 Web OTA 双槽：原厂固件保留在另一槽，可一键切回，不拆机。编译与刷机步骤、回退方法、安全须知见下方上游原文（Build from Source / Installation & Reverting to Stock）。刷机前请先导出全部方案与豆仓备份，保留旧固件；第一次运行不装粉、只走水，手放在实体开关旁。

## 致谢

- 上游固件移植：[phuctr687-commits/gaggimate-primus](https://github.com/phuctr687-commits/gaggimate-primus)
- 原项目：[jniebuhr/gaggimate](https://github.com/jniebuhr/gaggimate)
- 本分支只做网页表现层与本地数据功能，萃取控制、PID、安全逻辑全部来自上游。许可证与上游一致，见 [LICENSE](LICENSE)。与 WPM 及原厂商无关联，商标归各自所有者。

---

以下为上游 README 原文（固件功能、编译、刷机与安全说明以此为准）：

# GaggiMate for WPM Primus (KD360X / KD360S)

**Language:** English | [简体中文](README.zh-CN.md) | [Screen Localization Guide](SCREEN_LOCALIZATION.md)

> [!IMPORTANT]
> **PLEASE READ THIS ENTIRE GUIDE AND THE SAFETY DISCLAIMER CAREFULLY BEFORE BUILDING OR FLASHING THIS FIRMWARE.**

An open-source port of [GaggiMate](https://github.com/jniebuhr/gaggimate) for the **WPM Primus** espresso machine family (**KD360X** gear-pump & **KD360S** dual vibratory-pump), running directly on the stock **ESP32-S3 + 480×480 RGB touchscreen** display head with zero hardware modification.

> **Source-Only Repository:** This repository intentionally does **not** ship pre-compiled firmware binaries or any proprietary manufacturer firmware. Follow [Build from Source](#-build-from-source) below to compile your own `.bin` locally.
>
> **Upstream Base:** [`jniebuhr/gaggimate`](https://github.com/jniebuhr/gaggimate) (native English on-device UI; WebUI supports GaggiMate's built-in multi-language switcher).
>
> **Scope & Intent:** Independent third-party open-source interoperability project for repairability, customization, and ownership of hardware you personally own. Not affiliated with, authorized by, or endorsed by WPM or the original manufacturer; `WPM`, `Primus`, `KD360S`, and `KD360X` are used solely to identify compatible hardware models. Read [Disclaimer, Safety & Legal](#-disclaimer-safety--legal) before building or flashing.

---

## ✨ Features

- **Zero Hardware Modification:** Runs directly on the stock ESP32-S3 480×480 touchscreen head with automatic model detection for **KD360X** (gear pump) and **KD360S** (dual vibratory pump).
- **Non-Destructive & Reversible:** Fits inside the stock dual-slot OTA layout, leaves factory calibration untouched, and lets you switch back to the stock firmware in one click.
- **Pressure & Flow Profiling:** Full GaggiMate multi-phase pressure, flow, and temperature profiling, shot history with live puck resistance, and Decent `.tcl` profile import.
- **Bluetooth Scales:** Connects to popular BLE scales (Acaia, Bookoo, Decent, Felicita, Timemore, etc.) for live cup weight and stop-at-weight brewing.
- **Optional Paddle & Steam Support:** Physical paddle is **disabled by default** (GaggiMate automates transitions via pressure/flow/weight targets) and can be enabled in `/settings/machine` as a one-touch profile start/stop lever (with an on-screen `Reset Paddle` reminder); full touchscreen and physical-button steam control included.
- **WebUI & Live Tuning:** Embedded web interface for profile editing, shot analysis, live PID & optional flow feedforward tuning (no recompiling), `/primus` diagnostics, and `/update` local OTA management.
- **Built-In Safety:** Independent real-time control loop, standby heater/pump/valve lockout, water-tank & over-temperature cutoffs, and blocked upstream auto-OTA to prevent accidental flashing of incompatible firmware.

---

## 🛠 Build from Source

### Prerequisites

- **[PlatformIO](https://platformio.org/)** (`pio` CLI or VS Code PlatformIO extension)
- **Node.js (v18+)** and `npm` (for building the embedded WebUI bundle)
- **Python 3.10+**

### Build Steps

```bash
# 1. Build & gzip-embed the WebUI bundle (required once, or after any web/ edits)
./scripts/build_webui.sh

# 2. Compile the Primus firmware
pio run -e primus
```

The compiled binary is written to:

```text
.pio/build/primus/firmware.bin
```

> **Size Check:** The stock WPM Primus OTA partition is **`4.50 MB` (`4,718,592` bytes)**. A standard `primus` build is ~`3.8 MB` and fits comfortably inside the stock OTA slot without modifying the partition table.

Optional desktop UI simulator (macOS/Linux with SDL2, serves WebUI on `http://localhost:8080/`):

```bash
pio run -e primus-sim -t run
```

---

## 🚀 Installation & Reverting to Stock

### Method 1: Web OTA (No Disassembly, Dual-Slot Reversible — Recommended)

The stock WPM Primus 16 MB flash uses a **dual OTA slot layout** (`app0` = `4.50 MB`, `app1` = `4.50 MB`, `nvs` = `0x9000` / 20 KB). Flashing via Web OTA writes GaggiMate into the inactive slot while keeping your original stock firmware intact in the other slot.

1. **First-Time Install (from Stock Firmware):**
   - Enter the stock OTA update mode on your machine, connect to its Wi-Fi/AP, and open `http://<machine-ip>/update`.
   - Upload your locally compiled `.pio/build/primus/firmware.bin`.
   - Wait for the flash progress to reach 100% and reboot. Your stock firmware remains untouched in the other slot.
2. **Updating GaggiMate Safely (Preserving Stock Slot):**
   - Open `http://<gaggimate-ip>/update`.
   - If the inactive slot holds stock firmware, `/update` blocks direct overwrite by default.
   - Click **"Switch Back to Stock Firmware & Reboot"** → enter the stock `/update` page → upload your new GaggiMate `.bin`. It writes back over the GaggiMate slot while leaving the stock slot untouched.
3. **Reverting to Stock Anytime:**
   - Open `http://<gaggimate-ip>/update` and click **"Switch Back to Stock Firmware & Reboot"**.

### Method 2: Serial Flashing (`esptool`)

> **WARNING: Unplug the machine from AC mains before opening the display head, and NEVER run `esptool erase_flash`!**
> The `nvs` partition at `0x9000` (20 KB) holds your machine's unique factory pressure/paddle calibration (`Calibration`) and model ID (`MachineInfo`). Always back up the full 16 MB flash first.

#### Accessing the Serial Header (`PROG` 2×3, 3.3V Logic Only)

1. **Unplug the machine from AC mains** and let it cool completely.
2. **Grip and gently twist the top circular display cap** along the silver seam to unlock, then **lift it straight up gently** (watch the internal cables — do not pull forcefully).
3. Locate the **`PROG` 2×3 header** on the underside PCB and connect a **3.3V USB-TTL** adapter:

![Primus PROG Serial Wiring](docs/serial_wiring.jpg)

| `PROG` Pad | Connect To (3.3V USB-TTL) | Notes |
|---|---|---|
| **`GND`** | `GND` | Common ground |
| **`TXD`** | `RX` | Cross-connect (board TX → adapter RX) |
| **`RXD`** | `TX` | Cross-connect (board RX → adapter TX) |
| **`3V3`** | `3.3V` | **3.3V ONLY — NEVER connect 5V!** |
| **`BO`** | `GND` *(during boot)* | Hold `BO` (GPIO0) to `GND` before powering `3V3` to enter Download Mode, then release once `esptool` connects |
| **`EN`** | *(optional)* | Reset pin (pull briefly to `GND` to reboot) |

> Tip: Use a 2×3 2.54 mm pogo-pin clip or lightly tack jumper wires — no permanent soldering required.

```bash
PORT=/dev/cu.usbserial-XXXX

# 1. Full 16 MB backup + standalone factory NVS backup (strongly recommended)
esptool.py --chip esp32s3 --port $PORT --baud 921600 read_flash 0x0 0x1000000 primus_backup_16mb.bin
esptool.py --chip esp32s3 --port $PORT --baud 921600 read_flash 0x9000 0x5000 primus_nvs_backup.bin

# 2A. Recommended — App-only update (preserves stock bootloader 0x0, partition table 0x8000, NVS 0x9000 & stock slot):
#     Replace <SLOT_OFFSET> with your GaggiMate slot offset shown on /update (e.g. 0x490000 or 0x610000 depending on unit)
esptool.py --chip esp32s3 --port $PORT --baud 921600 \
  --before default_reset --after hard_reset write_flash -z \
  --flash_mode dio --flash_freq 80m --flash_size 16MB \
  <SLOT_OFFSET> .pio/build/primus/firmware.bin

# 2B. Full-partition flash / recovery ONLY (WARNING: overwrites stock bootloader 0x0, partition table 0x8000 & app0;
#     skips 0x9000 NVS, but reverting to stock requires restoring your 16 MB backup from step 1)
esptool.py --chip esp32s3 --port $PORT --baud 921600 \
  --before default_reset --after hard_reset write_flash -z \
  --flash_mode dio --flash_freq 80m --flash_size 16MB \
  0x0     .pio/build/primus/bootloader.bin \
  0x8000  .pio/build/primus/partitions.bin \
  0xe000  ~/.platformio/packages/framework-arduinoespressif32/tools/partitions/boot_app0.bin \
  0x10000 .pio/build/primus/firmware.bin

# 3. Restore full factory backup anytime
esptool.py --chip esp32s3 --port $PORT --baud 921600 \
  --before default_reset --after hard_reset write_flash -z \
  --flash_mode dio --flash_freq 80m --flash_size 16MB \
  0x0 primus_backup_16mb.bin
```

---

## 📖 Usage Guide

### 1. First Boot & Wi-Fi Setup
- On first boot, GaggiMate starts a Wi-Fi setup AP (`GaggiMate`). Connect to it from your phone or laptop and configure your home Wi-Fi network.
- Once connected, open `http://gaggimate.local/` (or the IP shown on the screen's **Info** page).
- **Important:** Do **not** flash upstream GaggiMate binaries from GitHub releases. Upstream GitHub OTA is disabled in this firmware; always update via local `.bin` upload at `/update`.

### 2. On-Device Touchscreen & Optional Paddle
- **Brewing with Profiles:** Select a profile on screen or via WebUI and start brewing from the touchscreen. Because GaggiMate supports advanced automatic phase transitions (pressure, flow, pumped volume, and Bluetooth scale weight), manual paddle pressure control is unnecessary.
- **Physical Paddle (Disabled by Default):** The physical paddle is **disabled by default** to prevent accidental triggers. If you prefer a tactile start/stop lever, enable it in `/settings/machine`: pushing the paddle forward (~25%) starts the active profile, pulling it back (`<10%`) stops immediately, and if a shot finishes automatically while the paddle is still forward, an on-screen **`Reset Paddle`** banner reminds you to return it to idle.
- **Primus Settings (`Info` → `Primus`):** Adjust steam level (`1–7`), sleep timeout, and view basic Primus hardware status directly on the touchscreen.
- **Standby Safety:** In Standby mode, all heaters, pumps, and solenoids are locked OFF at the UART layer; accidental paddle or steam button presses are ignored.

### 3. WebUI Pages & Diagnostics
- **`/` (Dashboard & Profiles):** Live brew telemetry (temperature, pressure, flow, puck resistance, scale weight), shot history, and profile editor (supports importing `.json` and Decent `.tcl` profiles).
- **`/settings/machine` (Machine Settings & Live Tuning):**
  - All Primus controls in one place: coffee boiler & grouphead temperature PID, brew pressure & flow PID, optional 4-term **Flow Feedforward** (`a0..a3`, default `0` = disabled), reaction time, and physical paddle toggle with live ADC position bar.
- **`/primus` (Read-Only Diagnostics):**
  - Live UART/sensor telemetry monitor and **read-only factory NVS status inspector**.
- **`/update` (Local OTA & Slot Switcher):**
  - View active/inactive OTA slots, upload locally compiled `.bin` files, or switch back to the stock firmware slot in one click.

### 4. Bluetooth Scales
- Pair your Bluetooth scale (Acaia, Bookoo, Decent, Felicita, Timemore, etc.) under **Settings → Bluetooth** in the WebUI to enable live cup weight, liquid flow rate, and stop-at-weight profiles.

---

## 🎛 PID & Flow Feedforward Tuning

The built-in defaults follow the stock factory PID settings. If you want tighter temperature, pressure, or flow tracking accuracy on your machine, you can fine-tune them yourself. **All PID and feedforward changes take effect immediately on Save (no reboot required)** and are stored on LittleFS.

### Where to Tune
- **All PID & Feedforward Settings (Temperature, Pressure, Flow, Feedforward):** WebUI → `/settings/machine`
- **Live Telemetry & Hardware Diagnostics (Read-Only):** WebUI → `/primus`

### What Each Parameter Does

| Parameter | Role | Too Low | Too High |
|---|---|---|---|
| **`Kp` (Proportional)** | Reaction speed to current error | Sluggish ramp, lags behind target | Overshoot and fast oscillation |
| **`Ki` (Integral)** | Eliminates steady-state offset | Never quite reaches target | Windup overshoot and slow surging/hunting |
| **`Kd` (Derivative)** | Predictive braking on rapid changes | Overshoots on sudden steps/transitions | Amplifies sensor noise, jittery output |

---

### 1. Temperature PID (Coffee Boiler & Grouphead — `/settings/machine`)
- **When to tune:** Only if idle brew temperature drifts more than `±1°C` or overshoots significantly after warm-up/shots.
- **How to tune:**
  - Temperature is a slow thermal loop — make **small adjustments** (10–20% at a time) and wait **3–5 minutes** to observe steady-state behavior.
  - **Overshoots target after heating up:** Lower `Kp` or `Ki`, or slightly increase `Kd`.
  - **Stuck 1–2°C below setpoint:** Slightly increase `Ki`.
  - **Slow cycling ±2°C around setpoint:** Lower `Ki` first, then `Kp`.

### 2. Pressure PID (`/settings/machine`)
- **When to tune:** If pressure lags behind ramps, overshoots during high-pressure holds, or oscillates on flat pressure profiles (e.g., 9 bar flat or 6→3 bar decline).
- **How to tune:**
  1. **Check pre-infusion fill flow first:** If pressure spikes past `2 bar` right when the headspace fills, lower the **fill phase target flow** in your profile (e.g., `3.0–3.5 ml/s` on dual-pump KD360S) before changing PID.
  2. **Tune `Kp`:** Increase until pressure ramps cleanly to target with minimal overshoot; back off 20% if it rings.
  3. **Tune `Ki`:** Increase gently if steady pressure sits `0.3–0.5 bar` below target; decrease if pressure slowly waves up and down.
  4. **Tune `Kd`:** Keep low (often `0` or small values); increase slightly only to damp sharp pressure spikes.

### 3. Flow PID (`/settings/machine`)
- **How to test without wasting coffee:** Run an empty-portafilter 0 bar step-flow profile (e.g., `1.5 → 3.0 → 5.0 → 8.0 ml/s`, 7 s per step) and inspect the flow curve in Shot History.
- **How to tune:**
  1. **Tune `Kp` first:** Raise until step transitions respond quickly with slight overshoot, then back off ~20–30%.
  2. **Tune `Ki` next:** Adjust so steady flow locks onto target within `1–2 s` without slow surging.
  3. **Add `Kd` last:** Add small increments only if flow steps overshoot; lower `Kd` if the pump sounds rough or jittery.

### 4. Optional 4-Term Flow Feedforward (`a0..a3` — `/settings/machine`)

You can optionally configure a pump flow feedforward model:

$$u_{\text{ff}}(Q, P) = a_0 + a_1 Q + a_2 P + a_3 Q P$$

- **Default:** All four coefficients are `0` (disabled; falls back to pure PID).
- **Per-machine calibration:** Pump characteristics vary across models (gear pump vs. dual vibratory pump) and individual units. To calibrate your own machine, obtain `pump_duty%` together with `(Q, P)` from the **`/primus`** diagnostics page (live readout or last-shot CSV export) across 0 bar empty-water flow steps and pressurized shots, fit `(a0, a1, a2, a3)` via linear regression, and enter them in `/settings/machine`.
- **Tip when enabling feedforward:** Because feedforward supplies ~85–90% of the required pump duty immediately, **lower your flow `Kp` and `Ki`** compared to pure-PID settings so the feedback loop acts as a gentle trim rather than causing overshoot.

---

## 🌍 Adding Other Languages (WebUI & On-Screen UI)

### 1. WebUI (Browser Interface)
The embedded WebUI uses [Lingui](https://lingui.dev/) and already ships with 8 languages (`en`, `de`, `it`, `fr`, `es`, `pt`, `ja`, `zh`). To add another language (for example `ko` or `ru`):

1. Add the locale entry to `LOCALES` in `web/src/i18n.js` (and `locales` in the Lingui config under `web/`).
2. Copy `web/src/locales/en/messages.po` to `web/src/locales/<locale>/messages.po` and translate the `msgstr` strings (or run `cd web && npm run i18n:extract` to sync keys).
3. Rebuild the WebUI bundle and firmware:
   ```bash
   ./scripts/build_webui.sh && pio run -e primus
   ```

### 2. On-Screen 480×480 Display UI (LVGL)
The default build uses LVGL's built-in English Montserrat fonts only (~`3.8 MB` binary). If you want Chinese, Japanese, Korean, Cyrillic, or accented Latin characters on the round screen:

1. **Generate a subset LVGL font:** Use [`lv_font_conv`](https://github.com/lvgl/lv_font_conv) (or the online [LVGL Font Converter](https://lvgl.io/tools/fontconverter)) with **2–4 bpp** and include **only** the glyphs actually needed for UI labels and profile names. Place the generated `.c` font file under `src/display/ui/default/eez/fonts/` and declare it with `LV_FONT_DECLARE(...)` in `src/display/ui/default/eez/fonts.h`.
2. **Apply the font & translate labels:** Set the custom font on the relevant LVGL labels (or LVGL theme default font) and translate the strings in `src/display/ui/default/` (`DefaultUI.cpp`, `PrimusSettingsUI.cpp`, `PrimusManualUI.cpp`, `PrimusOverlayUI.cpp`).
3. **Check the `4.50 MB` stock OTA limit:** Full CJK fonts can exceed the `4.50 MB` (`4,718,592` bytes) stock OTA slot — always subset your font and verify `.pio/build/primus/firmware.bin` stays below `4.50 MB` before flashing.

> **Regional AC Frequency Note:** Steam pulse timing is already auto-detected from factory NVS `MachineInfo/GlobalRegion` (`70 ms` for 50 Hz `3C/DE/RU` units, `90 ms` for 60 Hz `KR` units) — no manual regional change is required for hardware control.

---

## ⚠️ Known Limitations

- **English-Only On-Screen UI (No CJK/Chinese Fonts):** To keep Flash usage lean and minimize upstream merge conflicts, the 480×480 round-screen UI uses LVGL's built-in English Montserrat fonts only — Chinese / CJK glyphs are **not** bundled on the display (the browser WebUI follows upstream GaggiMate's language support).
- **Source-Only (No Pre-Built Binaries / No Upstream OTA):** No compiled `.bin` releases are provided; you must build from source with PlatformIO (`pio run -e primus`). Upstream GaggiMate GitHub OTA is intentionally blocked so official releases cannot accidentally overwrite the Primus board firmware.
- **No On-Screen Wi-Fi Setup Page:** Wi-Fi credentials are configured via standard GaggiMate AP / WebUI (`/settings`). `WiFi.persistent(false)` is enforced so ESP-IDF never writes into the tight 20 KB factory NVS partition.
- **1% Integer Pump Duty Resolution & Flowmeter Lag:** The Primus power-board UART protocol accepts integer `0–100%` pump duty (`tx[33]`), which sets a physical steady-state pressure ripple floor of roughly `±0.1–0.2 bar` on vibratory-pump KD360S units. The impeller flowmeter also has ~`1.0–1.5 s` startup/breakaway lag from standstill.
- **Model Verification Coverage:** Real-hardware extraction, PID, and manual-mode testing have been conducted primarily on **WPM Primus KD360S** (dual vibratory pump). **KD360X** (gear pump) support is implemented from protocol/model parameters (including main-pump hot water `TX[22]=2, TX[33]=170` and `TX[22]=3` brew mode) with limited live-machine testing — in particular, KD360X physical water-tank empty detection (currently relying on dry-run protection because `RX[22]` carries `'@'`/`'A'`/`'Z'` flags), `TX[21]` auxiliary load mapping, and gear-pump P-Q / predictive-brake tuning have not been verified on a live KD360X unit. Verify carefully on first boot.
- **Undecoded / Unverified Power-Board UART Fields:** Because the Primus power-board protocol (and power-board MCU firmware) is undocumented, several raw frame fields remain undecoded or only partially verified:
  - **RX (Power Board → Display):** `RX[6]`, `RX[13..16]`, digital input flags `RX[19..21]` (and KD360X `RX[22]` board flags `'@'`/`'A'`/`'Z'`), plus unmapped bits outside `0x070F` in the fault bitmask `RX[3..4]` and uncommon `RX[2]` status codes.
  - **TX (Display → Power Board):** `TX[4]` and `TX[25..26]` (currently kept at `0`), internal power-board scaling differences between `TX[22]=2` and `TX[22]=3` on KD360X gear-pump boards, and `TX[20..21]`.
  - Unrecognized fields may behave differently across production batches or board revisions.
- **Thermal Inertia in Temperature Profiling:** Because the brew boiler has no independent cold-water mixing valve, mid-shot temperature drops rely on cutting heater power plus incoming ambient water (~`1.5–3°C` natural drop over a 30 s shot).
- **Manual Mode:** The round-screen `Manual` mode supports 0.1-step pressure (`0–9 bar`) and flow (`0–8 ml/s`) control via touch arc or physical paddle and records shots into Shot History (`Manual Pressure` / `Manual Flow`), but does not automatically convert a manual shot into a reusable profile.

---

## ⚠️ Disclaimer, Safety & Legal

### Hardware & Safety Warning

Espresso machines operate with **mains AC high voltage (110–240 V), pressurized hot water (up to 12+ bar), and superheated steam (up to 200°C+)**.

- This software is provided **"AS IS"**, without warranty of any kind, express or implied. **Building, flashing, and operating third-party firmware is entirely at your own risk.**
- **Incomplete Protocol Coverage:** Because the power-board UART protocol is undocumented, certain raw telemetry/control bytes (for example, some fields in `RX[19..22]` such as `RX[20..21]`) are not fully decoded and their exact meaning across all hardware revisions is unknown. Unforeseen edge-case behavior or hardware-revision differences may exist — **flash and use entirely at your own risk.**
- Modifying firmware may void your manufacturer warranty.
- Always back up your full 16 MB flash and `0x9000` NVS partition before flashing, never leave the machine unattended while heating or brewing, and verify temperature cutoffs, pressure readings, water-level detection, and standby shutoff on first boot.
- The authors and contributors assume **no liability** for personal injury (including burns/scalding or electrical shock), property damage, or hardware failure resulting from the use or misuse of this firmware.

### Legal & Ethics

- This project is an independent, community-developed **clean-room interoperability** effort and is **not affiliated with, endorsed by, or supported by WPM (Welhome) or the upstream GaggiMate project**.
- **Non-Commercial & Redistribution Notice:** This open-source port is for **personal, non-commercial use only**. Commercial use, bundling, or paid flashing services are strictly prohibited. Do **not** compile and redistribute pre-built binaries casually — anyone who builds or distributes compiled firmware assumes **full and sole legal and safety liability** for all consequences.
- The stock WPM Primus firmware is **proprietary and copyrighted** by its manufacturer. This repository does **not** redistribute any proprietary firmware binaries, assets, reverse-engineering dumps, or leaked source code.
- Reverse engineering for interoperability is broadly recognized in major jurisdictions (e.g., US: *Sega v. Accolade*; EU: Software Directive 2009/24/EC). This device ships with secure boot and flash encryption disabled, so no technological protection measure or DRM is circumvented. This statement is for informational purposes only and does not constitute legal advice.
- This repository **deliberately does not publish** operational secrets that could enable unauthorized access or unsafe service bypasses (such as factory engineering-menu unlock codes or hardcoded factory Wi-Fi credentials).
- If you are a rightsholder and have any concerns regarding this repository, please open an issue and it will be addressed promptly.

### License

Licensed under the same license as upstream [GaggiMate](https://github.com/jniebuhr/gaggimate) (see [LICENSE](LICENSE)). Any third-party trademarks and firmware remain the property of their respective owners.
