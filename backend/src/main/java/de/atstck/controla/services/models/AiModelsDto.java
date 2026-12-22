package de.atstck.controla.services.models;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/** Response of {@code GET /api/instances/{id}/ai-models}. */
public record AiModelsDto(String instanceId, Instant scannedAt, LocalDate listUpdatedAt, Summary summary,
                          List<AiModelFinding> findings) {

    /** Counts; {@code noDeadlineKnown} are findings without date, they are not safe. */
    public record Summary(int total, int certain, int likely, int check, int observed, int withShutdownDate,
                          int noDeadlineKnown, int workflows, LocalDate nextShutdownDate) {

        static Summary of(List<AiModelFinding> findings) {
            int[] levels = new int[AiModelLevel.values().length];
            int dated = 0;
            LocalDate next = null;
            for (AiModelFinding f : findings) {
                levels[f.level().ordinal()]++;
                if (f.shutdownDate() != null) {
                    dated++;
                    if (f.daysUntilShutdown() != null && f.daysUntilShutdown() >= 0
                            && (next == null || f.shutdownDate().isBefore(next))) {
                        next = f.shutdownDate();
                    }
                }
            }
            int workflows = (int) findings.stream().map(AiModelFinding::workflowId).distinct().count();
            return new Summary(findings.size(), levels[AiModelLevel.CERTAIN.ordinal()],
                    levels[AiModelLevel.LIKELY.ordinal()], levels[AiModelLevel.CHECK.ordinal()],
                    levels[AiModelLevel.OBSERVED.ordinal()], dated, findings.size() - dated, workflows, next);
        }
    }
}
