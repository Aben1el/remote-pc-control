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
shortcut.Description = "Start Relay silently on Windows sign-in"
shortcut.Save

MsgBox "Relay has been added to Windows Startup!", 64, "Relay"

Set shortcut = Nothing
Set WshShell = Nothing
Set fso = Nothing
