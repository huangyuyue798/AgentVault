; AgentVault Windows 安装包 (NSIS)
; 用法: makensis.exe /DAPP_VERSION=x.y.z installer.nsi
!include "MUI2.nsh"

Name "AgentVault"
OutFile "AgentVault-Setup.exe"
Unicode True

; 应用版本与源目录（可由构建脚本传入）
!ifndef APP_VERSION
  !define APP_VERSION "1.0.0"
!endif
!ifndef APP_SRC
  !define APP_SRC "..\dist\AgentVault-win32"
!endif
!ifndef APP_ICON
  !define APP_ICON "..\AgentVault\assets\app.ico"
!endif
VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey /LANG=2052 "ProductName" "AgentVault"
VIAddVersionKey /LANG=2052 "FileDescription" "AgentVault Installer"
VIAddVersionKey /LANG=2052 "FileVersion" "${APP_VERSION}"

InstallDir "$PROGRAMFILES\AgentVault"
InstallDirRegKey HKCU "Software\AgentVault" "InstallDir"
RequestExecutionLevel admin

; ---------- 界面 ----------
!define MUI_ABORTWARNING
!define MUI_ICON "${APP_ICON}"
!define MUI_UNICON "${APP_ICON}"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\AgentVault.exe"
!define MUI_FINISHPAGE_RUN_TEXT "启动 AgentVault"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "SimpChinese"

; ---------- 安装 ----------
Section "Install" SEC01
  SetOutPath "$INSTDIR"
  ; 复制整个绿色版内容（exe、resources、资料库模板、工具脚本等）
  ; 排除重复的 electron.exe（AgentVault.exe 已是完整副本，可独立运行）
  File /r /x "electron.exe" /x "资料库" /x "下载.html" /x "一键下载.bat" /x "下载服务器.py" /x "agentvault-logo.png" "${APP_SRC}\*"

  ; 写注册表（安装路径与卸载信息）
  WriteRegStr HKCU "Software\AgentVault" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentVault" "DisplayName" "AgentVault"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentVault" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentVault" "DisplayIcon" '"$INSTDIR\AgentVault.exe",0'
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentVault" "Publisher" "AgentVault"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentVault" "DisplayVersion" "${APP_VERSION}"
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentVault" "NoModify" 1
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentVault" "NoRepair" 1
  WriteUninstaller "$INSTDIR\uninstall.exe"

  ; 桌面快捷方式
  CreateShortcut "$DESKTOP\AgentVault.lnk" "$INSTDIR\AgentVault.exe" "" "$INSTDIR\resources\app\assets\app.ico" 0
  ; 开始菜单快捷方式
  CreateDirectory "$SMPROGRAMS\AgentVault"
  CreateShortcut "$SMPROGRAMS\AgentVault\AgentVault.lnk" "$INSTDIR\AgentVault.exe" "" "$INSTDIR\resources\app\assets\app.ico" 0
  CreateShortcut "$SMPROGRAMS\AgentVault\卸载 AgentVault.lnk" "$INSTDIR\uninstall.exe" "" "" 0
SectionEnd

Section "Uninstall"
  Delete "$INSTDIR\uninstall.exe"
  RMDir /r "$INSTDIR"
  Delete "$DESKTOP\AgentVault.lnk"
  RMDir /r "$SMPROGRAMS\AgentVault"
  DeleteRegKey HKCU "Software\AgentVault"
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentVault"
SectionEnd
