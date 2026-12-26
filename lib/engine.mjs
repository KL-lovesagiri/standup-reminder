import {
  STRETCH_TIPS,
  applySettingsPatch,
  formatClockTime,
  formatDuration,
  getLocalDateKey,
  getRemainingMs,
  getStateMtimeMs,
  loadState,
  pauseTimer,
  pickTip,
  resetCycle,
  resumeTimer,
  saveState,
  snoozeTimer,
} from './state.mjs';
import { queryWindowsIdleSeconds, sendDesktopReminder } from './notifier.mjs';

const SLEEP_JUMP_THRESHOLD_MS = 5 * 60 * 1000;
const HEARTBEAT_WRITE_MS = 30 * 1000;
const AWAY_POLL_MS = 60 * 1000;

export function createReminderEngine({
  now = () => Date.now(),
  notify = sendDesktopReminder,
  checkIdle = queryWindowsIdleSeconds,
} = {}) {
  let state = loadState(now());
  let lastSavedMtime = getStateMtimeMs();
  let lastTickAt = now();
  let lastHeartbeatWriteAt = 0;
  let awaySince = null;
  let lastAwayPollAt = 0;
  let firing = false;
  let checkingAway = false;
  let timerHandle = null;

  function persist() {
    lastSavedMtime = saveState(state);
  }

  function syncIfExternalChange(ts = now()) {
    const diskMtime = getStateMtimeMs();
    if (diskMtime > 0 && Math.abs(diskMtime - lastSavedMtime) > 1) {
      const diskState = loadState(ts);
      const prevHeartbeat = state.lastSidecarHeartbeatAt;
      state = diskState;
      if (prevHeartbeat && (!state.lastSidecarHeartbeatAt || prevHeartbeat > state.lastSidecarHeartbeatAt)) {
        state.lastSidecarHeartbeatAt = prevHeartbeat;
      }
      lastSavedMtime = diskMtime;
      if (state.status !== 'away') {
        awaySince = null;
      }
    }
  }

  function initialize() {
    const ts = now();
    state = loadState(ts);
    const today = getLocalDateKey(ts);
    if (state.stats.date !== today) {
      state.stats.date = today;
      state.stats.remindedToday = 0;
      state.stats.completedToday = 0;
    }

    // If Antigravity was closed past the previous deadline, start a fresh sitting cycle cleanly.
    if (state.status === 'running' && state.nextReminderAt <= ts) {
      resetCycle(state, ts, { countStretch: false });
    } else if (state.status === 'away') {
      resetCycle(state, ts, { countStretch: false });
    }

    state.lastSidecarHeartbeatAt = ts;
    lastTickAt = ts;
    lastHeartbeatWriteAt = ts;
    persist();
  }

  async function triggerReminder({ manual = false, dryRun = false } = {}) {
    if (firing) {
      return { ok: false, busy: true };
    }
    firing = true;
    try {
      const ts = now();
      const tip = pickTip(state.tipIndex);
      const elapsedMinutes = manual
        ? state.settings.intervalMinutes
        : Math.max(1, Math.round((ts - state.cycleStartAt) / 60000));

      const title = manual
        ? '起身活动提醒（测试）'
        : `已连续使用 Antigravity ${elapsedMinutes} 分钟`;
      const body = `该起身活动一下啦！建议：${tip.title}（约 ${tip.duration}）`;

      const idleThresholdSec =
        !manual && state.settings.smartIdleReset
          ? state.settings.idleThresholdMinutes * 60
          : 0;

      const result = await notify({
        title,
        body,
        tipTitle: tip.title,
        tipDetail: tip.detail,
        elapsedMinutes,
        snoozeMinutes: state.settings.snoozeMinutes,
        channel: state.settings.notifyChannel,
        sound: state.settings.sound,
        checkIdleThresholdSec: idleThresholdSec,
        dryRun,
      });

      const afterTs = now();

      if (result.skippedIdle) {
        state.status = 'away';
        awaySince = afterTs;
        lastAwayPollAt = afterTs;
        state.lastError = null;
        persist();
        return { ok: true, skippedIdle: true, idleSec: result.idleSec };
      }

      const today = getLocalDateKey(afterTs);
      if (state.stats.date !== today) {
        state.stats.date = today;
        state.stats.remindedToday = 0;
        state.stats.completedToday = 0;
      }

      state.reminderSeq += 1;
      state.lastReminderAt = afterTs;
      state.bannerUntil = afterTs + 5 * 60 * 1000;
      state.lastError = result.delivered ? null : result.error || '通知发送失败';

      if (!manual) {
        state.stats.remindedToday += 1;
        state.pendingChatReminder = {
          seq: state.reminderSeq,
          triggeredAt: afterTs,
          elapsedMinutes,
          tipId: tip.id,
          tipTitle: tip.title,
          tipDetail: tip.detail,
          shownInChat: false,
        };
      }

      if (result.action === 'ack') {
        resetCycle(state, afterTs, { countStretch: true });
      } else if (result.action === 'snooze') {
        snoozeTimer(state, state.settings.snoozeMinutes, afterTs);
      } else if (!manual) {
        // Auto-schedule next cycle so reminders reliably repeat every interval
        const intervalMs = state.settings.intervalMinutes * 60 * 1000;
        state.cycleStartAt = afterTs;
        state.nextReminderAt = afterTs + intervalMs;
        state.tipIndex = (state.tipIndex + 1) % STRETCH_TIPS.length;
      }

      persist();
      return { ok: result.delivered, result };
    } finally {
      firing = false;
    }
  }

  async function pollAwayReturn(ts) {
    if (checkingAway) return;
    checkingAway = true;
    try {
      const idleSec = await checkIdle();
      if (idleSec !== null && idleSec < 60) {
        const afterTs = now();
        resetCycle(state, afterTs, { countStretch: false });
        awaySince = null;
        persist();
      }
    } finally {
      checkingAway = false;
    }
  }

  async function tick() {
    const ts = now();
    const gap = ts - lastTickAt;
    lastTickAt = ts;

    syncIfExternalChange(ts);

    // Handle computer sleep/hibernate wake-up gracefully
    if (gap > SLEEP_JUMP_THRESHOLD_MS) {
      if (state.status === 'running' || state.status === 'away') {
        resetCycle(state, ts, { countStretch: false });
        awaySince = null;
        persist();
        return;
      }
    }

    if (ts - lastHeartbeatWriteAt >= HEARTBEAT_WRITE_MS) {
      state.lastSidecarHeartbeatAt = ts;
      lastHeartbeatWriteAt = ts;
      persist();
    }

    if (state.status === 'away') {
      if (awaySince && state.lastActivityAt > awaySince) {
        resetCycle(state, ts, { countStretch: false });
        awaySince = null;
        persist();
        return;
      }
      if (ts - lastAwayPollAt >= AWAY_POLL_MS) {
        lastAwayPollAt = ts;
        void pollAwayReturn(ts);
      }
      return;
    }

    if (state.status === 'running' && ts >= state.nextReminderAt && !firing) {
      await triggerReminder({ manual: false });
    }
  }

  function start() {
    initialize();
    timerHandle = setInterval(() => {
      void tick();
    }, 1000);
    if (typeof timerHandle.unref === 'function') {
      timerHandle.unref();
    }
  }

  function stop() {
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
  }

  function getSnapshot() {
    const ts = now();
    syncIfExternalChange(ts);
    const intervalMs = state.settings.intervalMinutes * 60 * 1000;
    const remainingMs = getRemainingMs(state, ts);
    const progress =
      state.status === 'away'
        ? 0
        : Math.max(0, Math.min(1, 1 - remainingMs / Math.max(1000, intervalMs)));
    const activeBanner = Boolean(state.bannerUntil && ts < state.bannerUntil);
    const currentTip = pickTip(state.tipIndex);

    return {
      now: ts,
      status: state.status,
      remainingMs,
      remainingFormatted: formatDuration(remainingMs),
      nextReminderAt: state.nextReminderAt,
      nextReminderClock: formatClockTime(state.nextReminderAt),
      progress,
      activeBanner,
      currentTip,
      tipsCount: STRETCH_TIPS.length,
      settings: state.settings,
      stats: state.stats,
      lastReminderAt: state.lastReminderAt,
      lastError: state.lastError,
      platform: process.platform,
    };
  }

  async function performAction(action, payload = {}) {
    const ts = now();
    syncIfExternalChange(ts);

    switch (action) {
      case 'ack':
        resetCycle(state, ts, { countStretch: true });
        awaySince = null;
        lastTickAt = ts;
        persist();
        return { ok: true, snapshot: getSnapshot() };
      case 'reset':
        resetCycle(state, ts, { countStretch: false });
        awaySince = null;
        lastTickAt = ts;
        persist();
        return { ok: true, snapshot: getSnapshot() };
      case 'pause':
        pauseTimer(state, ts);
        awaySince = null;
        lastTickAt = ts;
        persist();
        return { ok: true, snapshot: getSnapshot() };
      case 'resume':
        resumeTimer(state, ts);
        awaySince = null;
        lastTickAt = ts;
        persist();
        return { ok: true, snapshot: getSnapshot() };
      case 'snooze':
        snoozeTimer(state, payload.minutes, ts);
        awaySince = null;
        lastTickAt = ts;
        persist();
        return { ok: true, snapshot: getSnapshot() };
      case 'next-tip':
        state.tipIndex = (state.tipIndex + 1) % STRETCH_TIPS.length;
        persist();
        return { ok: true, snapshot: getSnapshot() };
      case 'dismiss-banner':
        state.bannerUntil = null;
        persist();
        return { ok: true, snapshot: getSnapshot() };
      case 'settings':
        applySettingsPatch(state, payload, ts);
        persist();
        return { ok: true, snapshot: getSnapshot() };
      case 'test': {
        const res = await triggerReminder({ manual: true, dryRun: Boolean(payload.dryRun) });
        return { ok: res.ok, testResult: res, snapshot: getSnapshot() };
      }
      default:
        return { ok: false, error: `Unknown action: ${action}`, snapshot: getSnapshot() };
    }
  }

  return {
    start,
    stop,
    tick,
    initialize,
    getSnapshot,
    performAction,
    triggerReminder,
  };
}
