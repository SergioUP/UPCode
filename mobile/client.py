"""Build the pinned mobile UI without migrating the desktop dependency graph."""
import argparse
import hashlib
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import tempfile
import urllib.request
import zipfile

REVISION = "3f6a5ae1a369ed3521846bf5854fae4c572dbf5b"
ARCHIVE_HASH = "33fbba62de8886394f0627d2dd37a4d59070f95c7cbbbf26bf0a1f47db81171b"
PNPM = "12.26.0"
HERE = Path(__file__).resolve().parent
REPO = HERE.parent
WORK = REPO / ".upcode" / "m"
APP = WORK / "apps" / "mobile"
CACHE = Path.home() / ".cache" / "upcode" / "mobile"
PREFIXES = ("apps/mobile/", "packages/", "scripts/lib/", "patches/", "third-party-licenses/", "assets/",
            "native/libghostty-vt/include/")
FILES = {"apps/server/src/device/deviceToolVersions.json", "native/libghostty-vt/LICENSE",
         ".pnpmfile.cjs", "tsconfig.base.json", "tsconfig.effect.json", "pnpm-workspace.yaml",
         "pnpm-lock.yaml", "third-party-licenses.config.json", "package.json", "LICENSE",
         "TRADEMARK.md", "scripts/package.json"}


def run(args, cwd=WORK, env=None):
    subprocess.run(args, cwd=cwd, check=True, env=env)


def snapshot():
    source = os.environ.get("UPCODE_MOBILE_SOURCE_ZIP")
    archive = Path(source).resolve() if source else CACHE / (REVISION + ".zip")
    if not archive.exists() and not source:
        CACHE.mkdir(parents=True, exist_ok=True)
        url = "https://codeload.github.com/pingdotgg/t3code/zip/" + REVISION
        with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
            download = Path(tmp) / "source.zip"
            with urllib.request.urlopen(url, timeout=180) as response, download.open("wb") as target:
                shutil.copyfileobj(response, target)
            verify(download)
            download.replace(archive)
    verify(archive)
    return archive


def verify(archive):
    digest = hashlib.sha256()
    with archive.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    if digest.hexdigest() != ARCHIVE_HASH:
        raise SystemExit("Mobile source does not match the reviewed revision.")


def assemble(destination, archive):
    with zipfile.ZipFile(archive) as source:
        prefix = "t3code-" + REVISION + "/"
        for item in source.infolist():
            if item.is_dir() or not item.filename.startswith(prefix):
                continue
            name = item.filename[len(prefix):]
            if not name.startswith(PREFIXES) and name not in FILES:
                continue
            path = PurePosixPath(name)
            if path.is_absolute() or ".." in path.parts or ":" in name or "\\" in name:
                raise ValueError(name)
            output = destination / path
            output.parent.mkdir(exist_ok=True, parents=True)
            output.write_bytes(source.read(item))

    # Apply only the reviewed integration changes, never a remote branch or installer.
    run(["git", "apply", "--no-index", "--whitespace=nowarn",
         "--directory=" + destination.relative_to(REPO).as_posix(), str(HERE / "integration.patch")],
        cwd=REPO)
    config = (destination / "apps/mobile/app.config.ts").read_text(encoding="utf-8")
    if "com.sergioup.upcode" not in config or "u.expo.dev" in config:
        raise SystemExit("Cannot verify the private mobile configuration.")
    for variant in ("dev", "nightly", "prod"):
        origin = REPO / "assets" / variant
        if origin.exists():
            shutil.copytree(origin, destination / "assets" / variant, dirs_exist_ok=True)
    for name in ("android-icon-foreground.png", "android-icon-mark.png",
                 "android-notification-icon.png", "android-icon-background-dev.png",
                 "android-icon-background-nightly.png"):
        path = Path("apps/mobile/assets") / name
        shutil.copyfile(REPO / path, destination / path)
    copy_sources(destination)
    (destination / ".upcode-client").write_text(signature(), encoding="ascii")


def copy_sources(destination):
    shutil.copytree(HERE / "src", destination / "apps/mobile/src", dirs_exist_ok=True)
    shutil.copyfile(REPO / "apps/web/public/themes/shinobi/wallpaper.webp",
                    destination / "apps/mobile/src/components/ui/shinobi.webp")


def signature():
    return REVISION + " " + hashlib.sha256((HERE / "integration.patch").read_bytes()).hexdigest()


def prepare():
    marker = WORK / ".upcode-client"
    if not WORK.exists():
        archive = snapshot()
        WORK.parent.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=WORK.parent) as tmp:
            dest = Path(tmp) / "client"
            assemble(dest, archive)
            dest.rename(WORK)
    if not marker.is_file() or marker.read_text(encoding="ascii") != signature():
        raise SystemExit(f"Preserve or move the existing generated workspace before rebuilding: {WORK}")
    copy_sources(WORK)


