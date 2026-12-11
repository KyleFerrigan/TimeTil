    (function () {
      'use strict';

      // =========================================================================
      // 1. CONSTANTS, STORAGE KEYS & BIGINT TIME CONVERSION FACTORS
      // =========================================================================
      const STORAGE_KEY = 'chrono_ns_timers_v2';
      const COOKIE_PREFS_KEY = 'chrono_ns_dash_prefs';
      const COOKIE_FIRED_KEY = 'chrono_ns_fired_notifs';
      const THEME_STORAGE_KEY = 'chrono_ns_theme';
      const ACCENT_STORAGE_KEY = 'chrono_ns_accent';
      const NOTIF_STORAGE_KEY = 'chrono_ns_notifications';
      const PIPE_SOUND_FILE = './metal-pipe-clang.mp3';

      const NS_PER_MICROSECOND = 1_000n;
      const NS_PER_MILLISECOND = 1_000_000n;
      const NS_PER_SECOND      = 1_000_000_000n;
      const NS_PER_MINUTE      = 60_000_000_000n;
      const NS_PER_HOUR        = 3_600_000_000_000n;
      const NS_PER_DAY         = 86_400_000_000_000n;
      const NS_PER_MONTH       = 2_629_746_000_000_000n; // Average Gregorian month (30.436875 days)
      const NS_PER_YEAR        = 31_556_952_000_000_000n; // Average Gregorian year (365.2425 days)

      const VALID_UNITS = ['dynamic', 'years', 'days', 'hours', 'minutes', 'seconds', 'microseconds', 'nanoseconds'];
      const VALID_SEP_STYLES = ['none', 'comma', 'period'];
      const VALID_SORTS = ['added', 'soonest', 'furthest', 'custom'];
      const MIN_DECIMALS = 0;
      const MAX_DECIMALS = 3;
      const MIN_DASH_COLS = 1;
      const MAX_DASH_COLS = 3;

      const UNIT_META = {
        dynamic: { short: 'DYN' },
        years: { short: 'YR' },
        days: { short: 'DAY' },
        hours: { short: 'HR' },
        minutes: { short: 'MIN' },
        seconds: { short: 'SEC' },
        microseconds: { short: 'µs' },
        nanoseconds: { short: 'ns' }
      };

      // Anchor Unix Epoch milliseconds to high-resolution monotonic performance.now()
      const anchorEpochMs = Date.now();
      const anchorPerfMs = performance.now();

      function getNowNanosecondsBigInt() {
        const elapsedPerfMs = performance.now() - anchorPerfMs;
        const currentTotalMs = anchorEpochMs + elapsedPerfMs;
        const wholeMs = Math.floor(currentTotalMs);
        const subMsNs = Math.round((currentTotalMs - wholeMs) * 1_000_000);
        return BigInt(wholeMs) * NS_PER_MILLISECOND + BigInt(subMsNs);
      }

      // =========================================================================
      // 2. APPLICATION STATE & COOKIE / STORAGE PERSISTENCE
      // =========================================================================
      const state = {
        view: 'focus', // 'focus' | 'dashboard'
        isEditingFocus: false,
        timers: [],
        activeTimerId: null,
        sortBy: 'added', // 'added' | 'soonest' | 'furthest' | 'custom'
        customOrder: [], // array of timer IDs
        dashCols: 2,     // 1 to 4 columns on Dashboard
        themePreference: 'system', // 'system' | 'light' | 'dark'
        accentColor: null,
        pipeEnabled: true, // bell toggle: sound + browser notification on timer expiry
        expiredNotifiedIds: new Set(), // timers that already fired their expiry alert
        draggedTimerId: null,
        animationFrameId: null,
        sepStyle: 'period' // options: digit separator style — 'none' | 'comma' | 'period'
      };

      function generateId() {
        return 'tmr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
      }

      function clampDecimals(val) {
        const n = Number(val);
        if (!Number.isFinite(n)) return 0;
        return Math.min(MAX_DECIMALS, Math.max(MIN_DECIMALS, Math.round(n)));
      }

      function clampDashCols(val) {
        const n = Number(val);
        if (!Number.isFinite(n)) return 2;
        return Math.min(MAX_DASH_COLS, Math.max(MIN_DASH_COLS, Math.round(n)));
      }

      // Cookie & Backup Storage for Dashboard Sort, Custom Order & Column Count
      function setCookie(name, value, days = 365) {
        try {
          const expires = new Date(Date.now() + days * 864e5).toUTCString();
          document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax`;
        } catch (_) {}
      }

      function getCookie(name) {
        try {
          const prefix = name + '=';
          const parts = document.cookie.split(';');
          for (let part of parts) {
            part = part.trim();
            if (part.startsWith(prefix)) {
              return decodeURIComponent(part.slice(prefix.length));
            }
          }
        } catch (_) {}
        return null;
      }

      function saveDashboardPrefsToCookie() {
        const payload = JSON.stringify({
          sortBy: state.sortBy,
          customOrder: state.customOrder,
          dashCols: state.dashCols,
          sepStyle: state.sepStyle
        });
        setCookie(COOKIE_PREFS_KEY, payload, 365);
        try {
          localStorage.setItem(COOKIE_PREFS_KEY, payload);
        } catch (_) {}
      }

      function loadDashboardPrefsFromCookie() {
        let raw = getCookie(COOKIE_PREFS_KEY);
        if (!raw) {
          try {
            raw = localStorage.getItem(COOKIE_PREFS_KEY);
          } catch (_) {}
        }
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw);
          if (parsed && VALID_SORTS.includes(parsed.sortBy)) {
            state.sortBy = parsed.sortBy;
          }
          if (parsed && Array.isArray(parsed.customOrder)) {
            state.customOrder = parsed.customOrder.filter((id) => typeof id === 'string');
          }
          if (parsed && parsed.dashCols !== undefined) {
            state.dashCols = clampDashCols(parsed.dashCols);
          }
          if (parsed && VALID_SEP_STYLES.includes(parsed.sepStyle)) {
            state.sepStyle = parsed.sepStyle;
          }
        } catch (_) {}
      }

      // Cookie persistence for fired expiry notifications (survives page reloads)
      function saveFiredNotifsToCookie() {
        const payload = JSON.stringify(Array.from(state.expiredNotifiedIds));
        setCookie(COOKIE_FIRED_KEY, payload, 365);
        try {
          localStorage.setItem(COOKIE_FIRED_KEY, payload);
        } catch (_) {}
      }

      function loadFiredNotifsFromCookie() {
        let raw = getCookie(COOKIE_FIRED_KEY);
        if (!raw) {
          try {
            raw = localStorage.getItem(COOKIE_FIRED_KEY);
          } catch (_) {}
        }
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            state.expiredNotifiedIds = new Set(parsed.filter((id) => typeof id === 'string'));
          }
        } catch (_) {}
      }

      function saveTimersToStorage() {
        try {
          const payload = {
            activeTimerId: state.activeTimerId,
            timers: state.timers
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        } catch (_) {}
      }

      function loadTimersFromStorage() {
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (!raw) return false;
          const parsed = JSON.parse(raw);
          if (!parsed || !Array.isArray(parsed.timers) || parsed.timers.length === 0) {
            return false;
          }
          state.timers = parsed.timers
            .filter((t) => t && Number.isFinite(Number(t.targetTimeMs)))
            .map((t, idx) => {
              const rawUnit = t.unit === 'standard' ? 'dynamic' : t.unit;
              const unit = VALID_UNITS.includes(rawUnit) ? rawUnit : 'dynamic';
              const hasCustomDp = t.dpCustomized === true || (t.unit !== 'standard' && t.unit !== 'dynamic');
              const decimals = t.decimals !== undefined
                ? (hasCustomDp ? clampDecimals(t.decimals) : 0)
                : 0;
              return {
                id: String(t.id || generateId()),
                eventName: String(t.eventName || `TIMER #${idx + 1}`).slice(0, 48),
                startTimeMs: Number.isFinite(Number(t.startTimeMs)) ? Number(t.startTimeMs) : Date.now(),
                targetTimeMs: Number(t.targetTimeMs),
                unit,
                decimals,
                dpCustomized: hasCustomDp,
                createdAt: Number.isFinite(Number(t.createdAt)) ? Number(t.createdAt) : (Date.now() + idx)
              };
            });

          if (state.timers.length === 0) return false;

          const activeExists = state.timers.some((t) => t.id === parsed.activeTimerId);
          state.activeTimerId = activeExists ? parsed.activeTimerId : state.timers[0].id;
          return true;
        } catch (_) {
          return false;
        }
      }

      function reconcileCustomOrder() {
        const validIds = new Set(state.timers.map((t) => t.id));
        const cleaned = state.customOrder.filter((id) => validIds.has(id));
        for (const t of state.timers) {
          if (!cleaned.includes(t.id)) {
            cleaned.push(t.id);
          }
        }
        state.customOrder = cleaned;
      }

      function getSortedTimers() {
        reconcileCustomOrder();
        const copy = [...state.timers];
        if (state.sortBy === 'soonest') {
          copy.sort((a, b) => a.targetTimeMs - b.targetTimeMs);
        } else if (state.sortBy === 'furthest') {
          copy.sort((a, b) => b.targetTimeMs - a.targetTimeMs);
        } else if (state.sortBy === 'custom') {
          const indexMap = new Map(state.customOrder.map((id, idx) => [id, idx]));
          copy.sort((a, b) => (indexMap.get(a.id) ?? 0) - (indexMap.get(b.id) ?? 0));
        } else {
          // 'added': chronological creation order
          copy.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        }
        return copy;
      }

      function createDefaultTimer() {
        const now = Date.now();
        const nextHour = new Date(now);
        nextHour.setMinutes(0, 0, 0);
        nextHour.setHours(nextHour.getHours() + 1);
        return {
          id: generateId(),
          eventName: 'NEXT HOUR MARKER',
          startTimeMs: now,
          targetTimeMs: nextHour.getTime(),
          unit: 'dynamic',
          decimals: 0,
          dpCustomized: false,
          createdAt: now
        };
      }

      // =========================================================================
      // 3. TIMER EXPIRY ALERTS: PIPE SOUND + BROWSER NOTIFICATION
      // =========================================================================
      // Preloaded audio pool: browsers block autoplay of audio that wasn't
      // "unlocked" by a prior user gesture, so we warm up a pool of Audio
      // elements on the first click/keypress and reuse them on expiry.
      const audioPool = [];
      const AUDIO_POOL_SIZE = 4;
      let audioUnlocked = false;

      function buildAudioPool() {
        for (let i = 0; i < AUDIO_POOL_SIZE; i++) {
          const a = new Audio(PIPE_SOUND_FILE);
          a.preload = 'auto';
          a.volume = 0.65;
          audioPool.push(a);
        }
      }

      function unlockAudio() {
        if (audioUnlocked) return;
        audioUnlocked = true;
        try {
          buildAudioPool();
          // Play each pooled element silently once to satisfy autoplay policies
          audioPool.forEach((a) => {
            const p = a.play();
            if (p && typeof p.then === 'function') {
              p.then(() => {
                a.pause();
                a.currentTime = 0;
              }).catch(() => {});
            }
          });
        } catch (_) {}
      }

      // Capture the first user interaction anywhere on the page to unlock audio
      ['pointerdown', 'keydown', 'touchstart'].forEach((evt) => {
        document.addEventListener(evt, unlockAudio, { once: true, capture: true, passive: true });
      });

      function playPipeSound() {
        if (!state.pipeEnabled) return;
        try {
          if (!audioUnlocked) {
            // No gesture recorded yet — try directly (may still work) and unlock for next time
            unlockAudio();
          }
          // Find a pooled element that isn't currently playing, else grab the first
          let audio = audioPool.find((a) => a.paused) || audioPool[0];
          if (!audio) return;
          audio.currentTime = 0;
          const playPromise = audio.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {});
          }
        } catch (_) {}
      }

      function notificationsSupported() {
        return typeof window !== 'undefined' && 'Notification' in window;
      }

      function notificationsAllowed() {
        return notificationsSupported() && Notification.permission === 'granted';
      }

      // Ask for browser notification permission (called once on page open)
      function promptNotificationPermission() {
        if (!notificationsSupported()) return;
        if (Notification.permission === 'default') {
          try {
            const result = Notification.requestPermission();
            if (result && typeof result.then === 'function') {
              result.then(() => updatePipeToggleUI()).catch(() => {});
            }
          } catch (_) {}
        }
      }

      function sendBrowserNotification(title, body) {
        if (!state.pipeEnabled || !notificationsAllowed()) return;
        try {
          const notif = new Notification(title, {
            body,
            icon: 'data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 64 64%27%3E%3Crect x=%278%27 y=%274%27 width=%2748%27 height=%277%27 rx=%273.5%27 fill=%27%237c3aed%27/%3E%3Crect x=%278%27 y=%2753%27 width=%2748%27 height=%277%27 rx=%273.5%27 fill=%27%237c3aed%27/%3E%3Cpath d=%27M14 11 H50 L36 32 L50 53 H14 L28 32 Z%27 fill=%27rgba(148,163,184,0.16)%27 stroke=%27%238b5cf6%27 stroke-width=%273.5%27 stroke-linejoin=%27round%27/%3E%3C/svg%3E',
            tag: 'timetil-expiry'
          });
          notif.onclick = () => {
            try {
              window.focus();
              notif.close();
            } catch (_) {}
          };
        } catch (_) {}
      }

      // Fired once per timer when its target time is reached
      function handleTimerExpiry(timer) {
        if (state.expiredNotifiedIds.has(timer.id)) return;
        state.expiredNotifiedIds.add(timer.id);
        saveFiredNotifsToCookie();

        playPipeSound();
        sendBrowserNotification(
          `⏰ ${timer.eventName} — Time's up!`,
          'Your countdown has reached its target.'
        );
        showToast(`⏰ ${timer.eventName} reached its target!`);
      }

      // =========================================================================
      // 4. DOM REFERENCES
      // =========================================================================
      const elMainWorkspace = document.getElementById('main-workspace');
      const elNavViewFocus = document.getElementById('nav-view-focus');
      const elNavViewDashboard = document.getElementById('nav-view-dashboard');
      const elNavTimerCount = document.getElementById('nav-timer-count');
      const elViewFocus = document.getElementById('view-focus');
      const elViewDashboard = document.getElementById('view-dashboard');

      // Theme, Accent Swatch & Pipe Controls
      const elBtnPipeToggle = document.getElementById('btn-pipe-toggle');
      const elBtnThemeSystem = document.getElementById('btn-theme-system');
      const elBtnThemeLight = document.getElementById('btn-theme-light');
      const elBtnThemeDark = document.getElementById('btn-theme-dark');
      const elAccentColorSwatch = document.getElementById('accent-color-swatch');
      const elAccentColorInput = document.getElementById('accent-color-input');

      // Focus View Elements
      const elFocusTimerTabs = document.getElementById('focus-timer-tabs');
      const elBtnFocusAddTimer = document.getElementById('btn-focus-add-timer');
      const elFocusCountdownPanel = document.getElementById('focus-countdown-panel');
      const elFocusEditPanel = document.getElementById('focus-edit-panel');
      const elBtnToggleEdit = document.getElementById('btn-toggle-edit');
      const elBtnToggleEditLabel = document.getElementById('btn-toggle-edit-label');
      const elBtnCancelEdit = document.getElementById('btn-cancel-edit');
      const elPrimaryDisplay = document.getElementById('primary-countdown-display');
      const elEventTitle = document.getElementById('event-title-display');
      const elStatusDot = document.getElementById('status-dot');
      const elStatusText = document.getElementById('status-text');
      const elUnitTabs = document.querySelectorAll('#view-focus [role="tab"]');

      const elBtnDecMinus = document.getElementById('btn-dec-minus');
      const elBtnDecPlus = document.getElementById('btn-dec-plus');
      const elDecimalPlacesValue = document.getElementById('decimal-places-value');

      const elProgressBar = document.getElementById('countdown-progress');
      const elProgressPercent = document.getElementById('progress-percent-label');
      const elStartLabel = document.getElementById('start-label');
      const elTargetLabel = document.getElementById('target-label');

      const elForm = document.getElementById('countdown-form');
      const elEventNameInput = document.getElementById('event-name-input');
      const elStartInput = document.getElementById('start-datetime-input');
      const elTargetInput = document.getElementById('target-datetime-input');
      const elPresetBtns = document.querySelectorAll('.preset-btn');
      const elBtnShare = document.getElementById('btn-share-link');

      // Dashboard View Elements
      const elDashSortSelect = document.getElementById('dash-sort-select');
      const elBtnDashColsMinus = document.getElementById('btn-dash-cols-minus');
      const elBtnDashColsPlus = document.getElementById('btn-dash-cols-plus');
      const elDashColsValue = document.getElementById('dash-cols-value');
      const elBtnDashToggleCreate = document.getElementById('btn-dash-toggle-create');
      const elDashCreatePanel = document.getElementById('dash-create-panel');
      const elBtnDashCancelCreate = document.getElementById('btn-dash-cancel-create');
      const elDashCreateForm = document.getElementById('dash-create-form');
      const elDashNewName = document.getElementById('dash-new-name');
      const elDashNewTarget = document.getElementById('dash-new-target');
      const elDashNewUnit = document.getElementById('dash-new-unit');
      const elDashboardGrid = document.getElementById('dashboard-cards-grid');

      // Toast
      const elToastContainer = document.getElementById('toast-container');
      const elToastMessage = document.getElementById('toast-message');

      // Options Modal
      const elBtnOptions = document.getElementById('btn-options');
      const elOptionsModal = document.getElementById('options-modal');
      const elBtnOptionsClose = document.getElementById('btn-options-close');
      const elSepStyleBar = document.getElementById('sep-style-bar');
      const elSepStylePreview = document.getElementById('sep-style-preview');

      // =========================================================================
      // 5. FORMATTING & MATHEMATICAL SCALING UTILITIES
      // =========================================================================
      function pad2(num) {
        return String(num).padStart(2, '0');
      }

      function pad3(num) {
        return String(num).padStart(3, '0');
      }

      function addThousandsSeparators(bigIntVal) {
        const isNeg = bigIntVal < 0n;
        const digits = (isNeg ? -bigIntVal : bigIntVal).toString();
        const sepChar = state.sepStyle === 'comma' ? ',' : state.sepStyle === 'period' ? '.' : '';
        if (!sepChar) {
          return isNeg ? `-${digits}` : digits;
        }
        const formatted = digits.replace(/\B(?=(\d{3})+(?!\d))/g, sepChar);
        return isNeg ? `-${formatted}` : formatted;
      }

      function formatScaledDecimal(absNs, unitFactorNs, decimals) {
        const dp = clampDecimals(decimals);
        if (dp === 0) {
          const whole = absNs / unitFactorNs;
          return addThousandsSeparators(whole);
        }
        const scaleFactor = 10n ** BigInt(dp);
        const scaled = (absNs * scaleFactor) / unitFactorNs;
        const wholePart = scaled / scaleFactor;
        const fracPart = scaled % scaleFactor;
        return `${addThousandsSeparators(wholePart)}.${String(fracPart).padStart(dp, '0')}`;
      }

      function formatDynamicBreakdown(absNs, decimals) {
        const dp = clampDecimals(decimals);
        const years = absNs / NS_PER_YEAR;
        const remAfterYears = absNs % NS_PER_YEAR;

        const months = remAfterYears / NS_PER_MONTH;
        const remAfterMonths = remAfterYears % NS_PER_MONTH;

        const days = remAfterMonths / NS_PER_DAY;
        const remAfterDays = remAfterMonths % NS_PER_DAY;

        const hours = remAfterDays / NS_PER_HOUR;
        const remAfterHours = remAfterDays % NS_PER_HOUR;

        const minutes = remAfterHours / NS_PER_MINUTE;
        const remAfterMinutes = remAfterHours % NS_PER_MINUTE;

        const seconds = remAfterMinutes / NS_PER_SECOND;
        const remAfterSeconds = remAfterMinutes % NS_PER_SECOND;

        let secStr = '';
        if (dp === 0) {
          secStr = `${pad2(seconds)}s`;
        } else {
          const scaleFactor = 10n ** BigInt(dp);
          const frac = (remAfterSeconds * scaleFactor) / NS_PER_SECOND;
          secStr = `${pad2(seconds)}.${String(frac).padStart(dp, '0')}s`;
        }

        const segments = [];
        let hasStarted = false;

        if (years > 0n) {
          hasStarted = true;
          segments.push(`${years}y`);
        }
        if (hasStarted || months > 0n) {
          hasStarted = true;
          segments.push(`${months}mo`);
        }
        if (hasStarted || days > 0n) {
          hasStarted = true;
          segments.push(`${days}d`);
        }
        if (hasStarted || hours > 0n) {
          hasStarted = true;
          segments.push(`${pad2(hours)}h`);
        }
        if (hasStarted || minutes > 0n) {
          hasStarted = true;
          segments.push(`${pad2(minutes)}m`);
        }
        segments.push(secStr);

        return segments.join(' ');
      }

      function formatNanosecondsByUnit(remainingNs, unit, decimals = 0) {
        const isNegative = remainingNs < 0n;
        const absNs = isNegative ? -remainingNs : remainingNs;
        const signPrefix = isNegative ? '-' : '';

        switch (unit) {
          case 'years':
            return `${signPrefix}${formatScaledDecimal(absNs, NS_PER_YEAR, decimals)} yr`;
          case 'days':
            return `${signPrefix}${formatScaledDecimal(absNs, NS_PER_DAY, decimals)} d`;
          case 'hours':
            return `${signPrefix}${formatScaledDecimal(absNs, NS_PER_HOUR, decimals)} hr`;
          case 'minutes':
            return `${signPrefix}${formatScaledDecimal(absNs, NS_PER_MINUTE, decimals)} min`;
          case 'seconds':
            return `${signPrefix}${formatScaledDecimal(absNs, NS_PER_SECOND, decimals)} s`;
          case 'microseconds':
            return `${signPrefix}${formatScaledDecimal(absNs, NS_PER_MICROSECOND, decimals)} µs`;
          case 'nanoseconds':
            return `${signPrefix}${addThousandsSeparators(absNs)} ns`;
          case 'dynamic':
          case 'standard':
          default:
            return `${signPrefix}${formatDynamicBreakdown(absNs, decimals)}`;
        }
      }

      function computeTimerMetrics(timer, nowNs) {
        const targetNs = BigInt(Math.round(timer.targetTimeMs)) * NS_PER_MILLISECOND;
        const startNs = BigInt(Math.round(timer.startTimeMs)) * NS_PER_MILLISECOND;
        const remainingNs = targetNs - nowNs;
        const isExpired = remainingNs <= 0n;

        const totalDurationNs = targetNs - startNs;
        const elapsedNs = nowNs - startNs;
        let progressPct = 100;
        if (totalDurationNs > 0n) {
          const ratio = Number((elapsedNs * 10_000n) / totalDurationNs) / 100;
          progressPct = Math.min(100, Math.max(0, ratio));
        }

        const formattedText = formatNanosecondsByUnit(remainingNs, timer.unit, timer.decimals);
        return {
          remainingNs,
          isExpired,
          progressPct,
          formattedText
        };
      }

      function toDatetimeLocalString(epochMs) {
        const d = new Date(epochMs);
        if (Number.isNaN(d.getTime())) return '';
        const yyyy = d.getFullYear();
        const mm = pad2(d.getMonth() + 1);
        const dd = pad2(d.getDate());
        const hh = pad2(d.getHours());
        const min = pad2(d.getMinutes());
        const ss = pad2(d.getSeconds());
        return `${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}`;
      }

      function formatHumanTimestamp(epochMs) {
        const d = new Date(epochMs);
        if (Number.isNaN(d.getTime())) return '--';
        return d.toLocaleString(undefined, {
          month: 'short',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        });
      }

      function updateBrowserTitle() {
        if (state.view === 'focus') {
          const active = getActiveTimer();
          if (active && active.eventName && active.eventName.trim()) {
            document.title = `TimeTil - ${active.eventName.trim()}`;
            return;
          }
        }
        document.title = 'TimeTil';
      }

      // =========================================================================
      // 6. URL QUERY PARSER & CLIPBOARD SHARING
      // =========================================================================
      function clearUrlQueryParams() {
        try {
          if (window.location.search) {
            const cleanUrl = `${window.location.origin}${window.location.pathname}${window.location.hash || ''}`;
            window.history.replaceState({}, document.title, cleanUrl);
          }
        } catch (_) {}
      }

      function parseUrlQueryParams() {
        const params = new URLSearchParams(window.location.search);
        const targetParam = params.get('target');
        const nameParam = params.get('name');
        const startParam = params.get('start');
        const unitParam = params.get('unit');
        const dpParam = params.get('dp');

        let parsedTarget = null;
        if (targetParam) {
          const parsedDate = Date.parse(targetParam);
          if (!Number.isNaN(parsedDate)) {
            parsedTarget = parsedDate;
          } else if (/^\d+$/.test(targetParam)) {
            parsedTarget = Number(targetParam);
          }
        }

        let parsedStart = null;
        if (startParam) {
          const parsedStartDate = Date.parse(startParam);
          if (!Number.isNaN(parsedStartDate)) {
            parsedStart = parsedStartDate;
          } else if (/^\d+$/.test(startParam)) {
            parsedStart = Number(startParam);
          }
        }

        const normalizedUnit = unitParam === 'standard' ? 'dynamic' : unitParam;
        const validUnit = normalizedUnit && VALID_UNITS.includes(normalizedUnit) ? normalizedUnit : null;
        const validDecimals = dpParam !== null && dpParam !== '' && !Number.isNaN(Number(dpParam))
          ? clampDecimals(Number(dpParam))
          : null;

        return {
          hasSharedTarget: parsedTarget !== null,
          targetTimeMs: parsedTarget,
          startTimeMs: parsedStart,
          eventName: nameParam ? nameParam.trim().slice(0, 48) : null,
          unit: validUnit,
          decimals: validDecimals
        };
      }

      function buildShareUrlForTimer(timer) {
        const url = new URL(window.location.origin + window.location.pathname);
        url.searchParams.set('target', new Date(timer.targetTimeMs).toISOString());
        url.searchParams.set('start', new Date(timer.startTimeMs).toISOString());
        url.searchParams.set('name', timer.eventName);
        url.searchParams.set('unit', timer.unit);
        if (timer.unit !== 'nanoseconds') {
          url.searchParams.set('dp', String(clampDecimals(timer.decimals)));
        }
        return url.toString();
      }

      let toastTimeoutId = null;
      function showToast(message) {
        elToastMessage.textContent = message;
        elToastContainer.classList.remove('hidden');
        if (toastTimeoutId) clearTimeout(toastTimeoutId);
        toastTimeoutId = setTimeout(() => {
          elToastContainer.classList.add('hidden');
        }, 2800);
      }

      function copyToClipboard(text, successMsg) {
        try {
          const textArea = document.createElement('textarea');
          textArea.value = text;
          textArea.style.position = 'fixed';
          textArea.style.left = '-9999px';
          textArea.style.top = '0';
          document.body.appendChild(textArea);
          textArea.focus();
          textArea.select();
          const copied = document.execCommand('copy');
          document.body.removeChild(textArea);
          if (copied) {
            showToast(successMsg);
            return;
          }
        } catch (_) {}

        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(() => {
            showToast(successMsg);
          }).catch(() => {
            showToast('Unable to copy automatically.');
          });
        }
      }

      // =========================================================================
      // 7. THEME MANAGEMENT (SYSTEM / LIGHT / DARK) & ACCENT COLOR PICKER
      // =========================================================================
      const systemDarkMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

      function resolveEffectiveTheme(preference) {
        if (preference === 'light' || preference === 'dark') {
          return preference;
        }
        return systemDarkMediaQuery.matches ? 'dark' : 'light';
      }

      function hexToOklchComponents(hex) {
        const clean = (hex || '').replace('#', '');
        if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;

        const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
        const r = srgbToLinear(parseInt(clean.slice(0, 2), 16) / 255);
        const g = srgbToLinear(parseInt(clean.slice(2, 4), 16) / 255);
        const b = srgbToLinear(parseInt(clean.slice(4, 6), 16) / 255);

        const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
        const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
        const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

        const l_ = Math.cbrt(l);
        const m_ = Math.cbrt(m);
        const s_ = Math.cbrt(s);

        const L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_;
        const a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_;
        const bLab = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_;

        const C = Math.sqrt(a * a + bLab * bLab);
        let H = (Math.atan2(bLab, a) * 180) / Math.PI;
        if (H < 0) H += 360;

        return { L, C, H };
      }

      function applyAccentColor(hexColor, persist = true) {
        const isValid = /^#[0-9a-fA-F]{6}$/.test(hexColor || '');
        if (!isValid) {
          state.accentColor = null;
          document.documentElement.style.removeProperty('--p');
          document.documentElement.style.removeProperty('--pc');
          if (elAccentColorSwatch) {
            elAccentColorSwatch.style.removeProperty('background-color');
          }
          if (elAccentColorInput) {
            elAccentColorInput.value = resolveEffectiveTheme(state.themePreference) === 'dark' ? '#646ee4' : '#491eff';
          }
          if (persist) {
            try {
              localStorage.removeItem(ACCENT_STORAGE_KEY);
            } catch (_) {}
          }
          return;
        }

        const validHex = hexColor.toLowerCase();
        state.accentColor = validHex;

        if (elAccentColorSwatch) {
          elAccentColorSwatch.style.backgroundColor = validHex;
        }
        if (elAccentColorInput && elAccentColorInput.value !== validHex) {
          elAccentColorInput.value = validHex;
        }

        const oklch = hexToOklchComponents(validHex);
        if (oklch) {
          document.documentElement.style.setProperty('--p', `${oklch.L.toFixed(4)} ${oklch.C.toFixed(4)} ${oklch.H.toFixed(2)}`);
          document.documentElement.style.setProperty('--pc', oklch.L > 0.66 ? '0.16 0.01 260' : '0.98 0 0');
        }

        if (persist) {
          try {
            localStorage.setItem(ACCENT_STORAGE_KEY, validHex);
          } catch (_) {}
        }
      }

      function applyTheme(preference, persist = true) {
        const normalized = ['system', 'light', 'dark'].includes(preference) ? preference : 'system';
        state.themePreference = normalized;
        const effectiveTheme = resolveEffectiveTheme(normalized);
        document.documentElement.setAttribute('data-theme', effectiveTheme);

        if (!state.accentColor && elAccentColorInput) {
          elAccentColorInput.value = effectiveTheme === 'dark' ? '#646ee4' : '#491eff';
        }

        const map = [
          { btn: elBtnThemeSystem, mode: 'system' },
          { btn: elBtnThemeLight, mode: 'light' },
          { btn: elBtnThemeDark, mode: 'dark' }
        ];
        map.forEach(({ btn, mode }) => {
          if (mode === normalized) {
            btn.classList.add('btn-primary');
            btn.classList.remove('btn-ghost');
          } else {
            btn.classList.remove('btn-primary');
            btn.classList.add('btn-ghost');
          }
        });

        if (persist) {
          try {
            localStorage.setItem(THEME_STORAGE_KEY, normalized);
          } catch (_) {}
        }
      }

      systemDarkMediaQuery.addEventListener('change', () => {
        if (state.themePreference === 'system') {
          applyTheme('system', false);
        }
      });

      const elIconBellOn = document.getElementById('icon-bell-on');
      const elIconBellOff = document.getElementById('icon-bell-off');

      function updatePipeToggleUI() {
        if (!elBtnPipeToggle) return;
        const on = state.pipeEnabled;

        if (elIconBellOn) elIconBellOn.classList.toggle('hidden', !on);
        if (elIconBellOff) elIconBellOff.classList.toggle('hidden', on);

        elBtnPipeToggle.classList.toggle('opacity-35', !on);
        elBtnPipeToggle.classList.toggle('grayscale', !on);
        elBtnPipeToggle.classList.toggle('border-transparent', !on);
        elBtnPipeToggle.classList.toggle('opacity-90', on);
        elBtnPipeToggle.classList.toggle('bg-base-300', on);
        elBtnPipeToggle.classList.toggle('border-base-content/15', on);

        const notifState = notificationsSupported() ? Notification.permission : 'unsupported';
        let title;
        if (!on) {
          title = 'Notifications: Off';
        } else if (notifState === 'denied') {
          title = 'Notifications: Sound only (browser blocked)';
        } else if (notifState === 'unsupported') {
          title = 'Notifications: Sound only (unsupported)';
        } else {
          title = 'Notifications: On';
        }
        elBtnPipeToggle.title = title;
        elBtnPipeToggle.setAttribute('aria-pressed', on ? 'true' : 'false');
      }

      // =========================================================================
      // 7b. OPTIONS MODAL
      // =========================================================================
      function openOptionsModal() {
        if (!elOptionsModal) return;
        updateOptionsUI();
        if (typeof elOptionsModal.showModal === 'function') {
          elOptionsModal.showModal();
        } else {
          elOptionsModal.setAttribute('open', '');
        }
      }

      function closeOptionsModal() {
        if (!elOptionsModal) return;
        if (typeof elOptionsModal.close === 'function') {
          elOptionsModal.close();
        } else {
          elOptionsModal.removeAttribute('open');
        }
      }

      function updateOptionsUI() {
        if (elSepStyleBar) {
          elSepStyleBar.querySelectorAll('[data-sep]').forEach((btn) => {
            const isActive = btn.dataset.sep === state.sepStyle;
            btn.classList.toggle('btn-primary', isActive);
            btn.classList.toggle('btn-ghost', !isActive);
            btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
          });
        }
        if (elSepStylePreview) {
          const sample = addThousandsSeparators(1234567n);
          elSepStylePreview.textContent = `Preview: ${sample}`;
        }
      }

      // =========================================================================
      // 8. TIMER CRUD OPERATIONS
      // =========================================================================
      function getActiveTimer() {
        return state.timers.find((t) => t.id === state.activeTimerId) || state.timers[0] || null;
      }

      function setFocusEditMode(editing) {
        state.isEditingFocus = Boolean(editing);

        if (state.isEditingFocus) {
          const timer = getActiveTimer();
          if (timer) {
            elEventNameInput.value = timer.eventName;
            elStartInput.value = toDatetimeLocalString(timer.startTimeMs);
            elTargetInput.value = toDatetimeLocalString(timer.targetTimeMs);
          }
          elFocusCountdownPanel.classList.add('hidden');
          elFocusCountdownPanel.classList.remove('flex');
          elFocusEditPanel.classList.remove('hidden');
          elFocusEditPanel.classList.add('flex');

          elBtnToggleEdit.classList.add('btn-active');
          elBtnToggleEdit.title = 'Close Editor';
          if (elBtnToggleEditLabel) elBtnToggleEditLabel.textContent = 'Close';
        } else {
          elFocusEditPanel.classList.add('hidden');
          elFocusEditPanel.classList.remove('flex');
          elFocusCountdownPanel.classList.remove('hidden');
          elFocusCountdownPanel.classList.add('flex');

          elBtnToggleEdit.classList.remove('btn-active');
          elBtnToggleEdit.title = 'Edit Timer';
          if (elBtnToggleEditLabel) elBtnToggleEditLabel.textContent = 'Edit';
        }
      }

      function addNewTimer({ eventName, startTimeMs, targetTimeMs, unit = 'dynamic', decimals = null }, switchToFocus = false, openEdit = false) {
        const now = Date.now();
        const normalizedUnit = unit === 'standard' ? 'dynamic' : unit;
        const validUnit = VALID_UNITS.includes(normalizedUnit) ? normalizedUnit : 'dynamic';
        const resolvedDecimals = decimals !== null ? clampDecimals(decimals) : 0;
        const newTimer = {
          id: generateId(),
          eventName: (eventName && eventName.trim()) ? eventName.trim().slice(0, 48) : `TIMER #${state.timers.length + 1}`,
          startTimeMs: Number.isFinite(startTimeMs) ? startTimeMs : now,
          targetTimeMs: Number.isFinite(targetTimeMs) ? targetTimeMs : now + 600_000,
          unit: validUnit,
          decimals: resolvedDecimals,
          dpCustomized: decimals !== null,
          createdAt: now
        };
        state.timers.push(newTimer);
        state.customOrder.push(newTimer.id);
        state.activeTimerId = newTimer.id;
        saveTimersToStorage();
        saveDashboardPrefsToCookie();
        renderAllWorkspaceUI();

        if (switchToFocus) {
          switchWorkspaceView('focus', openEdit);
        } else if (openEdit) {
          setFocusEditMode(true);
        }
        return newTimer;
      }

      function deleteTimerById(id) {
        if (state.timers.length <= 1) {
          showToast('At least one active timer must remain.');
          return;
        }
        const idx = state.timers.findIndex((t) => t.id === id);
        if (idx === -1) return;

        state.timers.splice(idx, 1);
        state.customOrder = state.customOrder.filter((cid) => cid !== id);

        if (state.activeTimerId === id) {
          const sortedRemaining = getSortedTimers();
          state.activeTimerId = sortedRemaining[0].id;
        }

        saveTimersToStorage();
        saveDashboardPrefsToCookie();
        renderAllWorkspaceUI();
        showToast('Timer removed.');
      }

      function selectActiveTimer(id, switchToFocus = false, openEdit = false) {
        const found = state.timers.find((t) => t.id === id);
        if (!found) return;
        state.activeTimerId = found.id;
        saveTimersToStorage();
        setFocusEditMode(openEdit);
        renderFocusViewStatic();
        if (switchToFocus) {
          switchWorkspaceView('focus', openEdit);
        }
      }

      // =========================================================================
      // 9. WORKSPACE VIEW & UI SYNCHRONIZATION
      // =========================================================================
      function switchWorkspaceView(viewName, openEdit = false) {
        state.view = viewName === 'dashboard' ? 'dashboard' : 'focus';

        if (state.view === 'focus') {
          elViewFocus.classList.remove('hidden');
          elViewFocus.classList.add('flex');
          elViewDashboard.classList.add('hidden');
          elViewDashboard.classList.remove('flex');

          elMainWorkspace.classList.remove('max-w-7xl');
          elMainWorkspace.classList.add('justify-start', 'max-w-5xl');

          elNavViewFocus.classList.add('btn-primary');
          elNavViewFocus.classList.remove('btn-ghost');
          elNavViewDashboard.classList.remove('btn-primary');
          elNavViewDashboard.classList.add('btn-ghost');

          setFocusEditMode(openEdit);
          renderFocusViewStatic();
        } else {
          setFocusEditMode(false);
          elViewDashboard.classList.remove('hidden');
          elViewDashboard.classList.add('flex');
          elViewFocus.classList.add('hidden');
          elViewFocus.classList.remove('flex');

          elMainWorkspace.classList.remove('justify-center');
          elMainWorkspace.classList.add('justify-start');

          elNavViewDashboard.classList.add('btn-primary');
          elNavViewDashboard.classList.remove('btn-ghost');
          elNavViewFocus.classList.remove('btn-primary');
          elNavViewFocus.classList.add('btn-ghost');

          applyDashboardColsUI();
          buildDashboardGrid();
        }

        updateBrowserTitle();
      }

      function applyDashboardColsUI() {
        const cols = clampDashCols(state.dashCols);
        state.dashCols = cols;
        if (elDashColsValue) elDashColsValue.textContent = String(cols);
        if (elBtnDashColsMinus) elBtnDashColsMinus.disabled = cols <= MIN_DASH_COLS;
        if (elBtnDashColsPlus) elBtnDashColsPlus.disabled = cols >= MAX_DASH_COLS;

        if (state.view === 'dashboard') {
          if (cols >= 3) {
            elMainWorkspace.classList.remove('max-w-5xl');
            elMainWorkspace.classList.add('max-w-7xl');
          } else {
            elMainWorkspace.classList.remove('max-w-7xl');
            elMainWorkspace.classList.add('max-w-5xl');
          }
        }

        if (elDashboardGrid) {
          elDashboardGrid.classList.remove('md:grid-cols-2', 'lg:grid-cols-3');
          if (cols === 2) {
            elDashboardGrid.classList.add('md:grid-cols-2');
          } else if (cols === 3) {
            elDashboardGrid.classList.add('md:grid-cols-2', 'lg:grid-cols-3');
          }
        }
      }

      function renderFocusViewStatic() {
        const timer = getActiveTimer();
        if (!timer) return;

        elNavTimerCount.textContent = String(state.timers.length);
        elEventTitle.textContent = timer.eventName;
        elStartLabel.textContent = `START: ${formatHumanTimestamp(timer.startTimeMs)}`;
        elTargetLabel.textContent = `TARGET: ${formatHumanTimestamp(timer.targetTimeMs)}`;

        updateBrowserTitle();

        elEventNameInput.value = timer.eventName;
        elStartInput.value = toDatetimeLocalString(timer.startTimeMs);
        elTargetInput.value = toDatetimeLocalString(timer.targetTimeMs);

        elUnitTabs.forEach((tab) => {
          if (tab.dataset.unit === timer.unit) {
            tab.classList.add('tab-active');
          } else {
            tab.classList.remove('tab-active');
          }
        });

        const isNanoseconds = timer.unit === 'nanoseconds';
        if (isNanoseconds) {
          elDecimalPlacesValue.textContent = 'Exact';
          elBtnDecMinus.disabled = true;
          elBtnDecPlus.disabled = true;
        } else {
          const dp = clampDecimals(timer.decimals);
          elDecimalPlacesValue.textContent = `${dp} dp`;
          elBtnDecMinus.disabled = dp <= MIN_DECIMALS;
          elBtnDecPlus.disabled = dp >= MAX_DECIMALS;
        }

        // Render Focus Timer Switcher Pills in the exact Dashboard sort order
        const orderedTimers = getSortedTimers();
        const canDelete = state.timers.length > 1;
        elFocusTimerTabs.innerHTML = '';
        orderedTimers.forEach((t, idx) => {
          const isSelected = t.id === timer.id;
          const pill = document.createElement('div');
          pill.className = `inline-flex items-center rounded-xl shrink-0 transition-all ${
            isSelected
              ? 'bg-primary text-primary-content shadow-sm'
              : 'bg-base-300/70 hover:bg-base-300 text-base-content/80'
          }`;

          const selectBtn = document.createElement('button');
          selectBtn.type = 'button';
          selectBtn.className = `px-2.5 py-1 font-mono text-xs flex items-center gap-1.5 ${
            canDelete ? 'pr-1.5' : ''
          }`;
          selectBtn.innerHTML = `
            <span class="max-w-[130px] truncate font-semibold">${escapeHtml(t.eventName)}</span>
          `;
          selectBtn.addEventListener('click', () => selectActiveTimer(t.id, false, false));
          pill.appendChild(selectBtn);

          if (canDelete) {
            const closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = `pr-2 pl-1 py-1 text-[10px] font-mono leading-none transition-opacity ${
              isSelected
                ? 'opacity-75 hover:opacity-100 text-primary-content'
                : 'opacity-45 hover:opacity-100 hover:text-error'
            }`;
            closeBtn.title = `Remove "${t.eventName}"`;
            closeBtn.setAttribute('aria-label', `Remove ${t.eventName}`);
            closeBtn.textContent = '✕';
            closeBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              deleteTimerById(t.id);
            });
            pill.appendChild(closeBtn);
          }

          elFocusTimerTabs.appendChild(pill);
        });
      }

      function escapeHtml(str) {
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      // =========================================================================
      // 10. DASHBOARD GRID BUILDER & DRAG-AND-DROP REORDERING
      // =========================================================================
      const dashboardCardRefs = new Map();

      function handleReorderTimers(sourceId, targetId) {
        if (!sourceId || !targetId || sourceId === targetId) return;

        const currentOrderedIds = getSortedTimers().map((t) => t.id);
        const fromIdx = currentOrderedIds.indexOf(sourceId);
        const toIdx = currentOrderedIds.indexOf(targetId);
        if (fromIdx === -1 || toIdx === -1) return;

        currentOrderedIds.splice(fromIdx, 1);
        currentOrderedIds.splice(toIdx, 0, sourceId);

        state.customOrder = currentOrderedIds;
        state.sortBy = 'custom';
        elDashSortSelect.value = 'custom';

        saveDashboardPrefsToCookie();
        renderAllWorkspaceUI();
        showToast('Saved custom timer order.');
      }

      function buildDashboardGrid() {
        elNavTimerCount.textContent = String(state.timers.length);
        elDashSortSelect.value = state.sortBy;
        applyDashboardColsUI();
        dashboardCardRefs.clear();
        elDashboardGrid.innerHTML = '';

        const sortedTimers = getSortedTimers();

        sortedTimers.forEach((timer, idx) => {
          const isActive = timer.id === state.activeTimerId;
          const isNano = timer.unit === 'nanoseconds';
          const dpText = isNano ? 'Exact' : `${clampDecimals(timer.decimals)}dp`;

          const card = document.createElement('article');
          card.dataset.timerId = timer.id;
          card.className = `card bg-base-200 border ${
            isActive ? 'border-primary/50 shadow-xl' : 'border-base-content/10 shadow-md'
          } rounded-2xl transition-all duration-150`;

          card.innerHTML = `
            <div class="card-body p-5 gap-4">
              <!-- Card Top Row: Drag Handle + Status + Actions -->
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    data-action="drag-handle"
                    class="cursor-grab active:cursor-grabbing text-base-content/40 hover:text-primary p-1 rounded select-none shrink-0 touch-none"
                    title="Drag card to reorder"
                    aria-label="Drag to reorder"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" class="w-4 h-4 pointer-events-none" aria-hidden="true">
                      <circle cx="9" cy="6" r="1.6" />
                      <circle cx="15" cy="6" r="1.6" />
                      <circle cx="9" cy="12" r="1.6" />
                      <circle cx="15" cy="12" r="1.6" />
                      <circle cx="9" cy="18" r="1.6" />
                      <circle cx="15" cy="18" r="1.6" />
                    </svg>
                  </button>
                  <span data-role="status-dot" class="w-2.5 h-2.5 rounded-full bg-success shrink-0"></span>
                </div>

                <div class="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    data-action="focus"
                    class="btn btn-xs btn-primary font-mono text-[11px]"
                    title="Open in Focus View"
                  >
                    Focus
                  </button>
                  <button
                    type="button"
                    data-action="share"
                    class="btn btn-xs btn-ghost border border-base-content/15 font-mono text-[11px]"
                    title="Copy Share Link"
                  >
                    Share
                  </button>
                  <button
                    type="button"
                    data-action="delete"
                    class="btn btn-xs btn-ghost text-error hover:bg-error/15 font-mono text-[11px] ${state.timers.length <= 1 ? 'btn-disabled opacity-30' : ''}"
                    title="Delete Timer"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <!-- Title on Its Own Line (wraps, never truncated) -->
              <h2 class="font-bold text-base sm:text-lg leading-snug break-words" title="${escapeHtml(timer.eventName)}">
                ${escapeHtml(timer.eventName)}
              </h2>

              <!-- Live Readout Box -->
              <div class="w-full py-3.5 px-3 rounded-xl bg-base-300/75 border border-base-content/5 overflow-x-auto">
                <div
                  data-role="readout"
                  class="font-mono tabular-readout font-bold text-xl sm:text-2xl text-primary whitespace-nowrap"
                >
                  --
                </div>
              </div>

              <!-- Scale Selector Bar & Decimal Precision Controls (single line, no overflow) -->
              <div class="flex items-center gap-2 min-w-0">
                <div
                  data-role="unit-bar"
                  class="flex items-center bg-base-300/80 p-0.5 rounded-lg border border-base-content/10 shrink min-w-0 overflow-hidden"
                  role="group"
                  aria-label="Select timer scale"
                >
                  ${VALID_UNITS.map((u) => `
                    <button
                      type="button"
                      data-unit="${u}"
                      class="btn btn-xs font-mono text-[10px] px-1 min-h-0 h-5 rounded-md shrink-0 ${
                        timer.unit === u ? 'btn-primary' : 'btn-ghost'
                      }"
                      title="${u.charAt(0).toUpperCase() + u.slice(1)}"
                      aria-pressed="${timer.unit === u}"
                    >${UNIT_META[u].short}</button>
                  `).join('')}
                </div>

                <div class="flex items-center gap-0.5 bg-base-300/80 px-1.5 py-0.5 rounded-lg border border-base-content/10 shrink-0">
                  <button
                    type="button"
                    data-action="dec-minus"
                    class="btn btn-xs btn-ghost px-1 min-h-0 h-5 font-mono"
                    ${isNano || timer.decimals <= MIN_DECIMALS ? 'disabled' : ''}
                  >−</button>
                  <span data-role="dp-label" class="font-mono text-[11px] font-semibold px-0.5 min-w-[2.2rem] text-center">
                    ${dpText}
                  </span>
                  <button
                    type="button"
                    data-action="dec-plus"
                    class="btn btn-xs btn-ghost px-1 min-h-0 h-5 font-mono"
                    ${isNano || timer.decimals >= MAX_DECIMALS ? 'disabled' : ''}
                  >+</button>
                </div>
              </div>

              <!-- Progress Bar & Target Footer -->
              <div class="flex flex-col gap-1">
                <div class="flex justify-between text-[11px] font-mono opacity-65">
                  <span data-role="pct-label">0.00% ELAPSED</span>
                  <span>TARGET: ${formatHumanTimestamp(timer.targetTimeMs)}</span>
                </div>
                <progress
                  data-role="progress"
                  class="progress progress-primary w-full h-1.5 rounded-full"
                  value="0"
                  max="100"
                ></progress>
              </div>
            </div>
          `;

          // Drag-and-Drop Reordering via Grab Handle
          const elDragHandle = card.querySelector('[data-action="drag-handle"]');
          elDragHandle.addEventListener('pointerdown', () => {
            card.setAttribute('draggable', 'true');
          });
          elDragHandle.addEventListener('pointerup', () => {
            card.removeAttribute('draggable');
          });

          card.addEventListener('dragstart', (e) => {
            state.draggedTimerId = timer.id;
            card.classList.add('dash-card-dragging');
            if (e.dataTransfer) {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', timer.id);
            }
          });

          card.addEventListener('dragend', () => {
            state.draggedTimerId = null;
            card.removeAttribute('draggable');
            card.classList.remove('dash-card-dragging');
            document.querySelectorAll('.dash-card-drop-target').forEach((el) => {
              el.classList.remove('dash-card-drop-target');
            });
          });

          card.addEventListener('dragover', (e) => {
            e.preventDefault();
            if (state.draggedTimerId && state.draggedTimerId !== timer.id) {
              card.classList.add('dash-card-drop-target');
            }
          });

          card.addEventListener('dragleave', () => {
            card.classList.remove('dash-card-drop-target');
          });

          card.addEventListener('drop', (e) => {
            e.preventDefault();
            card.classList.remove('dash-card-drop-target');
            const sourceId = state.draggedTimerId || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
            handleReorderTimers(sourceId, timer.id);
          });

          // Card Event Listeners
          card.querySelector('[data-action="focus"]').addEventListener('click', () => {
            selectActiveTimer(timer.id, true, false);
          });

          card.querySelector('[data-action="share"]').addEventListener('click', () => {
            copyToClipboard(buildShareUrlForTimer(timer), `Copied link for "${timer.eventName}"!`);
          });

          card.querySelector('[data-action="delete"]').addEventListener('click', () => {
            deleteTimerById(timer.id);
          });

          card.querySelectorAll('[data-role="unit-bar"] [data-unit]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const newUnit = btn.dataset.unit;
              if (!VALID_UNITS.includes(newUnit) || newUnit === timer.unit) return;
              timer.unit = newUnit;
              if (!timer.dpCustomized) {
                timer.decimals = 0;
              }
              saveTimersToStorage();
              buildDashboardGrid();
            });
          });

          card.querySelector('[data-action="dec-minus"]').addEventListener('click', () => {
            if (timer.unit === 'nanoseconds') return;
            timer.decimals = clampDecimals(timer.decimals - 1);
            timer.dpCustomized = true;
            saveTimersToStorage();
            buildDashboardGrid();
          });

          card.querySelector('[data-action="dec-plus"]').addEventListener('click', () => {
            if (timer.unit === 'nanoseconds') return;
            timer.decimals = clampDecimals(timer.decimals + 1);
            timer.dpCustomized = true;
            saveTimersToStorage();
            buildDashboardGrid();
          });

          elDashboardGrid.appendChild(card);

          dashboardCardRefs.set(timer.id, {
            timer,
            elStatusDot: card.querySelector('[data-role="status-dot"]'),
            elReadout: card.querySelector('[data-role="readout"]'),
            elPctLabel: card.querySelector('[data-role="pct-label"]'),
            elProgress: card.querySelector('[data-role="progress"]')
          });
        });
      }

      function renderAllWorkspaceUI() {
        elNavTimerCount.textContent = String(state.timers.length);
        renderFocusViewStatic();
        if (state.view === 'dashboard') {
          buildDashboardGrid();
        }
      }

      // =========================================================================
      // 11. 60FPS ANIMATION ENGINE
      // =========================================================================
      function renderTick() {
        const nowNs = getNowNanosecondsBigInt();

        if (state.view === 'focus') {
          const activeTimer = getActiveTimer();
          if (activeTimer) {
            const { isExpired, progressPct, formattedText } = computeTimerMetrics(activeTimer, nowNs);

            if (isExpired) {
              handleTimerExpiry(activeTimer);
              elStatusDot.classList.remove('bg-success');
              elStatusDot.classList.add('bg-error');
              elStatusText.textContent = 'TARGET REACHED (ELAPSED)';
              elPrimaryDisplay.classList.remove('text-primary');
              elPrimaryDisplay.classList.add('text-error');
            } else {
              elStatusDot.classList.remove('bg-error');
              elStatusDot.classList.add('bg-success');
              elStatusText.textContent = 'LIVE TELEMETRY';
              elPrimaryDisplay.classList.remove('text-error');
              elPrimaryDisplay.classList.add('text-primary');
            }

            if (!state.isEditingFocus) {
              elPrimaryDisplay.textContent = formattedText;
              elProgressBar.value = progressPct;
              elProgressPercent.textContent = `${progressPct.toFixed(2)}% ELAPSED`;
            }
          }
        } else {
          dashboardCardRefs.forEach((ref) => {
            const { isExpired, progressPct, formattedText } = computeTimerMetrics(ref.timer, nowNs);
            ref.elReadout.textContent = formattedText;
            ref.elProgress.value = progressPct;
            ref.elPctLabel.textContent = `${progressPct.toFixed(2)}% ELAPSED`;

            if (isExpired) {
              handleTimerExpiry(ref.timer);
              ref.elStatusDot.classList.remove('bg-success');
              ref.elStatusDot.classList.add('bg-error');
              ref.elReadout.classList.remove('text-primary');
              ref.elReadout.classList.add('text-error');
            } else {
              ref.elStatusDot.classList.remove('bg-error');
              ref.elStatusDot.classList.add('bg-success');
              ref.elReadout.classList.remove('text-error');
              ref.elReadout.classList.add('text-primary');
            }
          });
        }

        state.animationFrameId = requestAnimationFrame(renderTick);
      }

      // =========================================================================
      // 12. EVENT LISTENERS & INITIALIZATION
      // =========================================================================
      // Top Navigation Switcher
      elNavViewFocus.addEventListener('click', () => switchWorkspaceView('focus', false));
      elNavViewDashboard.addEventListener('click', () => switchWorkspaceView('dashboard', false));

      // Options Modal Open/Close
      if (elBtnOptions) {
        elBtnOptions.addEventListener('click', openOptionsModal);
      }
      if (elBtnOptionsClose) {
        elBtnOptionsClose.addEventListener('click', closeOptionsModal);
      }
      if (elOptionsModal) {
        // Close when clicking the backdrop (outside the modal box)
        elOptionsModal.addEventListener('click', (e) => {
          if (e.target === elOptionsModal) closeOptionsModal();
        });
      }
      // Native <dialog> handles Escape automatically; nothing extra needed here.

      // Options: Digit Separator Style Selector
      if (elSepStyleBar) {
        elSepStyleBar.querySelectorAll('[data-sep]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const newStyle = btn.dataset.sep;
            if (!VALID_SEP_STYLES.includes(newStyle) || newStyle === state.sepStyle) return;
            state.sepStyle = newStyle;
            saveDashboardPrefsToCookie();
            updateOptionsUI();
            renderAllWorkspaceUI();
            showToast(`Digit separator set to ${newStyle}.`);
          });
        });
      }

      // Notification Bell Toggle (sound + browser notification on expiry)
      if (elBtnPipeToggle) {
        elBtnPipeToggle.addEventListener('click', () => {
          state.pipeEnabled = !state.pipeEnabled;
          try {
            localStorage.setItem(NOTIF_STORAGE_KEY, state.pipeEnabled ? 'on' : 'off');
          } catch (_) {}
          updatePipeToggleUI();
          if (state.pipeEnabled) {
            // Re-request permission if the user turned notifications back on
            if (notificationsSupported() && Notification.permission === 'default') {
              promptNotificationPermission();
            }
            // No sound on toggle — the bell only alerts when a timer actually expires
          }
        });
      }

      // Theme Controls & Accent Color Swatch
      if (elAccentColorInput) {
        elAccentColorInput.addEventListener('input', (e) => applyAccentColor(e.target.value, true));
      }
      if (elAccentColorSwatch) {
        elAccentColorSwatch.addEventListener('dblclick', (e) => {
          e.preventDefault();
          applyAccentColor(null, true);
          showToast('Reset accent color to theme default.');
        });
      }
      elBtnThemeSystem.addEventListener('click', () => applyTheme('system', true));
      elBtnThemeLight.addEventListener('click', () => applyTheme('light', true));
      elBtnThemeDark.addEventListener('click', () => applyTheme('dark', true));

      // Focus View Unit Tabs
      elUnitTabs.forEach((tab) => {
        tab.addEventListener('click', () => {
          const timer = getActiveTimer();
          if (!timer) return;
          const selectedUnit = tab.dataset.unit;
          if (VALID_UNITS.includes(selectedUnit)) {
            timer.unit = selectedUnit;
            if (!timer.dpCustomized) {
              timer.decimals = 0;
            }
            saveTimersToStorage();
            renderFocusViewStatic();
          }
        });
      });

      // Focus View Decimal Stepper
      elBtnDecMinus.addEventListener('click', () => {
        const timer = getActiveTimer();
        if (!timer || timer.unit === 'nanoseconds') return;
        timer.decimals = clampDecimals(timer.decimals - 1);
        timer.dpCustomized = true;
        saveTimersToStorage();
        renderFocusViewStatic();
      });

      elBtnDecPlus.addEventListener('click', () => {
        const timer = getActiveTimer();
        if (!timer || timer.unit === 'nanoseconds') return;
        timer.decimals = clampDecimals(timer.decimals + 1);
        timer.dpCustomized = true;
        saveTimersToStorage();
        renderFocusViewStatic();
      });

      // Focus View Edit Toggle & Cancel
      elBtnToggleEdit.addEventListener('click', () => {
        setFocusEditMode(!state.isEditingFocus);
        if (state.isEditingFocus) {
          elEventNameInput.focus();
        }
      });

      elBtnCancelEdit.addEventListener('click', () => {
        setFocusEditMode(false);
      });

      // Focus View Form Submission
      elForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const timer = getActiveTimer();
        if (!timer) return;

        const targetParsed = Date.parse(elTargetInput.value);
        if (Number.isNaN(targetParsed)) {
          showToast('Please enter a valid target date and time.');
          return;
        }

        const startParsed = elStartInput.value ? Date.parse(elStartInput.value) : Date.now();
        timer.startTimeMs = Number.isNaN(startParsed) ? Date.now() : startParsed;
        timer.targetTimeMs = targetParsed;
        timer.eventName = elEventNameInput.value.trim() || 'EVENT COUNTDOWN';
        if (state.expiredNotifiedIds.delete(timer.id)) {
          saveFiredNotifsToCookie(); // allow re-alerting for the new target
        }

        saveTimersToStorage();
        setFocusEditMode(false);
        renderAllWorkspaceUI();
        showToast('Timer saved.');
      });

      // Focus View Quick Offset Presets
      elPresetBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          const timer = getActiveTimer();
          if (!timer) return;
          const offsetSeconds = Number(btn.dataset.offsetSec || 60);
          const now = Date.now();
          const typedName = elEventNameInput.value.trim();
          if (typedName) {
            timer.eventName = typedName;
          }
          timer.startTimeMs = now;
          timer.targetTimeMs = now + offsetSeconds * 1000;
          if (state.expiredNotifiedIds.delete(timer.id)) {
            saveFiredNotifsToCookie(); // allow re-alerting for the new target
          }
          saveTimersToStorage();
          setFocusEditMode(false);
          renderAllWorkspaceUI();
          showToast(`Timer set to +${offsetSeconds >= 3600 ? (offsetSeconds / 3600) + 'h' : offsetSeconds >= 60 ? (offsetSeconds / 60) + 'm' : offsetSeconds + 's'}.`);
        });
      });

      // Share Active Timer Link
      elBtnShare.addEventListener('click', () => {
        const timer = getActiveTimer();
        if (!timer) return;
        copyToClipboard(buildShareUrlForTimer(timer), 'Shareable link copied to clipboard!');
      });

      // Add New Timer from Focus Bar (Opens Edit View by Default)
      elBtnFocusAddTimer.addEventListener('click', () => {
        const now = Date.now();
        addNewTimer({
          eventName: `EVENT #${state.timers.length + 1}`,
          startTimeMs: now,
          targetTimeMs: now + 15 * 60 * 1000,
          unit: 'dynamic'
        }, true, true);
        elEventNameInput.focus();
        elEventNameInput.select();
        showToast('Created new timer.');
      });

      // Dashboard Sort Selector (Persists to Cookie)
      elDashSortSelect.addEventListener('change', (e) => {
        const val = e.target.value;
        if (VALID_SORTS.includes(val)) {
          state.sortBy = val;
          saveDashboardPrefsToCookie();
          renderAllWorkspaceUI();
        }
      });

      // Dashboard Column Stepper (Persists to Cookie)
      if (elBtnDashColsMinus) {
        elBtnDashColsMinus.addEventListener('click', () => {
          state.dashCols = clampDashCols(state.dashCols - 1);
          saveDashboardPrefsToCookie();
          applyDashboardColsUI();
        });
      }

      if (elBtnDashColsPlus) {
        elBtnDashColsPlus.addEventListener('click', () => {
          state.dashCols = clampDashCols(state.dashCols + 1);
          saveDashboardPrefsToCookie();
          applyDashboardColsUI();
        });
      }

      // Dashboard Add New Timer Button (Creates timer and opens Focus Edit View)
      elBtnDashToggleCreate.addEventListener('click', () => {
        const now = Date.now();
        addNewTimer({
          eventName: `EVENT #${state.timers.length + 1}`,
          startTimeMs: now,
          targetTimeMs: now + 15 * 60 * 1000,
          unit: 'dynamic'
        }, true, true);
        elEventNameInput.focus();
        elEventNameInput.select();
        showToast('Created new timer.');
      });

      elBtnDashCancelCreate.addEventListener('click', () => {
        elDashCreatePanel.classList.add('hidden');
      });

      elDashCreateForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const targetParsed = Date.parse(elDashNewTarget.value);
        if (Number.isNaN(targetParsed)) {
          showToast('Please select a valid target timestamp.');
          return;
        }
        const unit = VALID_UNITS.includes(elDashNewUnit.value) ? elDashNewUnit.value : 'dynamic';
        addNewTimer({
          eventName: elDashNewName.value.trim() || `EVENT #${state.timers.length + 1}`,
          startTimeMs: Date.now(),
          targetTimeMs: targetParsed,
          unit
        }, true, false);
        elDashCreatePanel.classList.add('hidden');
        showToast('New timer added!');
      });

      function init() {
        // 1. Restore Theme & Accent Color Preferences
        let savedTheme = 'system';
        let savedAccent = null;
        try {
          const t = localStorage.getItem(THEME_STORAGE_KEY);
          if (t === 'light' || t === 'dark' || t === 'system') savedTheme = t;
          const a = localStorage.getItem(ACCENT_STORAGE_KEY);
          if (a && /^#[0-9a-fA-F]{6}$/.test(a)) savedAccent = a;
        } catch (_) {}
        applyTheme(savedTheme, false);
        applyAccentColor(savedAccent, false);

        // Restore notification bell preference (default: ON)
        try {
          const n = localStorage.getItem(NOTIF_STORAGE_KEY);
          state.pipeEnabled = n !== 'off';
        } catch (_) {
          state.pipeEnabled = true;
        }
        updatePipeToggleUI();

        // Prompt for browser notification permission on initial page open.
        // Browsers require a user gesture for requestPermission() on some
        // platforms, so also retry on the first interaction if still default.
        promptNotificationPermission();
        if (notificationsSupported() && Notification.permission === 'default') {
          document.addEventListener('pointerdown', function retryNotifPrompt() {
            document.removeEventListener('pointerdown', retryNotifPrompt);
            promptNotificationPermission();
          }, { once: true, capture: true });
        }

        // 2. Restore Dashboard Sort, Custom Order & Column Count from Cookie
        loadDashboardPrefsFromCookie();
        updateOptionsUI();

        // 3. Load Saved Timers (or create default)
        const hasLoaded = loadTimersFromStorage();
        if (!hasLoaded) {
          const def = createDefaultTimer();
          state.timers = [def];
          state.activeTimerId = def.id;
        }
        reconcileCustomOrder();

        // 3b. Restore fired-notification cookie & prune IDs of deleted timers
        loadFiredNotifsFromCookie();
        const liveIds = new Set(state.timers.map((t) => t.id));
        let pruned = false;
        for (const id of Array.from(state.expiredNotifiedIds)) {
          if (!liveIds.has(id)) {
            state.expiredNotifiedIds.delete(id);
            pruned = true;
          }
        }
        if (pruned) saveFiredNotifsToCookie();

        // 4. Handle Share Link Query Parameters & Clear URL Params Afterward
        const urlOverrides = parseUrlQueryParams();
        if (urlOverrides.hasSharedTarget) {
          const existingMatch = state.timers.find(
            (t) =>
              t.targetTimeMs === urlOverrides.targetTimeMs &&
              t.eventName === (urlOverrides.eventName || t.eventName)
          );

          if (existingMatch) {
            state.activeTimerId = existingMatch.id;
            if (urlOverrides.unit) existingMatch.unit = urlOverrides.unit;
            if (urlOverrides.decimals !== null) {
              existingMatch.decimals = urlOverrides.decimals;
              existingMatch.dpCustomized = true;
            }
            saveTimersToStorage();
          } else {
            addNewTimer({
              eventName: urlOverrides.eventName || 'SHARED COUNTDOWN',
              startTimeMs: urlOverrides.startTimeMs ?? Date.now(),
              targetTimeMs: urlOverrides.targetTimeMs,
              unit: urlOverrides.unit || 'dynamic',
              decimals: urlOverrides.decimals
            }, false, false);
          }
          clearUrlQueryParams();
        } else if (window.location.search) {
          clearUrlQueryParams();
        }

        // 5. Default to Dashboard View on reload when multiple timers exist (unless opening a shared link)
        const initialView = (!urlOverrides.hasSharedTarget && state.timers.length > 1)
          ? 'dashboard'
          : 'focus';

        saveTimersToStorage();
        saveDashboardPrefsToCookie();
        switchWorkspaceView(initialView, false);
        state.animationFrameId = requestAnimationFrame(renderTick);
      }

      init();
    })();
