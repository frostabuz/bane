param([string]$Url = 'https://t.me/frostabuz')
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -Namespace Bane -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);
[DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool f);
[DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
[DllImport("user32.dll")] public static extern void keybd_event(byte v, byte s, uint f, UIntPtr e);
'@
if (-not ('Bane.Win' -as [type])) { Start-Process $Url; [Console]::Out.WriteLine('opened'); [Console]::Out.Flush(); exit }
$W = [Bane.Win]

function Set-Front([IntPtr]$h) {
  $fg = $W::GetForegroundWindow()
  if ($fg -eq $h) { return }
  $a = $W::GetWindowThreadProcessId($fg, [IntPtr]::Zero)
  $b = $W::GetCurrentThreadId()
  $on = ($a -ne 0) -and $W::AttachThreadInput($b, $a, $true)
  [void]$W::BringWindowToTop($h)
  [void]$W::SetForegroundWindow($h)
  if ($on) { [void]$W::AttachThreadInput($b, $a, $false) }
  if ($W::GetForegroundWindow() -ne $h) {
    $W::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
    $W::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
    [void]$W::SetForegroundWindow($h)
  }
}

$target = $W::GetForegroundWindow()
Start-Process $Url
[Console]::Out.WriteLine('opened')
[Console]::Out.Flush()
if ($target -eq [IntPtr]::Zero) { exit }
$clock = [Diagnostics.Stopwatch]::StartNew()
$until = 12000
$fixes = 0
while ($clock.ElapsedMilliseconds -lt $until) {
  Start-Sleep -Milliseconds 80
  if (-not $W::IsWindow($target) -or $W::IsIconic($target)) { break }
  $fg = $W::GetForegroundWindow()
  if ($fg -eq $target -or $fg -eq [IntPtr]::Zero) { continue }
  Start-Sleep -Milliseconds 250
  Set-Front $target
  $fixes++
  if ($fixes -ge 3) { break }
  $until = $clock.ElapsedMilliseconds + 2000
}
