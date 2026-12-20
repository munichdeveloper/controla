package de.atstck.controla.api;

import org.junit.jupiter.api.Test;

import java.nio.file.Files;
import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;

class BreakingChangeTest {

    @Test
    void readsEntriesAndIgnoresProse() {
        BreakingChange.Parsed parsed = BreakingChange.parse("""
                # Titel

                Text mit | senkrechtem Strich.

                | Datum | Pfad | Grund | Neuer Feature-Key |
                |---|---|---|---|
                | 2027-01-15 | `/api/instances/{id}` | Feld umbenannt | instances.detail_v2 |
                | 2027-02-01 | delete /api/instances/{id}/archive | Methode ersetzt | instances.archive_v2 |
                """);

        assertThat(parsed.problems()).isEmpty();
        assertThat(parsed.entries()).containsExactly(
                new BreakingChange(LocalDate.of(2027, 1, 15), null, "/api/instances/{id}", "Feld umbenannt", "instances.detail_v2"),
                new BreakingChange(LocalDate.of(2027, 2, 1), "DELETE", "/api/instances/{id}/archive", "Methode ersetzt", "instances.archive_v2"));
    }

    @Test
    void methodSpecificEntryAllowsOnlyThatMethod() {
        BreakingChange entry = new BreakingChange(LocalDate.of(2027, 1, 1), "DELETE", "/api/x", "r", "k");

        assertThat(entry.allows("DELETE", "/api/x")).isTrue();
        assertThat(entry.allows("GET", "/api/x")).isFalse();
        assertThat(entry.allows("DELETE", "/api/y")).isFalse();
        assertThat(new BreakingChange(LocalDate.of(2027, 1, 1), null, "/api/x", "r", "k").allows("GET", "/api/x")).isTrue();
    }

    @Test
    void reportsIncompleteAndMalformedRows() {
        BreakingChange.Parsed parsed = BreakingChange.parse("""
                | 2027-01-15 | /api/a | kein Feature-Key | |
                | 2027-13-45 | /api/b | falsches Datum | k.v2 |
                | 2027-01-15 | /intern/c | kein API-Pfad | k.v2 |
                | 2027-01-15 | /api/d | zu wenig Spalten |
                """);

        assertThat(parsed.entries()).isEmpty();
        assertThat(parsed.problems()).hasSize(4);
    }

    @Test
    void checkedInFileIsValid() throws Exception {
        BreakingChange.Parsed parsed = BreakingChange.parse(Files.readString(ApiSnapshotFile.breakingChanges()));

        assertThat(parsed.problems()).isEmpty();
    }
}
