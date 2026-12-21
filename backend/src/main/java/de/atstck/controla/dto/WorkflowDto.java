package de.atstck.controla.dto;

import java.time.Instant;

public class WorkflowDto {
    private String id;
    private String name;
    private boolean active;
    private boolean archived;
    private Instant lastErrorAt;
    private Instant lastRunAt;
    /** False if the executions could not be loaded: lastRunAt/lastErrorAt are then unknown, not "never". */
    private boolean runStatsAvailable = true;

    public WorkflowDto() {
    }

    public String getId() {
        return id;
    }

    public void setId(String id) {
        this.id = id;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public boolean isActive() {
        return active;
    }

    public void setActive(boolean active) {
        this.active = active;
    }

    public boolean isArchived() {
        return archived;
    }

    public void setArchived(boolean archived) {
        this.archived = archived;
    }

    public Instant getLastErrorAt() {
        return lastErrorAt;
    }

    public void setLastErrorAt(Instant lastErrorAt) {
        this.lastErrorAt = lastErrorAt;
    }

    public Instant getLastRunAt() {
        return lastRunAt;
    }

    public void setLastRunAt(Instant lastRunAt) {
        this.lastRunAt = lastRunAt;
    }

    public boolean isRunStatsAvailable() {
        return runStatsAvailable;
    }

    public void setRunStatsAvailable(boolean runStatsAvailable) {
        this.runStatsAvailable = runStatsAvailable;
    }
}
