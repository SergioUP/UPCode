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

## Conectar Cloudflare Tunnel

- Si ya tienes cloudflared como servicio en la misma máquina, publica el hostname elegido hacia `http://127.0.0.1:8080`. Usa el puerto que hayas configurado.
- Si quieres usar el contenedor incluido, crea un túnel administrado y guarda su token localmente en `.env` como `TUNNEL_TOKEN`. Ejecuta `docker compose --profile tunnel up -d --build` y dirige el hostname a `http://sync:8080`. Si cloudflared corre en otro contenedor, su loopback pertenece a ese contenedor. Conéctalo a la red de Compose antes de usar ese nombre.
- Configura el hostname completo, sin prefijo. Permite WebSockets, evita la caché en todo el hostname y no añadas un inicio de sesión web delante de la API. Desactiva el registro de cuerpos, cabeceras de autorización y parámetros de consulta. Los tickets de WebSocket se transmiten en la URL.
- Comprueba que `https://<tu-host>/health` responde y que `/v1/environments` sin sesión devuelve 401. Verifica una conexión real desde otra red antes de dar por terminado el despliegue.

## Vincular equipos y móvil

En cada ordenador con esta versión de UPCode entra en **Ajustes → UPCode Sync** desde la sesión administradora del propio equipo. Introduce el origen HTTPS, correo y contraseña. Espera al estado Conectado. Se guarda el token de sesión en el almacén de secretos del servidor local. El proceso de UPCode tiene que seguir activo.

En la app Expo de este repositorio abre **Settings → UPCode Sync** o **Añadir entorno**. Introduce el mismo origen y la cuenta. La app descubre los equipos en línea y canjea automáticamente un código temporal distinto por equipo. Abre las conversaciones desde la lista habitual. Usa **Actualizar equipos** cuando añadas un equipo o uno que estuviera apagado vuelva a estar disponible. Para cambiar el servidor, cierra la sesión primero. Si pierdes un móvil, cambia el hash, reinicia Sync y revoca el cliente en Conexiones de cada UPCode.

## Alcance y confianza

- El móvil recibe los permisos estándar de UPCode, incluidos terminal, archivos y operación de agentes. La cuenta y el servidor de Sync son de confianza. Una cuenta comprometida permitiría controlar los equipos conectados.
- El tráfico pasa por Cloudflare y el servidor propio. Ambos terminan conexiones y pueden ver contenido en tránsito. No hay cifrado de extremo a extremo. SQLite guarda sesiones, asociaciones de rutas y huellas de credenciales. Los chats y archivos siguen en los equipos.
- El túnel de cada equipo solo reenvía rutas permitidas hacia su propio puerto local. No publica la interfaz web completa, otros puertos, las rutas de administración, vídeo del navegador ni el panel remoto de dispositivos. El límite actual del relay es 12 MiB por cuerpo de petición, con tramas de hasta 24 MiB. Las cargas grandes pueden fallar.
- El modo de desarrollo permite HTTP solo en loopback y en el alias del emulador Android. En producción usa HTTPS. No uses las credenciales de producción en pruebas. La app no usa el proyecto de actualizaciones Expo anterior, la cuenta gestionada ni el relay gestionado.
- Las notificaciones push gestionadas no forman parte del servicio. Los proveedores de IA mantienen sus propias conexiones habituales. Esta versión no ofrece acceso a conversaciones sin conexión ni sincroniza copias de los repositorios.

## Prueba aislada del servicio

Con Node 24, desde `service`, ejecuta `npm ci --ignore-scripts` y `npm test`. La prueba usa una base en memoria, una contraseña aleatoria y dos anfitriones simulados.
