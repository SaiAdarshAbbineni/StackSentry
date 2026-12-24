"""Check a locally built candidate, then exercise it outside the source tree."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from time import perf_counter
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
platform = subprocess.check_output(["node", "-p", "process.platform+'-'+process.arch"], text=True).strip()
archive = root / "dist" / ("stacksentry-" + platform + ".zip")
checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
if archive.with_suffix(".zip.sha256").read_text().split()[0] != checksum:
    raise ValueError("Archive digest mismatch")

env = {k: v for k, v in os.environ.items() if k.upper() in
       ("PATH", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR", "WINDIR")}
with TemporaryDirectory(prefix="ss-install-") as temp:
    folder = Path(temp).resolve()
    with ZipFile(archive) as source:
        record = json.loads(source.read("manifest.json"))
        if record["platform"] != platform or record["migrations"] != [1, 2, 3, 4]:
            raise ValueError("Wrong platform or unsupported schema")
        if sorted(source.namelist()) != sorted([*record["files"], "manifest.json"]):
            raise ValueError("Unexpected archive entries")
        for name, sha in record["files"].items():
            data = source.read(name)
            if hashlib.sha256(data).hexdigest() != sha:
                raise ValueError("Digest mismatch: " + name)
            destination = folder / name
            if not destination.resolve().is_relative_to(folder) or ":" in name:
                raise ValueError("Invalid filename")
            destination.parent.mkdir(parents=True, exist_ok=True)
            with destination.open("xb") as output:
                output.write(data)

    def run(*args):
        return subprocess.run(["node", "--no-global-search-paths", *args], cwd=folder, env=env,
                              check=True, timeout=45, stdout=subprocess.PIPE, text=True).stdout

    start = perf_counter()
    if "scan" not in run("apps/cli/dist/index.js", "--help"):
        raise ValueError("Missing CLI")
    print("CLI help ms", round(1000 * (perf_counter() - start)))
    project = folder / "example"
    project.mkdir()
    (project / "index.ts").write_text("export const value = 42;")
    run("apps/cli/dist/index.js", "scan", str(project))
    print(run("--input-type=module", "-e", """
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {resolve} from "node:path";
const token=randomBytes(32).toString("hex");
const {ScanStorage}=await import("@stacksentry/storage");
const {ScanScheduler}=await import("@stacksentry/jobs");
const {createLocalApi}=await import("./apps/server/dist/index.js");
const {registerDashboard}=await import("./apps/server/dist/dashboard.js");
const storage=new ScanStorage({filename:resolve("private/history.sqlite")});
const root=resolve("example");
const app=createLocalApi({storage,jobs:new ScanScheduler(storage),port:0,token,allowedRoots:[root]});
registerDashboard(app,resolve("apps/dashboard/dist"));
try{
 const url=await app.listen({host:"127.0.0.1",port:0});
 const request=(route,body)=>fetch(url+"/api/v1/"+route,{method:body?"POST":"GET",headers:{authorization:"Bearer "+token,...(body?{"content-type":"application/json"}:{})},body:JSON.stringify(body)});
 assert.match(await (await fetch(url)).text(),/assets\\//);
 assert.equal((await fetch(url+"/api/v1/operations")).status,401);
 const repo=await (await request("repositories",{root})).json();
 const job=await (await request("scans",{repositoryId:repo.id})).json();
 const events=await (await request("scans/"+job.id+"/events")).text();
 assert.match(events,/COMPLETED/);
 console.log("Offline dashboard, authentication and worker passed");
}finally{await app.close();storage.close()}
"""))
print("Verified", archive.name, checksum)
