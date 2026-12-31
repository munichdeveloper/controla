package de.atstck.controla.alerts;

import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.dto.AlertSettingsDto;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/**
 * REST Controller für Alert Settings.
 * Alle Endpoints unter /api/alerts
 */
@RestController
@RequestMapping("/api/alerts")
@CrossOrigin(origins = "*")
public class AlertSettingsController {

    private final AlertSettingsService alertSettingsService;

    public AlertSettingsController(AlertSettingsService alertSettingsService) {
        this.alertSettingsService = alertSettingsService;
    }

    private static String localized(Exception e) {
        return ApiMessages.describe(e, ApiMessages.requestLocale());
    }

    /**
     * GET /api/alerts/settings
     * Liefert aktuelle Alert Settings
     */
    @GetMapping("/settings")
    public ResponseEntity<AlertSettingsDto> getAlertSettings() {
        try {
            AlertSettingsDto settings = alertSettingsService.getAlertSettings();
            return ResponseEntity.ok(settings);
        } catch (Exception e) {
            return ResponseEntity.internalServerError().build();
        }
    }

    /**
     * PUT /api/alerts/settings
     * Aktualisiert Alert Settings
     */
    @PutMapping("/settings")
    public ResponseEntity<?> updateAlertSettings(@RequestBody AlertSettingsDto settings) {
        try {
            AlertSettingsDto updated = alertSettingsService.updateAlertSettings(settings);
            return ResponseEntity.ok(updated);
        } catch (IllegalStateException e) {
            return ResponseEntity.badRequest().body(localized(e));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().build();
        }
    }

    /**
     * POST /api/alerts/email/confirm (öffentlich)
     * Bestätigt die Alarm-E-Mail-Adresse mit dem Token aus der Bestätigungsmail.
     */
    @PostMapping("/email/confirm")
    public ResponseEntity<?> confirmEmail(@RequestBody AlertEmailConfirmRequest request) {
        try {
            String address = alertSettingsService.confirmEmail(request != null ? request.token() : null);
            return ResponseEntity.ok(Map.of("address", address));
        } catch (AlertSettingsService.InvalidVerificationTokenException e) {
            return ResponseEntity.badRequest().body(Map.of("message", localized(e)));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().build();
        }
    }

    /**
     * POST /api/alerts/email/resend
     * Sendet die Bestätigungsmail erneut (max. einmal pro 60 Sekunden).
     */
    @PostMapping("/email/resend")
    public ResponseEntity<?> resendEmailVerification() {
        try {
            alertSettingsService.resendVerification();
            return ResponseEntity.noContent().build();
        } catch (AlertSettingsService.ResendTooFrequentException e) {
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).body(Map.of("message", localized(e)));
        } catch (AlertSettingsService.VerificationNotPendingException e) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("message", localized(e)));
        } catch (AlertSettingsService.VerificationMailFailedException e) {
            return ResponseEntity.status(HttpStatus.BAD_GATEWAY).body(Map.of("message", localized(e)));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().build();
        }
    }
}
