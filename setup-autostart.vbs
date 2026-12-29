Set fso = CreateObject("Scripting.FileSystemObject")
Set WshShell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
launcherPath = fso.BuildPath(scriptDir, "run_hidden.vbs")
startupFolder = WshShell.SpecialFolders("Startup")
shortcutPath = fso.BuildPath(startupFolder, "PC Command Center.lnk")

Set shortcut = WshShell.CreateShortcut(shortcutPath)
shortcut.TargetPath = "wscript.exe"
shortcut.Arguments = Chr(34) & launcherPath & Chr(34)
shortcut.WorkingDirectory = scriptDir
shortcut.Description = "Start PC Command Center silently on Windows sign-in"
shortcut.Save

MsgBox "PC Command Center has been added to Windows Startup!", 64, "PC Command Center"

Set shortcut = Nothing
Set WshShell = Nothing
Set fso = Nothing
