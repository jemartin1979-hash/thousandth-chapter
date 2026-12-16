import sys,zipfile,struct
from pathlib import Path
p=Path(sys.argv[1])
with zipfile.ZipFile(p) as z:
    assert z.testzip() is None
    paths=z.namelist()
    manifest=z.read("base/manifest/AndroidManifest.xml")
    assert b"com.thethousandthchapter.app" in manifest
    assert b"com.saltforkdigital.ttc.preview57" not in manifest
    assert any(s.endswith(".bundle") for s in paths if "/assets/" in s)
    libs=[s for s in paths if "/lib/arm64-v8a/" in s and s.endswith(".so")]
    assert libs, "No arm64 native libraries"
    for name in libs:
        data=z.read(name)
        assert data.startswith(b"\x7fELF"), name
        if data[4]!=2: continue
        order="<" if data[5]==1 else ">"
        offset=struct.unpack_from(order+"Q",data,32)[0]
        size,count=struct.unpack_from(order+"HH",data,54)
        for i in range(count):
            entry=offset+i*size
            typ=struct.unpack_from(order+"I",data,entry)[0]
            if typ==1:
                align=struct.unpack_from(order+"Q",data,entry+48)[0]
                assert align>=16384, f"Unaligned 64-bit ELF load segment: {name}"
    print(f"PASS official bundle identity, embedded native JS and {len(libs)} arm64 native-library page alignments.")
