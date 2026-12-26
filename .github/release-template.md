<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberWords/master/frontend/public/icon.png" width="96" alt="CyberWords">
</p>

## 📖 CyberWords {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- changelog-summary:start -->
Adds a searchable Settings view and keyboard shortcuts sheet, live theme cards with ten accent tints, a focus-safe tray pin tip, shortcut-aware tray tooltip, adaptive branding and tighter security.
<!-- changelog-summary:end -->

> **New to CyberWords?** A lightweight Windows dictionary and translator that reads the word under your pointer and answers in a panel next to it.

---

### ✨ Key Features & Highlights

**New features**

- 🔎 **Find any setting instantly**: Settings now has a pinned search field that filters every section in place across labels, hints, options and section titles, with `Ctrl+F` to focus it, a localized result count and empty state, and layered `Escape` that clears the query before leaving the view.
- ⌨️ **Every shortcut in one sheet**: A searchable keyboard shortcuts sheet opens with `Alt+K`, from the new header Help menu or from the tray's Help submenu, grouping global hotkeys and panel, search, settings and dialog shortcuts with full keyboard navigation and focus return.

**Improvements**

- 🎨 **Themes and tints you can see**: Each theme is now a card that previews its real tokens, and every theme including Gray offers ten accent tints (cyan, blue, violet, pink, rose, red, coral, amber, green and silver), with coral replacing teal and red gaining its own fill and ink.
- 📌 **Tray tips that stay out of the way**: The tray pin tip opens in its own passive window without stealing focus from the active app, and the tray tooltip now shows the lookup shortcut after the app name.
- 🪄 **Branding that follows your theme**: The in-app brand mark adapts its palette to the selected theme and tint, and the app icon is synced with the official PNG across the installer, Tauri assets and frontend.
- 🧭 **Clearer Settings**: Every section has a short description, section titles use sentence case with quieter uppercase kickers, field hints sit below the descriptions, and the profile label no longer uses forced uppercase.

**Security**

- 🛡️ **Tighter security**: A Content Security Policy now restricts what the interface can load, external links can open only the release page, and release URLs validate the version before opening.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Añade búsqueda en Ajustes y una hoja de atajos, tarjetas de tema con diez tintes, el aviso de bandeja sin robar foco, tooltip con el atajo, marca adaptativa y más seguridad.

> **¿Nuevo en CyberWords?** Un diccionario y traductor ligero para Windows que lee la palabra bajo el puntero y responde en un panel junto a ella.

---

### ✨ Novedades destacadas

**Funciones nuevas**

- 🔎 **Encuentra cualquier ajuste al instante**: Ajustes tiene ahora un campo de búsqueda fijado que filtra todas las secciones en el sitio por etiquetas, pistas, opciones y títulos de sección, con `Ctrl+F` para enfocarlo, recuento de resultados localizado, estado vacío y `Escape` por capas que limpia la consulta antes de salir de la vista.
- ⌨️ **Todos los atajos en una hoja**: Una hoja de atajos de teclado buscable se abre con `Alt+K`, desde el nuevo menú Ayuda de la cabecera o desde el submenú Ayuda de la bandeja, agrupando atajos globales y del panel, búsqueda, ajustes y diálogos con navegación completa por teclado y retorno del foco.

**Mejoras**

- 🎨 **Temas y tintes a la vista**: Cada tema es ahora una tarjeta que previsualiza sus tokens reales, y todos los temas, incluido Gris, ofrecen diez tintes de acento (cian, azul, violeta, fucsia, rosa, rojo, coral, ámbar, verde y plata), con coral sustituyendo a verde azulado y rojo con relleno y tinta propios.
- 📌 **Avisos de bandeja que no estorban**: El aviso para fijar el icono en la bandeja se abre en su propia ventana pasiva sin quitar el foco a la aplicación activa, y el tooltip de la bandeja muestra el atajo de consulta tras el nombre de la app.
- 🪄 **Marca que sigue tu tema**: La marca dentro de la app adapta su paleta al tema y al tinte seleccionados, y el icono de la app coincide con el PNG oficial en el instalador, los recursos de Tauri y el frontend.
- 🧭 **Ajustes más claros**: Cada sección tiene una descripción breve, los títulos usan mayúscula inicial con antetítulos más discretos, las pistas quedan bajo las descripciones y la etiqueta de perfil ya no fuerza mayúsculas.

**Seguridad**

- 🛡️ **Más seguridad**: Una Política de Seguridad de Contenidos restringe ahora lo que puede cargar la interfaz, los enlaces externos solo pueden abrir la página de versiones y las URL de versión validan el número antes de abrirse.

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
