import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const PLUGIN_NAME = 'standup-reminder';

export const STRETCH_TIPS = [
  {
    id: 'stand-walk',
    title: '起身走动 + 喝口水',
    detail: '离开椅子站起来走动 1–2 分钟，顺便补充半杯温水，让下肢血液循环起来。',
    duration: '2 分钟',
  },
  {
    id: 'neck-roll',
    title: '颈椎轻缓放松',
    detail: '下巴微收，头部缓慢向左右各侧倾拉伸 15 秒，避免快速甩头或大幅后仰。',
    duration: '1 分钟',
  },
  {
    id: 'chest-open',
    title: '扩胸展肩',
    detail: '双手在背后十指交叉向后轻拉，打开胸腔、沉肩收腹，保持深呼吸 20 秒。',
    duration: '1 分钟',
  },
  {
    id: 'eye-2020',
    title: '20-20-20 护眼远眺',
    detail: '离开屏幕，向 6 米以外的远处眺望至少 20 秒，并有意识地多眨几次眼。',
    duration: '30 秒',
  },
  {
    id: 'wrist-stretch',
    title: '手腕与前臂拉伸',
    detail: '伸直一只手臂、掌心向前，另一只手轻拉指尖向身体方向伸展 15 秒，左右交替。',
    duration: '1 分钟',
  },
  {
    id: 'calf-raise',
    title: '站立踮脚提踵',
    detail: '双脚与肩同宽站立，缓慢踮起脚尖停留 2 秒再落下，重复 15 次激活小腿肌肉。',
    duration: '1 分钟',
  },
  {
    id: 'back-reach',
    title: '伸懒腰舒展脊柱',
    detail: '双手合十向上高举，吸气时向天花板延展脊柱，呼气时轻轻向左右侧弯。',
    duration: '1 分钟',
  },
];

export const DEFAULT_SETTINGS = {
  intervalMinutes: 30,
  snoozeMinutes: 5,
  notifyChannel: 'toast', // 'toast' | 'popup' | 'both' | 'chat_only'
  sound: true,
  inChatReminder: true,
  smartIdleReset: true,
  idleThresholdMinutes: 5,
};

export function resolveDataDir() {
  if (process.env.STANDUP_REMINDER_DATA_DIR) {
    return process.env.STANDUP_REMINDER_DATA_DIR;
  }
  const appDataDir =
    process.env.ANTIGRAVITY_SIDECAR_APP_DATA_DIR ||
    join(homedir(), '.gemini', 'antigravity');
  return join(appDataDir, 'plugin_data', PLUGIN_NAME);
}

export function resolveStatePath() {
  return join(resolveDataDir(), 'state.json');
}

export function getLocalDateKey(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function pickTip(index = 0) {
  const safe = Math.abs(Math.floor(index)) % STRETCH_TIPS.length;
  return STRETCH_TIPS[safe];
}

export function createDefaultState(nowMs = Date.now()) {
  const intervalMs = DEFAULT_SETTINGS.intervalMinutes * 60 * 1000;
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    status: 'running', // 'running' | 'paused' | 'away'
    cycleStartAt: nowMs,
    nextReminderAt: nowMs + intervalMs,
    pausedRemainingMs: null,
    lastReminderAt: null,
    lastActivityAt: nowMs,
    lastSidecarHeartbeatAt: null,
    tipIndex: 0,
    reminderSeq: 0,
    pendingChatReminder: null, // { seq, triggeredAt, elapsedMinutes, tipId, shownInChat }
    bannerUntil: null,
    stats: {
      date: getLocalDateKey(nowMs),
      remindedToday: 0,
      completedToday: 0,
      totalCompleted: 0,
    },
    lastError: null,
    updatedAt: nowMs,
  };
}

