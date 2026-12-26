param(
  [Parameter(Mandatory = $true)]
  [string]$PayloadBase64
)

$ErrorActionPreference = 'Stop'

$jsonText = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($PayloadBase64))
$payload = $jsonText | ConvertFrom-Json

function Get-UserIdleSeconds {
  $code = @"
using System;
using System.Runtime.InteropServices;
public static class StandupIdleUtil {
  [StructLayout(LayoutKind.Sequential)]
  struct LASTINPUTINFO {
    public uint cbSize;
    public uint dwTime;
  }
  [DllImport("user32.dll")]
  static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
  public static double GetIdleSeconds() {
    LASTINPUTINFO info = new LASTINPUTINFO();
    info.cbSize = (uint)Marshal.SizeOf(info);
    if (!GetLastInputInfo(ref info)) return 0;
    uint elapsedMs = unchecked((uint)Environment.TickCount - info.dwTime);
    return elapsedMs / 1000.0;
  }
}
"@
  if (-not ('StandupIdleUtil' -as [type])) {
    Add-Type -TypeDefinition $code -Language CSharp
  }
  return [int][Math]::Floor([StandupIdleUtil]::GetIdleSeconds())
}

if ($payload.mode -eq 'idle_only') {
  $idle = Get-UserIdleSeconds
  Write-Output ("RESULT:IDLE:" + $idle)
  exit 0
}

if ($payload.idleThresholdSec -and [int]$payload.idleThresholdSec -gt 0) {
  $idle = Get-UserIdleSeconds
  if ($idle -ge [int]$payload.idleThresholdSec) {
    Write-Output ("RESULT:IDLE:" + $idle)
    exit 0
  }
}

function Show-WindowsToast {
  param($p)
  [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
  [void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]

  $escTitle = [System.Security.SecurityElement]::Escape([string]$p.title)
  $escBody = [System.Security.SecurityElement]::Escape([string]$p.body)
  $escTip = [System.Security.SecurityElement]::Escape([string]$p.tipDetail)

  $audioTag = if ($p.sound) {
    '<audio src="ms-winsoundevent:Notification.Reminder"/>'
  } else {
    '<audio silent="true"/>'
  }

  $xml = @"
<toast duration="short">
  <visual>
    <binding template="ToastGeneric">
      <text>$escTitle</text>
      <text>$escBody</text>
      <text placement="attribution">$escTip</text>
    </binding>
  </visual>
  $audioTag
</toast>
"@

  $doc = New-Object Windows.Data.Xml.Dom.XmlDocument
  $doc.LoadXml($xml)
  $toast = [Windows.UI.Notifications.ToastNotification]::new($doc)
  try {
    $toast.Tag = 'standup'
    $toast.Group = 'antigravity-standup'
  } catch {}

  $appIds = @(
    'electron.app.Antigravity',
    '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
  )

  $notifier = $null
  foreach ($id in $appIds) {
    try {
      $cand = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id)
      if ($cand -and ($cand.Setting -eq 'Enabled' -or $id -eq $appIds[-1])) {
        $notifier = $cand
        break
      }
    } catch {}
  }

  if (-not $notifier) {
    throw 'Unable to create Windows ToastNotifier'
  }

  if (-not $p.dryRun) {
    $notifier.Show($toast)
  }
}

