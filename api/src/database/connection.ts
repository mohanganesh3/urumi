/**
 * SQLite database connection manager.
 *
 * Provides a singleton database connection using better-sqlite3.
 * The database file is stored on a PersistentVolumeClaim in production
 * and in the local ./data directory during development.
 *
 * WAL (Write-Ahead Logging) mode is enabled for better concurrency
 * between the API request handlers and the reconciliation loop.
 */

import Database from 'better-sqlite3';
import { mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from '../config.js';
import { initializeSchema, seedDefaultUser } from './schema.js';

/** Singleton database instance */
let dbInstance: Database.Database | null = null;

/**
 * Returns the singleton SQLite database connection.
 * On first call, creates the data directory (if needed), opens the
 * database file, enables WAL mode, and runs schema initialization.
 *
 * @returns The better-sqlite3 Database instance
 * @throws If the database file cannot be opened or schema fails
 */
export function getDb(): Database.Database {
  if (dbInstance !== null) {
    return dbInstance;
  }

  // Ensure the parent directory exists for the SQLite file
  const dbDir = dirname(config.DB_PATH);
  if (!existsSync(dbDir)) {
    mkdirSync(dbDir, { recursive: true });
  }

  // Open the database (creates file if it does not exist)
  const db = new Database(config.DB_PATH);

  // Enable WAL mode for better read concurrency.
  // WAL allows readers and writers to operate simultaneously without blocking.
  db.pragma('journal_mode = WAL');

  // Enable foreign key enforcement (off by default in SQLite)
  db.pragma('foreign_keys = ON');

  // Run schema initialization (idempotent due to IF NOT EXISTS)
  initializeSchema(db);

  // Seed default user for local development
  seedDefaultUser(db);

  dbInstance = db;
  return db;
}

/**
 * Closes the database connection gracefully.
 * Called during graceful shutdown to ensure all writes are flushed.
 */
export function closeDb(): void {
  if (dbInstance !== null) {
    dbInstance.close();
    dbInstance = null;
  }
}
