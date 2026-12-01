import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Session } from "./types";
let database: DatabaseSync;
export function db() {
  if (!database) {
    const root = process.env.APP_DATA_DIR || path.join(process.cwd(), "data");
    mkdirSync(root, { recursive: true });
    database = new DatabaseSync(path.join(root, "cinder.sqlite"));
    database.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,owner TEXT NOT NULL,title TEXT NOT NULL,mode TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS limits(key TEXT PRIMARY KEY,count INTEGER NOT NULL,reset INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS debug(id INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT NOT NULL,time INTEGER NOT NULL,operation TEXT NOT NULL,latency INTEGER NOT NULL,payload TEXT NOT NULL);`);
  }
  return database;
}
export function ownSession(id: string) {
  const s = db()
    .prepare("SELECT * FROM sessions WHERE id=? AND owner=?")
    .get(id, "owner") as unknown as Session | undefined;
  if (!s) throw new Error("Session not found.");
  return s;
}
export function limit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try {
    let row = d
      .prepare("SELECT count,reset FROM limits WHERE key=?")
      .get(key) as { count: number; reset: number } | undefined;
    if (!row || row.reset < now) {
      d.prepare("INSERT OR REPLACE INTO limits VALUES(?,?,?)").run(
        key,
        1,
        now + windowMs,
      );
      d.exec("COMMIT");
      return;
    }
    if (row.count >= max)
      throw new Error(
        "Rate limit reached. Try again after " +
          Math.ceil((row.reset - now) / 1000) +
          " seconds.",
      );
    d.prepare("UPDATE limits SET count=count+1 WHERE key=?").run(key);
    d.exec("COMMIT");
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}
