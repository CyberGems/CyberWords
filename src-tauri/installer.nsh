; CyberWords - NSIS installer hooks
;
; Only the language dialog line lives here today. Tauri's NSIS template never
; ships one, and `MUI_LANGDLL_INFO` is the label under the dialog title.

!ifndef CYBERWORDS_INSTALLER_NSH
!define CYBERWORDS_INSTALLER_NSH

; The dialog title is a fixed literal, not a LangString: NSIS resolves
; `$(Name)` once when the installer starts and caches it, so a translated
; title would keep the launch language even after a choice in this dialog.
!define MUI_LANGDLL_WINDOWTITLE "CyberWords"

LangString CYBERWORDS_LANGDLL_INFO 1033 "Select the installer language.$\r$\nIt applies to the installer only."
LangString CYBERWORDS_LANGDLL_INFO 1031 "Wählen Sie die Sprache des Installers.$\r$\nSie gilt nur für den Installer."
LangString CYBERWORDS_LANGDLL_INFO 1036 "Choisissez la langue de l'installateur.$\r$\nElle s'applique uniquement à l'installateur."
LangString CYBERWORDS_LANGDLL_INFO 1040 "Scegli la lingua del programma di installazione.$\r$\nVale solo per il programma di installazione."
LangString CYBERWORDS_LANGDLL_INFO 1046 "Selecione o idioma do instalador.$\r$\nAplica-se apenas ao instalador."
LangString CYBERWORDS_LANGDLL_INFO 1034 "Selecciona el idioma del instalador.$\r$\nSolo se aplica al instalador."
!define MUI_LANGDLL_INFO "$(CYBERWORDS_LANGDLL_INFO)"

!endif ; CYBERWORDS_INSTALLER_NSH
