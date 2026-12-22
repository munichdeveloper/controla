package de.atstck.controla.system;

import java.time.Instant;

/**
 * Response of {@code GET /api/system/version}. Unknown fields are {@code null}.
 *
 * @param currentVersion  version of this installation (build info), {@code null} if unknown
 * @param latestVersion   newest published CE release without leading {@code v}, {@code null} if unknown or check disabled
 * @param updateAvailable true only if both versions are known and latest is strictly newer
 * @param releaseUrl      link to the release page of the latest release
 * @param publishedAt     publication time of the latest release
 * @param checkedAt       time of the last successful check
 * @param checkEnabled    false when the check is switched off ({@code controla.update-check.enabled=false})
 */
public record VersionInfo(String currentVersion, String latestVersion, boolean updateAvailable, String releaseUrl,
                          Instant publishedAt, Instant checkedAt, boolean checkEnabled) {
}
