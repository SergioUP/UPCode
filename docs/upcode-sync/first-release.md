# UPCode Sync · réplica experimental entre escritorios

Para consultar y crear hilos desde Android, sigue la [guía del cliente móvil](../../mobile/README.md). Puedes usarlo sin activar la réplica. Ambos servicios pueden [compartir el dominio de acceso](../operations/upcode-sync.md) y mantienen bases de datos independientes.

La sincronización se activa en el escritorio para su entorno local. El lector de conversaciones está en Ajustes → Conexiones → UPCode Sync. La edición y la ejecución de agentes siguen en el chat local. El alta, la administración y la recuperación nativa se hacen desde una terminal privada. Esta versión no está lista para datos de trabajo.

## Flujo y política

```text
PC A o B
  UPCode → statev2.sqlite (lectura) → réplica local y cola SQLite
  Ajustes React ↔ IPC validado ↔ Electron + llavero del SO
                                ↕ HTTPS / WSS
                       Cloudflare Access y Tunnel
                                ↕
                  UPCode.Sync.Server → PostgreSQL
```

La clave de conversación es threadId y sobrevive a los cambios de proveedor. Un hilo admite varias sesiones. Cada sesión se identifica por el hash de conversación, driver e ID nativo. Nunca se deduce el proveedor por la forma del ID. Los índices inmutables de cada sesión se envían por separado. Un manifiesto con recuento y SHA-256 evita importar transferencias incompletas. Reaprobar una sesión solo pone en cola los cambios. Una edición incompatible queda en conflicto.

El proceso principal observa el WAL, recupera cambios tras reapertura y reconcilia cada dos minutos. El marcador de captura y la cola se guardan en la misma transacción de la réplica. Cada confirmación comprueba ID y versión. Las lecturas usan un cursor distinto y transacciones locales. Las notificaciones SignalR solo despiertan al cliente. El control de versiones rechaza reescrituras de mensajes y reapariciones tras una baja. Para detalles de API y alojamiento consultar README.md y cloudflare.md en UPCode.Sync.Server.

| Datos            | Regla de la versión actual                                                                                                                                                                                            |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Proyectos        | Selección explícita de IDs locales durante el alta. Un ámbito por perfil. Un perfil vacío solo descarga el historial del ámbito.                                                                                      |
| Hilos y mensajes | Título, ID de proyecto, creación, archivo, baja, rol, texto final e identificadores. Se eliminan del envío campos de contexto, adjuntos y notificaciones. No se replica el sistema de archivos.                       |
| Apariencia       | Tamaño de interfaz opcional. Se puede resolver un conflicto eligiendo el valor compartido o local.                                                                                                                    |
| Sesiones         | Interruptor independiente y aprobación local por exportación. Las llamadas de herramienta compatibles requieren consentimiento adicional. Los elementos nativos del ámbito se descargan cuando se activa esta opción. |
| Credenciales     | El llavero guarda las de Sync. Cada runtime necesita autenticación local. No exportar directorios de configuración, credenciales ni el SQLite principal.                                                              |

Los filtros bloquean algunos patrones conocidos y elementos grandes. **No detectan todos los secretos en texto libre**. Seleccionar un proyecto autoriza también sus futuros mensajes. No incluir material privado, empresarial o código sin autorización. Desactivar detiene la red y conserva copias locales, cola y selección. Al reactivar se recuperan los cambios del intervalo. Desactivar sesiones evita su envío y recepción hasta que se vuelvan a activar. No borra copias previas. Mantener ámbitos independientes para datos con distintas autorizaciones.

## Alta desde el código fuente

Usar Node 24, las dependencias de escritorio de UPCode y el almacén seguro del SO. Arrancar primero una instalación de prueba para crear sus datos y cerrarla. Usar un directorio userdata de laboratorio exclusivo por instalación. No apuntar las pruebas al perfil de uso diario.

1. Preparar Access y crear una invitación en el servidor según la guía del otro repositorio. Generar una invitación por equipo con el mismo UUID de ámbito solo si ambos pueden leer todo ese ámbito.
2. En la raíz de UPCode ejecutar `node apps/desktop/src/sync/manage.mjs register <userdata>`. Introducir el origen HTTPS sin barra final y el nombre. Revisar los proyectos y sus recuentos. Dejar vacía la selección si no se permite exportar. Confirmar solo tras revisar el contenido. Introducir las credenciales de Access y la invitación en los campos ocultos. La copia local previa usa la API de backup de SQLite y conserva los archivos de ajustes existentes. Proteger esa carpeta como los originales.
3. Abrir la aplicación. En Settings → Connections activar Sync. Activar por separado tamaño de interfaz y sesiones nativas. Elegir un hilo compartido para leerlo. Sync now permite reintentar. Ante conflictos de historial se conservan ambas propuestas y se necesita revisión manual fuera de la interfaz.
4. El mismo comando acepta `devices <userdata>`, `rename <userdata> <nombre>`, `rotate <userdata>` y `revoke <userdata> <deviceId>`. Un equipo normal solo puede verse y revocarse a sí mismo. Rotar con el nuevo par de Access, reconectar y retirar el anterior. Cambiar el nombre en el servidor no cambia aún el rótulo local.
5. Para recuperación local, detener Sync, conservar una copia de la réplica y revisar su cola antes de restaurar ajustes en otro perfil de laboratorio. No sobrescribir una base abierta. El diario de PostgreSQL permite reconstruir la parte confirmada registrando otro equipo. Los cambios sin enviar solo existen en el origen.

