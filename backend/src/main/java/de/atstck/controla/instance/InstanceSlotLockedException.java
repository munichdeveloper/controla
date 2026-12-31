package de.atstck.controla.instance;

import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.config.LocalizedMessage;

import java.time.Instant;
import java.util.Locale;

public class InstanceSlotLockedException extends IllegalStateException implements LocalizedMessage {
    private final Instant availableAt;

    public InstanceSlotLockedException(Instant availableAt) {
        super(ApiMessages.get(Locale.GERMAN, "instance.slotLocked"));
        this.availableAt = availableAt;
    }

    public Instant getAvailableAt() { return availableAt; }

    @Override
    public String localizedMessage(Locale locale) {
        return ApiMessages.get(locale, "instance.slotLocked");
    }
}
