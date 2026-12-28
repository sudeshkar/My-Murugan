; Always install for the current user, without asking, so no administrator prompt appears.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; Remove the optional "Start with Windows" entry, but not when an upgrade replaces the old version.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.murugan.desktop"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "com.murugan.desktop"
    RMDir /r "$LOCALAPPDATA\murugan-desktop-updater"
  ${endIf}
!macroend
