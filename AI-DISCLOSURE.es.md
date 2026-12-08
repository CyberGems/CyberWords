# Divulgación de IA

CyberWords no ejecuta un modelo de lenguaje propio.

Las definiciones, los sinónimos y los antónimos vienen de servicios lingüísticos públicos. Las traducciones vienen de Google Translate, un servicio de traducción automática, con MyMemory como respaldo. Todos ellos devuelven texto producido fuera; CyberWords no lo genera ni lo reescribe.

Los servicios que hay detrás de una respuesta son:

- El endpoint `gtx` de Google Translate
- MyMemory
- Free Dictionary API
- Wiktionary
- Datamuse

Cada respuesta se analiza y se muestra tal como llega. La app nunca reescribe, resume ni genera definiciones, y no hay ningún modelo ejecutándose en local ni en remoto por su cuenta.

## Por qué importa para la exactitud

Una entrada de diccionario es una cita: alguien la escribió y un editor la respalda. CyberWords mantiene esa cadena intacta, así que lo que lees se puede comprobar en su origen. Cada resultado indica el servicio que lo produjo.

## Dónde sí hay IA de un proveedor

El endpoint de traducción de Google puede devolver texto generado automáticamente, que es lo que hace cualquier servicio de traducción. Está etiquetado como fuente no oficial en Ajustes y se puede desactivar; entonces MyMemory se encarga solo de la traducción. CyberWords no hace llamadas a modelos propios ni guarda credenciales de ningún modelo.

## Sin código generado en la app distribuida

El código fuente de la aplicación se escribe y revisa como software normal. Ningún comportamiento en ejecución depende de que un servicio de IA esté disponible.
