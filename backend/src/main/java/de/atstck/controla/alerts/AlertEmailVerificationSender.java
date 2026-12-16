package de.atstck.controla.alerts;

/**
 * Extension point: sends the confirmation mail for a newly entered alert e-mail address.
 * The CE default uses {@code EmailService}; Premium provides its own implementation.
 */
public interface AlertEmailVerificationSender {

    /** Validity of the confirmation link in hours (named in the mail text). */
    int VALIDITY_HOURS = 48;

    /**
     * @param to         the address to confirm
     * @param confirmUrl the one-time link the recipient has to open
     * @throws RuntimeException if the mail could not be sent
     */
    void send(String to, String confirmUrl);
}
