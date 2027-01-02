<p align="center">
  <a href="./README.md">English</a> · Español
</p>

<p align="center">
  <a href="https://github.com/CyberGems/CyberWords">
    <img src="https://cybergems.org/banners/es/cyberwords.png" alt="Diccionario y traductor instantáneo bajo el cursor" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/CyberGems/CyberWords/releases"><img src="https://img.shields.io/badge/%C3%9Altima%20pre--release-0891B2?style=for-the-badge" alt="Descargar la última pre-release de CyberWords" /></a>
  <a href="https://github.com/CyberGems/CyberWords/releases"><img src="https://img.shields.io/badge/Todas%20las%20versiones-30363D?style=for-the-badge&logo=github&logoColor=white" alt="Todas las versiones" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Plataforma-Windows%2010%2F11-2563EB?style=flat-square" alt="Windows 10 y 11" />
  <img src="https://img.shields.io/badge/Framework-Tauri%202.x-334155?style=flat-square&logo=tauri&logoColor=white" alt="Framework: Tauri 2" />
  <img src="https://img.shields.io/badge/Licencia-GPL--3.0--only-334155?style=flat-square" alt="Licencia: GPL-3.0-only" />
  <a href="https://github.com/CyberGems/CyberWords/wiki/Home-es"><img src="https://img.shields.io/badge/Wiki-Documentación-334155?style=flat-square&logo=gitbook&logoColor=white" alt="Wiki" /></a>
  <a href="https://github.com/CyberGems/CyberWords/blob/master/CHANGELOG.md"><img src="https://img.shields.io/badge/Changelog-475569?style=flat-square" alt="Registro de cambios" /></a>
  <a href="https://github.com/CyberGems/CyberWords/actions/workflows/live-providers.yml"><img src="https://img.shields.io/github/actions/workflow/status/CyberGems/CyberWords/live-providers.yml?branch=master&style=flat-square&label=Proveedores%20en%20vivo" alt="Estado de las comprobaciones de proveedores en vivo" /></a>
</p>

---

<div align="center">

### Consulta la palabra que está bajo el cursor o una frase seleccionada, en cualquier parte de Windows.

</div>

---

## 📑 Table of Contents

