# Operar UPCode Sync con la réplica de escritorio

La instalación de REMI comparte un dominio y un túnel entre dos servicios. Para
una instalación nueva que solo necesita controlar equipos desde Android, basta
con [el servicio autónomo](../../infra/sync/README.md) y el
[cliente móvil](../../mobile/README.md). La integración de REMI usa además el
proyecto privado `UPCode.Sync.Server`. Sus fuentes .NET, los ajustes de
Cloudflare, los secretos y los datos de producción se administran por separado.

## Qué servicio atiende cada petición

El proyecto Compose `upcode-sync` reúne PostgreSQL 17, la API ASP.NET Core 10,
el servicio móvil en Node 24 y el conector de Cloudflare Tunnel. Conserva el
destino principal del túnel en `api:8080`. La API comprueba la aserción de
Cloudflare Access antes de dar acceso a cualquiera de los dos servicios.

| Entrada                                                                        | Destino y autorización                                                                             | Persistencia                                                           |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `/health`                                                                      | La API comprueba la conexión a la base de escritorio.                                              | No acredita que funcione el cliente móvil.                             |
| `/api/v1/**` y `/hubs/sync`                                                    | API y SignalR con credencial del dispositivo de escritorio.                                        | PostgreSQL, volumen `data`.                                            |
| `/v1/**` y `/sync/**`                                                          | YARP reenvía HTTP y WebSocket a `mobile:8080`. El servicio móvil valida su propia sesión o ticket. | SQLite en `/data/sync.sqlite`, volumen `mobile_sessions`.              |
| Segundo dominio, solo `POST /enroll/start`, `/enroll/claim` y `/enroll/cancel` | Conector y servicio móvil en la red Docker `enrollment`, puerto interno 8081.                      | Peticiones temporales en memoria y asignaciones de perfiles en SQLite. |

En el proyecto privado, `docker-compose.mobile.yml` activa el puente con
`MobileSync__Enabled=true`. La selección de las rutas móviles ocurre después
de validar Access y antes de exigir el token de escritorio. El proxy retira
las cabeceras de Access, la identidad de correo y las cookies. Conserva la
autorización propia de la app y los tickets de conexión. El móvil usa los
proyectos e hilos del equipo conectado. La [réplica entre
escritorios](../upcode-sync/first-release.md) sigue siendo opcional.

## Dar de alta un equipo sin administrar el servidor

1. El primer móvil necesita la cuenta privada y su propio perfil de Access.
   Comprueba que entra por el dominio principal protegido. Guarda las
   credenciales en SecureStore y protege o elimina el archivo de importación.
2. El ordenador inicia la solicitud desde su sesión administradora. El QR
   contiene `upcode-link:v1:<código>`. La prueba privada necesaria para recoger
   el perfil queda en el servidor local del ordenador.
3. En el móvil comprueba el nombre y los ocho caracteres antes de aprobar.
   Las operaciones de consulta, aprobación, rechazo y revocación en
   `/v1/links` y sus subrutas requieren la sesión del móvil en el dominio
   protegido. Una petición caduca en cinco minutos. Si se cancela, caduca o
   se reinicia el servicio, inicia otra desde el ordenador.
4. El ordenador canjea la solicitud aprobada una vez y abre un WebSocket
   saliente. En el móvil usa **Actualizar equipos**, selecciona el equipo en
   **Chats** y comprueba su proyecto antes de crear un hilo.

El archivo adicional privado `docker-compose.enrollment.yml` conecta el segundo
dominio al servicio de alta. Limita la regla a `^/enroll/(start|claim|cancel)$`
y devuelve 404 en el resto del dominio. Mantén fuera de esa entrada la API,
las aprobaciones y el tráfico de los hilos. No expongas 8081 en el host.

El despliegue inicial reservó seis perfiles individuales de Access para altas
automáticas, limitados a la aplicación de Sync. Es una reserva finita. Al
agotarse, añade perfiles nuevos al [archivo privado de
perfiles](../../infra/sync/README.md#activar-la-entrada-en-docker-compose) y
recrea el servicio móvil. Conserva los identificadores al actualizar la lista.
**Desvincular** corta la sesión de Sync. Si se pierde un equipo, revoca además
su token en Cloudflare y retíralo del archivo. Si se pierde el móvil, revoca
su token, rota la contraseña de Sync y revisa los clientes autorizados en los
equipos. No reutilices perfiles entregados.

## Verificar un cambio y volver atrás

En REMI, desde el directorio de despliegue, usa `./manage-sync status` y
`./manage-sync check`. Este ayudante se instala en el servidor. Para comprobar
el comportamiento desde fuera de la red sigue estos pasos.

- Comprueba que el dominio principal devuelve 403 en `/health` sin Access y
  200 con una credencial autorizada. Con Access y sin sesión de Sync,
  `/v1/environments` debe devolver 401. Verifica que `/health` en el segundo
  dominio devuelve 404.
- Con un móvil autorizado abre un hilo de prueba, cambia de equipo y confirma
  que se actualiza la lista. Verifica la reconexión del equipo y comprueba por
  separado el acceso de escritorio. Una respuesta HTTP correcta por sí sola
  no verifica el WebSocket.
- Antes de actualizar, guarda PostgreSQL con `pg_dump -Fc`. Restaura con
  `pg_restore` en una base aislada y contrasta los recuentos. Para la base
  móvil usa la copia en línea de `node:sqlite` y ejecuta
  `PRAGMA integrity_check` sobre la copia. Protege las copias y conserva por
  separado las asignaciones de perfiles. No imprimas cabeceras, cuerpos,
  tickets, variables de entorno ni la configuración de Compose resuelta.
- Para aislar un fallo de alta usa `./manage-sync restore-without-enrollment`.
  Para dejar solo la réplica usa `./manage-sync restore-desktop-only`.
  Conserva ambos volúmenes y retira la regla pública si se desactiva el alta.
  `./manage-sync enable-mobile` reactiva el servicio móvil. Revisa por separado
  la regla y la reserva de perfiles antes de permitir nuevas altas.
- Tras restaurar SQLite desde una copia antigua, compara las asignaciones
  con el inventario de Access antes de reabrir el alta. Retira los perfiles
  entregados después de esa copia para evitar asignarlos dos veces.
