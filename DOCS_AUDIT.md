# Auditoría documental de CyberWords

**Fecha:** 2026-12-07
**Alcance:** repositorio `C:/CyberGems/CyberWords`, wiki local `C:/CyberGems/CyberWords.wiki` y ficha de `C:/CyberGems/_Website` (solo lectura).
**Método:** lectura de código, manifiestos, catálogos y workflows; contraste con GitHub API (`releases`, `tags`, `license`, `branches`); ejecución de `npm run i18n:check` y del verificador compartido de atajos. No se modificó código, no se abrió la app y no se aplicó ninguna corrección.

---

## Sobre los dos atajos

Preguntabas por qué existen `Ctrl+Shift+D` y `Alt+clic` si hacen lo mismo, y por qué el atajo global no sigue el estándar `Alt+Shift+X` de la suite. Son dos cosas distintas.

**No son duplicados, son dos puertas de entrada.**

- `Ctrl+Shift+D` es un atajo de teclado global. Registra la combinación con el sistema y lee la palabra bajo el cursor sin tocar el ratón. Sirve cuando tienes las manos en el teclado y no quieres interrumpir lo que escribes.
- `Alt+clic` es un gesto de ratón. Instala un hook de bajo nivel y consume el clic: la aplicación de debajo no recibe ni la pulsación ni la suelta. Está pensado para leer con el ratón, al estilo Babylon, y por eso viene desactivado.

El código lo dice con claridad en `src-tauri/src/click_capture.rs:1-17`: el gesto es opt-in porque un clic que dispara una búsqueda es un clic que la app de destino nunca recibe. El atajo de teclado no tiene ese coste.

**El problema real es de redacción, no de diseño.** La wiki y el README llaman al gesto «opcional» y «por defecto» en la misma frase. En el código, `shift_click_enabled` vale `false` por defecto (`src-tauri/src/database.rs:105`), así que el gesto está apagado. Lo que es «Alt por defecto» es el modificador una vez que lo enciendes. Eso es el hallazgo P-06.

**Sobre el estándar de la suite, tienes razón en el fondo.** `AGENTS.md:365` solo dice que dos modificadores se reservan para atajos globales, sin nombrarlos. Pero el uso real de la suite es `Alt+Shift+<letra>`:

| App | Atajo global |
|---|---|
| CyberSnap | `Alt+Shift+A` |
| CyberClock | `Alt+Shift+C` |
| CyberTray | `Alt+Shift+T` |
| CyberWall | `Alt+Shift+W` |
| CyberManager | `Alt+Shift+M` |
| CyberLauncher | `Alt+Shift+L` |
| CyberFeeds | `Alt+Shift+R` |
| CyberNotes | `Alt+Shift+N` |

CyberWords se sale de esa línea con `Ctrl+Shift+D` y `Ctrl+Shift+F`. Además, `Ctrl+Shift+F` es el «buscar en archivos» de VS Code y de medio ecosistema, y `Ctrl+Shift+D` es «marcar todas las pestañas» en navegadores: al registrarlas como globales, la app se las quita a esas aplicaciones en todo Windows. `Alt+Shift+D` y `Alt+Shift+F` no chocan con nada conocido (Alt+Shift a solas cambia la distribución de teclado en Windows, pero con una letra añadida no dispara ese cambio).

**Recomendación:** cambiar los valores por defecto a `Alt+Shift+D` y `Alt+Shift+F`, dejando intactos los ajustes ya guardados de quien los haya personalizado. Eso afecta a `database.rs`, `App.tsx`, README EN/ES, las cuatro páginas de wiki y la ficha web. No lo aplico sin tu autorización porque cambia el comportamiento de una app ya publicada.

---

## Resumen

23 hallazgos confirmados contra el código: 18 en el repositorio y la wiki, y 5 en la ficha web. Hay además una nota de decisión (W-06) sobre `translation-status.json`. Los tres primeros son los que más riesgo tienen.

- **P-01:** el README y la wiki prometen que la app rechaza combinaciones de atajo ocupadas por otra aplicación. El código no lo hace: guarda el ajuste y solo escribe un aviso en el log.
- **P-02, P-03, P-04:** PRIVACY.md afirma que solo sale de tu equipo la palabra consultada. No menciona la comprobación de actualizaciones, ni el correo de MyMemory, ni que la pronunciación sigue usando Google aunque desactives esa fuente.
- **P-05:** el README enlaza a `cybergems.org/apps/cyberwords#screenshots`, que devuelve 404, y tres líneas más abajo dice que la web todavía no publica CyberWords.

