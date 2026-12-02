<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberWords/master/frontend/public/icon.png" width="96" alt="CyberWords">
</p>

## 📖 CyberWords {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- changelog-summary:start -->
Adds instant lookup of the word under the cursor in any Windows application, with a dictionary card, translations, synonyms, definitions, examples and pronunciation, plus local history, a 30-day cache, three themes and a six-language interface.
<!-- changelog-summary:end -->

> **New to CyberWords?** A lightweight Windows dictionary and translator that reads the word under your pointer and answers in a panel next to it.

---

### ✨ Key Features & Highlights

- **Look up any word in place**: Point at a word in any application and press the shortcut; the panel opens next to the cursor without stealing focus.
- **Three capture routes**: Read text through UI Automation, classic Win32 edit controls and MSAA, so browsers, Office, Electron apps and older dialogs all work.
- **A complete dictionary card**: See the part of speech, candidate translations, reverse translations, definitions and examples in one place.
- **Several sources in one answer**: Combine Datamuse synonyms and antonyms, Free Dictionary and Wiktionary definitions, and Google Translate with MyMemory as fallback.
- **Pronunciation**: Listen to the selected word without leaving the panel.
- **History and saved words**: Search everything you looked up before and keep the words you want to revisit.
- **A 30-day local cache**: Repeat lookups answer instantly and stay readable when a free provider is down.
- **Three themes plus System**: Pick the CyberWords, Gray or Light theme, in English, Spanish, German, French, Italian or Brazilian Portuguese.
- **Per-source control**: Enable or disable each provider in Settings, with the unofficial Google endpoint labelled as such.
- **Portable build**: Run the app from a folder with its data beside the executable, no installation required.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Añade búsqueda instantánea de la palabra bajo el cursor en cualquier aplicación de Windows, con ficha de diccionario, traducciones, sinónimos, definiciones, ejemplos y pronunciación, además de historial local, caché de 30 días, tres temas y una interfaz en seis idiomas.

> **¿Nuevo en CyberWords?** Un diccionario y traductor ligero para Windows que lee la palabra bajo el puntero y responde en un panel junto a ella.

---

### ✨ Novedades destacadas

- **Consulta cualquier palabra sin salir de la app**: Apunta a una palabra en cualquier aplicación y pulsa el atajo; el panel se abre junto al cursor sin robar el foco.
- **Tres rutas de captura**: Lee el texto mediante UI Automation, controles edit clásicos de Win32 y MSAA, así que funcionan navegadores, Office, apps Electron y diálogos antiguos.
- **Ficha de diccionario completa**: Consulta la categoría gramatical, traducciones candidatas, traducciones inversas, definiciones y ejemplos en un mismo sitio.
- **Varias fuentes en una respuesta**: Combina sinónimos y antónimos de Datamuse, definiciones de Free Dictionary y Wiktionary, y traducción de Google con MyMemory como respaldo.
- **Pronunciación**: Escucha la palabra seleccionada sin salir del panel.
- **Historial y palabras guardadas**: Busca todo lo que consultaste antes y conserva las palabras que quieras repasar.
- **Caché local de 30 días**: Las consultas repetidas responden al instante y siguen legibles cuando un proveedor gratuito falla.
- **Tres temas más Sistema**: Elige el tema CyberWords, Gris o Claro, en inglés, español, alemán, francés, italiano o portugués de Brasil.
- **Control por fuente**: Activa o desactiva cada proveedor en Ajustes, con el endpoint no oficial de Google etiquetado como tal.
- **Versión portable**: Ejecuta la app desde una carpeta con sus datos junto al ejecutable, sin instalación.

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

*Crafted with precision by [CyberGems](https://cybergems.org)*
