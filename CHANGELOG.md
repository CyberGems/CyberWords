# Changelog

All notable changes to CyberWords. English and Spanish entries cover the same changes.

## [0.4.0] - 2026-12-28

### 🇺🇸 English

- Added a dedicated About view, opened from Settings, the panel Help menu and the tray Help flyout, with adaptive branding, version, license, update status, featured suite apps, quick setup access, footer links and copyable diagnostics.
- Redesigned the tray menu as a glass card with side flyouts for Help and More from CyberGems, a clickable brand header, official suite app rows, chord keycaps, a pin check mark, a red exit row and a setting to hide suite recommendations.
- Aligned the panel and tray Help menus with the suite order and labels, adding diagnostics, website, donate and star entries and renaming the welcome guide to Quick setup in all six languages.
- Made text-field context menus keyboard accessible: focus lands on the first enabled action, arrows, Home and End navigate, Escape restores focus, and Ctrl+Z/Y/X/C/V/A work through the shared undo stack.
- Standardized the search field highlight across lookup, settings, history and shortcut search, with an accent icon, animated underline, accent caret, reduced-motion support and a clear button.
- Translated backend errors and provider notices in all six languages and surfaced global shortcut registration status in Settings.
- Cleaned Wiktionary HTML, style, script, comment and entity artifacts from definitions and routed definitions by Google's detected language.
- Fixed classic edit capture offset, limited the cache to complete lookups, layered Escape so it closes only the open menu or dialog, built windows after shared state, and made settings saves partial and synchronized with backend changes.
- Stabilized tray menu geometry: fixed window and anchored card while flyouts swap, fit for narrow work areas, right-pointing chevrons, and readable white text on pin tip buttons.
- Validated and normalized settings, profiles, shortcuts, history limits and window sizes; backed up corrupt settings before resetting them; kept existing global shortcuts on duplicate or invalid saves; stopped logging captured words.
- Moved SQLite and clipboard work off the async runtime, made migrations and cache pruning atomic with a busy timeout, and bounded provider JSON, pronunciation audio and the shared HTTP client.
- Serialized settings saves with failure rollback, discarded stale history results, and tracked pronunciation per clip with a backend completion event.
- Fixed keyboard and screen-reader behavior: printable keys and Space no longer switch views on focused controls, loading and errors are announced, language selects are labelled, and the history delete button shows on focus.
- Pinned all GitHub Actions references by commit SHA across workflows, added build provenance attestations and SBOM publication, and guarded those release protections.

### 🇪🇸 Español

- Añadimos una vista Acerca de dedicada, abierta desde Ajustes, el menú Ayuda del panel y el submenú Ayuda de la bandeja, con marca adaptativa, versión, licencia, estado de actualizaciones, aplicaciones destacadas del conjunto, acceso a la configuración rápida, enlaces en el pie y diagnóstico copiable.
- Rediseñamos el menú de bandeja como una tarjeta de cristal con submenús laterales para Ayuda y Más de CyberGems, cabecera de marca pulsable, filas con las apps oficiales del conjunto, teclas de atajo, marca de verificación en la fila fijada, fila roja de salida y un ajuste para ocultar las recomendaciones del conjunto.
- Alineamos los menús Ayuda del panel y de la bandeja con el orden y las etiquetas del conjunto, añadimos diagnóstico, web, donación y estrella, y renombramos la guía de bienvenida como Configuración rápida en los seis idiomas.
- Hicimos accesibles por teclado los menús contextuales de campos de texto: el foco entra en la primera acción habilitada, las flechas, Inicio y Fin navegan, Escape devuelve el foco y Ctrl+Z/Y/X/C/V/A funcionan con la pila de deshacer compartida.
- Unificamos el resaltado de los campos de búsqueda en búsqueda, ajustes, historial y hoja de atajos, con icono y cursor de acento, subrayado animado, soporte de movimiento reducido y botón de limpiar.
- Traducimos los errores del backend y los avisos de proveedores a los seis idiomas y mostramos en Ajustes el estado de registro de los atajos globales.
- Limpiamos restos de HTML, estilos, scripts, comentarios y entidades de Wiktionary en las definiciones y enrutamos las definiciones según el idioma detectado por Google.
- Corregimos el desplazamiento en la captura de controles de edición clásicos, limitamos la caché a búsquedas completas, hicimos que Escape cierre solo el menú o diálogo abierto, creamos las ventanas después del estado compartido y enviamos guardados parciales de ajustes sincronizados con el backend.
- Estabilizamos la geometría del menú de bandeja: ventana fija y tarjeta anclada mientras se cambian los submenús, encaje en áreas estrechas, chevrones hacia la derecha y texto blanco legible en los botones del aviso de fijar.
- Validamos y normalizamos ajustes, perfiles, atajos, límites de historial y tamaños de ventana; respaldamos los ajustes corruptos antes de restablecerlos; conservamos los atajos globales existentes ante guardados duplicados o inválidos y dejamos de registrar las palabras capturadas.
- Sacamos el trabajo de SQLite y portapapeles del runtime asíncrono, hicimos atómicas las migraciones y la poda de caché con un tiempo de espera ocupado, y acotamos el JSON de proveedores, el audio de pronunciación y el cliente HTTP compartido.
- Serializamos los guardados de ajustes con reversión ante fallos, descartamos resultados obsoletos del historial y seguimos la pronunciación por clip con un evento de finalización del backend.
- Corregimos el comportamiento de teclado y lector de pantalla: las teclas imprimibles y Espacio ya no cambian de vista con controles enfocados, la carga y los errores se anuncian, los selectores de idioma tienen nombre accesible y el botón de borrar del historial se ve al recibir foco.
- Fijamos todas las referencias de GitHub Actions por SHA de commit en los workflows, añadimos atestaciones de procedencia de compilación y publicación de SBOM, y protegimos esas garantías con una guarda.

