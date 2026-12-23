# UPCode Sync

Una cuenta privada para los clientes de UPCode. Copia esta carpeta al servidor. El servicio no necesita el repositorio completo. Usa Docker Compose y un nombre DNS dedicado de tu zona en Cloudflare. No requiere abrir puertos públicos ni instalar cloudflared en los equipos con UPCode.

## Configurar la cuenta en el servidor

Desde esta carpeta, en Bash, ejecuta la primera instalación. Usa un correo tuyo y una contraseña exclusiva de 14 a 256 caracteres. Si ya existe .env, conserva el fichero y edita solo los valores que quieras cambiar.

```bash
docker build -t upcode-sync:local .
umask 077
read -rp 'Correo de la cuenta privada > ' email
read -rsp 'Contraseña > ' password
echo
digest=$(printf '%s' "$password" | docker run --rm -i upcode-sync:local node account.mjs)
unset password
if [ -n "$digest" ] && [ ! -e .env ]; then
  printf 'SYNC_EMAIL=%s\nSYNC_PASSWORD_HASH=%s\n' "$email" "$digest" > .env
fi
unset digest email
docker compose up -d --build sync
docker compose ps
curl -fsS http://127.0.0.1:8080/health
```

El servicio devuelve `{"ok":true}`. No hay registro público, recuperación por correo ni segundo factor. La contraseña se verifica con scrypt. Hay un límite global de ocho fallos por minuto para esta única cuenta. Las sesiones duran 30 días por defecto. Puedes ajustar `SYNC_SESSION_DAYS` entre 1 y 365 y `SYNC_LOCAL_PORT` para el puerto de loopback. Cambiar el hash y recrear el servicio invalida todas las sesiones de Sync. Conserva el volumen de SQLite para mantenerlas entre reinicios.

## Compartir el dominio con la réplica de escritorio

Consulta la [guía de operación de la instalación compartida](../../docs/operations/upcode-sync.md) para decidir qué desplegar, comprobar las dos rutas y recuperar las bases de datos.

Si ya usas UPCode.Sync.Server, conserva su API, PostgreSQL y el destino del túnel. Genera solo la imagen del servicio móvil con el Dockerfile de esta carpeta y usa el archivo adicional `docker-compose.mobile.yml` de UPCode.Sync.Server. La API valida Access antes de reenviar `/v1/` y `/sync/` al contenedor interno `mobile`. Los datos de escritorio permanecen en PostgreSQL. Las sesiones del móvil usan un volumen SQLite independiente. En este modo omite el Compose independiente y el segundo conector.

## Conectar Cloudflare Tunnel

- Si ya tienes cloudflared como servicio en la misma máquina, publica el hostname elegido hacia `http://127.0.0.1:8080`. Usa el puerto que hayas configurado.
- Si quieres usar el contenedor incluido, crea un túnel administrado y guarda su token localmente en `.env` como `TUNNEL_TOKEN`. Ejecuta `docker compose --profile tunnel up -d --build` y dirige el hostname a `http://sync:8080`. Si cloudflared corre en otro contenedor, su loopback pertenece a ese contenedor. Conéctalo a la red de Compose antes de usar ese nombre.
- Configura el hostname completo, sin prefijo. Permite WebSockets, evita la caché en todo el hostname y no añadas un inicio de sesión web delante de la API. Desactiva el registro de cuerpos, cabeceras de autorización y parámetros de consulta. Los tickets de WebSocket se transmiten en la URL.
- Si el dominio está protegido por Cloudflare Access, usa una política Service Auth y un [token de servicio](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/) independiente por dispositivo. Introduce el Client ID y el Client Secret en **Cloudflare Access** en el ordenador y en el móvil. Usa HTTPS. Estas credenciales se guardan en el almacén de secretos de cada dispositivo y se usan en HTTP y al abrir el WebSocket.
- Con la autorización de Access, comprueba que `https://<tu-host>/health` responde y que `/v1/environments` sin sesión devuelve 401. Verifica una conexión real desde otra red antes de dar por terminado el despliegue.

## Vincular equipos y móvil

