; CyberWords - NSIS installer hooks
;
; Only the language dialog line lives here today. Tauri's NSIS template never
; ships one, and `MUI_LANGDLL_INFO` is the label under the dialog title.

!ifndef CYBERWORDS_INSTALLER_NSH
!define CYBERWORDS_INSTALLER_NSH

; The language dialog's informational line. `MUI_LANGDLL_DISPLAY` runs from
; `.onInit`, after this file is included, and reads `MUI_LANGDLL_INFO`. LangDLL
; draws it on one line, so it has to stay short. It names the scope because the
; app keeps its own language setting and this choice only covers the wizard.
LangString CYBERWORDS_LANGDLL_INFO 1033 "Applies to the installer only"
LangString CYBERWORDS_LANGDLL_INFO 1034 "Solo se aplica al instalador"
LangString CYBERWORDS_LANGDLL_INFO 1031 "Gilt nur für den Installer"
LangString CYBERWORDS_LANGDLL_INFO 1036 "S'applique uniquement à l'installateur"
LangString CYBERWORDS_LANGDLL_INFO 1040 "Vale solo per il programma di installazione"
LangString CYBERWORDS_LANGDLL_INFO 1046 "Aplica-se apenas ao instalador"
!define MUI_LANGDLL_INFO "$(CYBERWORDS_LANGDLL_INFO)"

!endif ; CYBERWORDS_INSTALLER_NSH
