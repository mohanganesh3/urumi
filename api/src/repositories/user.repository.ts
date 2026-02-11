/**
 * User repository — data access for the users table.
 *
 * Users are lightweight entities used primarily for quota enforcement.
 * Authentication is handled externally (or bypassed in dev mode).
 * This repository tracks which users exist and their store limits.
 */

import type Database from 'better-sqlite3';
import type { User } from '../types/store.js';
import { config } from '../config.js';

/** Quota information for a user */
export interface UserQuota {
  /** Maximum number of active stores the user can have */
  maxStores: number;
  /** Current number of active (non-deleted) stores */
  currentStores: number;
}

/**
 * Data access object for the users table.
 */
export class UserRepository {
  private readonly db: Database.Database;

  /**
   * Creates a UserRepository instance.
   *
   * @param db - The better-sqlite3 Database instance
   */
  constructor(db: Database.Database) {
    this.db = db;
  }

  /**
   * Finds a user by their UUID.
   *
   * @param id - User UUID
   * @returns The user if found, null otherwise
   */
  findById(id: string): User | null {
    const stmt = this.db.prepare('SELECT * FROM users WHERE id = ?');
    const row = stmt.get(id) as UserRow | undefined;
    return row ? this.mapRowToUser(row) : null;
  }

  /**
   * Finds an existing user by ID, or creates a new one if not found.
   * This is the primary entry point for user management — ensures a user
   * record exists before any store operation.
   *
   * @param id - User UUID
   * @param email - User email address
   * @returns The existing or newly created user
   */
  findOrCreate(id: string, email: string): User {
    const existing = this.findById(id);
    if (existing) {
      return existing;
    }

    const stmt = this.db.prepare(`
      INSERT INTO users (id, email, max_stores)
      VALUES (?, ?, ?)
    `);
    stmt.run(id, email, config.MAX_STORES_PER_USER);

    return this.findById(id)!;
  }

  /**
   * Returns the quota information for a user, including their
   * maximum allowed stores and current active store count.
   * Used to enforce per-user limits before creating new stores.
   *
   * @param userId - User UUID
   * @returns Quota object with max and current store counts
   */
  getQuota(userId: string): UserQuota {
    const user = this.findById(userId);
    const maxStores = user?.maxStores ?? config.MAX_STORES_PER_USER;

    const countStmt = this.db.prepare(
      "SELECT COUNT(*) as count FROM stores WHERE user_id = ? AND status != 'deleted'",
    );
    const row = countStmt.get(userId) as { count: number };

    return {
      maxStores,
      currentStores: row.count,
    };
  }

  /**
   * Maps a raw SQLite row to a User interface.
   *
   * @param row - Raw database row
   * @returns Mapped User object
   */
  private mapRowToUser(row: UserRow): User {
    return {
      id: row.id,
      email: row.email,
      maxStores: row.max_stores,
      createdAt: row.created_at,
    };
  }
}

/** Raw SQLite row shape for users table */
interface UserRow {
  id: string;
  email: string;
  max_stores: number;
  created_at: string;
}
