/**
 * SQLite database schema initialization.
 *
 * Defines the complete schema for the platform state store including
 * stores, audit_log, store_events, and users tables. All tables use
 * CREATE TABLE IF NOT EXISTS for idempotent initialization.
 *
 * Schema matches the design in docs/ARCHITECTURE.md Section 5.
 */

import type Database from 'better-sqlite3';

/**
 * SQL statements for creating all platform tables.
 * Uses CHECK constraints for defense-in-depth validation
 * at the database level (not just application level).
 */
const SCHEMA_SQL = `
-- ============================================================
-- stores: The core registry of all provisioned stores
-- ============================================================
CREATE TABLE IF NOT EXISTS stores (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    type            TEXT NOT NULL CHECK(type IN ('woocommerce', 'medusa')),
    status          TEXT NOT NULL CHECK(status IN (
                        'pending',
                        'provisioning',
                        'ready',
                        'failed',
                        'deleting',
                        'deleted'
                    )),
    user_id         TEXT NOT NULL,
    helm_release    TEXT UNIQUE,
    namespace       TEXT UNIQUE,
    store_url       TEXT,
    admin_url       TEXT,
    error_message   TEXT,
    retry_count     INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
    provisioned_at  TEXT,
    deleted_at      TEXT
);

CREATE INDEX IF NOT EXISTS idx_stores_status ON stores(status);
CREATE INDEX IF NOT EXISTS idx_stores_user_id ON stores(user_id);

-- ============================================================
-- audit_log: Immutable record of every action for accountability
-- ============================================================
CREATE TABLE IF NOT EXISTS audit_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    store_id    TEXT,
    user_id     TEXT NOT NULL,
    action      TEXT NOT NULL,
    details     TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (store_id) REFERENCES stores(id)
);

CREATE INDEX IF NOT EXISTS idx_audit_store ON audit_log(store_id);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action);

-- ============================================================
-- store_events: Granular provisioning events for dashboard display
-- ============================================================
CREATE TABLE IF NOT EXISTS store_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    store_id    TEXT NOT NULL,
    event_type  TEXT NOT NULL CHECK(event_type IN ('info', 'warning', 'error')),
    message     TEXT NOT NULL,
    source      TEXT NOT NULL CHECK(source IN ('platform', 'helm', 'kubernetes')),
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (store_id) REFERENCES stores(id)
);

CREATE INDEX IF NOT EXISTS idx_events_store ON store_events(store_id);

-- ============================================================
-- users: Lightweight user tracking for quota enforcement
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
    id          TEXT PRIMARY KEY,
    email       TEXT UNIQUE NOT NULL,
    max_stores  INTEGER NOT NULL DEFAULT 3,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

/**
 * Initializes the database schema by executing all CREATE TABLE
 * and CREATE INDEX statements. Safe to call multiple times due to
 * IF NOT EXISTS clauses.
 *
 * @param db - The better-sqlite3 Database instance
 */
export function initializeSchema(db: Database.Database): void {
  db.exec(SCHEMA_SQL);
}

/**
 * Seeds the database with a default user for local development.
 * Uses INSERT OR IGNORE to be idempotent — the seed only runs
 * if the user does not already exist.
 *
 * @param db - The better-sqlite3 Database instance
 */
export function seedDefaultUser(db: Database.Database): void {
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO users (id, email, max_stores)
    VALUES (?, ?, ?)
  `);
  stmt.run('default-user', 'admin@localhost', 3);
}
