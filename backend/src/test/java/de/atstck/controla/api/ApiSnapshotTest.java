package de.atstck.controla.api;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.fail;

/**
 * The HTTP API of the Community backend only changes additively: the description generated from the
 * controllers must match {@code docs/api/openapi-ce.json}, see {@code docs/API_COMPATIBILITY.md}.
 */
class ApiSnapshotTest {

    private static final String REWRITE_HINT = "Rewrite the file with: mvn -pl backend test -Dtest=ApiSnapshotTest -D" + ApiSnapshotFile.UPDATE_PROPERTY
            + "=true  (then commit docs/api/openapi-ce.json)";

    @Test
    void apiMatchesCheckedInDescription() throws Exception {
        JsonNode current = ApiDescriptionGenerator.generate();
        Path file = ApiSnapshotFile.snapshot();

        if (!Files.exists(file)) {
            if (ApiSnapshotFile.updateRequested()) {
                ApiSnapshotFile.write(file, current);
                return;
            }
            fail("%s does not exist. %s", file, REWRITE_HINT);
        }

        BreakingChange.Parsed allowed = BreakingChange.parse(Files.readString(ApiSnapshotFile.breakingChanges()));
        assertThat(allowed.problems()).as("docs/api/breaking-changes.md").isEmpty();

        ApiCompatibility.Verdict verdict = ApiCompatibility.verdict(ApiSnapshotFile.read(file), current, allowed.entries());
        switch (verdict.outcome()) {
            case UNCHANGED -> { }
            case BROKEN -> fail("The API is no longer backward compatible (the frontend can be older than the backend):\n%s\n"
                            + "Make the change additive. Only a deliberate break is documented in docs/api/breaking-changes.md "
                            + "(date, path, reason, new feature key); then rewrite the file.", lines(verdict.breaks()));
            case REWRITE_NEEDED -> {
                if (ApiSnapshotFile.updateRequested()) {
                    ApiSnapshotFile.write(file, current);
                } else {
                    fail("The API changed, but docs/api/openapi-ce.json was not updated%s. %s",
                            verdict.allowedBreaks().isEmpty() ? " (additions only)"
                                    : " (allowed by breaking-changes.md:\n" + lines(verdict.allowedBreaks()) + ")",
                            REWRITE_HINT);
                }
            }
        }
    }

    private static String lines(List<ApiCompatibility.Break> breaks) {
        return breaks.stream().map(b -> "  - " + b).collect(Collectors.joining("\n"));
    }
}
