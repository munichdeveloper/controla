package de.atstck.controla.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.HashMap;
import java.util.Map;

public class AlertSettingsDto {
    private Map<String, Boolean> events = new HashMap<>();
    private Map<String, Map<String, Object>> channels = new HashMap<>();

    /**
     * Stored email channel while notifications are disabled (response only). Kept out of
     * {@link #channels}, which lists the channels that are actually notified.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private Map<String, Object> pausedEmail;

    public AlertSettingsDto() {
    }

    public Map<String, Boolean> getEvents() {
        return events;
    }

    public void setEvents(Map<String, Boolean> events) {
        this.events = events;
    }

    public Map<String, Map<String, Object>> getChannels() {
        return channels;
    }

    public void setChannels(Map<String, Map<String, Object>> channels) {
        this.channels = channels;
    }

    public Map<String, Object> getPausedEmail() {
        return pausedEmail;
    }

    public void setPausedEmail(Map<String, Object> pausedEmail) {
        this.pausedEmail = pausedEmail;
    }
}
