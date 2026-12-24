"""Build a private offline candidate from a trusted, frozen, freshly built workspace."""
from pathlib import Path
import hashlib
import json
import os
import re
import subprocess
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
platform = subprocess.check_output(
    ["node", "-p", "process.platform+'-'+process.arch"], text=True
).strip()
if platform not in ("win32-x64", "linux-x64"):
    raise SystemExit("Untested platform")
target = root / "dist" / ("stacksentry-" + platform + ".zip")
target.parent.mkdir(exist_ok=True)
files = {}
inventory = {}
versions = {}
workspace = {}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def add(name, path):
    if path.is_symlink() or not path.resolve().is_relative_to(root):
        raise ValueError("Unexpected external input")
    if name.casefold() in files:
        raise ValueError("Archive name collision: " + name)
    files[name.casefold()] = (name, path)


def include(folder, prefix, internal):
    for entry in sorted(folder.iterdir()):
        if entry.name in ("node_modules", ".git", ".github", "test", "tests", "__tests__", "benchmarks", "benchmark", "examples", "coverage", "fixtures"):
            continue
        if entry.is_symlink() or entry.resolve() != entry.absolute():
            raise ValueError("Unexpected package link")
        name = prefix + "/" + entry.name
        if entry.is_dir():
            include(entry, name, internal)
        elif entry.is_file():
            if internal and entry.suffix not in (".js", ".html", ".css", ".svg", ".woff2"):
                continue
            if re.search(r"(^\.env|\.(pem|key|sqlite|log|db|vsix|node|exe)$)", entry.name, re.I):
                raise ValueError("Review excluded input " + name)
            add(name, entry)


def manifest(folder):
    return json.loads((folder / "package.json").read_text("utf8"))


def dependencies(folder, prefix, ancestors):
    pkg = manifest(folder)
    for name, constraint in sorted(pkg.get("dependencies", {}).items()):
        if not re.fullmatch(r"(@[\w.-]+/)?[\w.-]+", name) or name in (".", ".."):
            raise ValueError("Invalid dependency name")
        if constraint.startswith("workspace:"):
            dep = workspace[name]
            internal = True
        else:
            internal = False
            dep = next((p / "node_modules" / name for p in [folder, *folder.parents]
                        if p.is_relative_to(root) and (p / "node_modules" / name / "package.json").is_file()), None)
            if dep is None:
                raise ValueError("Missing dependency " + name)
            dep = dep.resolve()
            if not dep.is_relative_to(root / "node_modules"):
                raise ValueError("External dependency")
        meta = manifest(dep)
        if meta["name"] != name:
            raise ValueError("Unexpected package alias")
        version = meta["version"]
        if ancestors.get(name) == version:
            continue
        dest = "node_modules/" + name
        if name in versions and versions[name] != version:
            dest = prefix + "/node_modules/" + name
        else:
            versions[name] = version
        if dest in inventory:
            if inventory[dest]["version"] != version:
                raise ValueError("Dependency conflict")
            continue
        inventory[dest] = dict(name=name, version=version, license=meta.get("license"))
        if internal:
            add(dest + "/package.json", dep / "package.json")
            include(dep / "dist", dest + "/dist", True)
        else:
            include(dep, dest, False)
        dependencies(dep, dest, {**ancestors, name: version})


for entry in sorted((root / "packages").glob("*/package.json")):
    workspace[manifest(entry.parent)["name"]] = entry.parent
for app in ("cli", "server", "dashboard"):
    prefix = "apps/" + app
    folder = root / prefix
    include(folder / "dist", prefix + "/dist", True)
    add(prefix + "/package.json", folder / "package.json")
    if app != "dashboard":
        dependencies(folder, prefix, {})
    else:
        pending = [(folder, name) for name in manifest(folder)["dependencies"]]
        while pending:
            parent, name = pending.pop()
            dep = next((p / "node_modules" / name).resolve() for p in [parent, *parent.parents]
                       if p.is_relative_to(root) and (p / "node_modules" / name / "package.json").is_file())
            metadata = manifest(dep)
            if "dashboard/" + name in inventory:
                if inventory["dashboard/" + name]["version"] != metadata["version"]:
                    raise ValueError("Review bundled dependency conflict")
                continue
            inventory["dashboard/" + name] = dict(name=name, version=metadata["version"], license=metadata.get("license"))
            pending.extend((dep, child) for child in metadata.get("dependencies", {}))
            for notice in dep.iterdir():
                if notice.name.lower() in ("license", "license.md", "license.txt", "notice", "notice.txt"):
                    add("notices/" + name + "/" + notice.name, notice)
add("tools/create-local-token.mjs", root / "tools/create-local-token.mjs")
add("README.md", root / "docs/engineering/candidate-install.md")
if (root / "LICENSE").is_file():
    add("LICENSE", root / "LICENSE")
record = dict(schemaVersion=1, platform=platform, status="private-unsigned",
              node="22.23.5", packageManager=manifest(root)["packageManager"],
              lockSha256=digest((root / "pnpm-lock.yaml").read_bytes()),
              migrations=[1, 2, 3, 4], dependencies=inventory, files={})


def put(archive, name, data):
    item = ZipInfo(name)
    item.create_system = 3
    item.external_attr = 0o100644 << 16
    archive.writestr(item, data, compress_type=ZIP_DEFLATED, compresslevel=6)


with ZipFile(target.with_suffix(".partial"), "w") as archive:
    for name, path in sorted(files.values()):
        data = path.read_bytes()
        if re.search(rb"BEGIN [A-Z ]*PRIVATE KEY|github_pat_[A-Za-z0-9_]{25,}|ghp_[a-zA-Z0-9]{30,}", data):
            raise ValueError("Review potential credentials in " + name)
        record["files"][name] = digest(data)
        put(archive, name, data)
    put(archive, "manifest.json", json.dumps(record, sort_keys=True, indent=2).encode())
os.replace(target.with_suffix(".partial"), target)
checksum = digest(target.read_bytes())
target.with_suffix(".zip.sha256").write_bytes((checksum + "  " + target.name + "\n").encode())
print(target.name, target.stat().st_size, len(files), checksum)
