import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, afterEach, beforeEach, expect, inject, test } from "vitest";
import { createDatabase, type Database } from "./database.ts";
import { HOME_GROUP_ID } from "./home-group.ts";
import { runMigrations } from "./migrations.ts";

const ADMIN_MIGRATION_TAG = "0006_users_is_admin";
const SCRATCH_DATABASE = "first_admin_migration";
const MIGRATIONS_FOLDER = fileURLToPath(
  new URL("../../drizzle", import.meta.url),
);

interface JournalEntry {
  tag: string;
}

const sharedDatabase = createDatabase(inject("databaseUrl"));
let scratchDatabase: Database;
let migrationsBeforeAdmin: string;

function scratchDatabaseUrl(): string {
  const url = new URL(inject("databaseUrl"));
  url.pathname = `/${SCRATCH_DATABASE}`;
  return url.toString();
}

/** Copies the migrations folder with its journal cut short of the admin migration, to build the database a stage had before it. */
async function copyMigrationsBeforeAdmin(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "migrations-before-admin-"));
  await cp(MIGRATIONS_FOLDER, folder, { recursive: true });
  const journalPath = join(folder, "meta", "_journal.json");
  const journal = JSON.parse(await readFile(journalPath, "utf8"));
  const adminIndex = journal.entries.findIndex(
    (entry: JournalEntry) => entry.tag === ADMIN_MIGRATION_TAG,
  );
  if (adminIndex < 0) {
    throw new Error(`No ${ADMIN_MIGRATION_TAG} in the migrations journal`);
  }
  journal.entries = journal.entries.slice(0, adminIndex);
  await writeFile(journalPath, JSON.stringify(journal));
  return folder;
}

async function registerMemberBeforeAdmin(name: string, registeredAt: string) {
  await scratchDatabase.execute(sql`
    insert into users (group_id, cognito_sub, email, created_at)
    values (${HOME_GROUP_ID}, ${`google_${name}`}, ${`${name}@example.com`}, ${registeredAt})
  `);
}

async function adminFlags() {
  const result = await scratchDatabase.execute<{
    email: string;
    is_admin: boolean;
  }>(sql`select email, is_admin from users order by email`);
  return result.rows;
}

async function sessionColumns() {
  const result = await scratchDatabase.execute<{ column_name: string }>(
    sql`select column_name from information_schema.columns where table_name = 'sessions'`,
  );
  return result.rows.map((row) => row.column_name);
}

beforeEach(async () => {
  await sharedDatabase.execute(
    sql.raw(`drop database if exists ${SCRATCH_DATABASE}`),
  );
  await sharedDatabase.execute(sql.raw(`create database ${SCRATCH_DATABASE}`));
  scratchDatabase = createDatabase(scratchDatabaseUrl());
  migrationsBeforeAdmin = await copyMigrationsBeforeAdmin();
  await migrate(scratchDatabase, { migrationsFolder: migrationsBeforeAdmin });
});

afterEach(async () => {
  await scratchDatabase.$client.end();
  await rm(migrationsBeforeAdmin, { recursive: true });
});

afterAll(async () => {
  await sharedDatabase.execute(
    sql.raw(`drop database if exists ${SCRATCH_DATABASE}`),
  );
  await sharedDatabase.$client.end();
});

test("the migration makes the earliest-registered Member the only Admin", async () => {
  await registerMemberBeforeAdmin("bob", "2026-03-02T00:00:00Z");
  await registerMemberBeforeAdmin("ann", "2026-03-01T00:00:00Z");
  await registerMemberBeforeAdmin("cal", "2026-03-03T00:00:00Z");

  await runMigrations(scratchDatabase);

  expect(await adminFlags()).toEqual([
    { email: "ann@example.com", is_admin: true },
    { email: "bob@example.com", is_admin: false },
    { email: "cal@example.com", is_admin: false },
  ]);
});

test("the migration succeeds on a stage with no Members", async () => {
  await runMigrations(scratchDatabase);

  expect(await adminFlags()).toEqual([]);
});

test("the migration drops the session's copy of the Admin flag", async () => {
  await runMigrations(scratchDatabase);

  expect(await sessionColumns()).not.toContain("is_admin");
});