## [0.3.0] - 2026-12-23

### 🇺🇸 English

- Settings has a pinned search field that filters every section in place across labels, hints, options and section titles, focuses with `Ctrl+F`, shows a localized result count and empty state, and clears a query with `Escape` before leaving the view.
- Added a searchable keyboard shortcuts sheet, opened with `Alt+K`, from the new header Help menu or from the tray's Help submenu, grouping global hotkeys and panel, search, settings and dialog shortcuts with full keyboard navigation.
- Each theme is now a card that previews its real tokens, and every theme including Gray offers ten accent tints: cyan, blue, violet, pink, rose, red, coral, amber, green and silver. Coral replaces teal, and red uses its own fill and ink.
- The tray pin tip opens in its own passive window without taking focus from the active app and closes from its own controls, and the tray tooltip shows the lookup shortcut after the app name.
- The in-app brand mark adapts its palette to the selected theme and tint, and the app icon is synced with the official PNG across the installer, Tauri assets and frontend.
- Every Settings section has a short description, section titles use sentence case with quieter uppercase kickers, field hints sit below the descriptions, and the profile label no longer uses forced uppercase.
- Added a Content Security Policy that restricts what the interface can load, scoped the opener capability to the release page, and validated the release version before opening its URL.

### 🇪🇸 Español

- Ajustes tiene un campo de búsqueda fijado que filtra todas las secciones en el sitio por etiquetas, pistas, opciones y títulos de sección, se enfoca con `Ctrl+F`, muestra un recuento de resultados localizado y un estado vacío, y limpia la consulta con `Escape` antes de salir de la vista.
- Añadimos una hoja de atajos de teclado buscable, que se abre con `Alt+K`, desde el nuevo menú Ayuda de la cabecera o desde el submenú Ayuda de la bandeja, con atajos globales y del panel, búsqueda, ajustes y diálogos agrupados y navegación completa por teclado.
- Cada tema es ahora una tarjeta que previsualiza sus tokens reales, y todos los temas, incluido Gris, ofrecen diez tintes de acento: cian, azul, violeta, fucsia, rosa, rojo, coral, ámbar, verde y plata. Coral sustituye a verde azulado, y rojo usa un relleno y una tinta propios.
- El aviso para fijar el icono en la bandeja se abre en su propia ventana pasiva sin quitar el foco a la aplicación activa y se cierra desde sus propios controles, y el tooltip de la bandeja muestra el atajo de consulta tras el nombre de la app.
- La marca dentro de la app adapta su paleta al tema y al tinte seleccionados, y el icono de la app coincide con el PNG oficial en el instalador, los recursos de Tauri y el frontend.
- Cada sección de Ajustes tiene una descripción breve, los títulos usan mayúscula inicial con antetítulos más discretos, las pistas quedan bajo las descripciones y la etiqueta de perfil ya no fuerza mayúsculas.
- Añadimos una Política de Seguridad de Contenidos que restringe lo que puede cargar la interfaz, limitamos el permiso de apertura a la página de versiones y validamos la versión antes de abrir su URL.

