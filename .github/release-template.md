<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberWords/master/frontend/public/icon.png" width="96" alt="CyberWords">
</p>

## 📖 CyberWords {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- changelog-summary:start -->
Adds a dedicated About view and a redesigned tray menu with suite flyouts, keyboard-accessible text fields, clearer search fields and localized errors, while hardening settings, storage, network handling and release integrity.
<!-- changelog-summary:end -->

> **New to CyberWords?** A lightweight Windows dictionary and translator that reads the word under your pointer and answers in a panel next to it.

---

### ✨ Key Features & Highlights

**New features**

- 🧭 **About CyberWords**: A dedicated About view opens from Settings, the panel Help menu or the tray Help flyout, showing the adaptive brand, installed version, license, update status, five featured CyberGems apps, quick setup access, allowlisted footer links and a copyable diagnostics report.
- 🍱 **A tray menu with suite flyouts**: The tray menu is now a glass card with side flyouts for Help and More from CyberGems, a clickable brand header, official suite app rows, chord keycaps, a check mark on the pinned row and a red exit row, while Settings can hide suite recommendations.

**Improvements**

- 🧰 **Help menus that match the suite**: The panel and tray Help menus share the suite order and labels, add diagnostics, website, donate and star entries, and point to Quick setup instead of the old welcome guide name, translated across all six languages.
- ⌨️ **Keyboard-friendly context menus**: Text-field menus focus their first enabled action, navigate with arrows, Home and End, restore focus to the field on close and wire Ctrl+Z/Y/X/C/V/A through the shared undo stack, including when Paste becomes available after the menu opens.
- 🔍 **Consistent search fields**: Every search box, including the history filter, shares the suite focus highlight with an accent icon, animated underline and accent caret, respects reduced motion and keeps a clear button that never collapses the field.
- 🌐 **Localized errors and shortcut feedback**: Backend failures and provider problems arrive as stable codes translated into all six languages, and Settings reports when a global shortcut is invalid, reserved, duplicate, taken by another application or registered.

**Fixes**

- 🧹 **Cleaner Wiktionary and definitions**: Wiktionary definitions drop style, script, comment and HTML or entity artifacts, and definition routing follows Google's detected language so non-English words query the matching Wiktionary and skip English-only providers.
- 🎯 **Capture, cache and settings sync fixes**: Classic edit captures keep the first character and cursor offset, only complete lookups are cached, Escape closes only the open menu or dialog, windows are built after shared state, and settings saves send only renderer-owned fields while staying in sync with backend changes.
- 🖼️ **Tray menu geometry and fit**: The tray card stays anchored to its seat while flyouts swap inside a fixed window without flicker or screen jumps, fits narrow work areas without clipping labels, points chevrons right and gives its pin tip buttons readable white text on adjusted accent fills.
- 🛡️ **Safer settings and profiles**: Invalid languages, themes, tints, click modes, history limits, shortcuts and panel sizes are normalized or ignored, a corrupt settings row is backed up before defaults return, duplicate or unusable shortcuts keep the existing global bindings, and captured words stay out of the logs.
- 🧪 **More resilient backend I/O**: SQLite and clipboard work runs off the async runtime, migrations and cache pruning commit atomically with a busy timeout, and provider JSON, pronunciation audio and the shared HTTP client stay within size and time limits.
- 🔄 **State races and saves**: Settings saves run in order and roll back to the last confirmed state on failure, stale history results cannot overwrite newer rows, and pronunciation highlights and stops each clip from its completion event.
- ♿ **Keyboard and screen-reader fixes**: Printable keys and Space no longer switch views while a button or interactive control has focus, lookup loading and errors are announced, language selects have accessible names, and the history delete button becomes visible on keyboard focus.

**Security**

- 🔐 **Verifiable releases**: Every GitHub Actions reference is pinned by commit SHA across all workflows, release artifacts receive build provenance attestations, and each release publishes an SBOM, with a guard that fails if any protection regresses.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Añade una vista Acerca de y un menú de bandeja rediseñado con submenús del conjunto, campos de texto accesibles por teclado, búsqueda más clara y errores localizados, además de reforzar ajustes, almacenamiento, red e integridad de las versiones.