## Recuperar una sesión detenida

Usar `node apps/desktop/src/sync/manage.mjs sessions <userdata>` para ver relaciones locales y recibidas. El argumento driver es codex, claudeAgent u opencode. Se exige una asociación real en la proyección local y ausencia de ejecuciones pendientes al exportar.

- Ejecutar `node apps/desktop/src/sync/manage.mjs stage <userdata> <driver> <threadId> <nativeId> <archivo>`. Revisar previamente el archivo. Aprobar TEXT o TOOLS solo si el contenido puede salir de ese dispositivo. Sincronizar ambos equipos.
- En destino ejecutar `node apps/desktop/src/sync/manage.mjs resume <userdata> <driver> <threadId> <nativeId> <binario> <repositorio-local> <directorio-nuevo>`. Usar un ejecutable local de confianza y un directorio de recuperación inexistente. No se clona ni se cambia de rama. La recuperación reclama exclusividad por conversación durante la operación, con caducidad de tres minutos. No controla procesos externos posteriores.
- [Codex](https://developers.openai.com/codex/app-server/) usa los registros compatibles del rollout JSONL. La opción path de thread/resume es inestable en 0.177.4. Solo se indica reanudación nativa cuando el app-server local devuelve el ID original y turnos. El proceso de verificación termina sin enviar prompts. Se excluyen instrucciones internas, razonamiento, estado de terminal y contexto descartado. Se rechazan compactaciones detectadas y formatos incompatibles.
- [Claude Code](https://code.claude.com/docs/en/cli-reference) admite un archivo absoluto con --resume. Se reconstruye una cadena lineal JSONL de texto con IDs y modelos. No se admite toda la variedad de herramientas o bifurcaciones. Una restauración queda marcada como importada.
- [OpenCode](https://opencode.ai/docs/cli/) 2.5.1 usa `opencode session export <id>` redirigido a JSON UTF-8. Se aceptan mensajes de texto finalizados. El adaptador importa en un entorno XDG independiente y vuelve a exportar para comparar. Se señala como importado. Para seguir usando esa instancia hay que conservar las rutas XDG de recuperación.
- El cambio entre proveedores prepara contexto textual independiente y descarta el ID nativo de origen. La selección de proveedor y modelo del chat actual sigue a cargo de UPCode. Falta integrar este traspaso con el compositor y enviar un turno real desde el segundo equipo. No se ha probado la continuidad de herramientas activas, ni se promete identidad completa de contexto.

## Validación reproducible

Desde el repositorio hermano compilar `dotnet build -c Debug` y ejecutar `dotnet test -c Release`. Desde UPCode ejecutar `vp test run apps/desktop/src/sync/service.test.ts` y `node apps/desktop/src/sync/sync.integration.mjs <codex> <claude> <opencode>`, con rutas absolutas a los tres binarios. El banco crea y elimina su propio contenedor PostgreSQL, aplica migraciones de UPCode en archivos SQLite distintos y usa filas sintéticas. No arranca Electron. Sin los argumentos se omiten comprobaciones de runtimes.

Pruebas realizadas con Windows y un segundo cliente Linux en REMI, sobre Cloudflare Access y un túnel dedicado. El receptor peer.integration.mjs recibió credenciales efímeras por stdin y usó datos sintéticos. Se verificaron alta, denegación sin Access, WSS, lectura de mensajes y regreso de una preferencia. Codex 0.177.4 confirmó el mismo ID. Claude Code 2.1.347 aceptó la inicialización de --resume, con verificación adicional de mensajes por SDK en Windows. OpenCode 2.5.1 permitió reexportar y comparar. Se revocaron los dispositivos de laboratorio.

La integración local cubrió duplicados, orden, conflicto y resolución de preferencia, borrado y escritura obsoleta, desconexión, reapertura, reconexión del hub, reinicios de middleware y PostgreSQL, exclusión de campos, revocación y separación de ámbitos.

En Windows se abrieron dos perfiles de desarrollo de Electron con Shinobi y bases independientes. Cada ventana mostró el mensaje de demostración del otro perfil en Ajustes → Conexiones. Al cambiar el tamaño de interfaz de B a 18 px y después a 16 px, ambos perfiles guardaron cada valor. Las dos colas terminaron sin pendientes ni conflictos.

Quedan por verificar una respuesta nueva de cada proveedor en el equipo de destino y las regresiones del conjunto del producto. Faltan snapshots, retención, detección avanzada de duplicados, asociación de checkouts, integraciones y categorías adicionales de la auditoría. La réplica no es una copia de seguridad integral.