- [👋 Introducción](#-introducción)
- [🖼️ Capturas](#️-capturas)
- [📖 ¿Por qué CyberWords?](#-por-qué-cyberwords)
- [✨ Funciones principales](#-funciones-principales)
- [⬇️ Instalación](#️-instalación)
- [🧭 Cómo usar la app](#-cómo-usar-la-app)
- [🛠️ Stack tecnológico y arquitectura](#️-stack-tecnológico-y-arquitectura)
- [⌨️ Atajos de teclado](#️-atajos-de-teclado)
- [⭐ Dale una estrella a CyberWords](#-dale-una-estrella-a-cyberwords)
- [❤️ Donar](#️-donar)
- [📄 Licencia](#-licencia)
- [❓ Preguntas frecuentes](#-preguntas-frecuentes)
- [🔗 Ver también](#-ver-también)

<details>
<summary><strong>🔗 Enlaces relacionados (fuera de este README)</strong></summary>

- 🌐 [CyberWords en GitHub](https://github.com/CyberGems/CyberWords) — código fuente, issues y notas de versión
- 📚 [Documentación y FAQ — Wiki](https://github.com/CyberGems/CyberWords/wiki/Home-es) — solución de problemas y guías detalladas
- 💾 [Versiones](https://github.com/CyberGems/CyberWords/releases) — instaladores, versión portable y changelog
- 🟣 [Suite CyberGems](https://github.com/CyberGems) — todas las apps de código abierto

</details>

---

## 👋 Introducción

Apunta a una palabra en cualquier aplicación de Windows, pulsa un atajo y obtén su definición, traducción, sinónimos y antónimos en un panel pequeño junto al puntero. CyberWords es un diccionario y traductor de escritorio ligero, sin cuenta, sin telemetría y sin listas de palabras empaquetadas que actualizar: consulta servicios públicos gratuitos y guarda las respuestas en caché local. Creado con **Tauri 2** y **React**.

*Libre y de código abierto (GPL-3.0-only): sin anuncios, sin analítica y sin recogida de datos en la nube. La comprobación automática de actualizaciones solo contacta con GitHub, y cada consulta llega únicamente al servicio que la responde.*

- **Privacidad:** consulta [PRIVACY.es.md](PRIVACY.es.md). Solo la palabra que buscas sale de tu equipo, y solo hacia el servicio elegido para esa respuesta. La comprobación automática de actualizaciones y la petición de pronunciación también se describen ahí.

> 🌐 La interfaz admite varios idiomas. Consulta [Idiomas y localización](https://github.com/CyberGems/CyberWords/wiki/Languages-and-Localization-es) para ver la lista actual y cómo cambiarlos.

---

<!-- Capturas: pendiente de la galería bilingüe EN/ES prevista en https://github.com/CyberGems/CyberGems.github.io/blob/main/docs/screenshots.md — sustituir el blockquote, conservar este encabezado y la entrada del índice. -->

## 🖼️ Capturas

Todavía no hay capturas publicadas. Mientras tanto, la [wiki](https://github.com/CyberGems/CyberWords/wiki/Home-es) describe el panel y la ficha de diccionario en detalle.

---

## 📖 ¿Por qué CyberWords?

Babylon tenía la idea correcta: definiciones y traducciones disponibles desde cualquier ventana, sin cambiar de aplicación. Murió, y su modelo de diccionarios locales murió con ella. CyberWords conserva la interacción y cambia el respaldo: servicios gratuitos tras una caché local, así una palabra consultada una vez es instantánea después y sigue disponible cuando un proveedor falla.

| Necesidad | Solución |
|---|---|
| Buscar una palabra sin salir de la app | Un atajo global lee la palabra bajo el puntero, o la frase que hayas seleccionado, y abre un panel a su lado |
| Obtener una respuesta real, no solo una traducción | Una ficha con categoría gramatical, definiciones, ejemplos, sinónimos y antónimos |
| Trabajar en más de un idioma | Traducción en ambos sentidos entre 21 idiomas |
| Seguir funcionando si falla un proveedor | Caché local de 30 días e historial buscable |
| Mantener el control de tus datos | Sin cuenta, sin telemetría y con interruptores para Google Translate, MyMemory, Datamuse y Wiktionary; Free Dictionary API sigue activa para definiciones en inglés |

---

## ✨ Funciones principales

### Captura

Windows expone texto mediante mecanismos que no tienen relación entre sí, y ninguno cubre todas las aplicaciones. CyberWords los prueba en orden: **UI Automation `TextPattern`** para navegadores, Office, WinUI y apps Electron (5–40 ms), **controles Win32 clásicos** mediante `EM_CHARFROMPOS` para Notepad y diálogos antiguos (1 ms), y **MSAA `accValue` / `accName`** como último recurso para proveedores antiguos. Si las tres fallan, el panel se abre igualmente con el campo de búsqueda y explica qué pasó.

El panel no tiene bordes, está siempre visible, se coloca junto al cursor en el monitor donde este se encuentra y se voltea si se saldría del área de trabajo. Al abrirse toma el foco del teclado para que puedas escribir o usar sus atajos de inmediato. Cuando la app de origen soporta rangos de texto accesibles, la palabra capturada queda resaltada allí mientras el panel está abierto.

Mantén Ctrl, Alt o Shift y haz clic en una palabra para buscarla, como hacía Babylon. El gesto viene desactivado; al activarlo, **Alt** es el modificador por defecto, porque Ctrl+clic y Shift+clic ya significan algo en navegadores y editores. Con Ctrl seleccionado, Ctrl+clic ya no abre un enlace en pestaña nueva. Los clics sin modificador no se tocan y un arrastre se ignora.

### Respuestas

- Ficha de diccionario con categoría gramatical, traducciones candidatas, traducciones inversas, definiciones y ejemplos.
- Sinónimos y antónimos como chips clicables; con **Copiar un término al hacer clic** activado (por defecto), un clic copia el término en lugar de iniciar una búsqueda nueva.
- Fichas honestas: si falta la traducción lo dice y nombra los servicios que respondieron, y los problemas de un proveedor se agrupan en una línea por servicio.
- Transcripción fonética y pronunciación, primero con Google Translate TTS y con las voces del sistema de Windows como respaldo sin conexión.
- Campo de búsqueda para las palabras que no se pueden capturar de la app de origen.
- Búsqueda en Ajustes que filtra todas las secciones en el sitio con `Ctrl+F`, y una hoja de atajos de teclado buscable que se abre con `Alt+K` o desde el menú **Ayuda**.
- Interfaz en seis idiomas (inglés, español, alemán, francés, italiano y portugués de Brasil), con 3 temas (CyberWords, Gris y Claro) más Sistema.
- Diez tintes de acento (cian, azul, violeta, fucsia, rosa, rojo, coral, ámbar, verde y plata) en todos los temas, incluido Gris, elegidos desde tarjetas de tema que previsualizan cada aspecto con el tinte activo.
- Configuración rápida en tres pasos para el idioma de interfaz, el tema, el tinte, los idiomas, los atajos y la captura con clic, reabrible desde Acerca de.

### Acerca de

Abre **Acerca de** desde el menú **Ayuda** del panel, la cabecera de la tarjeta de bandeja, el menú lateral **Ayuda** de la bandeja o **Ajustes → Acerca de**. Muestra la marca adaptativa, la versión instalada, la licencia GPL-3.0-only y, en la edición portable, un distintivo de portable.

La vista comprueba si hay actualizaciones, enlaza cinco aplicaciones destacadas de CyberGems, permite reabrir la configuración rápida y ofrece un pie con la web, la wiki, el repositorio, las incidencias, las versiones, la estrella en GitHub, la donación y la copia del diagnóstico. El diagnóstico incluye las versiones de la app y de Tauri, el motor WebView, la versión de Windows, el idioma, el tema y el estado de portable.

### Fuentes

Todas son gratuitas y sin clave, así que la app funciona al instalarse. Google Translate, MyMemory, Datamuse y Wiktionary se pueden desactivar en Ajustes → Fuentes; Free Dictionary API sigue activa para definiciones en inglés.

| Uso | Servicio | Notas |
|---|---|---|
| Traducción y fichas de palabra | Google Translate (`client=gtx`) | No oficial y no documentado. La ficha más completa. Se puede desactivar. |
| Traducción de respaldo | MyMemory | 5.000 caracteres al día, 50.000 con correo |
| Definiciones (inglés) | Free Dictionary API | `dictionaryapi.dev` |
| Definiciones (otros idiomas) | Wiktionary REST | El contenido es CC BY-SA |
| Sinónimos y antónimos | Datamuse | Inglés |

### Historial y datos

Cada consulta se guarda en una caché SQLite local durante 30 días y en un historial buscable que puedes podar y filtrar, con palabras guardadas que sobreviven a la poda. En Ajustes puedes elegir cuántas entradas conservar y borrar la caché, y en la vista Historial puedes borrar el historial. Nada se envía a otro sitio salvo la palabra que pediste, y solo al servicio que responde.

Consulta [¿Cómo se usa CyberWords?](https://github.com/CyberGems/CyberWords/wiki/How-Do-You-Use-es) para ver ejemplos cotidianos y la [wiki](https://github.com/CyberGems/CyberWords/wiki/Home-es) para las guías completas.

---

## ⬇️ Instalación

### 📥 Descargar

Descarga `CyberWords_{version}_x64-setup.exe` desde la [lista de versiones](https://github.com/CyberGems/CyberWords/releases). CyberWords está en 0.x, así que las versiones se marcan como **pre-release** y la lista es el lugar fiable para encontrar la más reciente. Los checksums SHA-256 se publican en `SHA256SUMS.txt` junto al instalador. Solo se publican el setup NSIS x64 y el ZIP portable.

### Instalar

1. Descarga y ejecuta el instalador.
2. Inicia CyberWords desde el menú Inicio; se queda en la bandeja del sistema.
3. Completa la configuración rápida en tres pasos, o reábrela después desde Acerca de.
4. Apunta a una palabra en cualquier aplicación y pulsa `Alt+Shift+D`, o selecciona antes una frase para traducirla entera.

Esta versión es para **Windows 10 y Windows 11 de 64 bits**, con el runtime WebView2 (incluido en ambos por defecto).

### 💼 Edición portable

Descarga el ZIP portable, descomprímelo en cualquier carpeta y ejecuta `CyberWords.exe`. Su perfil vive en una carpeta `data` junto al ejecutable, así que todo el conjunto se puede llevar en un USB. La versión portable nunca modifica el inicio automático de Windows y no comprueba ni instala actualizaciones desde la app; descarga el ZIP nuevo desde [Versiones](https://github.com/CyberGems/CyberWords/releases).

### 🛡️ Windows SmartScreen

El instalador no está firmado con Authenticode, así que Windows puede mostrar una advertencia de SmartScreen la primera vez que lo ejecutes. Es normal en un ejecutable sin firma, y el código es público para que puedas comprobar exactamente qué hace.

<details>
<summary><strong>Consulta cómo ejecutar el instalador (paso a paso)</strong></summary>

1. Ejecuta el archivo de instalación que descargaste, por ejemplo `CyberWords_<version>_x64-setup.exe`. Windows puede mostrar el diálogo azul «Windows protegió tu PC».
2. Pulsa el pequeño enlace **Más información**; el diálogo ampliado muestra el nombre del instalador.
3. Pulsa **Ejecutar de todos modos**. El instalador empieza normalmente.

Puedes verificar el archivo por tu cuenta: compara su SHA-256 con el de la versión, analízalo en VirusTotal o compílalo tú mismo. Más detalles: [guía de SmartScreen en la web](https://cybergems.org/download#smartscreen).

</details>

---

## 🧭 Cómo usar la app

CyberWords arranca en la bandeja del sistema; no abre ninguna ventana principal al iniciar. El clic izquierdo en el icono de la bandeja abre directamente el panel de búsqueda, y el clic derecho abre la tarjeta temática de bandeja con búsqueda, historial, ajustes, menús laterales de Ayuda y de la suite de CyberGems, control de fijado, una fila y un aviso en la cabecera cuando hay una versión nueva esperando (la comprobación manual está en Ayuda) y cabecera de Acerca de. El menú lateral de la suite de CyberGems se puede ocultar en Ajustes → Acerca de. El tooltip de la bandeja muestra el atajo de consulta, y el aviso de primer arranque para fijar el icono se abre en su propia ventana pasiva sin quitar el foco.

1. Apunta a una palabra en la app que estás leyendo y pulsa `Alt+Shift+D` para abrir el panel junto al puntero. Si seleccionas antes una frase o una oración, el mismo atajo traduce la selección, hasta 500 caracteres.
2. Escribe una palabra o una frase en el campo de búsqueda del panel cuando la captura no esté disponible, y elige allí el idioma de destino.
3. Abre **Historial** para revisar o guardar una consulta, o **Ajustes** para cambiar idiomas, fuentes, atajos y tema; dentro de Ajustes, `Ctrl+F` enfoca el campo de búsqueda.

La captura depende de que la app de origen exponga texto mediante accesibilidad; los terminales, los juegos y el texto dibujado en canvas no tienen ese árbol, así que el panel se abre con el campo de búsqueda en su lugar. Una app elevada no se puede leer salvo que CyberWords también se ejecute elevado. Cuando otra app no expone su selección mediante accesibilidad, **Ajustes → Captura → Respaldo por portapapeles para selecciones** permite que el atajo de consulta copie la selección con Ctrl+C, la lea y devuelva tu portapapeles a su estado anterior; las terminales conocidas siempre se omiten. Consulta [¿Cómo se usa CyberWords?](https://github.com/CyberGems/CyberWords/wiki/How-Do-You-Use-es) para ver ejemplos cotidianos y la guía completa.

---

## 🛠️ Stack tecnológico y arquitectura

### Requisitos del sistema

| Requisito | Mínimo |
|---|---|
| **Sistema operativo** | Windows 10 u 11 de 64 bits |
| **Arquitectura** | x64 |
| **Procesador** | Doble núcleo a 1 GHz o equivalente |
| **Memoria** | 2 GB |
| **Espacio en disco** | ~100 MB |
| **Entorno de ejecución** | WebView2 Evergreen Runtime (incluido por defecto en Windows 10 y 11) |
| **Privilegios** | Usuario estándar |

Para compilar desde el código: Node.js 20 LTS o posterior con npm, y Rust 1.80 o posterior.

### Instalar y ejecutar

```bash
npm install
npm run tauri dev        # desarrollar con recarga en caliente
npm run tauri build      # instalador NSIS y artefactos del actualizador
```

La compilación de versión firma los artefactos del actualizador, así que necesita la clave minisign: pon el contenido de `~/.tauri/cyberwords.key` en `TAURI_SIGNING_PRIVATE_KEY`, o la compilación se detiene a propósito. El instalador aparece en `src-tauri/target/release/bundle/nsis/` junto a su `.sig`, y lleva las seis tablas de idioma NSIS que declara `src-tauri/tauri.conf.json`.

### Comprobaciones

| Comando | Uso |
|---|---|
| `npm run format:check` | Formato con Prettier |
| `npm run i18n:check` | Paridad de claves en los seis idiomas, familias plurales, claves muertas y las etiquetas de bandeja generadas para Rust |
| `node scripts/smoke.mjs` | Invariantes rápidos, sin la app |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Pruebas unitarias de Rust |
| `cargo test --manifest-path src-tauri/Cargo.toml --test providers_live -- --ignored` | Comprobación de proveedores en vivo |

Las pruebas de proveedores en vivo consultan servicios reales y están ignoradas por defecto para que la suite normal quede offline y rápida. Un [workflow diario de GitHub Actions](https://github.com/CyberGems/CyberWords/actions/workflows/live-providers.yml) las ejecuta de forma programada y también se puede lanzar a mano, para detectar cambios de los proveedores sin bloquear el CI habitual.

### Inspeccionar una compilación de desarrollo

`npm run tauri dev` abre un puerto de depuración de WebView2 en loopback, solo en compilaciones de desarrollo. `npm run inspect` lo usa, y es la forma de ver lo que el panel dibuja de verdad sin hacer clic en la ventana:

```bash
npm run inspect -- state                    # ajustes y estado del menú de bandeja
npm run inspect -- menu                     # abre el menú y lista sus filas
npm run inspect -- shot panel.png --theme=light
npm run inspect -- shot panel.png --menu --themes   # panel-cyberwords/gray/light.png
npm run inspect -- eval "document.title"
```

Una captura descubrió un icono de cabecera que a 16 px se veía como una mancha, un defecto que leer el DOM no mostraba. El puerto no existe en la versión publicada, así que esto solo está disponible mientras desarrollas.

### 🏗️ Arquitectura

```text
CyberWords/
├── src-tauri/src/
│   ├── capture.rs          Captura UIA, Win32 y MSAA
│   ├── click_capture.rs    Gesto opcional de modificador+clic
│   ├── database.rs         Ajustes, caché e historial SQLite
│   ├── languages.rs        Tabla de idiomas y etiquetas del menú de bandeja, generadas
│   ├── lookup.rs           Orquestación de consultas y fichas
│   ├── pronounce.rs        TTS y respaldo con voces de Windows
│   ├── providers.rs        Fuentes gratuitas de diccionario y traducción
│   ├── shortcuts.rs        Atajos globales
│   └── updater.rs          Comprobación, descarga e instalación
├── frontend/src/
│   ├── components/         Panel, ficha, historial y ajustes
│   ├── data/languages.ts   Definición de idiomas
│   ├── hooks/              Comportamiento compartido de la UI
│   ├── i18n/               Seis catálogos de idioma y el registro de idiomas
│   └── utils/              Utilidades pequeñas
├── scripts/                Smoke, guard de i18n y sincronía de idiomas
└── .github/workflows/      Comprobaciones de CI, compilación, firma y publicación del manifiesto
```

La interfaz React se comunica con el núcleo Rust mediante comandos Tauri. Los artefactos del actualizador se firman con minisign y la clave pública se compila dentro de la app.

### 🌍 Ayuda a traducir

¿Encontraste una redacción mejor o un error en una traducción? Abre un pull request contra el catálogo de un idioma en este repositorio. Cambia solo el valor traducido, usa un pull request por idioma y ejecuta la verificación de localización antes de enviarlo. Consulta la [guía de traducciones](https://cybergems.org/es/translations/) o la [ruta del catálogo y el comando](https://github.com/CyberGems/CyberWords/wiki/Languages-and-Localization-es).

El inglés y el español los mantiene el autor. El alemán, el francés, el italiano y el portugués de Brasil aún no tienen un revisor nativo registrado, así que considera su redacción sin verificar hasta que un hablante la revise.

---

## ⌨️ Atajos de teclado

| Atajo | Acción |
|---|---|
| `Alt+Shift+D` | Buscar la palabra bajo el cursor o el texto seleccionado |
| `Alt+Shift+F` | Abrir el panel de búsqueda |
| `Ctrl` / `Alt` / `Shift` + clic | Buscar una palabra al hacer clic (desactivado por defecto, Alt como modificador por defecto) |
| `Alt+P` / `Alt+H` / `Alt+S` | Fijar el panel, abrir el historial, abrir los ajustes |
| `Alt+B` / `Alt+W` | Volver a la búsqueda, cerrar el panel |
| `Alt+K` | Abrir la hoja de atajos de teclado |
| `Ctrl+F` | Enfocar el buscador de Ajustes (en Ajustes) |

Los dos atajos globales se configuran en Ajustes. Si Windows rechaza una combinación porque otra aplicación ya la ocupa, la app sigue funcionando, pero ese atajo no se activará hasta que elijas otra. Los atajos con `Alt` funcionan mientras el panel tiene el foco, y cada tooltip de la cabecera muestra el suyo. Pulsa `Alt+K` para abrir la hoja de atajos buscable con todas las combinaciones en un solo sitio, o consulta [Atajos de teclado](https://github.com/CyberGems/CyberWords/wiki/Keyboard-Shortcuts-es) para la referencia completa.

---

## ⭐ Dale una estrella a CyberWords

¿Te sirve **CyberWords**? Deja una ⭐ en GitHub para apoyar el desarrollo y ayudar a más personas a encontrarla.

<p align="center">
  <a href="https://github.com/CyberGems/CyberWords">
    <img src="https://cybergems.org/media/star/cyberwords-star-es.gif" alt="Dale una estrella a CyberWords en GitHub" width="680" />
  </a>
</p>

---

## ❤️ Donar

**CyberWords** es 100 % libre y de código abierto. Si te resulta útil, considera [donar](https://cybergems.org/donate) o [dar una estrella al repositorio en GitHub](https://github.com/CyberGems/CyberWords) para apoyar el desarrollo. [Lee la historia completa](https://cybergems.org/about/) detrás del proyecto. ¡Gracias! 🙏

<p align="center">
  <a href="https://github.com/sponsors/CyberGems"><img src="https://img.shields.io/badge/Patrocinar-GitHub-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="Patrocinar CyberGems en GitHub" /></a>
</p>

<p align="center">
  <a href="https://www.paypal.com/donate/?hosted_button_id=M4PY3UPJA5Y6Q"><img src="https://img.shields.io/badge/Donar-PayPal-0070BA?style=for-the-badge&logo=paypal" alt="Donar por PayPal" /></a>
</p>

<p align="center">
  <a href="https://ko-fi.com/cybergems"><img src="https://img.shields.io/badge/Apóyame_en_Ko--fi-FF5E5B?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Apoyar en Ko-fi" /></a>
</p>

<p align="center">
  <a href="https://buymeacoffee.com/cybergems"><img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Invitar a un café" /></a>
</p>

<div align="center">

<details>
<summary><b>Donaciones cripto (BTC, ETH, USDT, LTC, DOGE): haz clic para ver las direcciones</b></summary>

| Activo | Dirección | QR |
|---|---|---|
| **<img src="assets/donate/btc.svg" width="18" height="18" alt="" />&nbsp;&nbsp;BTC** | <pre><code>bc1q5mxzz05nmvsheqzx7970euswta3fksxzcfzag4</code></pre> | <img src="assets/donate/qr-btc.png" width="90" height="90" alt="QR BTC" /> |
| **<img src="assets/donate/eth.svg" width="18" height="18" alt="" />&nbsp;&nbsp;ETH** | <pre><code>0x79b703Ec0f77493679Fcd280aF3b983E20c580B8</code></pre> | <img src="assets/donate/qr-eth.png" width="90" height="90" alt="QR ETH" /> |
| **<img src="assets/donate/usdt.svg" width="18" height="18" alt="" />&nbsp;&nbsp;USDT (ERC20 / BEP20)** | <pre><code>0x79b703Ec0f77493679Fcd280aF3b983E20c580B8</code></pre> | <img src="assets/donate/qr-eth.png" width="90" height="90" alt="QR USDT" /> |
| **<img src="assets/donate/usdt.svg" width="18" height="18" alt="" />&nbsp;&nbsp;USDT (TRC20)** | <pre><code>TSVbSk1HSyZ1NprCnAYiw56ECwXgH887mD</code></pre> | <img src="assets/donate/qr-usdt-tron.png" width="90" height="90" alt="QR USDT TRC20" /> |
| **<img src="assets/donate/ltc.svg" width="18" height="18" alt="" />&nbsp;&nbsp;LTC** | <pre><code>LWGnEHgcFCE2BRkzLnsdPDD8Y8ZeDK577X</code></pre> | <img src="assets/donate/qr-ltc.png" width="90" height="90" alt="QR LTC" /> |
| **<img src="assets/donate/doge.svg" width="18" height="18" alt="" />&nbsp;&nbsp;DOGE** | <pre><code>DRJ8XKP6PiSZ2amMWDeBawkfD2Sy2WTBsy</code></pre> | <img src="assets/donate/qr-doge.png" width="90" height="90" alt="QR DOGE" /> |

> ⚠️ Envía solo el activo seleccionado en la red indicada. Usar la red incorrecta provocará la pérdida permanente de fondos.

</details>

</div>

---

## 📄 Licencia

CyberWords se distribuye bajo los términos de la GNU General Public License v3.0 únicamente (GPL-3.0-only). Consulta [LICENSE](LICENSE) para el texto completo.

Este proyecto usa asistentes de programación con IA. Consulta la [declaración de IA](AI-DISCLOSURE.es.md).

Copyright (C) 2026 CyberGems

---

## ❓ Preguntas frecuentes

Para preguntas frecuentes, solución de problemas y configuración detallada, visita la [FAQ](https://github.com/CyberGems/CyberWords/wiki/FAQ-es) o la [portada de la wiki](https://github.com/CyberGems/CyberWords/wiki/Home-es).

> Fuente de documentación: la [wiki de GitHub](https://github.com/CyberGems/CyberWords/wiki/Home-es) es canónica y se edita mediante el checkout `CyberWords.wiki`. La web todavía no publica CyberWords.

---

<div align="center">

### ¡Gracias por usar CyberWords! 🎉

Creado por [**CyberGems**](https://cybergems.org)

</div>

---

## 🔗 Ver también

Más apps libres, de código abierto y centradas en la privacidad de [**CyberGems**](https://github.com/CyberGems):

| App | Descripción |
|:---:|---|
| 🕐&nbsp;[**CyberClock**](https://github.com/CyberGems/CyberClock#readme) | Reloj, calendario, temporizador, cronómetro, relajación y herramientas flotantes para Windows. |
| 📢&nbsp;[**CyberFeeds**](https://github.com/CyberGems/CyberFeeds#readme) | Sigue sitios web, YouTube y Reddit en un espacio de lectura tranquilo y privado. |
| 🔒&nbsp;[**CyberGo**](https://github.com/CyberGems/CyberGo#readme) | Una agenda local y privada para tareas, eventos y recordatorios en Windows. |
| 🚀&nbsp;[**CyberLauncher**](https://github.com/CyberGems/CyberLauncher#readme) | Encuentra apps y archivos, lanza favoritos y vuelve al trabajo en segundos. |
| 💻&nbsp;[**CyberManager**](https://github.com/CyberGems/CyberManager#readme) | Mira qué ralentiza tu PC y actúa sin perder tu lugar. |
| 📝&nbsp;[**CyberNotes**](https://github.com/CyberGems/CyberNotes#readme) | Capta ideas, organiza tus pensamientos y ten notas útiles a mano, todo en tu PC. |
| ⚡&nbsp;[**CyberPaste**](https://github.com/CyberGems/CyberPaste#readme) | Recupera todo lo que has copiado —texto, código, imágenes y archivos— 100 % en local. |
| 📸&nbsp;[**CyberSnap**](https://github.com/CyberGems/CyberSnap#readme) | Captura, anota y comparte capturas, grabaciones, texto y color con rapidez. |
| ⭐&nbsp;[**CyberTray**](https://github.com/CyberGems/CyberTray#readme) | Tus apps, archivos y enlaces favoritos, a un gesto y sin una barra saturada. |
| 💫&nbsp;[**CyberViewer**](https://github.com/CyberGems/CyberViewer#readme) | Abre imágenes y vídeos rápido, explora carpetas completas y haz los retoques necesarios. |
| 🛡️&nbsp;[**CyberWall**](https://github.com/CyberGems/CyberWall#readme) | Elige qué apps pueden conectarse. Revisa las nuevas conexiones y conserva las reglas que funcionan. |

➡️ **[Explora todas las apps en cybergems.org](https://cybergems.org)**