export function normalizeState(raw, nowMs = Date.now()) {
  const base = createDefaultState(nowMs);
  if (!raw || typeof raw !== 'object') return base;

  const mergedSettings = {
    ...DEFAULT_SETTINGS,
    ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}),
  };

  mergedSettings.intervalMinutes = clampInt(mergedSettings.intervalMinutes, 1, 180, 30);
  mergedSettings.snoozeMinutes = clampInt(mergedSettings.snoozeMinutes, 1, 60, 5);
  mergedSettings.idleThresholdMinutes = clampInt(mergedSettings.idleThresholdMinutes, 2, 60, 5);
  if (!['toast', 'popup', 'both', 'chat_only'].includes(mergedSettings.notifyChannel)) {
    mergedSettings.notifyChannel = 'toast';
  }
  mergedSettings.sound = Boolean(mergedSettings.sound);
  mergedSettings.inChatReminder = Boolean(mergedSettings.inChatReminder);
  mergedSettings.smartIdleReset = Boolean(mergedSettings.smartIdleReset);

  const today = getLocalDateKey(nowMs);
  const rawStats = raw.stats && typeof raw.stats === 'object' ? raw.stats : {};
  const isSameDay = rawStats.date === today;
  const stats = {
    date: today,
    remindedToday: isSameDay ? clampInt(rawStats.remindedToday, 0, 9999, 0) : 0,
    completedToday: isSameDay ? clampInt(rawStats.completedToday, 0, 9999, 0) : 0,
    totalCompleted: clampInt(rawStats.totalCompleted, 0, 999999, 0),
  };

  const intervalMs = mergedSettings.intervalMinutes * 60 * 1000;
  const status = ['running', 'paused', 'away'].includes(raw.status) ? raw.status : 'running';
  const cycleStartAt = isFiniteNum(raw.cycleStartAt) ? raw.cycleStartAt : nowMs;
  const nextReminderAt = isFiniteNum(raw.nextReminderAt)
    ? raw.nextReminderAt
    : cycleStartAt + intervalMs;
  const pausedRemainingMs =
    status === 'paused' && isFiniteNum(raw.pausedRemainingMs)
      ? Math.max(1000, raw.pausedRemainingMs)
      : status === 'paused'
        ? Math.max(1000, nextReminderAt - nowMs)
        : null;

  return {
    version: 1,
    settings: mergedSettings,
    status,
    cycleStartAt,
    nextReminderAt,
    pausedRemainingMs,
    lastReminderAt: isFiniteNum(raw.lastReminderAt) ? raw.lastReminderAt : null,
    lastActivityAt: isFiniteNum(raw.lastActivityAt) ? raw.lastActivityAt : nowMs,
    lastSidecarHeartbeatAt: isFiniteNum(raw.lastSidecarHeartbeatAt)
      ? raw.lastSidecarHeartbeatAt
      : null,
    tipIndex: clampInt(raw.tipIndex, 0, 1000000, 0),
    reminderSeq: clampInt(raw.reminderSeq, 0, 1000000, 0),
    pendingChatReminder:
      raw.pendingChatReminder && typeof raw.pendingChatReminder === 'object'
        ? raw.pendingChatReminder
        : null,
    bannerUntil: isFiniteNum(raw.bannerUntil) ? raw.bannerUntil : null,
    stats,
    lastError: typeof raw.lastError === 'string' ? raw.lastError : null,
    updatedAt: isFiniteNum(raw.updatedAt) ? raw.updatedAt : nowMs,
  };
}

export function loadState(nowMs = Date.now()) {
  const path = resolveStatePath();
  if (!existsSync(path)) {
    return createDefaultState(nowMs);
  }
  try {
    const text = readFileSync(path, 'utf8');
    return normalizeState(JSON.parse(text), nowMs);
  } catch {
    return createDefaultState(nowMs);
  }
}

export function getStateMtimeMs() {
  const path = resolveStatePath();
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
}

