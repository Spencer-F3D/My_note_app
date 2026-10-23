-- 0002_backups.sql — 備份改存 D1（見 docs/adr/004-backup-storage.md）
CREATE TABLE IF NOT EXISTS backups (
  key        TEXT PRIMARY KEY,   -- backups/<ISO>.json
  created_at TEXT NOT NULL,      -- UTC ISO
  size_bytes INTEGER NOT NULL,
  payload    TEXT NOT NULL       -- 完整 BackupPayload JSON
);
CREATE INDEX IF NOT EXISTS idx_backups_created ON backups(created_at DESC);
