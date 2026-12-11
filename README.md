# TIME // TIL — High-Resolution Multi-Timer & Nanosecond Telemetry Dashboard

A zero-build web application for tracking real-time countdowns across standard and sub-second scales—down to **microseconds ($\mu\text{s}$)** and **nanoseconds ($\text{ns}$)**—at 60+ FPS. Built with **Tailwind CSS**, **DaisyUI**, and a `BigInt` nanosecond timing engine.

## Key Features

### 1. High-Resolution Timing Engine

* **True Wall-Clock Anchoring:** Locks macro-time to `Date.now()` anchored against a monotonic `performance.now()` clock using `BigInt` nanosecond arithmetic, with sub-millisecond interpolation, so countdowns never drift from system time.
* **Fluid Sub-Quantum Digits:** Trailing microsecond and nanosecond digits cascade smoothly across 60Hz, 120Hz, and 240Hz displays via `requestAnimationFrame` rendering.
* **Automatic T-MINUS / T-PLUS Rollover:** Seamlessly transitions from `T-MINUS` countdown mode into `T-PLUS // ELAPSED` count-up mode once a target timestamp passes.

### 2. Multi-Unit Scale & Precision Controls

Switch any timer independently between unit scales via a segmented selector bar:

* **Dynamic (`DYN`):** Automatic years → months → days → hours → minutes → seconds breakdown.
* **Years (`YR`), Days (`DAY`), Hours (`HR`), Minutes (`MIN`), Seconds (`SEC`):** Total remaining time in the selected unit.
* **Microseconds (`µs`):** Total remaining microseconds ($10^{-6}\text{ s}$).
* **Nanoseconds (`ns`):** Total remaining nanoseconds ($10^{-9}\text{ s}$).

An adjustable **Decimals (`0` to `3` dp)** stepper controls post-decimal precision (defaulting to `0` decimal places for clean whole-number readouts).

### 3. Dual Workspace Views: Focus & Dashboard

* **Smart Default Landing:** Automatically opens in **Dashboard View** on page load when multiple timers exist (or straight into **Focus View** when a single timer exists or a shared timer link is opened), with dynamic browser tab titles (`TimeTil` or `TimeTil - {Event Name}`).
* **Focus View:** Dedicated single-timer command center featuring:
  * Timer tabs named by event title, matching the Dashboard sort order, with inline `✕` delete buttons when multiple timers exist and a `+ New` action.
  * Configurable **Target Event Name**, **Start Timestamp** (with a one-click `[Set Now]` shortcut), **Target Timestamp**, and **Update Timer** button.
  * **Quick Offset Presets:** `+10s`, `+1m`, `+10m`, `+1h`, and `+24h`, paired with a one-click **Share Link** button.
  * **Interval Progress Bar:** Real-time GPU-accelerated (`scaleX`) progress bar measuring elapsed time between the timer's **Start Timestamp** and **Target Timestamp**.
* **Dashboard View:** A responsive multi-timer telemetry grid where every active timer ticks simultaneously at 60+ FPS with:
  * **Flexible Sorting & Drag-and-Drop Reordering:** Sort timers by **Date Added**, **Soonest First**, **Furthest First**, or **Custom Order** (drag handles on every card).
  * **Adjustable Column Count:** 1–3 column grid layout, persisted to cookies.
  * Independent per-card unit selector bars, decimal precision steppers, progress bars, quick focus/share/delete actions, and an inline `+ New Timer` creation drawer.

### 4. Non-Mutating Shareable Links & Cookie/Storage Persistence

* **Clean Address Bar:** Editing timers or switching views never mutates your browser's live URL history.
* **One-Click Share URLs:** Clicking **Share Link** (Focus View) or **Share** (Dashboard card) generates a self-contained URL encoding that specific timer's configuration (`name`, `start`, `target`, `unit`, `dp`). Opening a shared link automatically imports and focuses that timer.
* **Automatic Persistence:** All timers and active selections are saved to `localStorage`, while dashboard sort mode, custom card order, column count, and display options are persisted via browser cookie (`chrono_ns_dash_prefs`) and `localStorage`.

### 5. Adaptive System / Light / Dark Themes & Ambient Extras

* **3-Way Theme Selector (`SYS` / `☀` / `☾`):** Defaults to **System** mode (dynamically tracking your OS color-scheme preference), with manual **Light** and **Dark** overrides styled with **DaisyUI (`v4.12.23`)** and `JetBrains Mono` (`tabular-nums`).
* **Custom Accent Color:** Circular header swatch lets you pick a custom primary accent color (double-click to reset to the theme default).
* **Options Menu (⚙):** Modal with display settings, including a **Digit Separator** selector (`NONE` / `COMMA` / `PERIOD`, default `COMMA`) controlling thousands separators in countdown readouts.
* **Self-Contained Hourglass Favicon:** Embeds a transparent, high-contrast hourglass SVG favicon directly in `<head>` for crisp visibility in both light and dark browser tabs.
* **Expiry Alert Bell Toggle (🔔):** Optional header toggle that plays `./metal-pipe-clang.mp3` and fires a browser notification when a timer expires.

## Project Structure

```text
.
├── index.html             # Application markup (DaisyUI/Tailwind CDN, options modal)
├── app.js                 # Countdown & multi-timer state engine
├── styles.css             # Custom styles (tabular numerals, pulse animation, drag feedback)
├── metal-pipe-clang.mp3   # Optional audio asset for expiry alerts
└── README.md              # Project documentation
```

No bundler, Node.js runtime, or build step is required.

## Getting Started

### Run Locally

1. Clone or download the repository.
2. Open `index.html` directly in any modern browser (Chrome, Firefox, Edge, Safari), or serve it with any static file server:

   ```bash
   npx serve .
   # or
   python3 -m http.server 8080
   ```

### Deploy to GitHub Pages

1. Push the project files (and `metal-pipe-clang.mp3` if using expiry alerts) to the root of a public GitHub repository on the `main` branch.
2. Navigate to **Settings → Pages** in your repository.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, select **`main`** and **`/ (root)`**, and click **Save**.
4. Your live app will be published at `https://<your-username>.github.io/<repo-name>/`.

## URL Query Parameters (Share Links)

When sharing an individual timer via **Share Link**, the generated URL supports the following parameters:

| Parameter | Type | Description | Example |
| :--- | :--- | :--- | :--- |
| `name` | `string` | Display title for the countdown event | `name=LAUNCH%20WINDOW` |
| `start` | `string` (ISO 8601 or Epoch ms) | Start timestamp used to compute interval progress | `start=2026-12-10T12:00:00.000Z` |
| `target` | `string` (ISO 8601 or Epoch ms) | Target timestamp for `T-ZERO` | `target=2026-12-10T13:00:00.000Z` |
| `unit` | `string` | Active unit (`dynamic`, `years`, `days`, `hours`, `minutes`, `seconds`, `microseconds`, `nanoseconds`) | `unit=nanoseconds` |
| `dp` | `integer` (`0`–`3`) | Post-decimal precision (omitted for nanoseconds) | `dp=0` |

## Browser Compatibility

* **Chrome / Edge / Brave** (v90+)
* **Firefox** (v90+)
* **Safari** (v15+)

Requires standard support for `BigInt`, `performance.now()`, `requestAnimationFrame`, `<dialog>`, and `localStorage`.