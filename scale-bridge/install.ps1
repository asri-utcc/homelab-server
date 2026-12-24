# Installs the S400 scale bridge for the current user on a Windows worker.
# Expects s400_bridge.py and bridge-token.txt already in $Dir.
$ErrorActionPreference = 'Stop'
$Dir = Join-Path $env:LOCALAPPDATA 'HomelabScale'
$Py = (Get-Command python).Source
if (-not (Test-Path "$Dir\venv\Scripts\pythonw.exe")) { & $Py -m venv "$Dir\venv" }
& "$Dir\venv\Scripts\python.exe" -m pip install --quiet --disable-pip-version-check 'bleak>=0.22,<1'
& "$Dir\venv\Scripts\python.exe" -c "import bleak; print('bleak', bleak.__name__)"

$Task = 'HomelabScaleBridge'
$action = New-ScheduledTaskAction -Execute "$Dir\venv\Scripts\pythonw.exe" -Argument "`"$Dir\s400_bridge.py`"" -WorkingDirectory $Dir
# logon + every 5 min: IgnoreNew means it only starts when not already running
$t1 = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$t2 = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
$set = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $Task -Action $action -Trigger $t1, $t2 -Settings $set -Principal $principal -Force | Out-Null
Stop-ScheduledTask -TaskName $Task -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='pythonw.exe'" | Where-Object { $_.CommandLine -like '*s400_bridge.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-ScheduledTask -TaskName $Task
Start-Sleep -Seconds 8
Get-ScheduledTask -TaskName $Task | Select-Object TaskName, State | Format-Table -AutoSize | Out-String
Get-CimInstance Win32_Process -Filter "Name='pythonw.exe'" | Where-Object { $_.CommandLine -like '*s400_bridge.py*' } | Select-Object ProcessId | Format-Table | Out-String
if (Test-Path "$Dir\bridge.log") { Get-Content "$Dir\bridge.log" -Tail 8 }
