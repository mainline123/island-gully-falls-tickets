@echo off
cd /d "%~dp0"
echo Island Gully Falls - local sandbox only
echo 1. Administrator dashboard
echo 2. Entrance scanner
choice /c 12 /n /m "Select 1 or 2: "
set "IGF_ROLE=admin"
if errorlevel 2 set "IGF_ROLE=gate"
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $role=$env:IGF_ROLE; $url='http://127.0.0.1:4782/'+$role; if(!(Get-NetTCPConnection -LocalPort 4782 -State Listen -ErrorAction SilentlyContinue)){ Start-Process node.exe -ArgumentList 'server.js' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden; Start-Sleep 2 }; $c=Get-Content -Raw ($HOME+'\.igf-test\'+$role+'.json') | ConvertFrom-Json; $secret=ConvertTo-SecureString $c.sealed; $acct=New-Object System.Management.Automation.PSCredential($c.email,$secret); Add-Type -AssemblyName System.Windows.Forms; $f=New-Object System.Windows.Forms.Form; $f.Text='IGF sandbox - '+$role; $f.Width=480; $f.Height=240; $f.StartPosition='CenterScreen'; $f.TopMost=$true; function Add-Field($title,$value,$top){$label=New-Object System.Windows.Forms.Label; $label.Text=$title; $label.SetBounds(15,$top,425,23); $f.Controls.Add($label); $box=New-Object System.Windows.Forms.TextBox; $box.SetBounds(15,($top+23),420,25); $box.ReadOnly=$true; $box.Text=$value; $box.Add_Click({$this.SelectAll()}); $f.Controls.Add($box)}; Add-Field 'Test email - select and copy' $c.email 15; Add-Field 'Private test password - close this window after sign-in' $acct.GetNetworkCredential().Password 92; Start-Process $url; $f.ShowDialog() | Out-Null"
if errorlevel 1 pause