export function saveState(state) {
  const path = resolveStatePath();
  const dir = dirname(path);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  state.updatedAt = Date.now();
  const payload = JSON.stringify(state, null, 2);
  const tmpPath = `${path}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
  try {
    writeFileSync(tmpPath, payload, 'utf8');
    renameSync(tmpPath, path);
  } catch {
    try {
      writeFileSync(path, payload, 'utf8');
    } catch {
      // ignore transient write errors
    }
  }
  return getStateMtimeMs();
}

export function getRemainingMs(state, nowMs = Date.now()) {
  if (state.status === 'paused') {
    return Math.max(0, state.pausedRemainingMs ?? state.settings.intervalMinutes * 60 * 1000);
  }
  if (state.status === 'away') {
    return state.settings.intervalMinutes * 60 * 1000;
  }
  return Math.max(0, state.nextReminderAt - nowMs);
}

export function formatDuration(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatClockTime(tsMs) {
  const d = new Date(tsMs);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function resetCycle(state, nowMs = Date.now(), { countStretch = false } = {}) {
  const today = getLocalDateKey(nowMs);
  if (state.stats.date !== today) {
    state.stats.date = today;
    state.stats.remindedToday = 0;
    state.stats.completedToday = 0;
  }
  if (countStretch) {
    state.stats.completedToday += 1;
    state.stats.totalCompleted += 1;
    state.tipIndex = (state.tipIndex + 1) % STRETCH_TIPS.length;
  }
  const intervalMs = state.settings.intervalMinutes * 60 * 1000;
  state.status = 'running';
  state.cycleStartAt = nowMs;
  state.nextReminderAt = nowMs + intervalMs;
  state.pausedRemainingMs = null;
  state.bannerUntil = null;
  if (state.pendingChatReminder) {
    state.pendingChatReminder.shownInChat = true;
  }
  state.lastError = null;
  return state;
}

export function pauseTimer(state, nowMs = Date.now()) {
  if (state.status === 'paused') return state;
  state.pausedRemainingMs = Math.max(1000, getRemainingMs(state, nowMs));
  state.status = 'paused';
  return state;
}

export function resumeTimer(state, nowMs = Date.now()) {
  const intervalMs = state.settings.intervalMinutes * 60 * 1000;
  const remaining =
    state.status === 'paused' && isFiniteNum(state.pausedRemainingMs)
      ? Math.min(intervalMs, Math.max(1000, state.pausedRemainingMs))
      : intervalMs;
  state.status = 'running';
  state.nextReminderAt = nowMs + remaining;
  state.cycleStartAt = state.nextReminderAt - intervalMs;
  state.pausedRemainingMs = null;
  return state;
}

export function snoozeTimer(state, minutes, nowMs = Date.now()) {
  const snoozeMin = clampInt(minutes ?? state.settings.snoozeMinutes, 1, 60, 5);
  const snoozeMs = snoozeMin * 60 * 1000;
  state.status = 'running';
  state.cycleStartAt = nowMs;
  state.nextReminderAt = nowMs + snoozeMs;
  state.pausedRemainingMs = null;
  state.bannerUntil = null;
  if (state.pendingChatReminder) {
    state.pendingChatReminder.shownInChat = true;
  }
  return state;
}

export function applySettingsPatch(state, patch, nowMs = Date.now()) {
  if (!patch || typeof patch !== 'object') return state;
  const prevInterval = state.settings.intervalMinutes;
  const next = { ...state.settings };

  if (patch.intervalMinutes !== undefined) {
    next.intervalMinutes = clampInt(patch.intervalMinutes, 1, 180, prevInterval);
  }
  if (patch.snoozeMinutes !== undefined) {
    next.snoozeMinutes = clampInt(patch.snoozeMinutes, 1, 60, next.snoozeMinutes);
  }
  if (
    patch.notifyChannel !== undefined &&
    ['toast', 'popup', 'both', 'chat_only'].includes(patch.notifyChannel)
  ) {
    next.notifyChannel = patch.notifyChannel;
  }
  if (patch.sound !== undefined) {
    next.sound = Boolean(patch.sound);
  }
  if (patch.inChatReminder !== undefined) {
    next.inChatReminder = Boolean(patch.inChatReminder);
  }
  if (patch.smartIdleReset !== undefined) {
    next.smartIdleReset = Boolean(patch.smartIdleReset);
  }
  if (patch.idleThresholdMinutes !== undefined) {
    next.idleThresholdMinutes = clampInt(
      patch.idleThresholdMinutes,
      2,
      60,
      next.idleThresholdMinutes);
  }

  state.settings = next;

  if (next.intervalMinutes !== prevInterval) {
    const newIntervalMs = next.intervalMinutes * 60 * 1000;
    if (state.status === 'running') {
      const elapsed = Math.max(0, nowMs - state.cycleStartAt);
      if (elapsed >= newIntervalMs) {
        state.cycleStartAt = nowMs;
        state.nextReminderAt = nowMs + newIntervalMs;
      } else {
        state.nextReminderAt = state.cycleStartAt + newIntervalMs;
      }
    } else if (state.status === 'paused') {
      state.pausedRemainingMs = Math.min(
        state.pausedRemainingMs ?? newIntervalMs,
        newIntervalMs
      );
    }
  }
  return state;
}

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function isFiniteNum(val) {
  return typeof val === 'number' && Number.isFinite(val);
}
