---
name: standup-reminder
description: Manage the Standup Reminder (起身活动提醒) plugin — check remaining time until the next break, change reminder interval (default 30 min), pause/resume/snooze/reset the timer, switch notification style (Windows Toast, floating popup card, both, or chat-only), or send a test reminder. Use whenever the user asks about their break/stretch/stand-up reminder (起身提醒、久坐提醒、活动提醒、休息提醒).
---

# Standup Reminder (起身活动提醒)

This skill controls the `standup-reminder` plugin, which reminds the user to
stand up and stretch every 30 minutes (configurable) while using Antigravity.

## Quick Commands

Run the plugin's bundled CLI with Node.js (the running sidecar automatically
reloads changes within 1 second):

Windows (PowerShell):

```powershell
# Check current countdown, today's stats, and settings
node "$env:USERPROFILE\.gemini\config\plugins\standup-reminder\scripts\cli.mjs" status

# Record a completed stretch & reset countdown
node "$env:USERPROFILE\.gemini\config\plugins\standup-reminder\scripts\cli.mjs" ack

# Change reminder interval (1–180 minutes)
node "$env:USERPROFILE\.gemini\config\plugins\standup-reminder\scripts\cli.mjs" set-interval 45

# Pause / Resume / Snooze
node "$env:USERPROFILE\.gemini\config\plugins\standup-reminder\scripts\cli.mjs" pause
node "$env:USERPROFILE\.gemini\config\plugins\standup-reminder\scripts\cli.mjs" resume
node "$env:USERPROFILE\.gemini\config\plugins\standup-reminder\scripts\cli.mjs" snooze 5

# Update settings (channel: toast | popup | both | chat_only)
node "$env:USERPROFILE\.gemini\config\plugins\standup-reminder\scripts\cli.mjs" config --channel=both --sound=true --in-chat=true --idle=true

# Send a live test notification immediately
node "$env:USERPROFILE\.gemini\config\plugins\standup-reminder\scripts\cli.mjs" test
```

macOS / Linux:

```bash
node ~/.gemini/config/plugins/standup-reminder/scripts/cli.mjs status
```

## Opening the Side Panel

When the sidecar is enabled and running (`sidecarAlive: true` in `status`
output), you can also include a one-click pill to open the interactive
countdown panel in Antigravity's side pane:

```markdown
[起身提醒](sidecar://standup-reminder/timer/)
```

Only emit this pill if the plugin and sidecar are active. If `sidecarAlive` is
`false`, remind the user they can enable the plugin at
[起身活动提醒](customization://standup-reminder).
