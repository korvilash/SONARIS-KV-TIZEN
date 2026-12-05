# Sonaris-KV para Samsung Tizen

Cliente de [Navidrome](https://www.navidrome.org/) para televisores Samsung, adaptado
de [Sonaris-KV](https://github.com/korvilash/SONARIS-KV) 0.1.59 (versión de PC). Mantiene
la biblioteca, las playlists, las letras, Ritmo, Social, Listen y el Wrapped, y se maneja
con el mando de la TV.

> **Estado:** probado en un navegador de escritorio simulando las teclas del mando, con un
> Navidrome de pruebas. **Todavía no se ha probado en un televisor real ni se ha generado
> el paquete firmado.**

## Requisitos

- TV Samsung con **Tizen 7.0 o posterior** (modelos de 2023 en adelante).
- Un servidor Navidrome accesible desde la TV.
- Opcional: [Sonaris Listen](https://github.com/korvilash/SONARIS-KV/tree/main/listen-server)
  para guardar escuchas y usar Wrapped, Social y Ritmo. El servidor sigue en el repositorio original.
- Para instalar: Tizen Studio con las extensiones de TV, un certificado de Samsung
  (Certificate Manager) y Node.js 22.

## Instalar en la TV

1. En la TV, abre **Apps**, pulsa `12345`, activa **Developer mode** e indica la IP del PC.
   Reinicia la TV.
2. En Tizen Studio crea un perfil de certificado de tipo **Samsung** que incluya el DUID de la TV.
3. En este repositorio:

   ```powershell
   $env:TIZEN_SECURITY_PROFILE = "NombreDelPerfil"
   npm run package:wgt
   sdb connect IP_DE_LA_TV
   tizen install -n Sonaris-KV.wgt -- releases
   ```

   Si `tizen` no está en el `PATH`, indica su ruta en `TIZEN_CLI`.

## Mando

| Botón | Acción |
| --- | --- |
| Flechas | Mover el foco. En las listas, arriba/abajo cambian de canción e izquierda/derecha recorren sus botones |
| OK | Pulsar; en un campo de texto, abrir el teclado |
| Atrás | Cerrar el teclado o el panel, volver, ir a Inicio y (pulsando otra vez) salir |
| Reproducir / Pausa / Stop | Control de la reproducción |
| Anterior / Siguiente | Cambiar de canción |
| Avance / Retroceso | Saltar 10 segundos |
| Izquierda / Derecha sobre la barra de progreso | Saltar 10 segundos |

En las historias del Wrapped, izquierda/derecha cambian de historia, arriba/abajo eligen
respuesta o botón, y Atrás cierra.

## Diferencias con la versión de PC

- El volumen se controla con el mando: no hay deslizador.
- No se pueden descargar imágenes del Wrapped ni ajustar su volumen.
- En Ritmo no hay botones de copiar ni invitación larga: se comparte y se escribe el código.
- En Listen se conecta con código o con la cuenta de Navidrome, no pegando un token.
  «Recordar este dispositivo» viene marcado.
- El administrador del Wrapped puede mostrar la espera ya, pero no elegir fecha.
- La playlist de destino se elige con botones; la búsqueda de perfiles filtra al cerrar el teclado.
- Las filas no tienen flechas de desplazamiento: se recorren con el foco.
- La aplicación pausa la música al salir a otra app y la retoma al volver.

La contraseña de Navidrome sigue sin guardarse: hay que escribirla en cada arranque.

## Sonaris Listen y CORS

No está verificado qué origen envía la TV. Si Navidrome funciona pero Listen no conecta,
revisa en el registro del servidor Listen el origen de las peticiones rechazadas y añádelo
a `SONARIS_LISTEN_CORS_ORIGINS`.

## Desarrollo

```sh
npm test
```

No hay compilación: `index.html` carga los scripts de `js/` en orden. Lo específico de la TV
está en `js/tv-nav.js`, `tv.css`, `config.xml` y `scripts/package-wgt.js`.