Para el alta por QR con el segundo dominio configurado, sigue la [guía del móvil](../../mobile/README.md#añadir-un-ordenador). Para el alta manual en un servidor propio, en cada ordenador entra en **Ajustes → UPCode Sync** desde la sesión administradora del propio equipo. Abre **Iniciar sesión o usar otro servidor**. Introduce el origen HTTPS, correo y contraseña. Espera al estado Conectado. Se guarda el token de sesión en el almacén de secretos del servidor local. El proceso de UPCode tiene que seguir activo.

En la app Expo de este repositorio abre **Settings → UPCode Sync** o **Añadir entorno**. Introduce el mismo origen y la cuenta. La app descubre los equipos en línea y canjea automáticamente un código temporal distinto por equipo. Abre las conversaciones desde la lista habitual. Usa **Actualizar equipos** cuando añadas un equipo o uno que estuviera apagado vuelva a estar disponible. Para cambiar el servidor, cierra la sesión primero. Si pierdes un móvil, cambia el hash, reinicia Sync y revoca el cliente en Conexiones de cada UPCode.

## Vinculación desde el móvil

El alta automática requiere una entrada de túnel independiente con una regla
limitada a `^/enroll/(start|claim|cancel)$` hacia el puerto interno 8081 del
servicio móvil y una respuesta 404 para el resto. Mantén el dominio principal
detrás de Access. La aprobación y la revocación pasan exclusivamente por la
sesión del móvil en el dominio principal. No publiques los puertos en el host.

### Activar la entrada en Docker Compose

Crea fuera del repositorio un archivo JSON privado con una lista de objetos
`{id,clientId,clientSecret}`. Usa un identificador estable y un token Service Auth
distinto por perfil, autorizado solo en la aplicación Access de Sync. Los campos
admiten de 16 a 256 letras ASCII, números, puntos, guiones o guiones bajos.
Limita la lectura al administrador y al usuario `node` del contenedor. Nunca
incluyas una clave de administración de Cloudflare.

En la instalación autónoma, añade a `.env` la ruta absoluta del archivo en el
host como `SYNC_ENROLLMENT_PROFILES`. Con el conector incluido, ejecuta desde
`infra/sync` lo siguiente.

```bash
docker compose -f compose.yaml -f compose.enrollment.yaml --profile tunnel config --quiet
docker compose -f compose.yaml -f compose.enrollment.yaml --profile tunnel up -d --build
```

El segundo archivo monta los perfiles en solo lectura y define
`SYNC_ENROLLMENT_FILE`. Dirige el dominio principal a `http://sync:8080` y la
regla del segundo dominio a `http://sync:8081`. El puerto 8081 solo es accesible
en la red de Docker. Un conector en el host no puede usar ese puerto por loopback.
Para desactivar el alta, recrea el servicio con el Compose base y retira la regla.

El botón de vinculación usa los orígenes predeterminados. Si distribuyes tu
propia compilación con otros dominios, ajusta ambos orígenes en
[los contratos](../../packages/contracts/src/environmentHttp.ts) y el origen
de Sync en [el cliente móvil](../../mobile/src/features/connection/syncAccess.ts).
Con los clientes sin modificar puedes usar el acceso manual a tu propio servidor.

En el despliegue compartido, el proyecto privado UPCode.Sync.Server aporta
`docker-compose.enrollment.yml` y la red del conector. No arranques otra
instancia independiente sobre el mismo dominio.

Cada alta consume una credencial independiente y guarda su identificador en
SQLite. Conservar ese volumen evita reasignaciones. Reponer la reserva requiere
añadir perfiles nuevos y recrear el servicio móvil. Desvincular corta la sesión
de Sync. Para retirar también el acceso perimetral de un equipo perdido,
revoca su token en Cloudflare y retíralo del archivo de perfiles.
La entrada de alta queda desactivada si no se configura `SYNC_ENROLLMENT_FILE`.

## Alcance y confianza

- El móvil recibe los permisos estándar de UPCode, incluidos terminal, archivos y operación de agentes. La cuenta y el servidor de Sync son de confianza. Una cuenta comprometida permitiría controlar los equipos conectados.
- El tráfico pasa por Cloudflare y el servidor propio. Ambos terminan conexiones y pueden ver contenido en tránsito. No hay cifrado de extremo a extremo. SQLite guarda sesiones, asociaciones de rutas y huellas de credenciales. Los chats y archivos siguen en los equipos.
- El túnel de cada equipo solo reenvía rutas permitidas hacia su propio puerto local. No publica la interfaz web completa, otros puertos, las rutas de administración, vídeo del navegador ni el panel remoto de dispositivos. El límite actual del relay es 12 MiB por cuerpo de petición, con tramas de hasta 24 MiB. Las cargas grandes pueden fallar.
- El modo de desarrollo permite HTTP solo en loopback y en el alias del emulador Android. En producción usa HTTPS. No uses las credenciales de producción en pruebas. La app no usa el proyecto de actualizaciones Expo anterior, la cuenta gestionada ni el relay gestionado.
- Las notificaciones push gestionadas no forman parte del servicio. Los proveedores de IA mantienen sus propias conexiones habituales. Esta versión no ofrece acceso a conversaciones sin conexión ni sincroniza copias de los repositorios.

## Prueba aislada del servicio

Con Node 24, desde `service`, ejecuta `npm ci --ignore-scripts` y `npm test`. La prueba usa una base en memoria, una contraseña aleatoria y dos anfitriones simulados.
