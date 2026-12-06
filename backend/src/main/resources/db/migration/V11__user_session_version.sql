-- V10 is reserved for two-factor authentication (#212).
ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;
