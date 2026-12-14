import type Database from 'better-sqlite3';
import { Assessments, subscriptions } from './assessments';
import { WORKSPACES } from './owner';

type Sqlite = InstanceType<typeof Database>;

// Phase 1 events carry no workspace. Only a trusted deployment binding can supply it.
// Start at the current high-water mark so enabling a subscription cannot replay old traffic.
export function subscribe(db: Sqlite, engine: Assessments, workspace: string) {
  if (!WORKSPACES.some((w) => w.id === workspace)) throw Error('Unknown event workspace');
  db.exec('CREATE TABLE IF NOT EXISTS assessment_cursor(scope TEXT PRIMARY KEY, seq INTEGER NOT NULL)');
  db.prepare('INSERT OR IGNORE INTO assessment_cursor SELECT ?,coalesce(max(rowid),0) FROM events').run(workspace);
  return db.transaction(() => {
    const cursor = db.prepare('SELECT seq FROM assessment_cursor WHERE scope=?').pluck().get(workspace);
    const batch = db
      .prepare(
        `SELECT rowid AS seq,event_id,bot_id,name,status FROM events
      WHERE rowid>? ORDER BY rowid LIMIT 32`,
      )
      .all(cursor) as {
      seq: number;
      event_id: string;
      bot_id: string;
      name: string;
      status: string;
    }[];
    for (const event of batch) {
      if (
        event.status === 'accepted' &&
        Object.hasOwn(subscriptions, event.name) &&
        subscriptions[event.name][0] === event.bot_id &&
        workspace !== 'personal'
      ) {
        try {
          engine.receive(event.bot_id, event.name, workspace, 'hub:' + event.seq);
        } catch (error) {
          if (error instanceof Error && error.message === 'Paused or capacity reached') break;
          throw error;
        }
      }
      db.prepare('UPDATE assessment_cursor SET seq=? WHERE scope=?').run(event.seq, workspace);
    }
  }).immediate;
}
