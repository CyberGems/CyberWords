# Privacidad

CyberWords se ejecuta en local y no tiene backend propio. No crea cuentas, no recoge telemetría y no envía analíticas a ningún sitio.

## Qué sale de tu equipo

Solo la palabra o frase que consultas, y solo a los servicios que responden:

- Google Translate (`translate.googleapis.com`) para traducción y fichas de palabra
- MyMemory (`api.mymemory.translated.net`) como respaldo de traducción
- Free Dictionary API (`api.dictionaryapi.dev`) para definiciones en inglés
- Wiktionary (`*.wiktionary.org`) para otros idiomas
- Datamuse (`api.datamuse.com`) para sinónimos y antónimos

Esas peticiones llevan el texto de la consulta y el User-Agent propio de la app. Cada servicio aplica su propia política de privacidad; CyberWords no añade identificadores propios. Puedes desactivar cualquier fuente en Ajustes, y mientras esté desactivada no se hace ninguna petición.

## Qué se queda en tu equipo

Todo lo demás, en la carpeta de perfil:

- `cyberwords.db`: base SQLite con tus ajustes, la caché de consultas (30 días) y tu historial
- Los datos de WebView2 de la ventana del panel

El perfil vive en `%APPDATA%\CyberWords` en las versiones instaladas, y en una carpeta `data` junto al ejecutable en las portables. Desinstalar quita la aplicación; borra esa carpeta para quitar también los datos.

## Portapapeles

El panel lee el portapapeles solo cuando abres el menú de contexto de un campo de texto, para decidir si Pegar puede aplicarse, y copia texto solo cuando se lo pides.

## Nada se sincroniza

No hay sincronización en la nube, ni servicio de copias, ni registro remoto. La base de datos no sale del equipo salvo que la copies tú.
