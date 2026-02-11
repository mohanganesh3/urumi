/**
 * Store event repository — data access for the store_events table.
 *
 * Store events are granular, timestamped records of everything that
 * happens during store provisioning. They power the event timeline
 * displayed in the dashboard for each store.
 */

import type Database from 'better-sqlite3';
import type { StoreEvent } from '../types/store.js';

/**
 * Data access object for the store_events table.
 * Events are append-only during provisioning and can be bulk-deleted
 * when a store is fully removed.
 */
export class EventRepository {
  private readonly db: Database.Database;

  /**
   * Creates an EventRepository instance.
   *
   * @param db - The better-sqlite3 Database instance
   */
  constructor(db: Database.Database) {
    this.db = db;
  }

  /**
   * Inserts a new store event.
   *
   * @param event - Event data (id and createdAt are auto-generated)
   * @returns The created event with all fields populated
   */
  create(event: Omit<StoreEvent, 'id' | 'createdAt'>): StoreEvent {
    const stmt = this.db.prepare(`
      INSERT INTO store_events (store_id, event_type, message, source)
      VALUES (@storeId, @eventType, @message, @source)
    `);

    const result = stmt.run({
      storeId: event.storeId,
      eventType: event.eventType,
      message: event.message,
      source: event.source,
    });

    const id = Number(result.lastInsertRowid);
    return this.findById(id)!;
  }

  /**
   * Retrieves events for a specific store, ordered newest first.
   *
   * @param storeId - Store UUID to get events for
   * @param limit - Maximum number of events to return (default: 100)
   * @returns Array of store events, newest first
   */
  findByStoreId(storeId: string, limit = 100): StoreEvent[] {
    const stmt = this.db.prepare(
      'SELECT * FROM store_events WHERE store_id = ? ORDER BY created_at DESC LIMIT ?',
    );
    const rows = stmt.all(storeId, limit) as EventRow[];
    return rows.map((row) => this.mapRowToEvent(row));
  }

  /**
   * Deletes all events for a store.
   * Called during store cleanup to remove associated data.
   *
   * @param storeId - Store UUID to delete events for
   */
  deleteByStoreId(storeId: string): void {
    const stmt = this.db.prepare(
      'DELETE FROM store_events WHERE store_id = ?',
    );
    stmt.run(storeId);
  }

  /**
   * Finds a single event by its auto-incremented ID.
   *
   * @param id - Event ID
   * @returns The event if found, null otherwise
   */
  private findById(id: number): StoreEvent | null {
    const stmt = this.db.prepare('SELECT * FROM store_events WHERE id = ?');
    const row = stmt.get(id) as EventRow | undefined;
    return row ? this.mapRowToEvent(row) : null;
  }

  /**
   * Maps a raw SQLite row to a StoreEvent interface.
   *
   * @param row - Raw database row
   * @returns Mapped StoreEvent object
   */
  private mapRowToEvent(row: EventRow): StoreEvent {
    return {
      id: row.id,
      storeId: row.store_id,
      eventType: row.event_type as StoreEvent['eventType'],
      message: row.message,
      source: row.source as StoreEvent['source'],
      createdAt: row.created_at,
    };
  }
}

/** Raw SQLite row shape for store_events table */
interface EventRow {
  id: number;
  store_id: string;
  event_type: string;
  message: string;
  source: string;
  created_at: string;
}
