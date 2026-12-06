package de.atstck.controla.testing;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;

/** Deterministic expiration and TOTP windows without sleeping. */
public class MutableClock extends Clock {
    private Instant instant;

    public MutableClock(Instant instant) { this.instant = instant; }
    public void set(Instant instant) { this.instant = instant; }
    public void advance(Duration duration) { instant = instant.plus(duration); }
    @Override public ZoneId getZone() { return ZoneOffset.UTC; }
    @Override public Clock withZone(ZoneId zone) { return Clock.fixed(instant, zone); }
    @Override public Instant instant() { return instant; }
}
