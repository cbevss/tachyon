; Removing Tachyon must not leave its Windows changes behind with nothing to undo them.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION "Put back the Windows settings Tachyon changed?$\r$\n$\r$\nYes: undo every optimization, then remove Tachyon.$\r$\nNo: remove Tachyon and keep the optimizations." /SD IDYES IDNO tachyonKeep
      DetailPrint "Putting your Windows settings back..."
      ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --uninstall-cleanup'
      Goto tachyonCleaned
    tachyonKeep:
      ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --uninstall-cleanup --keep-tweaks'
    tachyonCleaned:
  ${endIf}
!macroend