> **¿Nuevo en CyberWords?** Un diccionario y traductor ligero para Windows que lee la palabra bajo el puntero y responde en un panel junto a ella.

---

### ✨ Novedades destacadas

**Funciones nuevas**

- 🧭 **Acerca de CyberWords**: Una vista Acerca de dedicada se abre desde Ajustes, el menú Ayuda del panel o el submenú Ayuda de la bandeja, con la marca adaptativa, la versión instalada, la licencia, el estado de actualizaciones, cinco aplicaciones destacadas de CyberGems, acceso a la configuración rápida, enlaces permitidos en el pie y un diagnóstico copiable.
- 🍱 **Menú de bandeja con submenús del conjunto**: El menú de bandeja es ahora una tarjeta de cristal con submenús laterales para Ayuda y Más de CyberGems, cabecera de marca pulsable, filas con las apps oficiales del conjunto, teclas de atajo, marca de verificación en la fila fijada y una fila roja de salida; Ajustes permite ocultar las recomendaciones del conjunto.

**Mejoras**

- 🧰 **Menús de Ayuda al estilo del conjunto**: Los menús Ayuda del panel y de la bandeja comparten orden y etiquetas del conjunto, añaden diagnóstico, web, donación y estrella, y señalan Configuración rápida en lugar del antiguo nombre de guía de bienvenida, traducido a los seis idiomas.
- ⌨️ **Menús contextuales accesibles por teclado**: Los menús de campos de texto enfocan la primera acción habilitada, navegan con flechas, Inicio y Fin, devuelven el foco al campo al cerrarse y conectan Ctrl+Z/Y/X/C/V/A con la pila de deshacer compartida, incluso cuando Pegar se habilita después de abrir el menú.
- 🔍 **Campos de búsqueda coherentes**: Todas las cajas de búsqueda, incluido el filtro del historial, comparten el resaltado del conjunto con icono y cursor de acento, subrayado animado, respeto al movimiento reducido y un botón de limpiar que no colapsa el campo.
- 🌐 **Errores localizados y estado de atajos**: Los fallos del backend y los problemas de proveedores llegan como códigos estables traducidos a los seis idiomas, y Ajustes indica si un atajo global es inválido, reservado, duplicado, está ocupado por otra aplicación o quedó registrado.

**Correcciones**

- 🧹 **Wiktionary y definiciones más limpias**: Las definiciones de Wiktionary eliminan estilos, scripts, comentarios y restos de HTML o entidades, y el enrutado de definiciones sigue el idioma detectado por Google para que las palabras no inglesas consulten el Wiktionary correspondiente y omitan proveedores solo ingleses.
- 🎯 **Correcciones de captura, caché y sincronía**: La captura de controles de edición clásicos conserva el primer carácter y el desplazamiento del cursor, solo se almacenan búsquedas completas, Escape cierra solo el menú o diálogo abierto, las ventanas se crean después del estado compartido y los ajustes envían solo campos del renderer manteniéndose sincronizados con el backend.
- 🖼️ **Geometría y encaje del menú de bandeja**: La tarjeta de bandeja sigue anclada a su asiento mientras los submenús se cambian dentro de una ventana fija sin parpadeos ni saltos de pantalla, cabe en áreas estrechas sin recortar etiquetas, apunta los chevrones a la derecha y usa texto blanco legible en los botones del aviso de fijar sobre rellenos de acento ajustados.
- 🛡️ **Ajustes y perfiles más seguros**: Idiomas, temas, tintes, modos de clic, límites de historial, atajos y tamaños de panel inválidos se normalizan o ignoran, un ajuste corrupto se respalda antes de restaurar valores por defecto, los atajos duplicados o inutilizables conservan las ligaduras globales existentes y las palabras capturadas no se escriben en los registros.
- 🧪 **E/S del backend más resistente**: El trabajo de SQLite y portapapeles sale del runtime asíncrono, las migraciones y la poda de caché confirman de forma atómica con un tiempo de espera ocupado, y el JSON de proveedores, el audio de pronunciación y el cliente HTTP compartido respetan límites de tamaño y tiempo.
- 🔄 **Carreras de estado y guardados**: Los guardados de ajustes se ejecutan en orden y revierten al último estado confirmado si fallan, los resultados obsoletos del historial no pisan filas más nuevas y la pronunciación resalta y detiene cada clip según su evento de finalización.
- ♿ **Correcciones de teclado y lector de pantalla**: Las teclas imprimibles y Espacio ya no cambian de vista cuando el foco está en un botón o control interactivo, la carga y los errores de búsqueda se anuncian, los selectores de idioma tienen nombre accesible y el botón de borrar del historial se ve al recibir foco por teclado.

