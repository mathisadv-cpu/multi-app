; L'app s'appelait « Multi App » jusqu'à la 1.9.0. Windows range les apps par nom : sans ces étapes,
; la mise à jour créerait une deuxième app à côté de l'ancienne.
!ifndef OLDNAME
  !define OLDNAME "Multi App"
!endif
!define OLDKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${OLDNAME}"
!define RUNKEY "Software\Microsoft\Windows\CurrentVersion\Run"

!macro NSIS_HOOK_PREINSTALL
  ; Garder l'ancien dossier : les raccourcis et l'épingle de la barre des tâches continuent de marcher.
  ReadRegStr $R8 HKCU "${OLDKEY}" "UninstallString"
  ${If} $R8 != ""
    StrCpy $R8 $R8 -1 1
    ${GetParent} $R8 $R8
    ${If} ${FileExists} "$R8\${MAINBINARYNAME}.exe"
      StrCpy $R9 $INSTDIR
      StrCpy $INSTDIR $R8
      SetOutPath $INSTDIR
      ${If} $R9 != $INSTDIR
        RMDir $R9 ; créé juste avant par l'installateur, et vide
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro RENAME_SHORTCUT folder
  ${If} ${FileExists} "${folder}\${OLDNAME}.lnk"
    !insertmacro IsShortcutTarget "${folder}\${OLDNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $R9
    ${If} $R9 = 1
      ${If} ${FileExists} "${folder}\${PRODUCTNAME}.lnk"
        Delete "${folder}\${OLDNAME}.lnk"
      ${Else}
        Rename "${folder}\${OLDNAME}.lnk" "${folder}\${PRODUCTNAME}.lnk"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ReadRegStr $R8 HKCU "${OLDKEY}" "UninstallString"
  ${If} $R8 == "$\"$INSTDIR\uninstall.exe$\""
    !insertmacro RENAME_SHORTCUT "$SMPROGRAMS"
    !insertmacro RENAME_SHORTCUT "$DESKTOP"
    ; Lancement avec Windows
    ReadRegStr $R9 HKCU "${RUNKEY}" "${OLDNAME}"
    ${If} $R9 != ""
      WriteRegStr HKCU "${RUNKEY}" "${PRODUCTNAME}" $R9
      DeleteRegValue HKCU "${RUNKEY}" "${OLDNAME}"
    ${EndIf}
    DeleteRegKey HKCU "${OLDKEY}"
    DeleteRegKey HKCU "Software\${OLDNAME}\${OLDNAME}"
    DeleteRegKey /ifempty HKCU "Software\${OLDNAME}"
  ${EndIf}
!macroend
