"""Inspect individual Android release intermediates without building an installer."""
from pathlib import Path
import struct

modules = Path(__file__).resolve().parents[1] / "node_modules"
packages = {
    "@react-native-async-storage/async-storage": "AsyncStoragePackage",
    "@react-native-community/datetimepicker": "RNDateTimePickerPackage",
    "@react-native-picker/picker": "RNCPickerPackage",
    "react-native-safe-area-context": "SafeAreaContextPackage",
    "react-native-svg": "SvgPackage",
    "react-native-worklets-core": "WorkletsCorePackage",
    "expo-constants": "ConstantsPackage",
}
for module, name in packages.items():
    folder = modules / module / "android/build"
    files = [p for p in folder.rglob(name + ".class") if "release" in p.parts]
    if not files or not all(p.read_bytes().startswith(bytes.fromhex("cafebabe")) for p in files):
        raise ValueError("Missing or invalid release class in " + module)
print("PASS compiled release classes for seven Android modules")
objects = list((modules / "react-native-worklets-core/android/build/intermediates/cxx/RelWithDebInfo").glob("*/obj/arm64-v8a/librnworklets.so"))
if not objects:
    raise ValueError("Build the arm64-v8a Worklets release library first")
for obj in objects:
    with obj.open("rb") as stream:
        head = stream.read(20)
    if head[:6] != b"\x7fELF\x02\x01" or struct.unpack_from("<HH", head, 16) != (3, 183):
        raise ValueError("Not an ARM64 shared library")
print("PASS native Worklets shared library is a 64-bit ARM ELF object")