## [0.2.3] - 2026-12-13

### 🇺🇸 English

- The result card now explains a missing translation instead of leaving a card that starts with definitions, and says the definitions came from other services. A same-language lookup never shows the notice.
- Provider problems are grouped by service: one line per provider with the full text on hover, instead of a wall of repeated bullets.
- The history filter treats `%` and `_` as text. Typing either used to match every row or any single character.
- Restored four states that were being written as invalid class names, so the saved-only filter, the bookmark on a saved row, the danger tone of Delete and the active speaker button are visible again.
- The history limit is a normal text field with the app's context menu instead of a raw number box that opened the WebView's own.
- A slow answer can no longer land on top of a newer lookup: only the most recent request may publish its result.
- The About screen names the licence as GPL-3.0-only, which says whether later versions apply.
- A lookup that nothing answered now reports what went wrong, not a guessed connection problem.
- Turning a source off no longer serves the card it contributed to from the cache, and the cache is versioned again so older entries are dropped at startup.
- Looking up a word again moves it to the top of the history instead of adding a duplicate row, and the history shows its own loading line.
- The context menu can undo again after typing: the undo stack used to reset on every keystroke in a field that already had focus, leaving Undo disabled.
- Pressing the speaker a second time stops the clip that is playing instead of starting a second one over it.
- The onboarding step names the real modifier configured for click capture.
- Clearing or deleting history asks with the panel's own dialog, and deleting one row names the word it will remove.
- Translation, definitions and synonyms now run together, so a slow dictionary no longer adds its timeout to the others. Each definition provider also has its own shorter limit.
- Lookups let Google detect the language instead of trusting the local guess, so a word in the wrong language is no longer labelled or routed from the wrong one.
- Removed dead commands and settings the app no longer read: the reverse-translation command, the tray-update handler, the unused tray state fields and an unused dependency.

### 🇪🇸 Español

- La ficha explica ahora una traducción ausente en lugar de empezar directamente por las definiciones, e indica que estas vienen de otros servicios. Una búsqueda al mismo idioma nunca muestra el aviso.
- Los problemas de los proveedores se agrupan por servicio: una línea por proveedor con el texto completo al pasar el ratón, en lugar de una lista de viñetas repetidas.
- El filtro del historial trata `%` y `_` como texto. Escribir cualquiera de los dos coincidía con todas las filas o con cualquier carácter.
- Restauramos cuatro estados que se escribían con nombres de clase inválidos, así que el filtro de guardados, el marcador de una fila guardada, el tono de peligro de Eliminar y el botón de altavoz activo vuelven a verse.
- El límite del historial es un campo de texto normal con el menú contextual de la app, en lugar de un cuadro numérico que abría el del WebView.
- Una respuesta lenta ya no puede imponerse a una búsqueda más reciente: solo la petición más nueva publica su resultado.
- La pantalla Acerca de nombra la licencia como GPL-3.0-only, que indica si se aplican versiones posteriores.
- Una búsqueda que no obtuvo respuesta informa de qué falló, no de un problema de conexión supuesto.
- Desactivar una fuente ya no sirve desde la caché la ficha en la que contribuyó, y la caché vuelve a estar versionada para descartar las entradas antiguas al arrancar.
- Volver a buscar una palabra la mueve al principio del historial en lugar de añadir una fila duplicada, y el historial muestra su propia línea de carga.
- El menú contextual vuelve a poder deshacer tras escribir: la pila de deshacer se reiniciaba en cada pulsación en un campo que ya tenía el foco, y Deshacer quedaba deshabilitado.
- Pulsar el altavoz una segunda vez detiene el audio en curso en lugar de superponer otro encima.
- El paso de la guía nombra el modificador real configurado para la captura con clic.
- Vaciar o borrar el historial pregunta con el diálogo del propio panel, y borrar una fila nombra la palabra que se va a eliminar.
- La traducción, las definiciones y los sinónimos se resuelven a la vez, así que un diccionario lento ya no suma su tiempo de espera a los demás. Cada proveedor de definiciones tiene además su propio límite más corto.
- Las búsquedas dejan que Google detecte el idioma en lugar de confiar en la estimación local, así que una palabra en otro idioma ya no se etiqueta ni se enruta desde el equivocado.
- Eliminamos comandos y ajustes que la app ya no leía: el de traducción inversa, el de actualización desde la bandeja, campos de estado de bandeja sin uso y una dependencia sin uso.

## [0.2.2] - 2026-12-09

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