function Show-PopupCard {
  param($p, [bool]$playSound)
  Add-Type -AssemblyName PresentationFramework
  Add-Type -AssemblyName PresentationCore
  Add-Type -AssemblyName WindowsBase

  $brushConverter = New-Object System.Windows.Media.BrushConverter
  $window = New-Object System.Windows.Window
  $window.WindowStyle = 'None'
  $window.AllowsTransparency = $true
  $window.Background = [System.Windows.Media.Brushes]::Transparent
  $window.Topmost = $true
  $window.ShowInTaskbar = $false
  $window.ShowActivated = $false
  $window.ResizeMode = 'NoResize'
  $window.SizeToContent = 'WidthAndHeight'

  $card = New-Object System.Windows.Controls.Border
  $card.Width = 360
  $card.CornerRadius = New-Object System.Windows.CornerRadius(14)
  $card.Background = $brushConverter.ConvertFromString('#F218181B')
  $card.BorderBrush = $brushConverter.ConvertFromString('#FF2E7D67')
  $card.BorderThickness = New-Object System.Windows.Thickness(1.5)
  $card.Padding = New-Object System.Windows.Thickness(18, 16, 18, 16)

  $shadow = New-Object System.Windows.Media.Effects.DropShadowEffect
  $shadow.BlurRadius = 24
  $shadow.ShadowDepth = 6
  $shadow.Opacity = 0.45
  $shadow.Color = [System.Windows.Media.Colors]::Black
  $card.Effect = $shadow

  $stack = New-Object System.Windows.Controls.StackPanel

  $badge = New-Object System.Windows.Controls.TextBlock
  $badge.Text = [string]$p.labels.badge
  $badge.Foreground = $brushConverter.ConvertFromString('#FF34D399')
  $badge.FontSize = 11.5
  $badge.FontWeight = 'SemiBold'
  $badge.Margin = New-Object System.Windows.Thickness(0, 0, 0, 6)
  [void]$stack.Children.Add($badge)

  $titleTb = New-Object System.Windows.Controls.TextBlock
  $titleTb.Text = [string]$p.title
  $titleTb.Foreground = [System.Windows.Media.Brushes]::White
  $titleTb.FontSize = 15
  $titleTb.FontWeight = 'Bold'
  $titleTb.TextWrapping = 'Wrap'
  $titleTb.Margin = New-Object System.Windows.Thickness(0, 0, 0, 6)
  [void]$stack.Children.Add($titleTb)

  $bodyTb = New-Object System.Windows.Controls.TextBlock
  $bodyTb.Text = [string]$p.body
  $bodyTb.Foreground = $brushConverter.ConvertFromString('#FFE4E4E7')
  $bodyTb.FontSize = 13
  $bodyTb.TextWrapping = 'Wrap'
  $bodyTb.Margin = New-Object System.Windows.Thickness(0, 0, 0, 8)
  [void]$stack.Children.Add($bodyTb)

  $tipBox = New-Object System.Windows.Controls.Border
  $tipBox.CornerRadius = New-Object System.Windows.CornerRadius(8)
  $tipBox.Background = $brushConverter.ConvertFromString('#FF27272A')
  $tipBox.Padding = New-Object System.Windows.Thickness(10, 8, 10, 8)
  $tipBox.Margin = New-Object System.Windows.Thickness(0, 0, 0, 12)

  $tipTb = New-Object System.Windows.Controls.TextBlock
  $tipTb.Text = ([string]$p.tipTitle) + ': ' + ([string]$p.tipDetail)
  $tipTb.Foreground = $brushConverter.ConvertFromString('#FFA1A1AA')
  $tipTb.FontSize = 12
  $tipTb.TextWrapping = 'Wrap'
  $tipBox.Child = $tipTb
  [void]$stack.Children.Add($tipBox)

  $btnRow = New-Object System.Windows.Controls.StackPanel
  $btnRow.Orientation = 'Horizontal'
  $btnRow.HorizontalAlignment = 'Right'

  $script:chosenAction = 'dismiss'

  function New-CardButton {
    param([string]$text, [string]$bgHex, [string]$fgHex, [string]$actionName)
    $btn = New-Object System.Windows.Controls.Button
    $btn.Content = $text
    $btn.Padding = New-Object System.Windows.Thickness(12, 6, 12, 6)
    $btn.Margin = New-Object System.Windows.Thickness(8, 0, 0, 0)
    $btn.Background = $brushConverter.ConvertFromString($bgHex)
    $btn.Foreground = $brushConverter.ConvertFromString($fgHex)
    $btn.BorderThickness = New-Object System.Windows.Thickness(0)
    $btn.FontSize = 12.5
    $btn.FontWeight = 'SemiBold'
    $btn.Cursor = [System.Windows.Input.Cursors]::Hand
    $btn.Tag = $actionName
    $btn.Add_Click({
      param($sender, $e)
      $script:chosenAction = [string]$sender.Tag
      $window.Close()
    })
    return $btn
  }

  [void]$btnRow.Children.Add((New-CardButton -text ([string]$p.labels.dismiss) -bgHex '#FF27272A' -fgHex '#FFD4D4D8' -actionName 'dismiss'))
  [void]$btnRow.Children.Add((New-CardButton -text ([string]$p.labels.snooze) -bgHex '#FF3F3F46' -fgHex '#FFFFFFFF' -actionName 'snooze'))
  [void]$btnRow.Children.Add((New-CardButton -text ([string]$p.labels.ack) -bgHex '#FF10B981' -fgHex '#FF052E16' -actionName 'ack'))
  [void]$stack.Children.Add($btnRow)

  $card.Child = $stack
  $window.Content = $card

  $workArea = [System.Windows.SystemParameters]::WorkArea
  $window.Add_ContentRendered({
    $window.Left = $workArea.Right - $window.ActualWidth - 20
    $window.Top = $workArea.Bottom - $window.ActualHeight - 20
  })

  if ($p.dryRun) {
    return 'dryrun'
  }

  $timer = New-Object System.Windows.Threading.DispatcherTimer
  $timer.Interval = [TimeSpan]::FromSeconds(25)
  $timer.Add_Tick({
    $timer.Stop()
    $window.Close()
  })
  $timer.Start()

  if ($playSound) {
    try { [System.Media.SystemSounds]::Asterisk.Play() } catch {}
  }

  [void]$window.ShowDialog()
  $timer.Stop()
  return $script:chosenAction
}

$mode = [string]$payload.mode
if ($mode -eq 'toast') {
  Show-WindowsToast -p $payload
  if ($payload.dryRun) {
    Write-Output 'RESULT:DRYRUN_OK'
  } else {
    Write-Output 'RESULT:OK'
  }
} elseif ($mode -eq 'popup') {
  $act = Show-PopupCard -p $payload -playSound ([bool]$payload.sound)
  if ($payload.dryRun) {
    Write-Output 'RESULT:DRYRUN_OK'
  } else {
    Write-Output ("RESULT:ACTION:" + $act)
  }
} elseif ($mode -eq 'both') {
  try { Show-WindowsToast -p $payload } catch {}
  $act = Show-PopupCard -p $payload -playSound $false
  if ($payload.dryRun) {
    Write-Output 'RESULT:DRYRUN_OK'
  } else {
    Write-Output ("RESULT:ACTION:" + $act)
  }
} else {
  Write-Output 'RESULT:OK'
}
