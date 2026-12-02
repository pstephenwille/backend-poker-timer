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

/** Drizzle applies every journal entry, so cutting the journal is the only way to build the database a stage had before the admin migration. */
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

async function registerMemberBeforeAdmin(
  name: string,
  registeredAt: string,
  deactivatedAt: string | null = null,
) {
  await scratchDatabase.execute(sql`
    insert into users (group_id, cognito_sub, email, created_at, deactivated_at)
    values (${HOME_GROUP_ID}, ${`google_${name}`}, ${`${name}@example.com`}, ${registeredAt}, ${deactivatedAt})
  `);
}

async function adminFlags() {
  const result = await scratchDatabase.execute<{
    email: string;
    is_admin: boolean;
  }>(sql`select email, is_admin from users order by email`);
  return result.rows;
}

async function storeSessionLikeTheCodeBeforeAdmin(userId: string) {
  await scratchDatabase.execute(sql`
    insert into sessions (id_hash, user_id, is_admin, created_at, last_seen_at)
    values ('\\x01', ${userId}, true, now(), now())
  `);
  return scratchDatabase.execute<{ is_admin: boolean }>(
    sql`select is_admin from sessions where user_id = ${userId}`,
  );
}

async function storeSessionLikeTheCodeAfterAdmin(userId: string) {
  await scratchDatabase.execute(sql`
    insert into sessions (id_hash, user_id, created_at, last_seen_at)
    values ('\\x02', ${userId}, now(), now())
  `);
}

async function onlyMemberId() {
  const result = await scratchDatabase.execute<{ id: string }>(
    sql`select id from users`,
  );
  const [member] = result.rows;
  if (!member) {
    throw new Error("Expected one registered Member");
  }
  return member.id;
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

test("the migration makes the earliest-registered active Member the only Admin", async () => {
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

test("the migration passes over a deactivated earliest Member to the earliest active one", async () => {
  await registerMemberBeforeAdmin(
    "ann",
    "2026-03-01T00:00:00Z",
    "2026-04-01T00:00:00Z",
  );
  await registerMemberBeforeAdmin("cal", "2026-03-03T00:00:00Z");
  await registerMemberBeforeAdmin("bob", "2026-03-02T00:00:00Z");

  await runMigrations(scratchDatabase);

  expect(await adminFlags()).toEqual([
    { email: "ann@example.com", is_admin: false },
    { email: "bob@example.com", is_admin: true },
    { email: "cal@example.com", is_admin: false },
  ]);
});

test("the migration succeeds on a group with no Members", async () => {
  await runMigrations(scratchDatabase);

  expect(await adminFlags()).toEqual([]);
});

test("sessions keep working for the code deployed before and after the migration", async () => {
  await registerMemberBeforeAdmin("ann", "2026-03-01T00:00:00Z");
  await runMigrations(scratchDatabase);
  const memberId = await onlyMemberId();

  const before = await storeSessionLikeTheCodeBeforeAdmin(memberId);

  expect(before.rows).toEqual([{ is_admin: true }]);
  await expect(
    storeSessionLikeTheCodeAfterAdmin(memberId),
  ).resolves.toBeUndefined();
});
