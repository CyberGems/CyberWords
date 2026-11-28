# Changelog

All notable changes to CyberWords. English and Spanish entries cover the same changes.

## [0.1.0] - 2026-11-28

### 🇺🇸 English

- Initial release: capture the word under the mouse cursor in any Windows application.
- Three-route capture cascade: UI Automation text ranges, classic Win32 edit controls through EM_CHARFROMPOS, and MSAA as a last resort.
- Borderless always-on-top panel placed next to the cursor, flipped at monitor edges, without stealing focus.
- Global shortcuts to capture under the cursor and to open the search panel, both configurable.
- Dictionary card with part of speech, candidate translations, reverse translations, definitions and examples.
- Synonyms and antonyms from Datamuse, definitions from Free Dictionary API and Wiktionary, translation from Google Translate with MyMemory as fallback.
- Local SQLite cache (30 days) and searchable history with saved words.
- Three themes (CyberWords, Gray, Light) plus System, in English and Spanish.
- Settings to enable or disable each source, with the unofficial Google endpoint labelled as such.
- Portable build through the `portable` Cargo feature.

### 🇪🇸 Español

- Versión inicial: captura la palabra bajo el cursor del ratón en cualquier aplicación de Windows.
- Cascada de captura con tres vías: rangos de texto de UI Automation, controles Win32 clásicos mediante EM_CHARFROMPOS y MSAA como último recurso.
- Panel sin bordes y siempre visible colocado junto al cursor, que se voltea en los bordes del monitor y no roba el foco.
- Atajos globales para capturar bajo el cursor y para abrir el panel de búsqueda, ambos configurables.
- Ficha de diccionario con categoría gramatical, traducciones candidatas, traducciones inversas, definiciones y ejemplos.
- Sinónimos y antónimos de Datamuse, definiciones de Free Dictionary API y Wiktionary, traducción de Google Translate con MyMemory como respaldo.
- Caché SQLite local (30 días) e historial buscable con palabras guardadas.
- Tres temas (CyberWords, Gris, Claro) más Sistema, en inglés y español.
- Ajustes para activar o desactivar cada fuente, con el endpoint no oficial de Google etiquetado como tal.
- Compilación portable mediante la feature de Cargo `portable`.
