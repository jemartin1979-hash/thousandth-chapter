"""Verify generated Android module links and scanner archive without making an APK."""
from io import BytesIO
from pathlib import Path
import re
import json
import subprocess
import sys
import zipfile

root = Path(__file__).resolve().parent.parent
generated = root / "android/app/build/generated/autolinking/src/main"
packages = (generated / "java/com/facebook/react/PackageList.java").read_text()
for name in ("AsyncStorage", "RNDateTimePicker", "RNGoogleSignin", "RNCPicker",
             "ExpoModules", "SafeAreaContext", "Svg", "Camera", "WorkletsCore",
             "VisionCameraResizePlugin"):
    if "new " + name + "Package(" not in packages:
        raise ValueError("Missing native package " + name)
print("PASS Android package list contains ten required packages")
cmake = (generated / "jni/Android-autolinking.cmake").read_text()
paths = re.findall(r'add_subdirectory\("([^"]+)"', cmake)
if len(paths) < 8:
    raise ValueError("Incomplete native build paths")
for path in paths:
    if not (Path(path) / "CMakeLists.txt").is_file():
        raise ValueError("Missing CMakeLists.txt in " + path)
print("PASS", len(paths), "native CMake references")
resolved = json.loads(subprocess.check_output([
    str(root / "node_modules/.bin/expo-modules-autolinking"),
    "resolve", "--platform", "android", "--json"
], cwd=root))["modules"]
for name in ("expo-camera", "expo-document-picker", "expo-file-system", "expo-font",
             "expo-crypto", "expo-image-manipulator", "expo-image-picker", "expo-sharing"):
    package = next(item for item in resolved if item["packageName"] == name)
    shipped, = (root / "node_modules" / name / "local-maven-repo").rglob("*.aar")
    with zipfile.ZipFile(shipped) as aar:
        with zipfile.ZipFile(BytesIO(aar.read("classes.jar"))) as classes:
            wanted = [c for p in package["projects"] for c in p["modules"]]
            if not wanted or any(c.replace(".", "/") + ".class" not in classes.namelist() for c in wanted):
                raise ValueError(name + " missing Android module")
print("PASS eight prebuilt Expo libraries contain all declared Android module classes")
module = root / "modules/ttc-scan-feedback/android"
if "--compiled-only" in sys.argv:
    classes, = (module / "build/intermediates").glob("compile_library_classes_jar/release/*/classes.jar")
    with zipfile.ZipFile(classes) as jar:
        for name in ["TTCScanFeedbackModule", "ScanPlayer"]:
            if not jar.read("ttc/feedback/" + name + ".class").startswith(bytes.fromhex("cafebabe")):
                raise ValueError(name)
    for tone in ["ttc_success", "ttc_invalid"]:
        wav = "raw/" + tone + ".wav"
        if (module / "build/intermediates/packaged_res/release/packageReleaseResources" / wav).read_bytes() != (module / "src/main/res" / wav).read_bytes():
            raise ValueError(tone)
    print("PASS compiled scanner classes and packaged sounds, final AAR unchecked")
    sys.exit(0)
archive, = (module / "build/outputs/aar").glob("*-release.aar")
with zipfile.ZipFile(archive) as aar:
    with zipfile.ZipFile(BytesIO(aar.read("classes.jar"))) as classes:
        for name in ["TTCScanFeedbackModule", "ScanPlayer"]:
            if not classes.read("ttc/feedback/" + name + ".class").startswith(bytes.fromhex("cafebabe")):
                raise ValueError(name)
    for tone in ["ttc_success", "ttc_invalid"]:
        name = "res/raw/" + tone + ".wav"
        if aar.read(name) != (module / "src/main" / name).read_bytes():
            raise ValueError(tone)
print("PASS release scanner library includes both classes and original sound resources")
