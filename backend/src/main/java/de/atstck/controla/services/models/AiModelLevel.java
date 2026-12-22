package de.atstck.controla.services.models;

/** How sure a finding is. {@link #CHECK} is never harmless: the model could not be determined. */
public enum AiModelLevel {
    /** The model name is fixed in the node, or the operation has a built-in model. */
    CERTAIN,
    /** The node stores no model; derived from the default of the node type for the n8n version of the instance. */
    LIKELY,
    /** Not determinable (expression, model only in the text of a code node, unknown default or n8n version, own provider deadlines). */
    CHECK,
    /** Seen at runtime (see {@link ObservedModelProvider}). */
    OBSERVED
}
