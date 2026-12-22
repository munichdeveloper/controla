package de.atstck.controla.api;

import com.fasterxml.jackson.core.util.DefaultIndenter;
import com.fasterxml.jackson.core.util.DefaultPrettyPrinter;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

/** The checked-in files under {@code docs/api}. */
final class ApiSnapshotFile {

    /** Maven property (or system property) that rewrites {@code docs/api/openapi-ce.json}. */
    static final String UPDATE_PROPERTY = "api.snapshot.update";

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private ApiSnapshotFile() {
    }

    /** {@code docs/api} of the repository; the tests run in {@code backend/}, in the IDE possibly in the repository root. */
    static Path directory() {
        Path base = Path.of("").toAbsolutePath();
        for (Path candidate : new Path[]{base.resolve("../docs/api"), base.resolve("docs/api")}) {
            if (Files.isDirectory(candidate)) {
                return candidate.normalize();
            }
        }
        return base.resolve("../docs/api").normalize();
    }

    static Path snapshot() {
        return directory().resolve("openapi-ce.json");
    }

    static Path breakingChanges() {
        return directory().resolve("breaking-changes.md");
    }

    static boolean updateRequested() {
        return Boolean.parseBoolean(System.getProperty(UPDATE_PROPERTY, "false"));
    }

    static JsonNode read(Path file) throws IOException {
        return MAPPER.readTree(Files.readString(file, StandardCharsets.UTF_8));
    }

    /** Sorted keys, two-space indentation, LF line ends and a final newline, so diffs show only real changes. */
    static void write(Path file, JsonNode description) throws IOException {
        DefaultPrettyPrinter printer = new DefaultPrettyPrinter()
                .withObjectIndenter(new DefaultIndenter("  ", "\n"))
                .withArrayIndenter(new DefaultIndenter("  ", "\n"));
        Files.createDirectories(file.getParent());
        Files.writeString(file, MAPPER.writer(printer).writeValueAsString(ApiCompatibility.canonical(description)) + "\n", StandardCharsets.UTF_8);
    }
}
