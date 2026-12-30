<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberWords/master/frontend/public/icon.png" width="96" alt="CyberWords">
</p>

## 📖 CyberWords {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- LENGTH: GitHub cuts release bodies around 10,000 characters on the releases list page and can split a link or table there, so keep this rendered body under 9,700 characters. `node .github/scripts/validate-release-summary.mjs` enforces it. -->
<!-- changelog-summary:start -->
Adds an About view and redesigned tray menu with suite flyouts, keyboard-friendly menus, clearer search and localized errors, and hardens settings, storage, network and release integrity.
<!-- changelog-summary:end -->

---

### ✨ Key Features & Highlights

**New features**

- 🧭 **About CyberWords**: A dedicated About view opens from Settings, the panel Help menu or the tray Help flyout, with the adaptive brand, version, license, update status, featured CyberGems apps and a diagnostics report. The panel and tray Help menus share the suite order and labels and point to Quick setup.
- 🍱 **A tray menu with suite flyouts**: The tray menu is a glass card with side flyouts for Help and More from CyberGems, official suite app rows, a pinned check mark and a red exit row; Settings can hide recommendations.

**Improvements**

- ⌨️ **Keyboard-friendly context menus**: Text-field menus focus the first enabled action, navigate with arrows, Home and End, restore focus on close and wire Ctrl+Z/Y/X/C/V/A into the shared undo stack.
- 🔍 **Consistent search fields**: Every search box, including the history filter, shares the suite focus highlight with an accent icon, animated underline, reduced motion and a clear button.
- 🌐 **Localized errors and shortcut feedback**: Backend failures and provider problems arrive as stable codes in all six languages, and Settings reports invalid, reserved, duplicate or taken global shortcuts.

**Fixes**

- 🧹 **Cleaner Wiktionary and definitions**: Wiktionary definitions drop style, script, comment and HTML artifacts, and routing follows Google's detected language so non-English words query the matching Wiktionary.
- 🎯 **Capture, cache and settings sync fixes**: Classic edit captures keep the first character and cursor offset, only complete lookups are cached, Escape closes only the open menu or dialog, and settings saves send only renderer-owned fields.
- 🖼️ **Tray menu geometry and fit**: The tray card stays anchored while flyouts swap in a fixed window without flicker, points chevrons right and gives its pin tip buttons readable white text.
- 🛡️ **Safer settings, storage and I/O**: Invalid languages, themes, tints, click modes, history limits, shortcuts and panel sizes are normalized or ignored, a corrupt row is backed up before defaults return, unusable shortcuts keep existing bindings, and captured words stay out of the logs. SQLite and clipboard work runs off the async runtime, migrations and cache pruning commit atomically, and provider JSON, audio and the shared HTTP client stay within size and time limits.
- ♿ **Keyboard and screen-reader fixes**: Printable keys and Space no longer switch views while a button has focus, lookup states are announced, language selects have accessible names, and the history delete button shows on keyboard focus.

**Security**

- 🔐 **Verifiable releases**: Every GitHub Actions reference is pinned by commit SHA, release artifacts receive provenance attestations, and each release publishes an SBOM, with a guard against regressions.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Añade una vista Acerca de y un menú de bandeja con submenús del conjunto, menús de teclado, búsqueda clara y errores localizados, y refuerza ajustes, almacenamiento, red e integridad.

---

### ✨ Novedades destacadas

**Funciones nuevas**

- 🧭 **Acerca de CyberWords**: Una vista Acerca de se abre desde Ajustes, el menú Ayuda del panel o el submenú de la bandeja, con la marca adaptativa, la versión, la licencia, el estado de actualizaciones, apps destacadas y un diagnóstico copiable. Los menús Ayuda del panel y de la bandeja comparten el orden y las etiquetas y señalan Configuración rápida.
- 🍱 **Menú de bandeja con submenús del conjunto**: El menú de bandeja es una tarjeta de cristal con submenús laterales para Ayuda y Más de CyberGems, filas con las apps oficiales, marca en la fijada y una fila roja de salida; Ajustes puede ocultar recomendaciones.

**Mejoras**

- ⌨️ **Menús contextuales accesibles por teclado**: Los menús de campos de texto enfocan la primera acción habilitada, navegan con flechas, Inicio y Fin, devuelven el foco al campo al cerrarse y conectan Ctrl+Z/Y/X/C/V/A a la pila de deshacer compartida.
- 🔍 **Campos de búsqueda coherentes**: Todas las cajas de búsqueda, incluido el filtro del historial, comparten el resaltado del conjunto con icono y cursor de acento, subrayado animado, movimiento reducido y botón de limpiar.
- 🌐 **Errores localizados y estado de atajos**: Los fallos del backend y de proveedores llegan como códigos estables en seis idiomas, y Ajustes indica si un atajo global es inválido, reservado, duplicado u ocupado.

**Correcciones**

