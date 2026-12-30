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
    nodeCmd = ""
    nodePathFile = fso.BuildPath(scriptDir, ".node-path")
    If fso.FileExists(nodePathFile) Then
        On Error Resume Next
        Set tf = fso.OpenTextFile(nodePathFile, 1)
        savedNode = Trim(tf.ReadLine)
        tf.Close
        On Error GoTo 0
        If Len(savedNode) > 0 And fso.FileExists(savedNode) Then
            nodeCmd = Chr(34) & savedNode & Chr(34)
        End If
    End If

    If nodeCmd = "" Then
        pfNode = WshShell.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe")
        pf86Node = WshShell.ExpandEnvironmentStrings("%ProgramFiles(x86)%\nodejs\node.exe")
        localNode = WshShell.ExpandEnvironmentStrings("%LOCALAPPDATA%\Programs\nodejs\node.exe")
        nvmNode = WshShell.ExpandEnvironmentStrings("%NVM_SYMLINK%\node.exe")
        scoopNode = WshShell.ExpandEnvironmentStrings("%USERPROFILE%\scoop\apps\nodejs\current\node.exe")
        If fso.FileExists(pfNode) Then
            nodeCmd = Chr(34) & pfNode & Chr(34)
        ElseIf fso.FileExists(pf86Node) Then
            nodeCmd = Chr(34) & pf86Node & Chr(34)
        ElseIf fso.FileExists(localNode) Then
            nodeCmd = Chr(34) & localNode & Chr(34)
        ElseIf fso.FileExists(nvmNode) Then
            nodeCmd = Chr(34) & nvmNode & Chr(34)
        ElseIf fso.FileExists(scoopNode) Then
            nodeCmd = Chr(34) & scoopNode & Chr(34)
        Else
            nodeCmd = "node"
        End If
    End If

    WshShell.CurrentDirectory = scriptDir
    WshShell.Run nodeCmd & " " & Chr(34) & fso.BuildPath(scriptDir, "server\index.js") & Chr(34), 0, False
End If

Set WshShell = Nothing
Set fso = Nothing