---

## Hallazgos confirmados

### Prioridad alta

#### P-01. La app no rechaza atajos en conflicto, aunque la documentación lo asegura

- **Archivo:** `README.md:269`, `README.es.md:269`, `CyberWords.wiki/Keyboard-Shortcuts.md:12` y `:40`, `Keyboard-Shortcuts-es.md:12` y `:40`, `Settings.md:18-19`, `Settings-es.md:18-19`
- **Cita:** «Both global shortcuts are configurable in Settings, and the app refuses to save a combination another application already holds.»
- **Cita wiki:** «When a combination is already registered by another application, Settings reports it with **Another app is already using that combination** and does not save it.»
- **Evidencia:** `src-tauri/src/lib.rs:94-112`. `save_settings` escribe en la base de datos, actualiza el estado y después llama a `shortcuts::reregister`. En `src-tauri/src/shortcuts.rs:100-110`, si el sistema rechaza el registro, solo se escribe `log::warn!`. No existe comando de validación, no hay rechazo y la cadena «already using» no aparece en ninguno de los seis catálogos (`grep` sin resultados). `SettingsView.tsx:253-263` guarda el valor sin comprobar nada.
- **Propuesta EN:** «Both global shortcuts are configurable in Settings. If Windows refuses a combination because another application already holds it, the app keeps running, but that shortcut will not fire until you choose a different one.»
- **Propuesta ES:** «Los dos atajos globales se configuran en Ajustes. Si Windows rechaza una combinación porque otra aplicación ya la ocupa, la app sigue funcionando, pero ese atajo no se activará hasta que elijas otra.»
- **Wiki, sustituir el párrafo de conflicto EN:** «If Windows refuses a combination because another application already holds it, the shortcut is saved but does not fire. Pick a different one; the app does not detect the conflict for you.»
- **Wiki ES:** «Si Windows rechaza una combinación porque otra aplicación ya la ocupa, el atajo se guarda pero no se activa. Elige otra; la app no detecta el conflicto por ti.»
- **Riesgo:** el usuario cree que está protegido, guarda un atajo que nunca funciona y no recibe ningún aviso. Es la clase de fallo que la documentación está prometiendo evitar.

#### P-02. PRIVACY.md omite la comprobación automática de actualizaciones

- **Archivo:** `PRIVACY.md:5-15`, `PRIVACY.es.md:5-15`
- **Cita:** «Only the word or phrase you look up, and only to the services that answer it.»
- **Evidencia:** `src-tauri/src/lib.rs:1016-1022` lanza `updater::run_background_check` tres segundos después del arranque. `src-tauri/src/tauri.conf.json:75-78` apunta a `https://raw.githubusercontent.com/CyberGems/CyberWords/updater/latest.json`. Es una petición de red que no lleva la palabra consultada, pero sí la IP y el User-Agent. La wiki y el FAQ sí la mencionan; PRIVACY no.
- **Propuesta EN, sección nueva:** «## Update checks. About three seconds after startup, CyberWords reads a signed update manifest from `raw.githubusercontent.com/CyberGems/CyberWords/updater/latest.json`. The request carries no lookup text and no identifier of yours; GitHub sees your IP address and the app's User-Agent. Turn it off in Settings → About. Portable builds do not check automatically.»
- **Propuesta ES:** «## Comprobación de actualizaciones. Unos tres segundos después del arranque, CyberWords lee un manifiesto firmado en `raw.githubusercontent.com/CyberGems/CyberWords/updater/latest.json`. La petición no lleva el texto de tus consultas ni ningún identificador tuyo; GitHub ve tu dirección IP y el User-Agent de la app. Puedes desactivarla en Ajustes → Acerca de. Las versiones portables no comprueban nada automáticamente.»
- **Riesgo:** una declaración de privacidad incompleta es el hallazgo más delicado del informe. El FAQ ya dice «la única petición automática es la comprobación de actualizaciones», así que el documento que debería detallarla es justo el que la omite.

#### P-03. Desactivar Google no detiene la pronunciación, y la documentación sugiere lo contrario

