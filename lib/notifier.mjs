import { execFile } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const NOTIFY_PS1 = join(__dirname, '..', 'scripts', 'notify.ps1');

function execFileAsync(file, args, options = {}) {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      {
        windowsHide: true,
        timeout: options.timeout ?? 30000,
        maxBuffer: 512 * 1024,
        ...options,
      },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          code: err ? err.code ?? 1 : 0,
          stdout: String(stdout ?? '').trim(),
          stderr: String(stderr ?? '').trim(),
          error: err ? err.message : null,
        });
      }
    );
  });
}

function encodePayload(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64');
}

function parseResultLine(stdout) {
  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].startsWith('RESULT:')) {
      return lines[i].slice('RESULT:'.length);
    }
  }
  return '';
}

export async function queryWindowsIdleSeconds() {
  if (process.platform !== 'win32') return null;
  const payload = encodePayload({ mode: 'idle_only' });
  const res = await execFileAsync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-WindowStyle',
      'Hidden',
      '-File',
      NOTIFY_PS1,
      '-PayloadBase64',
      payload,
    ],
    { timeout: 10000 }
  );
  const tag = parseResultLine(res.stdout);
  if (tag.startsWith('IDLE:')) {
    const sec = Number(tag.slice('IDLE:'.length));
    if (Number.isFinite(sec)) return sec;
  }
  return null;
}

export async function sendDesktopReminder({
  title,
  body,
  tipTitle,
  tipDetail,
  elapsedMinutes,
  snoozeMinutes = 5,
  channel = 'toast', // 'toast' | 'popup' | 'both' | 'chat_only'
  sound = true,
  checkIdleThresholdSec = 0,
  dryRun = false,
}) {
  if (channel === 'chat_only') {
    return { delivered: true, channel: 'chat_only', action: 'none' };
  }

  if (process.platform === 'win32') {
    const payload = encodePayload({
      mode: channel,
      title,
      body,
      tipTitle,
      tipDetail,
      elapsedMinutes,
      sound: Boolean(sound),
      idleThresholdSec: Math.max(0, Math.floor(checkIdleThresholdSec)),
      dryRun: Boolean(dryRun),
      labels: {
        badge: 'Antigravity 健康提醒',
        ack: '已起身活动',
        snooze: `推迟 ${snoozeMinutes} 分钟`,
        dismiss: '知道了',
      },
    });

    const timeout = channel === 'popup' || channel === 'both' ? 35000 : 15000;
    const res = await execFileAsync(
      'powershell.exe',
      [
        '-STA',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-WindowStyle',
        'Hidden',
        '-File',
        NOTIFY_PS1,
        '-PayloadBase64',
        payload,
      ],
      { timeout }
    );

    const tag = parseResultLine(res.stdout);
    if (tag.startsWith('IDLE:')) {
      const idleSec = Number(tag.slice('IDLE:'.length)) || 0;
      return { delivered: false, skippedIdle: true, idleSec, action: 'none' };
    }
    if (tag.startsWith('ACTION:')) {
      const action = tag.slice('ACTION:'.length);
      return { delivered: true, channel, action };
    }
    if (tag === 'OK' || tag === 'DRYRUN_OK') {
      return { delivered: true, channel, action: 'none', dryRun: tag === 'DRYRUN_OK' };
    }

    return {
      delivered: false,
      channel,
      action: 'none',
      error: res.stderr || res.error || `Unexpected notify result: ${res.stdout}`,
    };
  }

  if (process.platform === 'darwin') {
    const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const script = `display notification "${esc(body)}" with title "${esc(title)}"${sound ? ' sound name "Glass"' : ''}`;
    const res = await execFileAsync('osascript', ['-e', script], { timeout: 10000 });
    return { delivered: res.ok, channel: 'osascript', action: 'none', error: res.error };
  }

  const res = await execFileAsync('notify-send', [title, body], { timeout: 10000 });
  return { delivered: res.ok, channel: 'notify-send', action: 'none', error: res.error };
}
