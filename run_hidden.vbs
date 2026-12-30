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
    nodeCmd = "node"
    pfNode = WshShell.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe")
    pf86Node = WshShell.ExpandEnvironmentStrings("%ProgramFiles(x86)%\nodejs\node.exe")
    localNode = WshShell.ExpandEnvironmentStrings("%LOCALAPPDATA%\Programs\nodejs\node.exe")
    If fso.FileExists(pfNode) Then
        nodeCmd = Chr(34) & pfNode & Chr(34)
    ElseIf fso.FileExists(pf86Node) Then
        nodeCmd = Chr(34) & pf86Node & Chr(34)
    ElseIf fso.FileExists(localNode) Then
        nodeCmd = Chr(34) & localNode & Chr(34)
    End If
    WshShell.CurrentDirectory = scriptDir
    WshShell.Run "cmd /c " & nodeCmd & " server\index.js", 0, False
End If

Set WshShell = Nothing
Set fso = Nothing
