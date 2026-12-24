import type { DatabaseSync } from "node:sqlite";

export interface Migration {
  version: number;
  sql: string;
}

export const migrations: readonly Migration[] = [
  {
    version: 1,
    sql: `
    CREATE TABLE repositories (
      id TEXT PRIMARY KEY NOT NULL, root TEXT NOT NULL, root_key TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE scans (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
      repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('QUEUED','RUNNING','COMPLETED','PARTIAL','FAILED','CANCELLED','INTERRUPTED')),
      max_files INTEGER CHECK (max_files BETWEEN 0 AND 250000),
      max_depth INTEGER CHECK (max_depth BETWEEN 0 AND 256),
      created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER,
      failure_code TEXT
    ) STRICT;
    CREATE INDEX scans_repository_history ON scans(repository_id, sequence DESC);
    CREATE INDEX scans_queue ON scans(status, sequence);
    CREATE TABLE scan_attempts (
      scan_id TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
      number INTEGER NOT NULL CHECK (number > 0), started_at INTEGER NOT NULL, finished_at INTEGER,
      status TEXT NOT NULL CHECK (status IN ('RUNNING','COMPLETED','PARTIAL','FAILED','CANCELLED','INTERRUPTED')),
      PRIMARY KEY(scan_id, number)
    ) STRICT;
    CREATE TABLE scan_snapshots (
      scan_id TEXT PRIMARY KEY NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
      schema_version INTEGER NOT NULL CHECK (schema_version = 1),
      payload TEXT NOT NULL CHECK (json_valid(payload))
    ) STRICT;
  `,
  },
  {
    version: 2,
    sql: "ALTER TABLE scans ADD COLUMN mode TEXT NOT NULL DEFAULT 'full' CHECK (mode IN ('full','incremental'));",
  },
  {
    version: 3,
    sql: `
 CREATE TABLE runtime_sessions(
 id TEXT PRIMARY KEY NOT NULL,scan_id TEXT NOT NULL REFERENCES scan_snapshots(scan_id) ON DELETE CASCADE,
 revision INTEGER NOT NULL,expires INTEGER NOT NULL,payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=33554432)
 ) STRICT;
 CREATE INDEX runtime_scan ON runtime_sessions(scan_id,expires);
 `,
  },
  {
    version: 4,
    sql: `
 ALTER TABLE runtime_sessions ADD COLUMN projection TEXT CHECK(projection IS NULL OR json_valid(projection));
 CREATE TABLE remediation(
 id TEXT PRIMARY KEY NOT NULL,scan TEXT NOT NULL REFERENCES scan_snapshots(scan_id) ON DELETE CASCADE,
 repo TEXT NOT NULL,revision INTEGER NOT NULL,active INTEGER NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=131072)
 ) STRICT;
 CREATE UNIQUE INDEX remediation_lease ON remediation(repo) WHERE active=1;
 CREATE INDEX remediation_history ON remediation(scan);
 CREATE TRIGGER preserve_remediation BEFORE DELETE ON scans WHEN EXISTS(SELECT 1 FROM remediation WHERE scan=OLD.id AND active=1)
 BEGIN SELECT RAISE(ABORT,'Pending isolated workspace'); END;
 `,
  },
];

export function transaction<T>(database: DatabaseSync, run: () => T): T {
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = run();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch {
      // SQLite can already have rolled back the transaction on a storage failure.
    }
    throw error;
  }
}

export function applyMigrations(
  database: DatabaseSync,
  ordered = migrations,
): void {
  if (ordered.some(({ version }, index) => version !== index + 1)) {
    throw new Error("Migrations must be ordered and consecutive.");
  }
  transaction(database, () => {
    database.exec(
      "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL) STRICT",
    );
    const applied = database
      .prepare("SELECT version FROM schema_migrations ORDER BY version")
      .all();
    if (
      applied.length > ordered.length ||
      applied.some(({ version }, index) => version !== ordered[index]?.version)
    ) {
      throw new Error("Unsupported or inconsistent database schema.");
    }
    const insert = database.prepare(
      "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
    );
    for (const migration of ordered.slice(applied.length)) {
      database.exec(migration.sql);
      insert.run(migration.version, Date.now());
    }
  });
}
