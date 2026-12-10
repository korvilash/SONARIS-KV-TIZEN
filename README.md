# Sonaris-KV para Samsung Tizen

Cliente de [Navidrome](https://www.navidrome.org/) para televisores Samsung, adaptado
de [Sonaris-KV](https://github.com/korvilash/SONARIS-KV) 0.1.59 (versión de PC). Mantiene
la biblioteca, las playlists, las letras, Ritmo, Social, Listen y el Wrapped, y se maneja
con el mando de la TV.

> **Estado:** probado en un navegador de escritorio simulando las teclas del mando, con un
> Navidrome de pruebas. En un televisor real funcionan una versión anterior y, en la 0.1.65, la música
> enviada desde el móvil; **los cambios posteriores aún no se han probado en la tele.**

## Requisitos

- TV Samsung con **Tizen 7.0 o posterior** (modelos de 2023 en adelante).
- Un servidor Navidrome accesible desde la TV.
- Opcional: [Sonaris Listen](https://github.com/korvilash/SONARIS-KV/tree/main/listen-server)
  para guardar escuchas y usar Wrapped, Social y Ritmo. El servidor sigue en el repositorio original.

## Instalar en la TV con Apps2Samsung

1. Descarga `Sonaris-KV.wgt` de la [última release](https://github.com/korvilash/SONARIS-KV-TIZEN/releases/latest).
2. En la TV, abre **Apps**, pulsa `12345`, activa **Developer mode**, indica la IP del PC o
   móvil desde el que instalas y reinicia la TV.
3. En [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung), elige la opción de
   archivo WGT propio y selecciona el descargado. La primera vez pide iniciar sesión con tu
   cuenta Samsung para crear el certificado. Si la TV rechaza el certificado, activa en sus
   ajustes el uso forzado del certificado de Samsung.

El WGT se publica **sin firma** a propósito: la TV solo acepta paquetes firmados con un
certificado ligado a ella, y ese lo crea y aplica Apps2Samsung al instalar. La app solo
pide privilegios públicos, así que no hace falta certificado de socio.

## Generar el paquete

Con Node.js 22:

```sh
npm ci
npm run package:wgt
```

Crea `releases/Sonaris-KV.wgt` minificado y sin firma. Para firmarlo con Tizen Studio,
define antes `TIZEN_SECURITY_PROFILE` (y `TIZEN_CLI` si `tizen` no está en el `PATH`).

## Mando

| Botón | Acción |
| --- | --- |
| Flechas | Mover el foco. En las listas, arriba/abajo cambian de canción e izquierda/derecha recorren sus botones |
| OK | Pulsar; en un campo de texto, abrir el teclado |
| Mantener OK sobre una canción | Ponerla a continuación en la cola (un toque corto la reproduce); sale un aviso |
| Mantener OK en una canción de la cola | Levantarla: arriba / abajo la mueven y OK la suelta |
| Izquierda / derecha en un álbum destacado | Pasar al álbum destacado anterior o siguiente |
| Atrás | Cerrar el teclado o el panel, volver, ir a Inicio y (pulsando otra vez) salir |
| Reproducir / Pausa / Stop | Control de la reproducción |
| Anterior / Siguiente | Cambiar de canción |
| Avance / Retroceso | Saltar 10 segundos |
| Izquierda / Derecha sobre la barra de progreso | Saltar 10 segundos |

En las historias del Wrapped, izquierda/derecha cambian de historia, arriba/abajo eligen
respuesta o botón, y Atrás cierra.

## Conectar móvil

Pulsa **Conectar móvil** (en el inicio de sesión o en el menú; no hace falta iniciar sesión) y, en la app de
[Sonaris KV para Android](https://github.com/korvilash/SONARIS-KV-ANDROID) conectada a la misma Wi-Fi,
**Más → Tele**. La música que pongas en el móvil suena en la TV, que solo muestra la canción actual y su letra.

- La TV usa la cuenta del móvil, no la que tenga puesta, y no registra nada: las escuchas de Listen y las de
  Navidrome se apuntan solo en el móvil.
- La TV tiene que poder abrir la misma dirección de Navidrome que usa el móvil.
- Los botones de reproducción del mando mandan sobre el móvil. Atrás sale.
- Si se conecta un segundo móvil, pasa a mandar ese.

## Secciones y búsquedas

- Al cambiar de sección, cada una conserva lo que tenía abierto (playlist, álbum, artista o
  resultados) y vuelve a la canción o tarjeta en la que pulsaste OK. Pulsar la sección en la
  que ya estás lleva a su portada.
- OK en el buscador vacío muestra las búsquedas recientes: los últimos 20 artistas, álbumes y
  canciones elegidos en los resultados. Se guardan en la TV por servidor y usuario.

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

Con «Guardar credenciales», la TV recuerda servidor, usuario y contraseña y entra sola, mostrando el logo
mientras carga. La contraseña queda sin cifrar en el almacenamiento privado de la app; desactivar la opción la borra.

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
