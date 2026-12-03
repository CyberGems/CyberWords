; CyberWords - NSIS installer hooks
;
; Only the language dialog line lives here today. Tauri's NSIS template never
; ships one, and `MUI_LANGDLL_INFO` is the label under the dialog title.

!ifndef CYBERWORDS_INSTALLER_NSH
!define CYBERWORDS_INSTALLER_NSH

; The installer language dialog. MUI defaults the title to "Installer
; Language" and the text to a single English line, so both are set here
; for every shipped locale. The text uses two lines because LangDLL
; reserves a 140x27 box above the dropdown and draws at its top, which
; leaves a visible gap with one short line.
LangString CYBERWORDS_LANGDLL_TITLE 1033 "CyberWords Setup"
LangString CYBERWORDS_LANGDLL_TITLE 1031 "CyberWords-Installation"
LangString CYBERWORDS_LANGDLL_TITLE 1036 "Installation de CyberWords"
LangString CYBERWORDS_LANGDLL_TITLE 1040 "Installazione di CyberWords"
LangString CYBERWORDS_LANGDLL_TITLE 1046 "Instalador do CyberWords"
LangString CYBERWORDS_LANGDLL_TITLE 1034 "Instalador de CyberWords"
!define MUI_LANGDLL_WINDOWTITLE "$(CYBERWORDS_LANGDLL_TITLE)"

LangString CYBERWORDS_LANGDLL_INFO 1033 "Select the installer language.$\r$\nIt applies to the installer only."
LangString CYBERWORDS_LANGDLL_INFO 1031 "Wählen Sie die Sprache des Installers.$\r$\nSie gilt nur für den Installer."
LangString CYBERWORDS_LANGDLL_INFO 1036 "Choisissez la langue de l'installateur.$\r$\nElle s'applique uniquement à l'installateur."
LangString CYBERWORDS_LANGDLL_INFO 1040 "Scegli la lingua del programma di installazione.$\r$\nVale solo per il programma di installazione."
LangString CYBERWORDS_LANGDLL_INFO 1046 "Selecione o idioma do instalador.$\r$\nAplica-se apenas ao instalador."
LangString CYBERWORDS_LANGDLL_INFO 1034 "Selecciona el idioma del instalador.$\r$\nSolo se aplica al instalador."
!define MUI_LANGDLL_INFO "$(CYBERWORDS_LANGDLL_INFO)"

!endif ; CYBERWORDS_INSTALLER_NSH
