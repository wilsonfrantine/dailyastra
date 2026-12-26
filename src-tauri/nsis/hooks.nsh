; DailyAstra NSIS lifecycle hooks — clean zero-residue uninstall.
; Guarded by $UpdateMode <> 1 so installer upgrades keep user data intact.

!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    ; Restaura o papel de parede/estilo original (se ainda for do DailyAstra)
    ; e remove a tarefa agendada DailyAstraDailySync antes de apagar o executável.
    ${If} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
      nsExec::ExecToLog '"$INSTDIR\${MAINBINARYNAME}.exe" --uninstall-cleanup'
    ${ElseIf} ${FileExists} "$INSTDIR\dailyastra.exe"
      nsExec::ExecToLog '"$INSTDIR\dailyastra.exe" --uninstall-cleanup'
    ${EndIf}
    ; Fallback defensivo caso o executável não consiga remover a tarefa.
    nsExec::ExecToLog 'schtasks /Delete /TN "DailyAstraDailySync" /F'
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    ; Remove integralmente a pasta única de dados (política, snapshot original, cache e WebView2).
    RMDir /r "$LOCALAPPDATA\com.wilsonfrantine.dailyastra"
  ${EndIf}
!macroend
