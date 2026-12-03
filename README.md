# CHRONO // NS — High-Resolution Multi-Timer & Nanosecond Telemetry Dashboard

A zero-build, single-file web application for tracking real-time countdowns across standard and sub-second scales—down to **microseconds ($\mu\text{s}$)** and **nanoseconds ($\text{ns}$)**—at 60+ FPS. Built with **Tailwind CSS**, **DaisyUI**, and a sub-quantum `BigInt` timing engine.

---

## Key Features

### 1. Sub-Quantum High-Resolution Timing Engine
* **True Wall-Clock Anchoring:** Locks macro-time to `performance.timeOrigin + performance.now()` using `BigInt` nanosecond arithmetic so countdowns never drift from system time.
* **Prime-Strided Sub-Quantum Phase Interpolation:** Modern browsers quantize `performance.now()` to $100\,\mu\text{s}$ ($100,000\,\text{ns}$) buckets to mitigate Spectre-style timing attacks. CHRONO // NS anchors each $100\,\mu\text{s}$ quantum boundary and advances the intra-quantum phase via a non-aliasing prime stride (`frame * 37917 + Δt * 1337 mod 100000`), ensuring every trailing microsecond and nanosecond digit cascades fluidly across 60Hz, 120Hz, and 240Hz displays.
* **Automatic T-MINUS / T-PLUS Rollover:** Seamlessly transitions from `T-MINUS` countdown mode into `T-PLUS // ELAPSED` count-up mode once a target timestamp passes.

### 2. Multi-Unit Scale & Precision Controls
Switch any timer independently between six unit scales:
* **Standard (`STD`):** Days, Hours, Minutes, and Seconds with millisecond (`.000`) sub-second readout.
* **Hours (`HR`):** Total remaining hours.
* **Minutes (`MIN`):** Total remaining minutes.
* **Seconds (`SEC`):** Total remaining seconds.
* **Microseconds (`µs`):** Total remaining microseconds ($10^{-6}\text{ s}$).
* **Nanoseconds (`ns`):** Total remaining nanoseconds ($10^{-9}\text{ s}$).

For all non-standard units, an adjustable **Decimals (`0` to `3` dp)** stepper lets you control post-decimal precision (defaulting to `0` decimal places for clean whole-number readouts).

### 3. Dual Workspace Views: Focus & Dashboard
* **Focus View:** Dedicated single-timer command center featuring:
  * Active timer pill switcher (`#1`, `#2`, etc.) and quick timer creation.
  * Configurable **Target Event Designation**, **Start Timestamp** (with a one-click `[Set Now]` shortcut), and **Target Timestamp**.
  * **Quick Offset Presets:** `+10s`, `+1m`, `+10m`, `+1h`, and `Tomorrow 00:00`.
  * **Interval Progress Bar:** Real-time GPU-accelerated (`scaleX`) progress bar measuring elapsed time between the timer's **Start Timestamp** and **Target Timestamp**.
* **Dashboard View:** A responsive multi-timer telemetry grid where every active timer ticks simultaneously at 60+ FPS with independent per-card unit switchers, decimal precision steppers, progress bars, and an inline `+ New Timer` creation drawer.

### 4. Non-Mutating Shareable Links & Local Persistence
* **Clean Address Bar:** Editing timers or switching views never mutates your browser's live URL history.
* **One-Click Share URLs:** Clicking **Copy Link** (Focus View) or **Link** (Dashboard card) generates a self-contained URL encoding that specific timer's configuration (`event`, `start`, `target`, `unit`, `dp`, `theme`). Opening a shared link automatically imports and focuses that timer.
* **Automatic Persistence:** All timers, active selections, and theme preferences are saved automatically to `localStorage`.

### 5. Adaptive Light & Dark Themes
* Styled with **DaisyUI (`v4.12.23`)** semantic color tokens and a header theme toggle (`light` / `dark`) that respects saved preferences and OS color-scheme defaults.
* Uses `JetBrains Mono` with strict `tabular-nums` (`font-variant-numeric: tabular-nums`) to eliminate horizontal digit jitter during high-frequency updates.

---

## Project Structure

Because all markup, styling, and JavaScript live inside a single self-contained HTML file with CDN dependencies, no bundler, Node.js runtime, or build step is required:

```text
.
├── index.html      # Complete application (HTML, DaisyUI/Tailwind CDN, JS timing engine)
└── README.md       # Project documentation
```

---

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
1. Push `index.html` to the root of a public GitHub repository on the `main` branch.
2. Navigate to **Settings → Pages** in your repository.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, select **`main`** and **`/ (root)`**, and click **Save**.
4. Your live app will be published at `https://<your-username>.github.io/<repo-name>/`.

---

## URL Query Parameters (Share Links)

When sharing an individual timer via **Copy Link**, the generated URL supports the following parameters:

| Parameter | Type | Description | Example |
| :--- | :--- | :--- | :--- |
| `event` | `string` | Display title for the countdown event | `event=LAUNCH%20WINDOW` |
| `start` | `number` (Epoch ms) | Start timestamp used to compute interval progress | `start=1796310000000` |
| `target` | `number` (Epoch ms) | Target timestamp for `T-ZERO` | `target=1796313600000` |
| `unit` | `string` | Active unit (`standard`, `hours`, `minutes`, `seconds`, `microseconds`, `nanoseconds`) | `unit=nanoseconds` |
| `dp` | `integer` (`0`–`3`) | Post-decimal precision for non-standard units | `dp=0` |
| `theme` | `string` | UI theme (`dark` or `light`) | `theme=dark` |

---

## Browser Compatibility

* **Chrome / Edge / Brave** (v90+)
* **Firefox** (v90+)
* **Safari** (v15+)

Requires standard support for `BigInt`, `performance.timeOrigin`, `requestAnimationFrame`, and `localStorage`.