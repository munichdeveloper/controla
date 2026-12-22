package de.atstck.controla.services.models;

import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** n8n version {@code MAJOR.MINOR[.PATCH]}; suffixes such as {@code -beta.1} or {@code +build} are ignored. */
record N8nVersion(long major, long minor, long patch) implements Comparable<N8nVersion> {

    private static final Pattern PATTERN = Pattern.compile("^[vV]?(\\d{1,9})\\.(\\d{1,9})(?:\\.(\\d{1,9}))?(?:[-+].*)?$");

    static Optional<N8nVersion> parse(String raw) {
        if (raw == null) {
            return Optional.empty();
        }
        Matcher m = PATTERN.matcher(raw.trim());
        if (!m.matches()) {
            return Optional.empty();
        }
        return Optional.of(new N8nVersion(Long.parseLong(m.group(1)), Long.parseLong(m.group(2)),
                m.group(3) == null ? 0 : Long.parseLong(m.group(3))));
    }

    @Override
    public int compareTo(N8nVersion o) {
        int c = Long.compare(major, o.major);
        if (c == 0) {
            c = Long.compare(minor, o.minor);
        }
        return c == 0 ? Long.compare(patch, o.patch) : c;
    }
}
