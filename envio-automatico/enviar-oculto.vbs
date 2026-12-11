' Corre o enviar-excel.ps1 sem abrir nenhuma janela (usado pela tarefa agendada).
Set fso = CreateObject("Scripting.FileSystemObject")
pasta = fso.GetParentFolderName(WScript.ScriptFullName)
CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & pasta & "\enviar-excel.ps1""", 0, False
