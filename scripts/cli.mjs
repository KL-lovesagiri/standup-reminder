import {
  applySettingsPatch,
  formatClockTime,
  formatDuration,
  getRemainingMs,
  loadState,
  pauseTimer,
  pickTip,
  resetCycle,
  resumeTimer,
  saveState,
  snoozeTimer,
} from '../lib/state.mjs';
import { sendDesktopReminder } from '../lib/notifier.mjs';

function parseArgs(argv) {
  const [cmd = 'status', ...rest] = argv;
  const flags = {};
  const positional = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else if (i + 1 < rest.length && !rest[i + 1].startsWith('--')) {
        flags[a.slice(2)] = rest[++i];
      } else {
        flags[a.slice(2)] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { cmd, flags, positional };
}

function parseBool(val) {
  if (typeof val === 'boolean') return val;
  const s = String(val).toLowerCase();
  return s === 'true' || s === '1' || s === 'yes' || s === 'on';
}

function formatSummary(state, now = Date.now()) {
  const remainingMs = getRemainingMs(state, now);
  const tip = pickTip(state.tipIndex);
  const sidecarAlive = Boolean(
    state.lastSidecarHeartbeatAt && now - state.lastSidecarHeartbeatAt < 2 * 60 * 1000
  );
  return {
    status: state.status,
    sidecarAlive,
    remainingMs,
    remainingFormatted: formatDuration(remainingMs),
    nextReminderClock: formatClockTime(state.nextReminderAt),
    settings: state.settings,
    stats: state.stats,
    currentTip: tip,
    lastError: state.lastError,
  };
}

async function main() {
  const { cmd, flags, positional } = parseArgs(process.argv.slice(2));
  const now = Date.now();
  const state = loadState(now);

  switch (cmd) {
    case 'status':
      console.log(JSON.stringify(formatSummary(state, now), null, 2));
      return;

    case 'ack':
      resetCycle(state, now, { countStretch: true });
      saveState(state);
      console.log(JSON.stringify({ ok: true, ...formatSummary(state, now) }, null, 2));
      return;

    case 'reset':
      resetCycle(state, now, { countStretch: false });
      saveState(state);
      console.log(JSON.stringify({ ok: true, ...formatSummary(state, now) }, null, 2));
      return;

    case 'pause':
      pauseTimer(state, now);
      saveState(state);
      console.log(JSON.stringify({ ok: true, ...formatSummary(state, now) }, null, 2));
      return;

    case 'resume':
      resumeTimer(state, now);
      saveState(state);
      console.log(JSON.stringify({ ok: true, ...formatSummary(state, now) }, null, 2));
      return;

    case 'snooze': {
      const mins = Number(positional[0] ?? flags.minutes ?? state.settings.snoozeMinutes);
      snoozeTimer(state, mins, now);
      saveState(state);
      console.log(JSON.stringify({ ok: true, ...formatSummary(state, now) }, null, 2));
      return;
    }

    case 'set-interval': {
      const mins = Number(positional[0] ?? flags.minutes);
      if (!Number.isFinite(mins) || mins < 1 || mins > 180) {
        console.error('Interval must be between 1 and 180 minutes.');
        process.exit(1);
      }
      applySettingsPatch(state, { intervalMinutes: mins }, now);
      saveState(state);
      console.log(JSON.stringify({ ok: true, ...formatSummary(state, now) }, null, 2));
      return;
    }

    case 'config': {
      const patch = {};
      if (flags.interval !== undefined) patch.intervalMinutes = Number(flags.interval);
      if (flags.snooze !== undefined) patch.snoozeMinutes = Number(flags.snooze);
      if (flags.channel !== undefined) patch.notifyChannel = String(flags.channel);
      if (flags.sound !== undefined) patch.sound = parseBool(flags.sound);
      if (flags['in-chat'] !== undefined) patch.inChatReminder = parseBool(flags['in-chat']);
      if (flags.idle !== undefined) patch.smartIdleReset = parseBool(flags.idle);
      if (flags['idle-minutes'] !== undefined) patch.idleThresholdMinutes = Number(flags['idle-minutes']);
      applySettingsPatch(state, patch, now);
      saveState(state);
      console.log(JSON.stringify({ ok: true, ...formatSummary(state, now) }, null, 2));
      return;
    }

    case 'test': {
      const tip = pickTip(state.tipIndex);
      const channel = flags.channel ? String(flags.channel) : state.settings.notifyChannel;
      const result = await sendDesktopReminder({
        title: '起身活动提醒（测试）',
        body: `测试提醒成功！每隔 ${state.settings.intervalMinutes} 分钟会提醒你起身活动。`,
        tipTitle: tip.title,
        tipDetail: tip.detail,
        elapsedMinutes: state.settings.intervalMinutes,
        snoozeMinutes: state.settings.snoozeMinutes,
        channel,
        sound: state.settings.sound,
        dryRun: parseBool(flags['dry-run'] ?? false),
      });
      console.log(JSON.stringify({ ok: result.delivered, result }, null, 2));
      return;
    }

    default:
      console.error(
        'Usage: node cli.mjs <status|ack|reset|pause|resume|snooze [min]|set-interval <min>|config [--channel=toast|popup|both|chat_only] [--sound=true|false] [--in-chat=true|false] [--idle=true|false]|test [--dry-run]>'
      );
      process.exit(1);
  }
}

await main();