- 🧹 **Wiktionary y definiciones más limpias**: Las definiciones eliminan estilos, scripts, comentarios y restos de HTML o entidades, y el enrutado sigue el idioma detectado por Google para consultar el Wiktionary correspondiente.
- 🎯 **Correcciones de captura, caché y sincronía**: La captura de controles clásicos conserva el primer carácter y el cursor, solo se almacenan búsquedas completas, Escape cierra solo el menú o diálogo abierto y los ajustes envían solo campos del renderer.
- 🖼️ **Geometría y encaje del menú de bandeja**: La tarjeta sigue anclada mientras los submenús se cambian en una ventana fija sin parpadeos, apunta los chevrones a la derecha y usa texto blanco legible en los botones del aviso de fijar.
- 🛡️ **Ajustes, perfiles y E/S más seguros**: Ajustes inválidos de idioma, tema, tinte, clic, historial, atajos y panel se normalizan o ignoran, un ajuste corrupto se respalda antes de restaurar valores por defecto, los atajos duplicados o inutilizables conservan las ligaduras existentes y las palabras capturadas no se escriben en los registros. El trabajo de SQLite y portapapeles sale del runtime asíncrono, las migraciones confirman de forma atómica, y el JSON de proveedores, el audio y el cliente HTTP respetan límites de tamaño y tiempo.
- ♿ **Correcciones de teclado y lector de pantalla**: Las teclas imprimibles y Espacio ya no cambian de vista cuando el foco está en un botón, la carga y los errores se anuncian, los selectores de idioma tienen nombre accesible y el botón de borrar del historial se ve con foco de teclado.

**Seguridad**

- 🔐 **Versiones verificables**: Todas las referencias de GitHub Actions están fijadas por SHA de commit, los artefactos reciben atestación de procedencia y cada versión publica un SBOM, con una guarda que falla si alguna protección se degrada.

### ℹ️ Antes de instalar

- **Windows:** esta versión no está firmada. Si SmartScreen avisa, elige **Más información › Ejecutar de todas formas**. Con Smart App Control activado, Windows bloquea programas sin firmar; consulta la [política de firma de código](https://github.com/CyberGems/.github/blob/main/CODE_SIGNING.md). Verifica el SHA256 de abajo.

</details>

---

### ℹ️ Before you install

- **Windows:** this release is not code-signed yet. If SmartScreen warns, choose **More info › Run anyway**. With Smart App Control on, Windows blocks unsigned programs; see the [code signing policy](https://github.com/CyberGems/.github/blob/main/CODE_SIGNING.md). Verify the SHA256.

---

### 📦 Downloads & Packages

> ⬇️ **Direct download:** click a file name to download it now.

| File | Description | Platform |
| :--- | :--- | :--- |
| **[`CyberWords_{{VERSION_NUM}}_x64-setup.exe`](https://github.com/CyberGems/CyberWords/releases/download/{{VERSION}}/CyberWords_{{VERSION_NUM}}_x64-setup.exe)** | 🚀 **Recommended Installer** (NSIS Setup) | Windows 10 / 11 (x64) |
| **[`CyberWords_{{VERSION_NUM}}_x64-portable.zip`](https://github.com/CyberGems/CyberWords/releases/download/{{VERSION}}/CyberWords_{{VERSION_NUM}}_x64-portable.zip)** | 💼 **Portable Build** (no installation; data stays in a `data` folder) | Windows 10 / 11 (x64) |

---

### 🔐 VirusTotal and SHA256

> 🇺🇸 🛡️ The report opens on VirusTotal and does not download anything. One or two antivirus providers may flag a safe file while the rest clear it; that is usually a false alarm. The software is threat-free and the [source code is public](https://github.com/CyberGems/CyberWords). Compare the SHA-256 below with your download.
> 🇪🇸 🛡️ El informe se abre en VirusTotal y no descarga nada. A veces uno o dos proveedores de antivirus marcan un archivo seguro mientras los demás lo dan por limpio; suele ser una falsa alarma. El software está libre de amenazas y el [código es público](https://github.com/CyberGems/CyberWords). Compara el SHA-256 de abajo con tu descarga.

**Installer**: [View VirusTotal report](https://www.virustotal.com/gui/file/{{INSTALLER_HASH}})

```text
{{INSTALLER_HASH}}
```

**Portable**: [View VirusTotal report](https://www.virustotal.com/gui/file/{{PORTABLE_HASH}})

```text
{{PORTABLE_HASH}}
```
Checksums are also in [SHA256SUMS.txt](https://github.com/CyberGems/CyberWords/releases/download/{{VERSION}}/SHA256SUMS.txt).

---

📜 **Changelog:** [CHANGELOG.md](https://github.com/CyberGems/CyberWords/blob/master/CHANGELOG.md).

*Crafted with precision by [CyberGems](https://cybergems.org) · 🇺🇸 Support the project: [Donate](https://cybergems.org/donate) · 🇪🇸 Apoya el proyecto: [Donar](https://cybergems.org/donate)*
