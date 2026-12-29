Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "C:\Users\Aben1el\Desktop\remote-pc-control\dist"
WshShell.Run chr(34) & "C:\Users\Aben1el\Desktop\remote-pc-control\dist\index.exe" & Chr(34), 0
Set WshShell = Nothing