def install(env):
    # This workspace pins its own package manager. Nothing is installed globally.
    tools = CACHE / ("tools-" + PNPM)
    if os.name == "nt":
        machine = "arm64" if os.environ.get("PROCESSOR_ARCHITECTURE") == "ARM64" else "x64"
        binary = tools / "node_modules" / "@pnpm" / ("exe.win32-" + machine) / "pnpm.exe"
    else:
        binary = tools / "node_modules/.bin/pnpm"
    if not binary.exists():
        tools.mkdir(parents=True, exist_ok=True)
        run(["npm.cmd" if os.name == "nt" else "npm", "install", "--prefix", str(tools),
             "--no-audit", "--no-fund", "--ignore-scripts", "pnpm@" + PNPM], cwd=tools, env=env)
    run([str(binary), "--filter", "@t3tools/mobile...", "--filter", "@t3tools/monorepo",
         "install", "--frozen-lockfile", "--ignore-scripts"], env=env)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["prepare", "install", "android", "ios", "dev", "test"])
    parser.add_argument("--device")
    parser.add_argument("--port", type=int, default=8081)
    parser.add_argument("--arch", help="Android ABI, e.g. x86_64 for an Intel emulator")
    parser.add_argument("--no-watch", action="store_true", help="Run Metro without file watching for large Windows checkouts")
    args = parser.parse_args()
    prepare()
    if args.command == "prepare":
        print(APP)
        return
    env = dict(os.environ, APP_VARIANT="development", EXPO_NO_TELEMETRY="1",
               EXPO_NO_DOTENV="1", EXPO_NO_TYPESCRIPT_SETUP="1", NODE_ENV="development")
    for key in list(env):
        if key.startswith(("EXPO_PUBLIC_CLERK_", "EXPO_PUBLIC_OTLP_", "T3CODE_", "EXPO_PUBLIC_SHOWCASE")):
            del env[key]
    if args.command == "install" or not (APP / "node_modules/expo/bin/cli").exists():
        install(env)
    if args.command == "install":
        return
    env["PATH"] = os.pathsep.join([str(WORK / "node_modules/.bin"),
                                  str(APP / "node_modules/.bin"), env["PATH"]])
    cli = ["node", "node_modules/expo/bin/cli"]
    if args.command == "test":
        vp = str(WORK / "node_modules/.bin" / ("vp.cmd" if os.name == "nt" else "vp"))
        for directory, files in [
            (APP, ["app.config.test.ts", "src/features/home/homeThreadList.test.ts",
                   "src/features/layout/workspace/navigation-tab-order.test.ts",
                   "src/lib/appLinking.test.ts", "src/features/connection/pairing.test.ts",
                   "src/features/connection/syncRoutes.test.ts", "src/features/connection/syncAccess.test.ts",
                   "src/features/connection/syncSession.test.ts", "src/lib/studio.test.ts"]),
            (WORK / "packages/client-runtime", ["src/connection/routes.test.ts",
                                               "src/connection/compatibility.test.ts"]),
            (WORK / "packages/shared", ["src/remote.test.ts"]),
        ]:
            run([vp, "test", "run", *files], directory, env)
        compiler = WORK / "node_modules/.bin" / ("effect-tsgo.cmd" if os.name == "nt" else "effect-tsgo")
        run([str(compiler), "tsc", "--noEmit"], APP, env)
    elif args.command == "dev":
        if args.no_watch:
            env.update(CI="1", EXPO_OFFLINE="1")
        env["NODE_OPTIONS"] = (env.get("NODE_OPTIONS", "") + " --dns-result-order=ipv4first").strip()
        run(cli + ["start", "--dev-client", "--scheme", "upcode-dev", "--localhost",
                   "--port", str(args.port), "--max-workers", "4" if args.no_watch else "2"], APP, env)
    elif args.command == "ios":
        run(cli + ["run:ios", "--no-bundler"] + (["--device", args.device] if args.device else []), APP, env)
    else:
        run(cli + ["prebuild", "--platform", "android", "--no-install"], APP, env)
        gradle = ["gradlew.bat" if os.name == "nt" else "./gradlew", ":app:assembleDebug",
                  "-x", "lint", "-x", "test", "--max-workers=3", "--configure-on-demand",
                  f"-PreactNativeDevServerPort={args.port}"]
        if os.name == "nt":
            gradle[0] = str(APP / "android/gradlew.bat")
            gradle.extend(["--init-script", str(HERE / "windows.gradle")])
        if args.arch:
            gradle.append("-PreactNativeArchitectures=" + args.arch)
        run(gradle, APP / "android", env)
        if args.device:
            run(["adb", "-s", args.device, "install", "-r",
                 str(APP / "android/app/build/outputs/apk/debug/app-debug.apk")], env=env)


if __name__ == "__main__":
    main()
