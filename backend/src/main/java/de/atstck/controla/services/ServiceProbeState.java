package de.atstck.controla.services;

/** State of the probe of a detected service. Public API: extensions may supply these via {@link ServiceProbeStatusProvider}. */
public enum ServiceProbeState {
    /** The last probe run succeeded. */
    OK,
    /** The last probe run failed. */
    FAILING,
    /** No recent probe result is available. */
    STALE,
    /** A probe is set up but has not reported yet. */
    PENDING
}
