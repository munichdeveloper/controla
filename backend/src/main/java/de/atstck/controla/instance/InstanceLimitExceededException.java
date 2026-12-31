package de.atstck.controla.instance;

import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.config.LocalizedMessage;

import java.util.Locale;

/** A tenant has reached the instance limit of its active license. */
public class InstanceLimitExceededException extends IllegalStateException implements LocalizedMessage {

    private final int maxInstances;
    private final String editionName;

    public InstanceLimitExceededException(int maxInstances, String editionName) {
        super(ApiMessages.get(Locale.GERMAN, "instance.limitExceeded", maxInstances, editionName));
        this.maxInstances = maxInstances;
        this.editionName = editionName;
    }

    @Override
    public String localizedMessage(Locale locale) {
        return ApiMessages.get(locale, "instance.limitExceeded", maxInstances, editionName);
    }
}
