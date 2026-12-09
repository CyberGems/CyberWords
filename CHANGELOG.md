# Changelog

All notable changes to CyberWords. English and Spanish entries cover the same changes.

## [0.2.1] - 2026-12-09

### 🇺🇸 English

- Added a three-step first-run guide to choose the interface language, theme, accent tint, source and target languages, shortcuts and click capture. It can be reopened from About.
- The interface, tray menu and installer language selector now ship in English, Spanish, German, French, Italian and Brazilian Portuguese, with system language detection.
- Added seven accent tints for the CyberWords and Light faces. Gray stays neutral by design and System still follows Windows.
- Rebuilt the tray menu inside the panel with search, history, settings, pin control, a real update notice button and a shortcut to the Windows 10 tray icon list. The misleading cursor-lookup row is gone.
- Added an animated tray-pin walkthrough on first run and tightened the pin popup layout and auto-sizing.
- Made panel pinning and hide-on-blur consistent, with the pin state remembered in app settings.
- Gave every titlebar button a keyboard shortcut and set the lookup and search shortcuts to the suite defaults.
- Raised the interface type scale, improved secondary-text contrast on both dark faces and the Light face, and cleaned up spacing and hover states.
- Replaced the app icon with the full-resolution CyberGems mark and removed icon sets the app never builds.
- Pronunciation now follows the Google Translate switch. With that source off, Windows voices are used and no audio request is sent.
- Expanded the Donate section with PayPal and cryptocurrency options, including Dogecoin.
- Updated the READMEs, privacy and AI disclosure documents, and installer documentation for the six languages, shortcuts and release build requirements.

### 🇪🇸 Español

- Añadimos una guía de primer arranque en tres pasos para elegir idioma de interfaz, tema, tinte de acento, idiomas de origen y destino, atajos y captura con clic. Puede reabrirse desde Acerca de.
- La interfaz, el menú de bandeja y el selector de idioma del instalador están disponibles en inglés, español, alemán, francés, italiano y portugués de Brasil, con detección del idioma del sistema.
- Añadimos siete tintes de acento para las caras CyberWords y Claro. Gris sigue siendo neutral por diseño y Sistema continúa siguiendo a Windows.
- Rehicimos el menú de bandeja dentro del panel con búsqueda, historial, ajustes, control de fijado, un botón real de aviso de actualización y un acceso a la lista de iconos de bandeja de Windows 10. Quitamos la fila engañosa de búsqueda bajo el cursor.
- Añadimos una guía animada para fijar en la bandeja en el primer arranque y ajustamos el diseño y tamaño del desplegable de fijado.
- Unificamos el comportamiento de fijar el panel y ocultarlo al perder el foco, y guardamos el estado de fijado en los ajustes.
- Dimos atajo de teclado a cada botón de la barra de título y pusimos los atajos de búsqueda y captura en los valores del conjunto.
- Subimos la escala tipográfica, mejoramos el contraste del texto secundario en las dos caras oscuras y en Claro, y limpiamos espaciados y estados de hover.
- Sustituimos el icono de la app por la marca CyberGems a resolución completa y eliminamos conjuntos de iconos que la app nunca compila.
- La pronunciación sigue ahora el interruptor de Google Translate. Con esa fuente desactivada se usan voces de Windows y no se envía ninguna petición de audio.
- Ampliamos la sección de donaciones con PayPal y opciones de criptomonedas, incluido Dogecoin.
- Actualizamos los README, los documentos de privacidad y divulgación de IA y la documentación del instalador para los seis idiomas, los atajos y los requisitos de compilación de versión.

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
