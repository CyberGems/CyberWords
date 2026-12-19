<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberWords/master/frontend/public/icon.png" width="96" alt="CyberWords">
</p>

## 📖 CyberWords {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- changelog-summary:start -->
Explains a missing translation, groups provider problems per service, fixes the history filter and the field undo stack, and stops overlapping pronunciation. Translation, definitions and synonyms now run together.
<!-- changelog-summary:end -->

> **New to CyberWords?** A lightweight Windows dictionary and translator that reads the word under your pointer and answers in a panel next to it.

---

### ✨ Key Features & Highlights

- 🧾 **Honest result cards**: A card without a translation now says so and points at the services that did answer, instead of looking like a broken result. Provider problems collapse into one line per service.
- ⚡ **Faster answers**: Translation, definitions and synonyms are requested together, so a slow dictionary no longer adds its wait to the others. Each definition provider has its own shorter limit.
- 🌍 **Correct language detection**: An automatic lookup lets Google report the language it detected, so a word in the wrong language is no longer labelled or routed from a wrong guess.
- 🔎 **Search that means what you type**: `%` and `_` in the history filter are treated as text, and looking the same word up again moves it to the top of the history instead of adding a duplicate row.
- 🔄 **Undo that keeps working**: Typing in a focused field keeps its undo history, so the context menu's Undo is no longer disabled after the first keystroke.
- 🔊 **One voice at a time**: Pressing the speaker again stops the clip in progress instead of playing a second one over it.
- 🧹 **Fresh cache**: Turning a source off no longer serves the card it contributed to from the cache, and entries written by an older build are dropped at startup.
- 🧭 **Clearer prompts**: The onboarding step names the modifier you actually configured, and a lookup that got no answer reports the real cause.
- 👁️ **Every state visible again**: The saved-only filter, the bookmark on a saved row, the danger tone of Delete and the active speaker button had been losing their styling and are back.
- 🏆 **One answer wins**: A slow request can no longer replace the result of a newer lookup, so the card always belongs to the word in the search field.
- 🧩 **Smaller fixes**: The history limit is a normal text field with the app's context menu, clearing or deleting history asks with the panel's own dialog, and the About screen names the licence as GPL-3.0-only.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Añade un aviso claro cuando falta la traducción, agrupa los problemas por servicio, corrige el filtro del historial y la pila de deshacer, y evita que dos audios se solapen. La traducción, las definiciones y los sinónimos se piden a la vez.

> **¿Nuevo en CyberWords?** Un diccionario y traductor ligero para Windows que lee la palabra bajo el puntero y responde en un panel junto a ella.

---

### ✨ Novedades destacadas

- 🧾 **Fichas honestas**: Una ficha sin traducción lo dice y señala los servicios que sí respondieron, en lugar de parecer un resultado roto. Los problemas de proveedores se resumen en una línea por servicio.
- ⚡ **Respuestas más rápidas**: La traducción, las definiciones y los sinónimos se piden a la vez, así que un diccionario lento ya no suma su espera a los demás. Cada proveedor de definiciones tiene su propio límite más corto.
- 🌍 **Detección de idioma correcta**: Una búsqueda automática deja que Google informe del idioma detectado, así que una palabra en otro idioma ya no se etiqueta ni se enruta desde una estimación equivocada.
- 🔎 **Búsqueda que respeta lo escrito**: `%` y `_` en el filtro del historial se tratan como texto, y volver a buscar la misma palabra la mueve al principio del historial en lugar de duplicar la fila.
- 🔄 **Deshacer que sigue funcionando**: Escribir en un campo con el foco conserva su historial, así que Deshacer del menú contextual no queda deshabilitado tras la primera pulsación.
- 🔊 **Una sola voz**: Pulsar el altavoz de nuevo detiene el audio en curso en lugar de reproducir otro encima.
- 🧹 **Caché al día**: Desactivar una fuente ya no sirve desde la caché la ficha en la que contribuyó, y las entradas de una versión anterior se descartan al arrancar.
- 🧭 **Avisos más claros**: El paso de la guía nombra el modificador que configuraste, y una búsqueda sin respuesta informa de la causa real.
- 👁️ **Todos los estados visibles**: El filtro de guardados, el marcador de una fila guardada, el tono de peligro de Eliminar y el botón de altavoz activo habían perdido su estilo y vuelven a verse.
- 🏆 **Gana una sola respuesta**: Una petición lenta ya no puede sustituir el resultado de una búsqueda más reciente, así que la ficha siempre corresponde a la palabra del campo.
- 🧩 **Arreglos menores**: El límite del historial es un campo de texto normal con el menú contextual de la app, vaciar o borrar el historial pregunta con el diálogo del panel, y Acerca de nombra la licencia como GPL-3.0-only.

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