- **Archivo:** `PRIVACY.md:15`, `PRIVACY.es.md:15`, `CyberWords.wiki/Pronunciation.md:22`, `Pronunciation-es.md:22`
- **Cita:** «You can disable any source in Settings, and nothing is requested while a source is off.»
- **Cita wiki:** «Disable the Google source in **Settings → Sources** if the unofficial endpoint is repeatedly failing; the Windows voice route still works.»
- **Evidencia:** `src-tauri/src/lib.rs:273-295`. El comando `pronounce` llama siempre a `pronounce::fetch_audio`, que en `src-tauri/src/pronounce.rs:47-58` construye `https://translate.googleapis.com/translate_tts` sin consultar `use_google_translate`. El interruptor solo afecta a las fichas de traducción. La wiki insinúa que al apagar Google se pasa a la voz del sistema, y en realidad se sigue intentando la voz en línea primero.
- **Propuesta EN:** «Pronunciation is a separate request to `translate.googleapis.com/translate_tts`. It happens only when you press the speaker button, and it still uses that endpoint when the Google source is switched off, because the switch governs translation cards, not audio.»
- **Propuesta ES:** «La pronunciación es una petición aparte a `translate.googleapis.com/translate_tts`. Solo se hace al pulsar el botón del altavoz, y sigue usando ese endpoint aunque la fuente de Google esté desactivada, porque el interruptor gobierna las fichas de traducción, no el audio.»
- **Wiki EN, sustituir la última viñeta:** «The Google switch does not affect pronunciation: the speaker button still tries the online voice first. It falls back to a Windows voice only when that request fails.»
- **Wiki ES:** «El interruptor de Google no afecta a la pronunciación: el botón del altavoz sigue probando primero la voz en línea. Solo recurre a una voz de Windows cuando esa petición falla.»
- **Riesgo:** quien desactiva Google por privacidad sigue enviando cada palabra pronunciada a Google. Si prefieres arreglarlo en código en vez de en texto, es una decisión aparte.

#### P-04. El correo de MyMemory sale del equipo y PRIVACY no lo dice

- **Archivo:** `PRIVACY.md:7` y `:15`, `PRIVACY.es.md:7` y `:15`
- **Cita:** «Those requests carry the query text and the app's own User-Agent... CyberWords does not add identifiers of its own.»
- **Evidencia:** `src-tauri/src/providers.rs:469-485`. Si el campo de correo no está vacío, se añade `&de=<email>` a la petición de MyMemory. Ese correo es un dato personal del usuario y viaja en cada traducción de respaldo. El campo existe en Ajustes y la wiki lo documenta como forma de subir la cuota, pero PRIVACY no lo menciona.
- **Propuesta EN:** «If you enter an email address to raise the MyMemory quota, that address is sent to MyMemory with each fallback translation, as the `de` parameter. Leave the field empty and no address is sent.»
- **Propuesta ES:** «Si introduces un correo para elevar la cuota de MyMemory, esa dirección se envía a MyMemory con cada traducción de respaldo, como parámetro `de`. Si dejas el campo vacío, no se envía ninguna dirección.»
- **Riesgo:** contradice «does not add identifiers of its own» justo en el único caso en que la app sí añade un identificador personal.

#### P-05. El README enlaza a una galería de capturas que no existe