**Seguridad**

- 🔐 **Versiones verificables**: Todas las referencias de GitHub Actions están fijadas por SHA de commit en todos los workflows, los artefactos de versión reciben atestación de procedencia de compilación y cada versión publica un SBOM, con una guarda que falla si alguna protección se degrada.

### ℹ️ Antes de instalar

- **Windows:** esta versión aún no está firmada digitalmente. SmartScreen puede avisar antes de ejecutarla: **Más información › Ejecutar de todas formas**. Cuando Smart App Control está activado, Windows rechaza programas sin firmar; consulta la [política de firma de código](https://github.com/CyberGems/.github/blob/main/CODE_SIGNING.md). Verifica la descarga con los checksums SHA256 que aparecen más abajo.

</details>

---

### ℹ️ Before you install

- **Windows:** this release is not code-signed yet. SmartScreen may ask before it runs: **More info › Run anyway**. Where Smart App Control is on, Windows refuses unsigned programs; see the [code signing policy](https://github.com/CyberGems/.github/blob/main/CODE_SIGNING.md). Verify the download with the SHA256 checksums below.

---

### 📦 Downloads & Packages

> ⬇️ **Direct download:** click a file name to download it now. Same files as in **Assets** at the bottom of this page.

| File | Description | Platform |
| :--- | :--- | :--- |
| **[`CyberWords_{{VERSION_NUM}}_x64-setup.exe`](https://github.com/CyberGems/CyberWords/releases/download/{{VERSION}}/CyberWords_{{VERSION_NUM}}_x64-setup.exe)** | 🚀 **Recommended Installer** (NSIS Setup with Start Menu, Desktop & Startup options) | Windows 10 / 11 (x64) |
| **[`CyberWords_{{VERSION_NUM}}_x64-portable.zip`](https://github.com/CyberGems/CyberWords/releases/download/{{VERSION}}/CyberWords_{{VERSION_NUM}}_x64-portable.zip)** | 💼 **Portable Build** (no installation; keeps its data in a `data` folder beside the executable) | Windows 10 / 11 (x64) |

---

### 🔐 VirusTotal and SHA256

> 🇺🇸 🛡️ The report opens on VirusTotal and does not download anything. Sometimes one or two antivirus providers flag a safe file while the rest clear it; that is usually a false alarm. Our software is threat-free and the [source code is public](https://github.com/CyberGems/CyberWords), so anyone can check it. Compare the SHA-256 below with your download and use only the links on this page.
> 🇪🇸 🛡️ El informe se abre en VirusTotal y no descarga nada. A veces uno o dos proveedores de antivirus marcan un archivo seguro como amenaza, mientras los demás lo dan por limpio; suele ser una falsa alarma. Nuestro software está libre de amenazas y el [código es público](https://github.com/CyberGems/CyberWords), cualquiera puede comprobarlo. Compara el SHA-256 de abajo con tu descarga y usa solo los enlaces de esta página.

**Installer**: [View VirusTotal report](https://www.virustotal.com/gui/file/{{INSTALLER_HASH}})

```text
{{INSTALLER_HASH}}
```

**Portable**: [View VirusTotal report](https://www.virustotal.com/gui/file/{{PORTABLE_HASH}})

```text
{{PORTABLE_HASH}}
```
The checksums are also available as a downloadable [SHA256SUMS.txt](https://github.com/CyberGems/CyberWords/releases/download/{{VERSION}}/SHA256SUMS.txt).

---

📜 **Full changelog:** browse every version in [CHANGELOG.md](https://github.com/CyberGems/CyberWords/blob/master/CHANGELOG.md).

*Crafted with precision by [CyberGems](https://cybergems.org) · 🇺🇸 Support the project: [Donate](https://cybergems.org/donate) · 🇪🇸 Apoya el proyecto: [Donar](https://cybergems.org/donate)*
