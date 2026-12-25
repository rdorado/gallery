; Gallery Windows Portable Executable Wrapper (NSIS)
; Produces a single-file portable .exe that runs without installation or dev tools.
; Extracts once per version to %LOCALAPPDATA%\Gallery-Portable\<version> and launches gallery.exe.
; Persistent user data (SQLite DB, thumbnail cache, images) is stored in %APPDATA%\Gallery.

Unicode true
SetCompressor /SOLID lzma

!ifndef APP_VERSION
  !error "APP_VERSION must be defined (e.g., -DAPP_VERSION=1.0.0)"
!endif
!ifndef APP_VI_VERSION
  !error "APP_VI_VERSION must be defined (4-part numeric version, e.g., -DAPP_VI_VERSION=1.0.0.0)"
!endif
!ifndef STAGE_DIR
  !error "STAGE_DIR must be defined (path to out/Gallery-win32-x64)"
!endif
!ifndef OUT_FILE
  !error "OUT_FILE must be defined (output portable .exe path)"
!endif
!ifndef ICON_FILE
  !error "ICON_FILE must be defined (path to resources/gallery.ico)"
!endif

!define APP_NAME "Gallery"
!define APP_PUBLISHER "Ruben Dorado"
!define APP_EXE "gallery.exe"
!define STAMP_FILE ".gallery-portable-ready"

!include "FileFunc.nsh"
!include "LogicLib.nsh"

Name "${APP_NAME} Portable ${APP_VERSION}"
OutFile "${OUT_FILE}"
Icon "${ICON_FILE}"
InstallDir "$LOCALAPPDATA\Gallery-Portable\${APP_VERSION}"
RequestExecutionLevel user
SetShellVarContext current
AutoCloseWindow true
ShowInstDetails nevershow
XPStyle on

VIProductVersion "${APP_VI_VERSION}"
VIAddVersionKey /LANG=1033 "ProductName" "${APP_NAME} Portable"
VIAddVersionKey /LANG=1033 "CompanyName" "${APP_PUBLISHER}"
VIAddVersionKey /LANG=1033 "FileDescription" "${APP_NAME} Portable Desktop Application"
VIAddVersionKey /LANG=1033 "FileVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=1033 "ProductVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=1033 "OriginalFilename" "${APP_NAME}-${APP_VERSION}-Portable.exe"

Function .onInit
  SetShellVarContext current
  IfFileExists "$INSTDIR\${STAMP_FILE}" 0 needExtract
  IfFileExists "$INSTDIR\${APP_EXE}" 0 needExtract
    ; Already extracted for this version: launch silently and instantly
    SetSilent silent
    Return
  needExtract:
    ; Show extraction progress bar on first launch of this version
    SetSilent normal
FunctionEnd

Section "Extract and Launch"
  SetShellVarContext current

  ${If} ${FileExists} "$INSTDIR\${STAMP_FILE}"
  ${AndIf} ${FileExists} "$INSTDIR\${APP_EXE}"
    Goto launchApp
  ${EndIf}

  RMDir /r "$INSTDIR"
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File /r "${STAGE_DIR}\*.*"

  FileOpen $1 "$INSTDIR\${STAMP_FILE}" w
  FileWrite $1 "${APP_VERSION}"
  FileClose $1

  launchApp:
    ${GetParameters} $0
    SetOutPath "$INSTDIR"
    Exec '"$INSTDIR\${APP_EXE}" $0'
SectionEnd