- **Archivo:** `README.md:78`, `README.es.md:78`
- **Cita:** «See the full screenshot gallery on [cybergems.org](https://cybergems.org/apps/cyberwords#screenshots).»
- **Evidencia:** `_Website/src/data/apps/cyberwords.json` tiene `"published": false` y `"screenshot": null`. `curl` a `https://cybergems.org/apps/cyberwords/` devuelve **404**. El propio README lo contradice en la línea 341: «The website does not publish CyberWords yet.» No hay capturas locales (`git ls-files` no encuentra ninguna fuera de iconos y códigos QR).
- **Propuesta EN, sustituir la línea 78:** «Screenshots are not published yet. Until they are, the [wiki](https://github.com/CyberGems/CyberWords/wiki) describes the panel and the dictionary card in detail.»
- **Propuesta ES:** «Todavía no hay capturas publicadas. Mientras tanto, la [wiki](https://github.com/CyberGems/CyberWords/wiki/Home-es) describe el panel y la ficha de diccionario en detalle.»
- **Riesgo:** un enlace roto en la primera pantalla del README, en el mismo documento que promete que la web no publica la app.

#### P-06. El gesto de clic se presenta como «por defecto» cuando viene desactivado

- **Archivo:** `README.md:104` y `:265`, `README.es.md:104` y `:265`, `Keyboard-Shortcuts.md:18` y `:22`, `Keyboard-Shortcuts-es.md:18` y `:22`, `Capture-Methods.md:32`, `Capture-Methods-es.md:32`, `_Website/src/data/apps/cyberwords.json:72`
- **Cita:** «This is opt-in (**Alt** is the default)» y en la tabla «`Alt` + click | Look up the word under the pointer (default)».
- **Evidencia:** `src-tauri/src/database.rs:105`: `shift_click_enabled: false`. `frontend/src/App.tsx:53`: `shift_click_enabled: false`. El comentario del propio código en `database.rs:43-44` dice «Off by default because Shift+Click already extends selections in most editors». El gesto está apagado; lo que es Alt por defecto es el modificador cuando lo enciendes.
- **Propuesta EN:** «Holding Ctrl, Alt or Shift and clicking a word looks it up the way Babylon did. The gesture is off by default; once you enable it, **Alt** is the default modifier, because Ctrl+Click and Shift+Click already mean something in browsers and editors.»
- **Tabla:** «`Alt` + click | Look up the word under the pointer (default modifier; enable the gesture first)».
- **Propuesta ES:** «Mantén Ctrl, Alt o Shift y haz clic en una palabra para buscarla, como hacía Babylon. El gesto viene desactivado; al activarlo, **Alt** es el modificador por defecto, porque Ctrl+clic y Shift+clic ya significan algo en navegadores y editores.»
- **Tabla ES:** «`Alt` + clic | Buscar la palabra bajo el puntero (modificador por defecto; el gesto se activa antes)».
- **Riesgo:** el usuario prueba Alt+clic esperando que funcione y no pasa nada. La frase «opt-in (Alt is the default)» mezcla dos estados distintos en cuatro palabras.

### Prioridad media

#### P-07. La wiki dice siete secciones de Ajustes y nombra una que no existe

- **Archivo:** `CyberWords.wiki/Settings.md:5` y `:12`, `Settings-es.md:5` y `:12`
- **Cita:** «It is organised into seven sections.» Seguido de un encabezado `## Languages`.
- **Evidencia:** `frontend/src/components/SettingsView.tsx` define seis secciones: `general` (línea 173), `shortcuts` (253), `capture` (269), `providers` (349), `data` (391), `about` (436). El selector de idioma de interfaz y el de idioma de destino viven dentro de **General** (`SettingsView.tsx:179` y `:228-242`). El catálogo confirma seis claves en `settings.sections`: general, shortcuts, capture, providers, data, about.
- **Propuesta EN:** «It is organised into six sections: General (theme, interface language and the language you translate into), Shortcuts, Capture, Sources, Data and About.» Eliminar el encabezado `## Languages` y mover su viñeta a General.
- **Propuesta ES:** «Está organizado en seis secciones: General (tema, idioma de la interfaz y idioma al que traduces), Atajos, Captura, Fuentes, Datos y Acerca de.» Eliminar `## Idiomas` y mover la viñeta a General.
- **Riesgo:** todas las referencias «Ajustes → Idiomas» del FAQ y de las guías apuntan a una sección inexistente. El usuario busca una pestaña que no está.

#### P-08. La tabla del menú de bandeja lista una fila que no existe y omite dos

- **Archivo:** `CyberWords.wiki/System-Tray.md:11`, `System-Tray-es.md:11`
- **Cita:** «| **Look up word under cursor** | Same as the global capture shortcut |»
- **Evidencia:** `frontend/src/components/TrayMenuView.tsx:162-211` construye el menú con estas filas: `trayMenu.search`, `trayMenu.history`, `trayMenu.settings`, la fila de fijado (`pinAction`/`unpinAction`), la de actualización (`updateAvailable` o `checkUpdates`), `trayMenu.close` y `trayMenu.quit`. No hay fila de búsqueda bajo el cursor. La propia wiki lo dice correctamente en `How-Do-You-Use.md:13`: «There is no "word under the cursor" row». Las dos páginas se contradicen.
- **Propuesta EN:** sustituir la tabla por: Search a word…, History…, Settings…, Keep panel open / Allow closing, Update to vX.Y.Z / Check for updates…, Close menu, Quit CyberWords.
- **Propuesta ES:** Buscar una palabra…, Historial…, Ajustes…, Mantener el panel abierto / Permitir el cierre, Actualizar a la vX.Y.Z / Buscar actualizaciones…, Cerrar el menú, Salir de CyberWords.
- **Riesgo:** el usuario busca en la bandeja una acción que no está, cuando la alternativa correcta (el atajo o Search) sí existe y está documentada en otra página.

#### P-09. La página de idiomas arrastra texto de otra app del suite

- **Archivo:** `CyberWords.wiki/Languages-and-Localization.md:27`, `Languages-and-Localization-es.md:27`
- **Cita:** «User content is not translated. Article titles, notes, file names and clipboard items keep the language they were created in.»
- **Evidencia:** CyberWords no tiene artículos, notas, nombres de archivo ni elementos de portapapeles. Es texto copiado de CyberNotes o CyberPaste. Lo que sí es contenido del usuario aquí son las palabras guardadas y el historial.
- **Propuesta EN:** «Your own lookups are never translated: a saved word or a history entry keeps the language it was looked up in.»
- **Propuesta ES:** «Tus propias consultas nunca se traducen: una palabra guardada o una entrada del historial conserva el idioma con el que se buscó.»
- **Riesgo:** delata que la página se copió sin adaptar y confunde sobre qué se traduce y qué no.

#### P-10. La página de idiomas afirma que hay capturas en README y wiki

- **Archivo:** `CyberWords.wiki/Languages-and-Localization.md:35`, `Languages-and-Localization-es.md:35`
- **Cita:** «Screenshots in the README and wiki stay in English and Spanish.»
- **Evidencia:** no existe ninguna captura. `README.md:74` tiene un comentario que dice «Screenshots: pending». `cyberwords.json` tiene `screenshot: null`. `_Website/docs/screenshots.md:51` marca la vista de CyberWords como **Diferida** y `screenshots-log.md` tiene sus cuatro filas en `pendiente`.
- **Propuesta EN:** «The README and the wiki do not carry screenshots yet. When they do, they will be published in English and Spanish; that is a documentation choice, not a claim that the interface only supports two languages.»
- **Propuesta ES:** «El README y la wiki todavía no incluyen capturas. Cuando las incluyan, se publicarán en inglés y español; es una decisión de documentación, no una afirmación de que la interfaz solo admita dos idiomas.»
- **Riesgo:** promete un material que no existe y refuerza la idea de una app bilingüe cuando ya hay seis idiomas.

#### P-11. Cambiar el idioma se documenta con «Aplicar» y un posible reinicio

- **Archivo:** `CyberWords.wiki/Languages-and-Localization.md:13-17`, `Languages-and-Localization-es.md:13-17`
- **Cita:** «3. Apply the change. If the app asks for a restart, accept it.»
- **Evidencia:** `frontend/src/App.tsx:110-113` llama a `i18n.changeLanguage(settings.ui_language)` en cuanto cambia el ajuste. No hay botón de aplicar y la app nunca pide reinicio. `SettingsView.tsx:179-181` guarda al cambiar el desplegable. `lib.rs:123-127` actualiza además el menú de bandeja.
- **Propuesta EN:** «Choose the language and it applies immediately, including the tray menu. There is no Apply button and no restart.»
- **Propuesta ES:** «Elige el idioma y se aplica al momento, incluido el menú de bandeja. No hay botón de aplicar ni hace falta reiniciar.»
- **Riesgo:** el usuario busca un botón que no existe o reinicia la app sin necesidad.

#### P-12. AI-DISCLOSURE abre negando el uso de IA que sí existe en la traducción

- **Archivo:** `AI-DISCLOSURE.md:3`, `AI-DISCLOSURE.es.md:3`
- **Cita:** «CyberWords does not use artificial intelligence to answer lookups.»
- **Evidencia:** la traducción y buena parte de la ficha vienen de `translate.googleapis.com` (`providers.rs:124`), que es traducción automática neuronal, y el propio documento lo admite tres párrafos después: «Google's translation endpoint may return machine-generated text». La frase inicial es demasiado amplia para lo que el documento explica después.
- **Propuesta EN:** «CyberWords does not run a language model of its own. Definitions, synonyms and antonyms come from public linguistic services; translations come from Google Translate, which is a machine-translation service, with MyMemory as fallback.»
- **Propuesta ES:** «CyberWords no ejecuta un modelo de lenguaje propio. Las definiciones, los sinónimos y los antónimos vienen de servicios lingüísticos públicos; las traducciones vienen de Google Translate, que es un servicio de traducción automática, con MyMemory como respaldo.»
- **Ajuste adicional:** cambiar «CyberWords itself makes no AI calls» por «CyberWords makes no model calls of its own».
- **Riesgo:** una primera frase que el lector puede comprobar como falsa resta credibilidad al resto del documento, que es honesto.

### Prioridad baja

#### P-13. El identificador SPDX no aparece en el texto visible

- **Archivo:** `README.md:19` y `:329`, `README.es.md:19` y `:329`, `CyberWords.wiki/_Footer.md:1`, `_Website/src/data/apps/cyberwords.json:9`
- **Cita:** «CyberWords is distributed under the terms of the GNU General Public License v3.0.»
- **Evidencia:** el LICENSE es el canónico del suite (35 149 bytes, sha256 `3972dc9744f6499f`) y GitHub lo detecta como `GPL-3.0` en el campo `license` del repositorio. El badge y el texto usan la forma genérica; la ficha web dice `GPLv3`. El resto de la suite ya migró a `GPL-3.0-only`.
- **Propuesta EN:** badge `License-GPL--3.0--only` con alt «License: GPL-3.0-only»; texto «GNU General Public License v3.0 only (GPL-3.0-only)».
- **Propuesta ES:** «Licencia Pública General GNU v3.0 únicamente (GPL-3.0-only)».
- **Riesgo:** ambigüedad entre «v3.0 o posterior» y «v3.0 solo», que son licencias distintas.

#### P-14. El README fija un número de versión en los pasos de SmartScreen

- **Archivo:** `README.md:160`, `README.es.md:160`
- **Cita:** «Run `CyberWords_0.1.0_x64-setup.exe`.»
- **Evidencia:** el resto del README usa `CyberWords_{version}_x64-setup.exe` y enlaza a la lista de versiones. Esta línea quedará obsoleta en la siguiente release.
- **Propuesta EN:** «Run the setup file you downloaded, for example `CyberWords_<version>_x64-setup.exe`.»
- **Propuesta ES:** «Ejecuta el archivo de instalación que descargaste, por ejemplo `CyberWords_<version>_x64-setup.exe`.»
- **Riesgo:** menor, pero es el tipo de detalle que se queda atrás y confunde cuando la versión avanza.

#### P-15. El recuento de claves de i18n está desactualizado en las dos copias de suite-i18n

- **Archivo:** `_Website/src/data/suite-i18n.md:23`, `C:/CyberGems/SUITE-I18N.md:23`
- **Cita:** «133 keys in `frontend/src/i18n/locales/*.json`.»
- **Evidencia:** `en.json` tiene **173** claves planas; `npm run i18n:check` informa de **149** claves referenciadas y cubiertas en los seis catálogos. El número 133 no coincide con ninguno de los dos.
- **Propuesta EN:** «173 keys in `frontend/src/i18n/locales/*.json`, 149 of them referenced by the interface.»
- **Propuesta ES:** misma cifra; el documento está en inglés.
- **Riesgo:** menor, pero es una cifra verificable que ya no cuadra.

#### P-16. «Cinco interruptores» cuando hay cuatro y un campo de correo

- **Archivo:** `CyberWords.wiki/Settings.md:34`, `Settings-es.md:34`
- **Cita:** «Five independent switches: **Google Translate (unofficial)**, **MyMemory**, **Datamuse**, **Wiktionary** and, under the language options, the email field...»
- **Evidencia:** `SettingsView.tsx:354-383` define cuatro `Toggle`: Google, MyMemory, Datamuse y Wiktionary. El quinto elemento es un campo de texto para el correo, no un interruptor.
- **Propuesta EN:** «Four independent switches: **Google Translate (unofficial)**, **MyMemory**, **Datamuse** and **Wiktionary**, plus the optional email field that raises the MyMemory quota.»
- **Propuesta ES:** «Cuatro interruptores independientes: **Google Translate (no oficial)**, **MyMemory**, **Datamuse** y **Wiktionary**, más el campo opcional de correo que eleva la cuota de MyMemory.»
- **Riesgo:** menor; el usuario cuenta cinco y encuentra cuatro.

#### P-17. La sección About no tiene enlaces de licencia ni de suite

- **Archivo:** `CyberWords.wiki/Settings.md:50`, `Settings-es.md:50`
- **Cita:** «- License and suite links.»
- **Evidencia:** `SettingsView.tsx:436-446` muestra una línea de texto «CyberWords · license · madeBy», la versión, el interruptor de actualizaciones automáticas, «Check for updates» y «Show the welcome guide». No hay enlaces a la licencia ni a la suite.
- **Propuesta EN:** «- Version, license name, the update controls and a button to reopen the welcome guide.»
- **Propuesta ES:** «- Versión, nombre de la licencia, los controles de actualización y un botón para volver a abrir la guía de bienvenida.»
- **Riesgo:** menor; el usuario busca enlaces que no existen.

#### P-18. El FAQ dice que la interfaz está traducida «en ambos idiomas»

- **Archivo:** `CyberWords.wiki/FAQ.md:27`, `FAQ-es.md:27`
- **Cita:** «Yes. The whole interface is translated, and lookups work in both languages.»
- **Evidencia:** la interfaz se publica en seis idiomas (`frontend/src/i18n/locales/*.json`) y las consultas admiten 21 idiomas de destino (`frontend/src/data/languages.ts`, `TARGET_LANGUAGES`). «Both languages» describe la versión 0.1.0, no la actual.
- **Propuesta EN:** «Yes. The interface ships in six languages, and lookups work across 21 languages in both directions.»
- **Propuesta ES:** «Sí. La interfaz se publica en seis idiomas y las consultas funcionan entre 21 idiomas en ambos sentidos.»
- **Riesgo:** menor, pero deja fuera cuatro idiomas que la app ya ofrece.

---

## Ficha en _Website

Solo lectura. No se editó ningún archivo, ni `published`, ni `suite.json`, ni `translation-status.json`, ni assets.

#### W-01. `license` sigue en la forma genérica

- **Archivo:** `src/data/apps/cyberwords.json:9`
- **Cita:** `"license": "GPLv3"`
- **Propuesta:** `"license": "GPL-3.0-only"`, como CyberGo, CyberSnap, CyberPaste, CyberTray, CyberViewer y CyberWall.
- **Riesgo:** la ficha contradice el identificador que el resto del suite ya usa.

#### W-02. La ficha dice «English and Spanish UI» y «Alt by default»

- **Archivo:** `src/data/apps/cyberwords.json:72` y `:92`
- **Cita:** «English and Spanish UI, CyberWords, Gray, Light and System themes...» y «optional modifier+click lookup (Alt by default)».
- **Evidencia:** seis catálogos completos y 173 claves; `shift_click_enabled` es `false` por defecto.
- **Propuesta EN:** «Interface in six languages (English, Spanish, German, French, Italian and Brazilian Portuguese), CyberWords, Gray, Light and System themes, system tray mode and portable ZIP edition.» Y «optional modifier+click lookup (Alt as the default modifier, gesture off until enabled)».
- **Propuesta ES:** «Interfaz en seis idiomas (inglés, español, alemán, francés, italiano y portugués de Brasil), temas CyberWords, Gris, Claro y Sistema, modo en bandeja del sistema y edición portable en ZIP.» Y «consulta opcional con modificador+clic (Alt como modificador por defecto, gesto desactivado hasta que se active)».
- **Riesgo:** la ficha se publicará con dos afirmaciones que el código desmiente.

#### W-03. La fila de suite-i18n dice 133 claves

- **Archivo:** `src/data/suite-i18n.md:23`
- **Cita:** «133 keys in `frontend/src/i18n/locales/*.json`.»
- **Propuesta:** 173 claves, 149 referenciadas. Misma cifra que en `../SUITE-I18N.md`.
- **Riesgo:** menor, pero se publica en la página de estado de traducciones.

#### W-04. El plan de capturas dice que CyberWords aporta 12 páginas de wiki

- **Archivo:** `docs/screenshots.md:26`
- **Cita:** «CyberWords aporta 12 y se publicó ese mismo día».
- **Evidencia:** la wiki tiene 13 páginas de contenido por idioma (26 en total, más `_Footer` y `_Sidebar`).
- **Propuesta:** «CyberWords aporta 13».
- **Riesgo:** menor; es un recuento interno que ya no cuadra.

#### W-05. El plan de capturas dice 13 JSON de apps cuando hay 14

- **Archivo:** `docs/screenshots.md:5` y `:180`
- **Cita:** «13 JSON de apps en el sitio (CyberWords aún no tiene ficha)».
- **Evidencia:** `src/data/apps/` contiene 14 archivos JSON. CyberWords tiene ficha, solo que sin publicar; lo que no tiene es entrada en `public/suite.json` ni en `translation-status.json`.
- **Propuesta:** «14 JSON de apps en el sitio, 10 publicadas».
- **Riesgo:** menor, pero afecta a los recuentos que el documento usa para planificar capturas.

#### W-06. Falta la entrada en `translation-status.json` (decisión, no error)

- **Archivo:** `src/data/translation-status.json`
- **Evidencia:** el archivo lista diez apps publicadas; CyberWords no está. Es coherente con `published: false`, igual que CyberGo.
- **Decisión:** añadirla cuando se publique la ficha, no antes, para no mostrar en la página pública una app sin página propia.

---

## Verificado como correcto

- **Versión:** `package.json` y `src-tauri/Cargo.toml` declaran `0.1.0`, y el único tag es `v0.1.0`. Que `releases/latest` devuelva 404 es correcto porque la release está marcada como pre-release, y el README, la wiki y el FAQ lo explican bien.
- **Licencia detectada:** GitHub reporta `GPL-3.0` en el campo `license` del repositorio, y el LICENSE local es el canónico del suite (35 149 bytes, sha256 `3972dc9744f6499f`).
- **Idiomas:** seis catálogos completos con 173 claves cada uno, sin claves faltantes ni sobrantes; `npm run i18n:check` pasa y confirma 149 claves referenciadas en los seis. El instalador declara las seis tablas NSIS en `tauri.conf.json:58-65`.
- **Idiomas de consulta:** 21 destinos en `frontend/src/data/languages.ts`, que coincide con «21 languages» del README.
- **Ruta del perfil:** `dirs::data_dir()` más `CyberWords` (`database.rs:439-441`) da `%APPDATA%\CyberWords`, exactamente lo que dicen PRIVACY, la wiki y el FAQ. La edición portable usa `data` junto al ejecutable (`database.rs:428-435`).
- **Momento de la comprobación de actualizaciones:** tres segundos tras el arranque, una sola vez, sin repetición periódica. «A few seconds after startup» es exacto.
- **Portables sin comprobación automática:** `updater.rs:89-94` compila `auto_check_enabled` solo para builds no portables.
- **Fuentes declaradas:** Google Translate, MyMemory, Free Dictionary API, Wiktionary y Datamuse coinciden con los hosts reales de `providers.rs` (líneas 124, 204, 280, 479) y con la tabla del README.
- **Atajos locales del panel:** `Alt+P`, `Alt+H`, `Alt+S`, `Alt+B` y `Alt+W` existen en `frontend/src/lib/hotkeys.ts:10-23` y se anuncian con el mismo valor.
- **Guard de atajos:** el verificador compartido del suite pasa: «announced shortcuts have handlers».
- **Sin WinGet:** no hay manifiestos ni workflow de envío en el repositorio, y la documentación no lo afirma.
- **Sin capturas:** no hay imágenes locales ni en `public/screenshots/cyberwords/`, y la documentación de la web lo registra como pendiente.
- **Ficha web coherente en lo esencial:** `published: false`, `screenshot: null`, sin fila en `public/suite.json`, y `stack`, `tagline` y `bannerTagline` coinciden con el README.

---

## Decisiones pendientes de Carlos

1. **Atajos por defecto.** Cambiar a `Alt+Shift+D` y `Alt+Shift+F` para alinearse con el resto del suite, o mantener `Ctrl+Shift+D` y `Ctrl+Shift+F`. Si se cambian, ¿se migran también los ajustes ya guardados o solo afectan a instalaciones nuevas?
2. **Pronunciación y el interruptor de Google.** Documentar que el audio sigue usando Google, o gatear `fetch_audio` tras `use_google_translate` en código. La segunda opción cambia comportamiento y necesita prueba manual.
3. **Mensaje de conflicto de atajos.** Documentar el comportamiento real (se guarda y no dispara), o implementar la validación que la documentación ya promete. Lo segundo es código, no documentación.
4. **AI-DISCLOSURE.** Aceptar la reformulación propuesta en P-12 o mantener la frase actual y asumir el riesgo de que se lea como contradictoria.
5. **Publicación de la ficha web.** Sigue en `false`. W-01 a W-05 se pueden aplicar sin publicar; W-06 espera a la publicación.
6. **Capturas.** No hay ninguna. La vista está definida en `docs/screenshots.md:51` y sigue diferida hasta que haya interfaz estable y ficha pública.

---

## Lo que necesito de ti

- Autorización para aplicar los cambios de documentación de P-01 a P-18 en el repo y la wiki, y W-01 a W-05 en `_Website`.
- Una respuesta sobre los atajos: si quieres que los valores por defecto pasen a `Alt+Shift+D` y `Alt+Shift+F`, lo aplico en el mismo turno que el texto, incluida la ficha web.
- Confirmación de si prefieres arreglar P-03 en documentación o en código, porque son dos trabajos distintos.
- Nada más. No hace falta que revises el informe línea por línea antes de que empiece; puedo aplicarlo por prioridad y enseñarte el diff.

---

## Propuestas

1. Aplicar primero P-01 a P-06, que son los que prometen comportamientos que la app no tiene, más W-01 y W-02 para que la ficha no se publique con datos falsos.
2. En una segunda pasada, alinear P-07 a P-18 y W-03 a W-05, que son navegación, recuentos y estilo, y decidir entonces si los atajos cambian de valor por defecto.

No he aplicado nada. El informe está commiteado solo, sin tocar código ni `_Website`.
