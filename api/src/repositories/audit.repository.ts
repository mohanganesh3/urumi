/**
 * Audit log repository — data access for the audit_log table.
 *
 * Every significant platform action (store create, delete, retry,
 * status change) is recorded as an immutable audit entry. This
 * provides accountability and debugging capabilities.
 */

import type Database from 'better-sqlite3';
import type { AuditLogEntry } from '../types/store.js';

/** Filter criteria for querying audit log entries */
export interface AuditFilters {
  storeId?: string;
  userId?: string;
  action?: string;
}

/**
 * Data access object for the audit_log table.
 * Audit entries are append-only — there is no update or delete.
 */
export class AuditRepository {
  private readonly db: Database.Database;

  /**
   * Creates an AuditRepository instance.
   *
   * @param db - The better-sqlite3 Database instance
   */
  constructor(db: Database.Database) {
    this.db = db;
  }

  /**
   * Inserts a new audit log entry.
   *
   * @param entry - Audit entry data (id and createdAt are auto-generated)
   * @returns The created audit log entry with all fields populated
   */
  log(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>): AuditLogEntry {
    const stmt = this.db.prepare(`
      INSERT INTO audit_log (store_id, user_id, action, details)
      VALUES (@storeId, @userId, @action, @details)
    `);

    const result = stmt.run({
      storeId: entry.storeId,
      userId: entry.userId,
      action: entry.action,
      details: entry.details,
    });

    const id = Number(result.lastInsertRowid);
    return this.findById(id)!;
  }

  /**
   * Queries audit log entries with optional filtering and pagination.
   *
   * @param filters - Optional filter criteria
   * @param limit - Maximum number of entries to return (default: 50)
   * @param offset - Number of entries to skip (default: 0)
   * @returns Array of audit log entries matching the filters
   */
  findAll(
    filters?: AuditFilters,
    limit = 50,
    offset = 0,
  ): AuditLogEntry[] {
    const conditions: string[] = [];
    const params: Record<string, string | number> = {
      limit,
      offset,
    };

    if (filters?.storeId) {
      conditions.push('store_id = @storeId');
      params['storeId'] = filters.storeId;
    }
    if (filters?.userId) {
      conditions.push('user_id = @userId');
      params['userId'] = filters.userId;
    }
    if (filters?.action) {
      conditions.push('action = @action');
      params['action'] = filters.action;
    }

    const where =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const stmt = this.db.prepare(
      `SELECT * FROM audit_log ${where} ORDER BY created_at DESC LIMIT @limit OFFSET @offset`,
    );
    const rows = stmt.all(params) as AuditRow[];
    return rows.map((row) => this.mapRowToEntry(row));
  }

  /**
   * Counts audit log entries matching the given filters.
   * Used for pagination metadata.
   *
   * @param filters - Optional filter criteria
   * @returns Total number of matching entries
   */
  count(filters?: AuditFilters): number {
    const conditions: string[] = [];
    const params: Record<string, string> = {};

    if (filters?.storeId) {
      conditions.push('store_id = @storeId');
      params['storeId'] = filters.storeId;
    }
    if (filters?.userId) {
      conditions.push('user_id = @userId');
      params['userId'] = filters.userId;
    }
    if (filters?.action) {
      conditions.push('action = @action');
      params['action'] = filters.action;
    }

    const where =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const stmt = this.db.prepare(
      `SELECT COUNT(*) as count FROM audit_log ${where}`,
    );
    const row = stmt.get(params) as { count: number };
    return row.count;
  }

  /**
   * Finds a single audit entry by its auto-incremented ID.
   *
   * @param id - Audit entry ID
   * @returns The entry if found, null otherwise
   */
  private findById(id: number): AuditLogEntry | null {
    const stmt = this.db.prepare('SELECT * FROM audit_log WHERE id = ?');
    const row = stmt.get(id) as AuditRow | undefined;
    return row ? this.mapRowToEntry(row) : null;
  }

  /**
   * Maps a raw SQLite row to an AuditLogEntry interface.
   *
   * @param row - Raw database row
   * @returns Mapped AuditLogEntry object
   */
  private mapRowToEntry(row: AuditRow): AuditLogEntry {
    return {
      id: row.id,
      storeId: row.store_id,
      userId: row.user_id,
      action: row.action,
      details: row.details,
      createdAt: row.created_at,
    };
  }
}

/** Raw SQLite row shape for audit_log table */
interface AuditRow {
  id: number;
  store_id: string | null;
  user_id: string;
  action: string;
  details: string | null;
  created_at: string;
}
