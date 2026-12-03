Set WshShell = CreateObject("WScript.Shell")
WshShell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""c:\Users\Asus\Downloads\AIOTA_Smart_Home\watchdog_5days.ps1""", 0, False
