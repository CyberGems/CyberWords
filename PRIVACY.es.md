# Privacidad

CyberWords se ejecuta en local y no tiene backend propio. No crea cuentas, no recoge telemetría y no envía analíticas a ningún sitio.

## Qué sale de tu equipo

Solo la palabra o frase que consultas, y solo a los servicios que responden:

- Google Translate (`translate.googleapis.com`) para traducción y fichas de palabra
- MyMemory (`api.mymemory.translated.net`) como respaldo de traducción
- Free Dictionary API (`api.dictionaryapi.dev`) para definiciones en inglés
- Wiktionary (`*.wiktionary.org`) para otros idiomas
- Datamuse (`api.datamuse.com`) para sinónimos y antónimos

Esas peticiones llevan el texto de la consulta y el User-Agent propio de la app. Cada servicio aplica su propia política de privacidad. Google Translate, MyMemory, Datamuse y Wiktionary se pueden desactivar en Ajustes, y mientras una fuente está desactivada no se le hace ninguna petición. Free Dictionary API sigue activa para definiciones en inglés.

Cuando seleccionas una frase en otra aplicación y pulsas el atajo de búsqueda, la selección se envía entera, hasta 500 caracteres. Se lee mediante UI Automation o el mensaje de selección del propio control. Si activas el respaldo por portapapeles en Ajustes y esas rutas no encuentran nada, CyberWords envía Ctrl+C a la aplicación activa, lee el texto copiado y devuelve tu portapapeles a su estado anterior. La selección puede aparecer igualmente en el historial del portapapeles de Windows, y a las terminales conocidas nunca se les envía Ctrl+C.

Si introduces un correo para elevar la cuota de MyMemory, esa dirección se envía a MyMemory con cada traducción de respaldo, como parámetro `de`. Si dejas el campo vacío, no se envía ninguna dirección.

### Pronunciación

El botón del altavoz pide un MP3 a `translate.googleapis.com/translate_tts`. Solo ocurre cuando lo pulsas, y sigue el interruptor de Google Translate: con esa fuente desactivada, la pronunciación usa una voz instalada de Windows y no se hace ninguna petición.

## Comprobación de actualizaciones

Unos tres segundos después del arranque, CyberWords lee un manifiesto firmado en `raw.githubusercontent.com/CyberGems/CyberWords/updater/latest.json`. La petición no lleva el texto de tus consultas ni ningún identificador tuyo; GitHub ve tu dirección IP y el User-Agent de la app. Puedes desactivarla en Ajustes → Acerca de. Las versiones portables nunca comprueban actualizaciones desde la app.

## Qué se queda en tu equipo

Todo lo demás, en la carpeta de perfil:

- `cyberwords.db`: base SQLite con tus ajustes, la caché de consultas (30 días) y tu historial
- Los datos de WebView2 de la ventana del panel

El perfil vive en `%APPDATA%\CyberWords` en las versiones instaladas, y en una carpeta `data` junto al ejecutable en las portables. Desinstalar quita la aplicación; borra esa carpeta para quitar también los datos.

## Portapapeles

El panel lee el portapapeles cuando abres el menú de contexto de un campo de texto, para decidir si Pegar puede aplicarse, cuando pegas, y durante el respaldo opcional de selección por portapapeles descrito arriba. Escribe en el portapapeles solo cuando se lo pides, y el respaldo restaura tu portapapeles anterior después de leer la selección.

## Nada se sincroniza

No hay sincronización en la nube, ni servicio de copias, ni registro remoto. La base de datos no sale del equipo salvo que la copies tú.
