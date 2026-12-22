package de.atstck.controla.api;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * A deliberately allowed break of the API, one row of {@code docs/api/breaking-changes.md}:
 * {@code | Datum | Pfad | Grund | Neuer Feature-Key |}. The path is an API path such as
 * {@code /api/instances/{id}}, optionally with the method in front ({@code DELETE /api/instances/{id}}).
 */
record BreakingChange(LocalDate date, String method, String path, String reason, String featureKey) {

    private static final Pattern DATE_CELL = Pattern.compile("^\\d{4}-\\d{2}-\\d{2}$");
    private static final Pattern PATH_CELL = Pattern.compile("^(?:([A-Za-z]+)\\s+)?(/api/\\S*)$");

    /** Parsed rows plus the rows that are incomplete or malformed. */
    record Parsed(List<BreakingChange> entries, List<String> problems) {
    }

    /** Reads the table rows of the document; everything that is not a table row starting with a date is prose. */
    static Parsed parse(String markdown) {
        List<BreakingChange> entries = new ArrayList<>();
        List<String> problems = new ArrayList<>();
        for (String line : markdown.split("\\R")) {
            String trimmed = line.trim();
            if (!trimmed.startsWith("|")) {
                continue;
            }
            List<String> cells = cells(trimmed);
            if (cells.isEmpty() || !looksLikeEntry(cells.get(0))) {
                continue; // header and separator row
            }
            if (cells.size() != 4 || cells.stream().anyMatch(String::isBlank)) {
                problems.add("Incomplete row (date, path, reason and new feature key are all required): " + trimmed);
                continue;
            }
            try {
                LocalDate date = LocalDate.parse(cells.get(0));
                var path = PATH_CELL.matcher(cells.get(1).replace("`", ""));
                if (!path.matches()) {
                    problems.add("The path must be an API path like /api/... (optionally with a method in front): " + trimmed);
                    continue;
                }
                String method = path.group(1) == null ? null : path.group(1).toUpperCase(Locale.ROOT);
                entries.add(new BreakingChange(date, method, path.group(2), cells.get(2), cells.get(3).replace("`", "")));
            } catch (DateTimeParseException e) {
                problems.add("Invalid date (expected yyyy-MM-dd): " + trimmed);
            }
        }
        return new Parsed(List.copyOf(entries), List.copyOf(problems));
    }

    /** Whether this entry allows a break of the given operation ({@code method} is {@code null} for path-level breaks). */
    boolean allows(String breakMethod, String breakPath) {
        return path.equals(breakPath) && (method == null || method.equalsIgnoreCase(breakMethod));
    }

    private static boolean looksLikeEntry(String firstCell) {
        // Anything that starts with a digit is meant as an entry (so a typo in the date is reported, not skipped).
        return DATE_CELL.matcher(firstCell).matches() || (!firstCell.isEmpty() && Character.isDigit(firstCell.charAt(0)));
    }

    private static List<String> cells(String row) {
        String inner = row.substring(1);
        if (inner.endsWith("|")) {
            inner = inner.substring(0, inner.length() - 1);
        }
        List<String> cells = new ArrayList<>();
        for (String cell : inner.split("\\|", -1)) {
            cells.add(cell.trim());
        }
        return cells;
    }
}
