# 起身活动提醒 (`standup-reminder`)

一款零外部依赖的 **Google Antigravity** 插件：在你使用 Antigravity 的过程中，每隔 **30 分钟**（可自由调整）温和提醒你起身活动、拉伸筋骨并放松双眼。关闭 Antigravity 或停用插件时自动停止计时。

## 主要功能

- **后台自动循环计时（Sidecar）**：随 Antigravity 启动自动运行，每 30 分钟触发一次提醒并自动进入下一轮倒计时；电脑休眠唤醒后自动重新计时。
- **侧边栏交互控制面板**：在 Antigravity 右侧辅助面板展示实时倒计时圆环、今日活动统计与微拉伸建议，支持一键「我已起身活动（重置）」「推迟 5 分钟」「暂停/继续」、自定义间隔（1–180 分钟）以及「立即测试一次提醒」。
- **多通道提醒**：
  - **Windows 原生系统通知**（默认）：走 Antigravity 原生 Windows Toast 通道，不抢占键盘焦点。
  - **桌面右下角柔和浮窗**（可选）：置顶但不抢焦点的交互卡片，支持直接点击「已起身活动」或「推迟 5 分钟」，25 秒自动关闭。
  - **对话内温和提醒**（默认开启）：到点后在下一轮对话顶部渲染简洁的 Markdown 提醒，通过 `metadata.user_markdown` 显示，**不消耗模型 Token / 不污染上下文**。
  - **跨平台兜底**：macOS 自动调用 `osascript` 通知，Linux 自动调用 `notify-send`。
- **离席自动重置**（默认开启）：到点时若检测到你已离开电脑 ≥ 5 分钟，会暂缓提醒；回到电脑前或继续对话时自动开始新一轮计时。
- **自然语言控制（Skill）**：可直接对 Antigravity 说「看看还有多久提醒我起身」「把起身提醒改成 45 分钟」「暂停起身提醒」「测试一下起身提醒」等。

## 安装方式

### 方式一：使用 Antigravity CLI（推荐）

```bash
agy plugin install https://github.com/KL-lovesagiri/standup-reminder
```

### 方式二：手动克隆到插件目录

- **Windows (PowerShell)**：
  ```powershell
  git clone https://github.com/KL-lovesagiri/standup-reminder.git "$env:USERPROFILE\.gemini\config\plugins\standup-reminder"
  ```
- **macOS / Linux**：
  ```bash
  git clone https://github.com/KL-lovesagiri/standup-reminder.git ~/.gemini/config/plugins/standup-reminder
  ```

放置完成后，Antigravity 会自动发现该插件（如需首次启用侧边栏服务，可在 **Plugins / Customizations** 页面一键启用）。

## 运行要求

- Google Antigravity 桌面端 / CLI
- Node.js（Antigravity 运行 Sidecar 与 Hook 所需）
- Windows 10 / 11（支持原生 Toast、WPF 浮窗与离席检测）；macOS / Linux 支持基础桌面通知与对话内提醒

## 目录结构

```text
standup-reminder/
├── plugin.json                        # 插件清单
├── hooks.json                         # PreInvocation 活跃检测与对话内提醒
├── LICENSE                            # MIT 开源协议
├── README.md                          # 使用说明
├── assets/logo.svg                    # 插件图标
├── lib/
│   ├── state.mjs                      # 共享状态与设置持久化
│   ├── notifier.mjs                   # 跨平台通知调度器
│   └── engine.mjs                     # 倒计时与离席状态机
├── scripts/
│   ├── notify.ps1                     # Windows 原生 Toast / WPF 浮窗 / 离席检测
│   ├── activity-hook.mjs              # 轻量级 PreInvocation Hook
│   └── cli.mjs                        # 命令行控制工具
├── sidecars/timer/
│   ├── sidecar.json                   # Sidecar 配置（侧边栏面板）
│   ├── main.mjs                       # Sidecar HTTP 服务与定时循环
│   └── ui.html                        # 侧边栏倒计时与设置界面
└── skills/standup-reminder/SKILL.md   # 对话自然语言控制技能
```

## License

[MIT](./LICENSE)
