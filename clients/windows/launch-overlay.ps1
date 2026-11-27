param(
    [string]$ServerUrl = "http://127.0.0.1:3456",
    [switch]$NoStartServer
)

$ErrorActionPreference = "Stop"

$WindowsClientDir = $PSScriptRoot
$RepoRoot = (Resolve-Path (Join-Path $WindowsClientDir "..\..")).Path
$CsprojPath = Join-Path $WindowsClientDir "SlotIntel.Windows.csproj"
$ServerScript = Join-Path $RepoRoot "packages\server-ui\src\server.js"
$HealthUrl = "$($ServerUrl.TrimEnd('/'))/api/health"

function Test-ServerHealth {
    param([string]$Url)
    try {
        $resp = Invoke-RestMethod -Uri $Url -Method Get -TimeoutSec 2
        return ($null -ne $resp)
    } catch {
        return $false
    }
}

$startedServer = $null
if (-not (Test-ServerHealth -Url $HealthUrl)) {
    if ($NoStartServer) {
        Write-Warning "SlotIntel server not reachable at $HealthUrl (-NoStartServer specified)."
    } elseif (Test-Path $ServerScript) {
        Write-Host "Starting @slot-intel/server-ui at $ServerUrl ..."
        $startedServer = Start-Process -FilePath "node" -ArgumentList "`"$ServerScript`"" -WorkingDirectory $RepoRoot -PassThru -WindowStyle Minimized
        $ready = $false
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 500
            if (Test-ServerHealth -Url $HealthUrl) {
                $ready = $true
                break
            }
        }
        if ($ready) {
            Write-Host "Server ready at $ServerUrl (PID $($startedServer.Id))."
        } else {
            Write-Warning "Server started (PID $($startedServer.Id)) but /api/health did not respond within 10s; overlay will retry automatically."
        }
    } else {
        Write-Warning "Server script not found at $ServerScript; launching overlay in standalone retry mode."
    }
} else {
    Write-Host "Connected to running @slot-intel/server-ui at $ServerUrl."
}

Write-Host "Launching SlotIntel Windows Floating Overlay..."
dotnet run --project "$CsprojPath" -- --server "$ServerUrl"
