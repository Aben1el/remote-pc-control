Set fso = CreateObject("Scripting.FileSystemObject")
Set WshShell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
launcherPath = fso.BuildPath(scriptDir, "run_hidden.vbs")
startupFolder = WshShell.SpecialFolders("Startup")
shortcutPath = fso.BuildPath(startupFolder, "Relay.lnk")

Set shortcut = WshShell.CreateShortcut(shortcutPath)
shortcut.TargetPath = "wscript.exe"
shortcut.Arguments = Chr(34) & launcherPath & Chr(34)
shortcut.WorkingDirectory = scriptDir
shortcut.WindowStyle = 7
shortcut.Description = "Start Relay silently when PC turns on"
shortcut.Save

' Also start Relay silently right now (exits cleanly if already running)
WshShell.Run "wscript.exe " & Chr(34) & launcherPath & Chr(34), 0, False

MsgBox "Relay will now open silently in the background every time your PC turns on!", 64, "Relay"

Set shortcut = Nothing
Set WshShell = Nothing
Set fso = Nothing
