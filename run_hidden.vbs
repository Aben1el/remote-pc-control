Set fso = CreateObject("Scripting.FileSystemObject")
Set WshShell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
distExe = fso.BuildPath(scriptDir, "dist\index.exe")
localExe = fso.BuildPath(scriptDir, "index.exe")

If fso.FileExists(distExe) Then
    WshShell.CurrentDirectory = fso.BuildPath(scriptDir, "dist")
    WshShell.Run Chr(34) & distExe & Chr(34), 0, False
ElseIf fso.FileExists(localExe) Then
    WshShell.CurrentDirectory = scriptDir
    WshShell.Run Chr(34) & localExe & Chr(34), 0, False
Else
    WshShell.CurrentDirectory = scriptDir
    WshShell.Run "cmd /c node server\index.js", 0, False
End If

Set WshShell = Nothing
Set fso = Nothing
