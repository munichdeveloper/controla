ALTER TABLE users ADD COLUMN totp_secret TEXT;
ALTER TABLE users ADD COLUMN totp_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN totp_enabled_at TIMESTAMP;
-- Persist the highest accepted counter so replays also fail after restart/on another node.
ALTER TABLE users ADD COLUMN totp_last_used_step BIGINT;

CREATE TABLE user_recovery_codes (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash VARCHAR(60) NOT NULL,
    used_at TIMESTAMP
);
CREATE INDEX idx_user_recovery_codes_user_id ON user_recovery_codes(user_id);
