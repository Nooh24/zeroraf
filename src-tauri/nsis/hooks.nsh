; What people see outside the app: the shortcut names, their icon and the entry
; in Windows' installed apps. The product name stays ZERORAF inside the
; installer (install folder and registry keys), so an update replaces the
; installed copy instead of adding a second one.
!ifndef SHOWN_NAME
  !define SHOWN_NAME "ARCADE N&H"
!endif
; An icon file of its own, under a new name: Windows keeps showing the picture
; it remembers for a path, even when the picture is new. So a new logo needs a
; new name here, and the name it replaces goes to SHOWN_ICON_OLD.
!define SHOWN_ICON "ARCADE-NH-2.ico"
!define SHOWN_ICON_OLD "ARCADE-NH.ico"

; Where Windows keeps the shortcuts pinned to the taskbar.
!define SHOWN_TASKBAR "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"

!macro SHOWN_SHORTCUT_CREATE dir
  CreateShortcut "${dir}\${SHOWN_NAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe" "" "$INSTDIR\${SHOWN_ICON}" 0
  !insertmacro SetLnkAppUserModelId "${dir}\${SHOWN_NAME}.lnk"
!macroend

; Only touches shortcuts that open this copy of the app. One the user removed
; is not brought back by an update.
!macro SHOWN_SHORTCUT_UPDATE dir
  !insertmacro IsShortcutTarget "${dir}\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
  Pop $ShortcutTargetMatches
  ${If} $ShortcutTargetMatches = 1
    Delete "${dir}\${PRODUCTNAME}.lnk"
    !insertmacro SHOWN_SHORTCUT_CREATE "${dir}"
  ${EndIf}
!macroend

; A shortcut that opens this copy of the app gets the new icon where it is.
!macro SHOWN_SHORTCUT_ICON file
  !insertmacro IsShortcutTarget "${file}" "$INSTDIR\${MAINBINARYNAME}.exe"
  Pop $ShortcutTargetMatches
  ${If} $ShortcutTargetMatches = 1
    CreateShortcut "${file}" "$INSTDIR\${MAINBINARYNAME}.exe" "" "$INSTDIR\${SHOWN_ICON}" 0
    !insertmacro SetLnkAppUserModelId "${file}"
  ${EndIf}
!macroend

!macro SHOWN_SHORTCUT_DELETE dir
  !insertmacro IsShortcutTarget "${dir}\${SHOWN_NAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
  Pop $ShortcutTargetMatches
  ${If} $ShortcutTargetMatches = 1
    !insertmacro UnpinShortcut "${dir}\${SHOWN_NAME}.lnk"
    Delete "${dir}\${SHOWN_NAME}.lnk"
  ${EndIf}
!macroend

; SHCNE_ASSOCCHANGED: Windows reads the icons again.
!macro SHOWN_ICONS_REFRESH
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)'
!macroend

!macro NSIS_HOOK_PREFINISHPAGE
  ; The window title ("&&" shows one "&").
  Name "${SHOWN_NAME}" "ARCADE N&&H"
  ; The "create desktop shortcut" box on the last page.
  !undef MUI_FINISHPAGE_SHOWREADME_FUNCTION
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION ShownDesktopShortcut
  Function ShownDesktopShortcut
    !insertmacro SHOWN_SHORTCUT_CREATE "$DESKTOP"
  FunctionEnd
!macroend

!macro NSIS_HOOK_POSTINSTALL
  File "/oname=${SHOWN_ICON}" "${TAURIDIR}\icons\icon.ico"
  ; Shortcuts copied elsewhere still point at the old file: same picture there.
  ${If} ${FileExists} "$INSTDIR\${SHOWN_ICON_OLD}"
    File "/oname=${SHOWN_ICON_OLD}" "${TAURIDIR}\icons\icon.ico"
  ${EndIf}
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayName" "${SHOWN_NAME}"
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\${SHOWN_ICON}"
  !insertmacro SHOWN_SHORTCUT_UPDATE "$SMPROGRAMS"
  !insertmacro SHOWN_SHORTCUT_UPDATE "$DESKTOP"
  !insertmacro SHOWN_SHORTCUT_ICON "$SMPROGRAMS\${SHOWN_NAME}.lnk"
  !insertmacro SHOWN_SHORTCUT_ICON "$DESKTOP\${SHOWN_NAME}.lnk"
  !insertmacro SHOWN_SHORTCUT_ICON "${SHOWN_TASKBAR}\${SHOWN_NAME}.lnk"
  !insertmacro SHOWN_SHORTCUT_ICON "${SHOWN_TASKBAR}\${PRODUCTNAME}.lnk"
  !insertmacro SHOWN_ICONS_REFRESH
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$INSTDIR\${SHOWN_ICON}"
  Delete "$INSTDIR\${SHOWN_ICON_OLD}"
  RMDir "$INSTDIR"
  ${If} $UpdateMode <> 1
    !insertmacro SHOWN_SHORTCUT_DELETE "$SMPROGRAMS"
    !insertmacro SHOWN_SHORTCUT_DELETE "$DESKTOP"
  ${EndIf}
!macroend
