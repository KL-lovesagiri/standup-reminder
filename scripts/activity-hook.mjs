import { readFileSync } from 'node:fs';
import {
  STRETCH_TIPS,
  getLocalDateKey,
  loadState,
  pickTip,
  resetCycle,
  saveState,
} from '../lib/state.mjs';

const PENDING_MAX_AGE_MS = 15 * 60 * 1000;
const HEARTBEAT_STALE_MS = 2 * 60 * 1000;
const ACTIVITY_WRITE_THROTTLE_MS = 30 * 1000;

function readStdinJson() {
  try {
    const raw = readFileSync(0, 'utf8').trim();
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function buildMarkdownNotice({ elapsedMinutes, tipTitle, tipDetail, sidecarAlive }) {
  const panelHint = sidecarAlive
    ? '可在右侧 [起身提醒](sidecar://standup-reminder/timer/) 面板打卡、推迟或调整间隔。'
    : '可随时在对话中告诉我“已起身活动”或“修改起身提醒间隔”。';
  return (
    `> **起身活动提醒**：你已连续使用 Antigravity 约 **${elapsedMinutes} 分钟**，起来伸个懒腰、喝口水、远眺放松一下吧！\n` +
    `> 本次建议：**${tipTitle}** — ${tipDetail}（${panelHint}）`
  );
}

function main() {
  const input = readStdinJson();

  // Only act at the start of a user turn so mid-turn tool loops stay instant and noise-free.
  if (Number(input?.invocationNum ?? 0) !== 0) {
    process.stdout.write('{}');
    return;
  }

  const now = Date.now();
  const state = loadState(now);
  let dirty = false;
  let noticeMarkdown = null;

  const prevActivityAt = state.lastActivityAt || 0;
  const sidecarAlive = Boolean(
    state.lastSidecarHeartbeatAt && now - state.lastSidecarHeartbeatAt < HEARTBEAT_STALE_MS
  );

  // User interacted in Antigravity: wake from away state automatically.
  if (state.status === 'away') {
    resetCycle(state, now, { countStretch: false });
    state.lastActivityAt = now;
    dirty = true;
  } else if (now - prevActivityAt >= ACTIVITY_WRITE_THROTTLE_MS) {
    state.lastActivityAt = now;
    dirty = true;
  }

  if (state.settings.inChatReminder && state.status === 'running') {
    const pending = state.pendingChatReminder;
    if (
      pending &&
      !pending.shownInChat &&
      typeof pending.triggeredAt === 'number' &&
      now - pending.triggeredAt <= PENDING_MAX_AGE_MS
    ) {
      pending.shownInChat = true;
      state.lastActivityAt = now;
      dirty = true;
      noticeMarkdown = buildMarkdownNotice({
        elapsedMinutes: pending.elapsedMinutes || state.settings.intervalMinutes,
        tipTitle: pending.tipTitle || pickTip(state.tipIndex).title,
        tipDetail: pending.tipDetail || pickTip(state.tipIndex).detail,
        sidecarAlive,
      });
    } else if (!sidecarAlive && now >= state.nextReminderAt) {
      const awayThresholdMs = state.settings.idleThresholdMinutes * 60 * 1000;
      if (state.settings.smartIdleReset && prevActivityAt > 0 && now - prevActivityAt >= awayThresholdMs) {
        // Long gap between turns while sidecar was offline: treat as a break and start a fresh cycle.
        resetCycle(state, now, { countStretch: false });
        state.lastActivityAt = now;
        dirty = true;
      } else {
        const tip = pickTip(state.tipIndex);
        const elapsedMinutes = Math.max(
          1,
          Math.round((now - state.cycleStartAt) / 60000)
        );
        const today = getLocalDateKey(now);
        if (state.stats.date !== today) {
          state.stats.date = today;
          state.stats.remindedToday = 0;
          state.stats.completedToday = 0;
        }
        state.stats.remindedToday += 1;
        state.reminderSeq += 1;
        state.lastReminderAt = now;
        state.cycleStartAt = now;
        state.nextReminderAt = now + state.settings.intervalMinutes * 60 * 1000;
        state.tipIndex = (state.tipIndex + 1) % STRETCH_TIPS.length;
        state.lastActivityAt = now;
        dirty = true;
        noticeMarkdown = buildMarkdownNotice({
          elapsedMinutes,
          tipTitle: tip.title,
          tipDetail: tip.detail,
          sidecarAlive: false,
        });
      }
    }
  }

  if (dirty) {
    saveState(state);
  }

  if (noticeMarkdown) {
    process.stdout.write(
      JSON.stringify({
        injectSteps: [
          {
            systemMessage: {
              systemMessage: '',
              metadata: {
                user_markdown: noticeMarkdown,
              },
            },
          },
        ],
      })
    );
    return;
  }

  process.stdout.write('{}');
}

try {
  main();
} catch {
  process.stdout.write('{}');
}
