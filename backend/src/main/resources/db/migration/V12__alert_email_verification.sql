-- Double opt-in for the alert e-mail address.
ALTER TABLE alert_settings ADD COLUMN email_verified_at TIMESTAMP;
ALTER TABLE alert_settings ADD COLUMN email_verification_token_hash VARCHAR(64);
ALTER TABLE alert_settings ADD COLUMN email_verification_expires_at TIMESTAMP;
ALTER TABLE alert_settings ADD COLUMN email_verification_sent_at TIMESTAMP;

-- Existing addresses count as confirmed so current customers keep receiving alerts.
UPDATE alert_settings SET email_verified_at = CURRENT_TIMESTAMP WHERE email IS NOT NULL AND email <> '';

CREATE INDEX idx_alert_settings_email_verification_token_hash ON alert_settings (email_verification_token_hash);
