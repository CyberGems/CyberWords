# CyberWords

**Consulta la palabra que está bajo el cursor, en cualquier parte de Windows.**

CyberWords es un diccionario y traductor de escritorio ligero. Apunta a una palabra en cualquier aplicación, pulsa un atajo y obtén su definición, traducción, sinónimos y antónimos en un panel pequeño junto al puntero. Sin cuenta, sin telemetría y sin listas de palabras empaquetadas que actualizar: consulta servicios públicos gratuitos y guarda las respuestas en caché local.

Forma parte del suite [CyberGems](https://cybergems.org).

## Por qué existe

Babylon tenía la idea correcta: traducción y definiciones disponibles desde cualquier ventana, sin cambiar de aplicación. Murió, y su modelo de diccionarios locales murió con ella. CyberWords conserva la interacción y cambia el respaldo: servicios online gratuitos tras una capa de caché, así una palabra consultada una vez es instantánea después y sigue disponible cuando un proveedor falla.

## Cómo funciona la captura

Windows expone texto mediante mecanismos que no tienen relación entre sí, y ninguno cubre todas las aplicaciones. CyberWords los prueba en orden:

1. **UI Automation `TextPattern`**: navegadores, Office, WinUI, Electron y apps basadas en Chromium. Devuelve la palabra exacta con su rango de texto. Medido entre 5 y 40 ms.
2. **Controles Win32 clásicos** mediante `EM_CHARFROMPOS`: Notepad, diálogos antiguos, todo lo construido sobre controles comunes. Estos no exponen ningún patrón de texto de UIA, así que esta vía no es opcional. Medido en 1 ms.
3. **MSAA `accValue` / `accName`**: último recurso para proveedores antiguos. Puede devolver un campo completo en vez de una palabra, así que se trata como baja confianza.

Si las tres fallan, el panel se abre igualmente con el campo de búsqueda y explica qué pasó, en lugar de parecer que no hace nada.

El panel es una ventana sin bordes, siempre visible, colocada junto al cursor, en el monitor donde está el cursor, y volteada cuando se saldría del área de trabajo de ese monitor. Los escritorios multimonitor con escalas distintas se resuelven monitor a monitor. Nunca roba el foco a la aplicación que estabas leyendo.

## Pronunciación

Pulsa el botón del altavoz para oír la palabra. Dos vías, en orden:

1. **Google Translate TTS**, el mismo endpoint sin clave que usa el traductor web. Devuelve un MP3 real con el acento del idioma destino, que es lo que busca quien aprende.
2. **Las voces del sistema de Windows** cuando no hay red o el endpoint rechaza, así la pronunciación funciona sin conexión.

El `speechSynthesis` de WebView2 se evita a propósito: en Windows dice una frase dos veces en cuanto se le asigna una voz.

## Referencia visual

Cuando se captura una palabra de otra aplicación, CyberWords la selecciona allí
mediante UI Automation, así que la palabra queda resaltada mientras el panel
está abierto. Ese es el comportamiento de Babylon: siempre ves lo que se
capturó.

El resaltado depende de que la aplicación de origen soporte rangos de texto
accesibles. Funciona en Chromium y Edge (verificado en pantalla). Firefox suele
exponer su texto sin un rango seleccionable, y los controles Win32 clásicos no
tienen ninguno, así que esos simplemente no muestran resaltado. En ese caso no
falla nada ni se muestra un error.

## Buscar al hacer clic (opcional)

Mantén Ctrl, Alt o Shift y haz clic en una palabra para buscarla, como hacía Babylon. **Alt es el valor por defecto** porque Ctrl+clic y Shift+clic ya significan algo en navegadores y editores; se pueden elegir Ctrl, Alt o Shift, y botón izquierdo o derecho.

Es opcional porque el gesto tiene un coste real, verificado en Windows 11: un clic que dispara una búsqueda es un clic que la aplicación de debajo nunca recibe. Con Ctrl seleccionado, Ctrl+clic en un enlace ya no lo abre en pestaña nueva, porque el hook consume el clic. Los clics sin modificador no se tocan, y un par pulsar-soltar que se movió más de unos píxeles se trata como arrastre y se ignora, así que las selecciones siguen funcionando.

Si ese intercambio no compensa, el atajo global llega al mismo resultado sin interferir.

## Fuentes

Todas son gratuitas y sin clave, así que la app funciona al instalarse.

| Uso | Servicio | Notas |
|---|---|---|
| Traducción y fichas de palabra | Google Translate (`client=gtx`) | No oficial y no documentado. La ficha más completa. Se puede desactivar. |
| Traducción de respaldo | MyMemory | 5.000 caracteres al día, 50.000 con correo |
| Definiciones (inglés) | Free Dictionary API | `dictionaryapi.dev` |
| Definiciones (otros idiomas) | Wiktionary REST | El contenido es CC BY-SA |
| Sinónimos y antónimos | Datamuse | Inglés |

Cada consulta se guarda en una caché SQLite local durante 30 días y en un historial buscable que puedes podar. Nada se envía a otro sitio salvo la palabra que pediste, y solo al servicio que responde. CyberWords no tiene backend propio.

## Funciones

- Atajo global para capturar la palabra bajo el puntero, y otro para abrir el campo de búsqueda
- Los atajos son configurables y la app se niega a guardar una combinación que otra aplicación ya ocupa
- Ficha de diccionario con categoría gramatical, traducciones candidatas, traducciones inversas, definiciones y ejemplos
- Sinónimos y antónimos como chips clicables
- Transcripción fonética cuando la fuente la ofrece
- Interfaz de panel compacta inspirada en el modo Compacto de CyberPaste: una cabecera, una línea de búsqueda, lista densa de resultados
- Historial buscable con palabras guardadas que sobreviven a la poda
- Tres temas: CyberWords (por defecto), Gris y Claro, más Sistema
- Interfaz en inglés y español
- Icono en la bandeja con acciones rápidas; instancia única
- Compilación portable mediante la feature de Cargo `portable`

## Teclado

| Acción | Por defecto |
|---|---|
| Buscar la palabra bajo el cursor | `Ctrl+Shift+D` |
| Abrir el panel de búsqueda | `Ctrl+Shift+F` |

Por convención del suite, las acciones locales usan un modificador más una tecla; los dos atajos por defecto son globales porque deben funcionar mientras otra aplicación tiene el foco. Ambos se configuran en Ajustes.

## Instalación

Descarga el setup desde [releases/latest](https://github.com/CyberGems/CyberWords/releases/latest): `CyberWords_{version}_x64-setup.exe`. Solo se publican el setup NSIS x64 y el ZIP portable.

La versión portable guarda su perfil en una carpeta `data` junto al ejecutable y nunca modifica el inicio automático de Windows.

## Compilar

Requisitos: Node 20+, Rust 1.80+ y el runtime WebView2 (presente en Windows 10 y 11 por defecto).

```bash
npm install
npm run tauri dev        # desarrollar con recarga en caliente
npm run tauri build      # instalador NSIS y artefactos del actualizador
```

Comprobaciones:

```bash
npm run format:check     # Prettier
npm run i18n:check       # paridad de claves de traducción
node scripts/smoke.mjs   # invariantes rápidos, sin la app
cargo test --manifest-path src-tauri/Cargo.toml                 # pruebas unitarias
cargo test --manifest-path src-tauri/Cargo.toml --test providers_live -- --ignored  # proveedores en vivo
```

Las pruebas de proveedores en vivo consultan los servicios reales; están ignoradas por defecto para que la suite normal quede offline y rápida. Ejecútalas cuando necesites saber si una respuesta upstream sigue encajando con los parsers.

## Notas y límites

- Solo Windows. La cascada de captura es Win32, UIA y MSAA.
- Windows protege las ventanas elevadas frente a procesos de menor integridad: CyberWords no puede leer texto de una app ejecutada como Administrador salvo que él también se eleve, cosa que no hace por defecto.
- Terminales, juegos y texto dibujado en canvas no exponen árbol de accesibilidad; la captura ahí es poco fiable por diseño de la plataforma, no por un error.
- La cuota anónima de MyMemory es de 5.000 caracteres al día, suficiente para palabras y frases cortas y no pensada para párrafos.
- El endpoint de Google es no oficial. Está etiquetado como tal en Ajustes y se puede desactivar; entonces MyMemory se encarga solo de la traducción.

## Licencia

GPLv3. Ver [LICENSE](LICENSE). El contenido de Wiktionary es CC BY-SA y se atribuye en el panel.
