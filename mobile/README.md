# UPCode Mobile con Sync

Este es el cliente de desarrollo móvil de UPCode. Mantiene el código de [T3 Code Mobile](https://github.com/pingdotgg/t3code/tree/3f6a5ae1a369ed3521846bf5854fae4c572dbf5b/apps/mobile) en la revisión indicada en `client.py`. Se prepara en `.upcode/m` con su propio lockfile y bibliotecas. El cliente de escritorio y el servidor siguen usando las versiones de la raíz. Los cambios propios están en `src` y `integration.patch`. El script comprueba la huella SHA-256 de la descarga antes de procesarla.

## Android en Windows

Usa Python 3, Node, npm, Git, un JDK compatible con Android y el SDK de Android con ADB. Configura JAVA_HOME y ANDROID_HOME y añade las herramientas de plataforma al PATH. Desde la raíz del repositorio ejecuta los siguientes comandos. Elige el dispositivo con `adb devices`.

```powershell
python mobile/client.py install
python mobile/client.py test
python mobile/client.py android --arch x86_64 --device emulator-5554 --port 18083
python mobile/client.py dev --port 18083
```

El tercer comando genera el proyecto nativo, compila un APK de desarrollo y lo instala en el emulador seleccionado. Omite `--arch` si necesitas las demás arquitecturas. Sin `--device` solo se compila. La ruta corta de CMake en Windows evita que Ninja falle con las rutas de pnpm. La primera compilación descarga dependencias y puede tardar varios minutos.

Cuando Metro indique que está listo, abre el cliente instalado y conecta a `http://10.0.2.2:18083` desde el emulador. También puedes ejecutar lo siguiente desde otra terminal.

```powershell
adb -s emulator-5554 shell "am start -a android.intent.action.VIEW -d 'upcode-dev://expo-development-client/?url=http%3A%2F%2F10.0.2.2%3A18083&disableAutoLaunch=1&disableFab=1' com.sergioup.upcode.dev"
```

Para un teléfono Android conectado por USB, usa `adb reverse tcp:18083 tcp:18083` y abre Metro en `http://127.0.0.1:18083`. En macOS usa `python3 mobile/client.py ios` con Xcode y ejecuta Metro en el mismo puerto. El flujo de firma de iOS requiere una identidad propia.

## Cuenta y servidor

La dirección de Metro solo sirve el código del cliente de desarrollo. Configura por separado el origen HTTPS de [UPCode Sync](../infra/sync/README.md) en la bienvenida o en los ajustes de cuenta. Introduce el correo y la contraseña de tu servidor. También se conserva el emparejamiento directo. El servidor de Sync y cada equipo con UPCode deben estar en línea. El cliente guarda la sesión en SecureStore y conserva las rutas locales independientes al cerrar sesión.

Los equipos de la versión anterior de UPCode ofrecen un subconjunto de las capacidades de la interfaz actual. En particular, el cliente puede pedir una actualización para funciones que requieren contratos nuevos. Las notificaciones gestionadas de T3 y sus servicios de voz en la nube no están conectados. Los enlaces de cuenta, las actualizaciones y la telemetría del proyecto oficial no deben habilitarse al actualizar la base.

## Actualización

La primera preparación necesita el archivo fuente oficial y acceso al registro de npm. Si ya tienes el ZIP exacto, puedes indicar su ruta mediante `UPCODE_MOBILE_SOURCE_ZIP`. Mantén las personalizaciones en esta carpeta. No edites la copia generada como único registro de un cambio. Para actualizar la revisión, comprueba los contratos HTTP, el formato de los tickets, los destinos de red, los permisos y las capacidades del servidor. Si cambia el parche, conserva la carpeta generada anterior fuera de `.upcode/m` antes de regenerarla. El script evita escribir sobre una copia de revisión desconocida.

La licencia del código original se conserva en `.upcode/m/LICENSE`. La carpeta de desarrollo anterior `apps/mobile` conserva la compatibilidad con el monorepo. Los comandos de distribución de esa carpeta no publican esta versión. No se ha configurado publicación en tiendas ni un canal de actualizaciones remotas.
