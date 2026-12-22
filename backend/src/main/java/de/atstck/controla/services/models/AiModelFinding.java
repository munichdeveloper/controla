package de.atstck.controla.services.models;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/**
 * An AI model used by a node. {@code shutdownDate} is {@code null} when no date is known ("no deadline known",
 * which is not the same as safe); {@code model} is {@code null} when it cannot be determined.
 */
public record AiModelFinding(
        String workflowId,
        String workflowName,
        boolean workflowActive,
        String nodeName,
        String nodeType,
        String provider,
        String model,
        AiModelLevel level,
        AiModelReason reason,
        LocalDate shutdownDate,
        Long daysUntilShutdown,
        String effect,
        List<String> replacements,
        List<Hint> hints,
        Instant observedAt) {

    /** Known model id found inside an expression or code; the level of the finding stays {@code CHECK}. */
    public record Hint(String provider, String model, LocalDate shutdownDate, Long daysUntilShutdown, String effect) {
    }
}
