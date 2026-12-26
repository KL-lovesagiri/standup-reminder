import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SidecarApp, Response } from 'sidecar_sdk';
import { createReminderEngine } from '../../lib/engine.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const UI_HTML_PATH = join(__dirname, 'ui.html');

const engine = createReminderEngine();
engine.start();

const app = new SidecarApp();

app.page('/', () => {
  const html = readFileSync(UI_HTML_PATH, 'utf8');
  return new Response(html, {
    contentType: 'text/html; charset=utf-8',
    headers: { 'Cache-Control': 'no-store' },
  });
});

app.api('/api/status', () => engine.getSnapshot(), 'GET');

app.api(
  '/api/action',
  async (data) => {
    const action = typeof data?.action === 'string' ? data.action : '';
    const payload = data?.payload && typeof data.payload === 'object' ? data.payload : {};
    return engine.performAction(action, payload);
  },
  'POST'
);

app.api(
  '/api/settings',
  async (data) => engine.performAction('settings', data || {}),
  'POST'
);

process.on('SIGTERM', async () => {
  engine.stop();
  await app.close();
  process.exit(0);
});

process.on('SIGINT', async () => {
  engine.stop();
  await app.close();
  process.exit(0);
});

await app.run();
