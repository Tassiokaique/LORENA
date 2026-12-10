$ErrorActionPreference = 'SilentlyContinue'
$projectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$url = 'http://127.0.0.1:5173/?software=true'

function Test-AppServer {
  try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $iar = $tcp.BeginConnect('127.0.0.1', 5173, $null, $null)
    $ok = $iar.AsyncWaitHandle.WaitOne(350, $false)
    if ($ok -and $tcp.Connected) {
      $tcp.EndConnect($iar)
      $tcp.Close()
      return $true
    }
    $tcp.Close()
  } catch {}
  return $false
}

if (-not (Test-AppServer)) {
  Start-Process -FilePath 'cmd.exe' `
    -ArgumentList '/c', 'npm.cmd run preview -- --host 127.0.0.1 --port 5173' `
    -WorkingDirectory $projectDir `
    -WindowStyle Hidden

  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 300
    if (Test-AppServer) { break }
  }
}

$edgePaths = @(
  "$env:ProgramFiles(x86)\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$chromePaths = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles(x86)\Google\Chrome\Application\chrome.exe"
)

$browser = ($edgePaths + $chromePaths) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

if ($browser) {
  Start-Process -FilePath $browser -ArgumentList "--app=$url", '--new-window'
} else {
  Start-Process $url
}
