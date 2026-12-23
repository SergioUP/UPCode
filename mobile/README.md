# UPCode Mobile con Sync

Este es el cliente móvil de UPCode para Android e iOS. Mantiene el código de [T3 Code Mobile](https://github.com/pingdotgg/t3code/tree/3f6a5ae1a369ed3521846bf5854fae4c572dbf5b/apps/mobile) en la revisión indicada en `client.py`. Se prepara en `.upcode/m` con su propio lockfile y bibliotecas. El cliente de escritorio y el servidor siguen usando las versiones de la raíz. Los cambios propios están en `src` y `integration.patch`. El script comprueba la huella SHA-256 de la descarga antes de procesarla.

## Qué incluye el repositorio

Desde un clon limpio, ejecuta `python mobile/client.py prepare` en la raíz para comprobar el ensamblado sin instalar dependencias. Se descarga el ZIP público de la revisión fijada, se verifica su SHA-256, se aplica `mobile/integration.patch` y se copian `mobile/src`, los iconos y el fondo de Shinobi. También puedes definir `UPCODE_MOBILE_SOURCE_ZIP` con la ruta al mismo ZIP. La comprobación de integridad se mantiene.

El directorio generado `.upcode/m`, el APK, las claves de firma y los perfiles de acceso quedan fuera de Git. Para compilar y probar basta con esta rama, las herramientas y las dependencias públicas. Puedes instalar el [servicio móvil autónomo](../infra/sync/README.md) sin acceso al puente privado de escritorio.

## Android en Windows

Usa Python 3, Node 26.15.1, npm, Git, un JDK compatible con Android y el SDK de Android con ADB. Configura JAVA_HOME y ANDROID_HOME y añade las herramientas de plataforma al PATH. Desde la raíz del repositorio ejecuta los siguientes comandos. Elige el dispositivo con `adb devices`.

```powershell
python mobile/client.py install
python mobile/client.py test
python mobile/client.py android --arch x86_64 --device emulator-5554 --port 18083
python mobile/client.py dev --port 18083
```

El segundo comando ejecuta las pruebas y verifica los tipos del cliente. El tercer comando genera el proyecto nativo, compila un APK de desarrollo y lo instala en el emulador seleccionado. Omite `--arch` si necesitas las demás arquitecturas. Sin `--device` solo se compila. El APK queda en `.upcode/m/apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk` y requiere Metro para cargar la app. La ruta corta de CMake en Windows evita que Ninja falle con las rutas de pnpm. La primera compilación descarga dependencias y puede tardar varios minutos.

Si Metro agota los archivos abiertos en Windows, ejecuta `python mobile/client.py dev --port 18083 --no-watch`. Reinicia Metro tras editar el código en este modo.

Cuando Metro indique que está listo, abre el cliente instalado y conecta a `http://10.0.2.2:18083` desde el emulador. También puedes ejecutar lo siguiente desde otra terminal.

```powershell
adb -s emulator-5554 shell "am start -a android.intent.action.VIEW -d 'upcode-dev://expo-development-client/?url=http%3A%2F%2F10.0.2.2%3A18083&disableAutoLaunch=1&disableFab=1' com.sergioup.upcode.dev"
```

Para un teléfono Android conectado por USB, usa `adb reverse tcp:18083 tcp:18083` y abre Metro en `http://127.0.0.1:18083`. En macOS usa `python3 mobile/client.py ios` con Xcode y ejecuta Metro en el mismo puerto. El flujo de firma de iOS requiere una identidad propia.

## APK autónomo de Android

Desde la raíz, ejecuta `python mobile/client.py apk --arch arm64-v8a,x86_64` para un teléfono ARM64 y un emulador x86_64. Para un teléfono ARM64 basta con `--arch arm64-v8a`. El comando usa la variante de producción `com.sergioup.upcode` y un proyecto nativo separado en `.upcode/r`. El APK incluye el código y los recursos. Para acceder a los equipos necesita conexión con Sync, pero no requiere Metro.

En Windows usa una ruta corta para el repositorio. Si Gradle falla al abrir `prefab_command.bat`, las rutas internas de las bibliotecas nativas pueden superar el límite de Windows. El constructor fija Kotlin 2.4 para el módulo de voz y genera las cabeceras JNI antes de compilar.

El resultado en `.upcode/r/apps/mobile/android/app/build/outputs/apk/release/app-release-unsigned.apk` se firma por separado. Conserva la clave de firma fuera del repositorio y guarda una copia protegida. En las actualizaciones conserva esa clave e incrementa `UPCODE_ANDROID_VERSION_CODE`. La versión visible se puede indicar en `UPCODE_MOBILE_VERSION`. Usa las herramientas del SDK de Android desde el directorio de salida, con la ruta del almacén privado y su alias. El comando de firma pide la contraseña de forma interactiva.

```sh
zipalign -P 16 -f 4 app-release-unsigned.apk aligned.apk
apksigner sign --ks /ruta/privada/identidad.p12 --ks-key-alias upcode --out UPCode.apk aligned.apk
apksigner verify --verbose --print-certs UPCode.apk
adb install -r UPCode.apk
```

Si cambia la revisión o el parche, conserva la carpeta generada anterior fuera de la ruta de trabajo antes de preparar otra compilación. No publiques los almacenes de claves ni la configuración de los equipos.

## Cuenta y servidor

La dirección de Metro solo sirve el código del cliente de desarrollo. Configura por separado el origen HTTPS de [UPCode Sync](../infra/sync/README.md) en la bienvenida o en los ajustes de cuenta. Introduce el correo y la contraseña de tu servidor. Si el dominio usa Cloudflare Access, rellena también **Client ID** y **Client Secret** con el token de servicio asignado a este móvil. Usa una credencial distinta en cada equipo. Con **Importar archivo de Access (.txt)** puedes elegir un archivo de texto con el origen HTTPS en la primera línea y las dos cabeceras `CF-Access-Client-Id` y `CF-Access-Client-Secret` en líneas independientes, cada una seguida de dos puntos y su valor. Comprueba el dominio antes de iniciar sesión. Tras el acceso, la app guarda la sesión y las credenciales en SecureStore. El archivo original sigue en tu poder y contiene el secreto en texto plano. Cierra sesión para cambiar de servidor o renovar las credenciales de Access. También se conserva el emparejamiento directo. El servidor de Sync y cada equipo con UPCode deben estar en línea. El cliente guarda la sesión en SecureStore y conserva las rutas locales independientes al cerrar sesión.

Los equipos de la versión anterior de UPCode ofrecen un subconjunto de las capacidades de la interfaz actual. En particular, el cliente puede pedir una actualización para funciones que requieren contratos nuevos. Las notificaciones gestionadas de T3 y sus servicios de voz en la nube no están conectados. Los enlaces de cuenta, las actualizaciones y la telemetría del proyecto oficial no deben habilitarse al actualizar la base.

## Añadir un ordenador

Para el alta por QR, indica en el ordenador el origen HTTPS de Sync que usas en el móvil y el origen HTTPS de vinculación de tu instalación. Deben tener nombres de host distintos. Si no tienes una entrada de vinculación, elige **Iniciar sesión o usar otro servidor** y configura el mismo servidor que en el móvil.

En el equipo nuevo abre **Ajustes → UPCode Sync**, ponle un nombre y elige **Vincular con el móvil**. Mantén abierta la pantalla hasta que indique que el equipo está conectado. En tu móvil con sesión iniciada abre **Settings → UPCode Sync → Añadir equipo**. Escanea el QR o escribe los ocho caracteres, comprueba el nombre y el código en ambas pantallas y pulsa **Aprobar equipo**. El código caduca en cinco minutos.

Si tienes varios equipos, elige uno al entrar en Chats. **Cambiar equipo** vuelve al selector. Desde **Añadir equipo** también puedes desvincular un ordenador aprobado. Una conexión directa por LAN permanece independiente.

En Android, abre **Settings → Appearance → Themes** para elegir [One Dark, Shinobi o REMI](../README.md#capturas). Estas tres opciones activan la apariencia oscura y conservan la preferencia de modo claro.

## Actualización

La instalación descarga las dependencias del registro de npm. Mantén las personalizaciones en esta carpeta. No edites la copia generada como único registro de un cambio. Para actualizar la revisión, comprueba los contratos HTTP, el formato de los tickets, los destinos de red, los permisos y las capacidades del servidor. Si cambia el parche, conserva la carpeta generada anterior fuera de `.upcode/m` o `.upcode/r` antes de regenerarla. El script evita escribir sobre una copia de revisión desconocida.

La licencia del código original se conserva en `.upcode/m/LICENSE`. La carpeta anterior `apps/mobile` conserva la compatibilidad con el monorepo. Los comandos de desarrollo de esa carpeta abren este cliente. Los antiguos procesos de publicación mediante EAS están desactivados. Las pruebas de GitHub Actions verifican el cliente y el servicio privado sin publicar binarios ni activar actualizaciones remotas.
