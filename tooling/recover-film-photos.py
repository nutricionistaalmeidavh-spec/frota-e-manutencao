"""Extract only the three licensed photo fixtures from the previous QA trace."""
import base64
import hashlib
import json
import pathlib
import re
import sys
import zipfile

root = pathlib.Path(sys.argv[1])
output = pathlib.Path(sys.argv[2])
output.mkdir(parents=True, exist_ok=True)
plates = {"RTA4C21": "MUNCK-01", "GHD7B63": "MUNCK-02", "FTR9D84": "MUNCK-03"}
wanted = set(plates.values())
found = {}

def decode_jpeg(s):
    if not isinstance(s, str):
        return None
    if s.startswith("data:image/jpeg;base64,"):
        s = s.split(",", 1)[1]
    if not s.startswith("/9j/") or len(s) < 1000:
        return None
    try:
        b = base64.b64decode(s, validate=True)
    except ValueError:
        return None
    return b if b.startswith(b"\xff\xd8\xff") else None

def visit(value, resources):
    if isinstance(value, dict):
        name = value.get("name", "")
        if isinstance(name, str) and name.removesuffix(".jpg") in wanted:
            for field in ("buffer", "data", "content"):
                b = decode_jpeg(value.get(field))
                if b:
                    found.setdefault(name.removesuffix(".jpg"), b)
            for field in ("sha1", "_sha1"):
                ref = value.get(field)
                if isinstance(ref, str) and ref in resources:
                    b = resources[ref]
                    if b.startswith(b"\xff\xd8\xff"):
                        found.setdefault(name.removesuffix(".jpg"), b)
        alt = value.get("alt", "")
        src = value.get("src", "")
        if isinstance(alt, str):
            for plate, ident in plates.items():
                if alt == "Foto de " + plate:
                    b = decode_jpeg(src)
                    if b:
                        found[ident] = b
        for x in value.values():
            visit(x, resources)
    elif isinstance(value, list):
        for x in value:
            visit(x, resources)

for trace in root.rglob("trace.zip"):
    with zipfile.ZipFile(trace) as z:
        resources = {}
        for name in z.namelist():
            if name.startswith("resources/"):
                with z.open(name) as f:
                    if f.read(3) == b"\xff\xd8\xff":
                        resources[name.split("/")[-1]] = z.read(name)
        for name in z.namelist():
            if not name.endswith(".trace"):
                continue
            with z.open(name) as f:
                for line in f:
                    try:
                        event = json.loads(line)
                    except (ValueError, UnicodeDecodeError):
                        continue
                    visit(event, resources)
                    if len(found) == 3:
                        break
        # Trace snapshots may represent attributes as arrays or URL references.
        # Search a small neighborhood of the exact image alt text.
        if len(found) < 3:
            for name in z.namelist():
                if not name.endswith(".trace"):
                    continue
                with z.open(name) as f:
                    for line in f:
                        for plate, ident in plates.items():
                            marker = ("Foto de " + plate).encode()
                            if ident in found or marker not in line:
                                continue
                            for match in re.finditer(re.escape(marker), line):
                                a = max(0, match.start()-1500000)
                                b = min(len(line), match.end()+1500000)
                                # Match only a JPEG attribute on the same img node.
                                region = line[a:b]
                                for m in re.finditer(rb'"src"\s*:\s*"(data:image/jpeg;base64,[A-Za-z0-9+/=]+)"', region):
                                    tail = region[m.end():m.end()+300]
                                    head = region[max(0,m.start()-300):m.start()]
                                    if marker not in tail and marker not in head:
                                        continue
                                    photo = decode_jpeg(m.group(1).decode())
                                    if photo:
                                        found[ident] = photo
                                        break
                                if ident in found:
                                    break
for ident, data in found.items():
    (output / (ident + ".jpg")).write_bytes(data)
    print("[foto recuperada]", ident, len(data), hashlib.sha256(data).hexdigest()[:12], flush=True)
print("[fotos recuperadas]", len(found), "de 3", flush=True)
