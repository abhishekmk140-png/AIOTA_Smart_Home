<#
.SYNOPSIS
  AIOTA Continuous Always-On Watchdog & Keep-Alive Supervisor
  Keeps AIOTA FastAPI backend (port 8000), Vite (port 5173), and Cloudflare Tunnel active 24/7.
#>

param(
    [int]$DurationHours = 0
)

$ErrorActionPreference = "SilentlyContinue"

# Single-instance guard so Scheduled Task + Startup never spawn duplicate supervisors
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\AIOTA_SmartHome_Watchdog_Mutex", [ref]$createdNew)
if (-not $createdNew) {
    exit 0
}

# Prevent Windows System Sleep & Hibernation using Win32 API
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class SleepUtil {
    [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    public static extern uint SetThreadExecutionState(uint esFlags);
    public const uint ES_CONTINUOUS = 0x80000000;
    public const uint ES_SYSTEM_REQUIRED = 0x00000001;
    public const uint ES_AWAYMODE_REQUIRED = 0x00000040;
}
"@ -ErrorAction SilentlyContinue

[SleepUtil]::SetThreadExecutionState([SleepUtil]::ES_CONTINUOUS -bor [SleepUtil]::ES_SYSTEM_REQUIRED -bor [SleepUtil]::ES_AWAYMODE_REQUIRED) | Out-Null

$RootDir = $PSScriptRoot
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"
$PythonExe = Join-Path $BackendDir ".venv\Scripts\python.exe"
$CfExe = "C:\Program Files (x86)\cloudflared\cloudflared.exe"
$CfLog = Join-Path $RootDir "cloudflared.log"
$LogPath = Join-Path $RootDir "watchdog_uptime.log"
$TunnelUrlFile = Join-Path $RootDir "active_tunnel_url.txt"
$NodeDir = "C:\Users\Asus\.nodejs\node-v22.12.0-win-x64"

if (Test-Path $NodeDir) {
    $env:PATH = "$NodeDir;" + $env:PATH
}

$EndTime = if ($DurationHours -gt 0) { (Get-Date).AddHours($DurationHours) } else { [DateTime]::MaxValue }

function Log-Message($msg) {
    $timestamp = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $line = "[$timestamp] $msg"
    Write-Output $line
    if ((Test-Path $LogPath) -and ((Get-Item $LogPath).Length -gt 1048576)) {
        $tail = Get-Content $LogPath -Tail 200
        Set-Content -Path $LogPath -Value $tail -ErrorAction SilentlyContinue
    }
    Add-Content -Path $LogPath -Value $line -ErrorAction SilentlyContinue
}

function Stop-PortListener([int]$Port) {
    $lines = netstat -ano | Select-String -Pattern ":$Port\s+.*LISTENING\s+(\d+)"
    foreach ($m in $lines) {
        if ($m.Matches.Count -gt 0) {
            $procId = $m.Matches[0].Groups[1].Value
            if ($procId -and $procId -ne "0") {
                taskkill /F /PID $procId | Out-Null
            }
        }
    }
}

function Get-ActiveTunnelUrl {
    if (Test-Path $CfLog) {
        $txt = Get-Content $CfLog -Raw -ErrorAction SilentlyContinue
        $matches = [regex]::Matches($txt, "https://[a-z0-9-]+\.trycloudflare\.com")
        if ($matches.Count -gt 0) {
            return $matches[$matches.Count - 1].Value
        }
    }
    if (Test-Path $TunnelUrlFile) {
        return (Get-Content $TunnelUrlFile -Raw -ErrorAction SilentlyContinue).Trim()
    }
    return $null
}

Log-Message "=== AIOTA Always-On Keep-Alive Watchdog Started ==="

$iteration = 0
$consecutiveTunnelFailures = 0

try {
    while ((Get-Date) -lt $EndTime) {
        $iteration++
        [SleepUtil]::SetThreadExecutionState([SleepUtil]::ES_CONTINUOUS -bor [SleepUtil]::ES_SYSTEM_REQUIRED -bor [SleepUtil]::ES_AWAYMODE_REQUIRED) | Out-Null

        # 1. Verify AIOTA FastAPI Backend on port 8000 (must return service = 'AIOTA API')
        $aiotaAlive = $false
        $otherPort8000 = $false
        try {
            $res = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/health" -TimeoutSec 4 -ErrorAction Stop
            if ($res.service -eq "AIOTA API") {
                $aiotaAlive = $true
            } else {
                $otherPort8000 = $true
            }
        } catch {
            if (netstat -ano | Select-String -Pattern ":8000\s+.*LISTENING") {
                $otherPort8000 = $true
            }
        }

        if (-not $aiotaAlive) {
            if ($otherPort8000) {
                Log-Message "[WATCHDOG] Clearing non-AIOTA process on port 8000..."
                Stop-PortListener -Port 8000
                Start-Sleep -Seconds 1
            }
            Log-Message "[WATCHDOG] Starting AIOTA FastAPI Backend on port 8000..."
            Start-Process -FilePath $PythonExe -ArgumentList "-m uvicorn app.main:app --host 0.0.0.0 --port 8000" -WorkingDirectory $BackendDir -WindowStyle Hidden
            Start-Sleep -Seconds 4
        }

        # 2. Verify Vite Frontend LAN Dev Server on port 5173
        $viteAlive = $false
        try {
            $vres = Invoke-WebRequest -Uri "http://127.0.0.1:5173/" -TimeoutSec 3 -UseBasicParsing -ErrorAction Stop
            if ($vres.StatusCode -eq 200) { $viteAlive = $true }
        } catch {}

        if (-not $viteAlive -and (Test-Path "$NodeDir\node.exe")) {
            Log-Message "[WATCHDOG] Starting Vite LAN server on port 5173..."
            $viteCmd = "`$env:PATH = '$NodeDir;' + `$env:PATH; Set-Location '$FrontendDir'; npm run dev -- --host 0.0.0.0"
            Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile -WindowStyle Hidden -Command `"$viteCmd`"" -WorkingDirectory $FrontendDir -WindowStyle Hidden
            Start-Sleep -Seconds 3
        }

        # 3. Verify Cloudflare Tunnel process
        $cfProcess = Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue
        if (-not $cfProcess -and (Test-Path $CfExe)) {
            Log-Message "[WATCHDOG] Starting Cloudflare Quick Tunnel for port 8000..."
            if (Test-Path $CfLog) { Remove-Item $CfLog -Force -ErrorAction SilentlyContinue }
            Start-Process -FilePath $CfExe -ArgumentList "tunnel --url http://127.0.0.1:8000 --logfile `"$CfLog`"" -WorkingDirectory $RootDir -WindowStyle Hidden
            Start-Sleep -Seconds 12
            $consecutiveTunnelFailures = 0
            $newUrl = Get-ActiveTunnelUrl
            if ($newUrl) {
                Set-Content -Path $TunnelUrlFile -Value $newUrl -ErrorAction SilentlyContinue
                Log-Message "[TUNNEL LIVE] $newUrl"
            }
            Start-Sleep -Seconds 15
            continue
        }

        # 4. Keep-alive heartbeat ping to Cloudflare Tunnel (only restart after 4 consecutive real failures)
        $TunnelUrl = Get-ActiveTunnelUrl
        if ($TunnelUrl) {
            Set-Content -Path $TunnelUrlFile -Value $TunnelUrl -ErrorAction SilentlyContinue
            try {
                $tPing = Invoke-WebRequest -Uri "$TunnelUrl/api/health" -TimeoutSec 10 -UseBasicParsing -ErrorAction Stop
                if ($tPing.StatusCode -eq 200) {
                    $consecutiveTunnelFailures = 0
                    if ($iteration % 20 -eq 1) {
                        Log-Message "[HEARTBEAT OK] AIOTA Backend & Tunnel healthy -> $TunnelUrl"
                    }
                }
            } catch {
                $consecutiveTunnelFailures++
                if ($consecutiveTunnelFailures -ge 4) {
                    Log-Message "[TUNNEL PROBE] 4 consecutive failures for $TunnelUrl; restarting cloudflared..."
                    Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
                    $consecutiveTunnelFailures = 0
                }
            }
        }

        Start-Sleep -Seconds 15
    }
} finally {
    if ($mutex) {
        $mutex.ReleaseMutex()
        $mutex.Dispose()
    }
}
