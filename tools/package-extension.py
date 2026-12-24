"""Build a private, unsigned VSIX from a fixed list of local files."""
from json import loads
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
from xml.sax.saxutils import quoteattr

root = Path(__file__).resolve().parent.parent / "apps" / "vscode-extension"
manifest = loads((root / "package.json").read_bytes())
assert manifest["private"] and manifest["main"] == "./extension.cjs"
output = root / "dist" / "stacksentry-local.vsix"
output.parent.mkdir(exist_ok=True)
contents = {
    "[Content_Types].xml": """<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="json" ContentType="application/json"/>
<Default Extension="cjs" ContentType="application/javascript"/>
<Default Extension="vsixmanifest" ContentType="text/xml"/>
</Types>""".encode(),
    "extension.vsixmanifest": f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
<Metadata>
<Identity Language="en-US" Id={quoteattr(manifest["name"])} Version={quoteattr(manifest["version"])} Publisher={quoteattr(manifest["publisher"])}/>
<DisplayName>StackSentry Local</DisplayName>
<Description>Private loopback adapter for StackSentry</Description>
<Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value={quoteattr(manifest["engines"]["vscode"])}/></Properties>
</Metadata>
<Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
<Dependencies/>
<Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets>
</PackageManifest>""".encode(),
}
for name in ("extension.cjs", "client.cjs", "problems.cjs", "package.json"):
    contents["extension/" + name] = (root / name).read_bytes()
with ZipFile(output, "w") as archive:
    for name, data in contents.items():
        archive.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)
with ZipFile(output) as archive:
    assert archive.testzip() is None and set(archive.namelist()) == set(contents)
print(output)
