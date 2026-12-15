# Native Mobile Connector · estado de desarrollo

Corte del 15 de diciembre de 2026. La rama `feature/native-mobile-connect` parte de UPCode `23e820e0c`. El conector se ejecuta por separado bajo Node 24. No hay cambios en el arranque normal, en Electron, en el cliente Expo, en los adaptadores ni en la base de datos. No se ha desplegado infraestructura remota.

## Qué está hecho

- [Conector TypeScript](../../apps/server/scripts/mobile-connector.ts) saliente y opcional con reconexión progresiva. Cada dispositivo usa su propio cliente Effect RPC autenticado. La URL del servidor se limita a loopback. El móvil carece de una ruta de ejecución arbitraria de RPC o terminal.
- Canje de credenciales de un solo uso, ticket WebSocket de UPCode y protocolo de orquestación v2. El servidor mantiene los permisos y la identidad de cada comando. El conector envía al teléfono una selección de campos y omite la configuración completa de proveedores.
- Catálogo de modelos, proyectos, conversaciones activas y archivadas, suscripciones, mensajes y respuestas, lanzamiento en el directorio actual con aprobación obligatoria, interrupción, solicitudes, fijado, archivo, tareas programadas, páginas de historial y consulta de cambios.
- Los snapshots de enriquecimiento de identidad de repositorios llevan listas parciales. Se omiten para conservar los hilos. El cliente usa 15 segundos para detectar pérdida de conexión y solicita un ticket nuevo al reconectar.

## Cómo probarlo

1. Instala las dependencias con `vp i`. Usa un directorio de desarrollo nuevo y separado de los datos reales. Ejecuta `node scripts/dev-runner.ts dev:desktop --home-dir C:\Temp\upcode-mobile-dev`.
2. Arranca el relay ASP.NET Core 10 del checkout `upcode-connect`, rama `feature/connect-relay`. Usa su README para generar una clave aleatoria de 32 bytes. La misma clave se configura en el proceso del relay como `Environments__studio` y en la consola del conector como `UPCODE_CONNECT_KEY`. Evita archivos de claves en el repositorio.
3. En PowerShell, con la clave ya inyectada y el puerto real del servidor de Desktop, ejecuta desde la raíz de UPCode lo siguiente.

```powershell
$env:NODE_ENV = 'development'
$env:UPCODE_CONNECT_URL = 'ws://127.0.0.1:5187'
$env:UPCODE_CONNECT_ID = 'studio'
$env:UPCODE_LOCAL_ORIGIN = 'http://127.0.0.1:13773'
node apps/server/scripts/mobile-connector.ts
```

4. En otra consola ejecuta `node apps/server/src/bin.ts pair --base-dir C:\Temp\upcode-mobile-dev --scope orchestration:read --scope orchestration:operate --label UPCodeMobile`. Para lectura omite el segundo permiso. Introduce el código temporal en el cliente Android del checkout `upcode-mobile`, rama `feature/android-shinobi`. El emulador usa `ws://10.0.2.2:5187` con alias `studio`.
5. Comprueba los contadores de `http://127.0.0.1:5187/diagnostics`. Para desconectar el entorno termina el conector en su consola. Para revocar el dispositivo usa Conexiones de UPCode. Un código consumido exige emitir otro.

## Evidencia y límites

- Pasaron las cuatro pruebas de `vp test run apps/server/scripts/mobile-connector.test.ts` y la comprobación de tipos centrada en los dos scripts.
- Una instancia de desarrollo aislada, el relay local y Android 15 intercambiaron mensajes con Codex. Una segunda suscripción directa al backend de Desktop confirmó el mensaje del emulador y cinco actualizaciones de respuesta hasta el estado final. La prueba usó una conversación creada para la verificación. No se probó la base de producción ni se compararon visualmente ambos clientes.
- La inspección del [upstream](https://github.com/pingdotgg/t3code/tree/7643b39a2df415bf29cc6d6c7200514115e42df2) identificó contratos de entorno, emparejamiento y un cliente gestionado de cloudflared. El conector utiliza las interfaces del fork y no inicia el relay gestionado.
- Queda verificar reconexiones prolongadas, revocación en caliente, otros proveedores, aprobaciones reales, paginación, diffs, adjuntos, worktrees y tareas. No hay interfaz de configuración de Desktop, auditoría de tráfico completa ni pruebas generales de regresión. El relay ve el contenido y el token de sesión de UPCode. Mantener el ensayo en local.
