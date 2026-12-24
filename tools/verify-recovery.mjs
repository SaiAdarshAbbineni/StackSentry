import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { spawnSync } from "node:child_process";
import {
  mkdtemp,
  rm,
  realpath,
  writeFile,
  mkdir,
  rename,
  symlink,
  unlink,
  copyFile,
} from "node:fs/promises";

import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyMigrations,
  migrations,
} from "../packages/storage/dist/migrations.js";
import { readRepositoryText } from "../packages/core/dist/index.js";

const temp = await mkdtemp(join(await realpath(tmpdir()), "ss-recovery-"));
try {
  const file = join(temp, "history.sqlite");
  let db = new DatabaseSync(file);
  applyMigrations(db, migrations.slice(0, 1));
  db.prepare("INSERT INTO repositories VALUES(?,?,?,?)").run(
    "example",
    "synthetic",
    "synthetic",
    1,
  );
  db.close();
  const backup = join(temp, "backup.sqlite");
  await copyFile(file, backup);
  // Exit inside an uncommitted real schema upgrade, after all current DDL.
  const migrationsURL = new URL(
    "../packages/storage/dist/migrations.js",
    import.meta.url,
  );
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
import {DatabaseSync} from "node:sqlite";
import {applyMigrations,migrations} from "${migrationsURL.href}";
const db=new DatabaseSync(process.argv[1]);
db.function("interrupt_upgrade",()=>process.exit(73));
applyMigrations(db,[...migrations,{version:migrations.length+1,sql:"SELECT interrupt_upgrade()"}]);`,
      file,
    ],
    { timeout: 15000, windowsHide: true },
  );
  assert.equal(child.status, 73);
  function check(version) {
    assert.equal(
      db.prepare("SELECT max(version) AS n FROM schema_migrations").get().n,
      version,
    );
    assert.equal(db.prepare("SELECT id FROM repositories").get().id, "example");
    assert.equal(
      db.prepare("PRAGMA integrity_check").get().integrity_check,
      "ok",
    );
  }
  db = new DatabaseSync(file);
  check(1);
  applyMigrations(db);
  check(migrations.length);
  db.close();
  await copyFile(backup, file);
  db = new DatabaseSync(file);
  check(1);
  applyMigrations(db);
  check(migrations.length);
  db.close();
  console.log(
    "Interrupted migration, upgrade, cold backup restore and re-upgrade passed",
    migrations.length,
  );
  const root = join(temp, "project"),
    current = join(root, "current"),
    held = join(root, "held"),
    outside = join(temp, "outside");
  await mkdir(current, { recursive: true });
  await mkdir(outside);
  await writeFile(join(current, "file.ts"), "approved");
  await writeFile(join(outside, "file.ts"), "outside");
  let rejected = 0,
    accepted = 0;
  async function probe() {
    const result = await readRepositoryText(root, "current/file.ts", 1024);
    if (result.status === "ok") {
      assert.equal(result.text, "approved");
      accepted++;
    } else rejected++;
    return result.status;
  }
  assert.equal(await probe(), "ok");
  for (let i = 0; i < 32; i++) {
    const reads = Array.from({ length: 4 }, probe);
    try {
      await rename(current, held);
    } catch (error) {
      // Windows can hold a directory lock while an in-flight read finishes.
      if (process.platform !== "win32" || error.code !== "EPERM") throw error;
      await Promise.all(reads);
      await rename(current, held);
    }
    await symlink(
      outside,
      current,
      process.platform === "win32" ? "junction" : "dir",
    );
    assert.notEqual(await probe(), "ok");
    await Promise.all(reads);
    await unlink(current);
    await rename(held, current);
  }
  assert.equal(await probe(), "ok");
  console.log({ accepted, rejected });
} finally {
  await rm(temp, { recursive: true, force: true });
}
