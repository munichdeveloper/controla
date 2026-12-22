package de.atstck.controla.services.models;

/** Stable reason codes of a finding; the names are part of the API. */
public enum AiModelReason {
    /** CERTAIN: parameter {@code model}, {@code modelId} or {@code modelName} holds the model. */
    MODEL_IN_NODE,
    /** CERTAIN: the operation of the node has a built-in model (e.g. {@code whisper-1}). */
    MODEL_FIXED_BY_OPERATION,
    /** CERTAIN: fixed model in the URL or body of an HTTP Request node to an AI provider. */
    MODEL_IN_REQUEST,
    /** CERTAIN: a Set node assigns a known model id. */
    MODEL_IN_SET_NODE,
    /** LIKELY: the node stores no model, the default of the node type for this n8n version applies. */
    NODE_DEFAULT_MODEL,
    /** CHECK: the model is an expression. */
    EXPRESSION,
    /** CHECK: a known model id appears only in the text of a code node. */
    MODEL_IN_CODE,
    /** CHECK: the node stores no model and the n8n version of the instance is unknown. */
    N8N_VERSION_UNKNOWN,
    /** CHECK: the node stores no model and no default is known for node type, node version and n8n version. */
    DEFAULT_MODEL_UNKNOWN,
    /** CHECK: Azure, Bedrock and Vertex have their own deadlines, none is taken from the list. */
    PROVIDER_OWN_DEADLINES,
    /** CHECK: request to an AI provider whose model is not in the node. */
    MODEL_NOT_DETERMINABLE,
    /** OBSERVED: the model was seen at runtime. */
    OBSERVED_AT_RUNTIME
}
