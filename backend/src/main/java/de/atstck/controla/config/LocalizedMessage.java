package de.atstck.controla.config;

import java.util.Locale;

/** An exception whose user-facing message exists in several languages; {@code getMessage()} stays German. */
public interface LocalizedMessage {
    String localizedMessage(Locale locale);
}
