# Sonaris-KV Tizen

Cliente de Navidrome solo para Samsung Tizen (7.0+), derivado de korvilash/SONARIS-KV.

- JavaScript ES5 en `js/`, sin compilación; el orden de los scripts en `index.html` importa y `tv-nav.js` va el último.
- Al cambiar un `.js` o un `.css`, sube su `?v=N` en `index.html`.
- Todo se maneja con mando: no añadas acciones que dependan de ratón, portapapeles, descargas o arrastre.
- El motor de Tizen 7.0 es Chromium 94: sin `:has()`, `color-mix()` ni las propiedades `translate`, `rotate` y `scale`.
- Textos de interfaz y documentación en español; commits en inglés.
- La contraseña de Navidrome solo se guarda en la TV (sin cifrar, no hay almacén seguro) si el usuario activa «Guardar credenciales», junto al servidor y el usuario; nunca se envía a Sonaris Listen o a servicios de letras.
- El token de Listen solo se guarda en el dispositivo si el usuario lo elige (las cuentas creadas con invitación se guardan siempre, porque en la TV no se puede copiar el token).
- Nunca versiones claves, tokens, bases de datos ni perfiles de firma de Tizen.
- Actualiza los dobles de DOM de los tests cuando un módulo use elementos nuevos.
- Pruebas: `npm test`.
