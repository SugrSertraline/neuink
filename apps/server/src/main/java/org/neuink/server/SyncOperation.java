package org.neuink.server;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Validated, canonical operation. No database access or account state. */
record SyncOperation(
    String operation,
    String object,
    String kind,
    String action,
    Long expected,
    JsonNode content,
    String hash) {
  private static final Set<String> KINDS =
      Set.of(
          "entry",
          "note",
          "annotation",
          "tag",
          "segment_note",
          "card",
          "board",
          "translation",
          "fold",
          "parse_snapshot",
          "reading_state",
          "user_collection");

  static SyncOperation decode(ObjectMapper json, JsonNode op) {
    JsonNode mutation = op.path("mutation");
    String operation = Api.text(op, "operation_id", 128),
        object = Api.text(op, "object_id", 512),
        kind = Api.text(op, "kind", 32),
        action = Api.text(mutation, "action", 16);
    if (!KINDS.contains(kind) || !Set.of("put", "delete", "restore").contains(action))
      throw Api.fail(400, "invalid_operation");
    if (!action.equals("delete") && (!mutation.has("content") || mutation.get("content").isNull()))
      throw Api.fail(400, "invalid_content");
    JsonNode version = op.get("base_revision");
    Long base = null;
    if (version != null && !version.isNull()) {
      if (!version.isIntegralNumber() || !version.canConvertToLong() || version.longValue() < 0)
        throw Api.fail(400, "invalid_revision");
      base = version.longValue();
    }
    String payload = canonicalOperation(json, op);
    if (payload.getBytes(StandardCharsets.UTF_8).length > 2 * 1024 * 1024)
      throw Api.fail(413, "object_too_large");

    return new SyncOperation(
        operation, object, kind, action, base, mutation.get("content"), Api.digest(payload));
  }

  // Match the Rust protocol struct's field order, sorting arbitrary JSON object
  // keys inside content. An operation ID is never reusable for a different edit.
  static String canonicalOperation(ObjectMapper json, JsonNode op) {
    ObjectNode ordered = json.createObjectNode();
    for (String key : List.of("operation_id", "object_id", "kind", "base_revision"))
      ordered.set(key, op.has(key) ? op.get(key) : json.nullNode());
    ObjectNode mutation = json.createObjectNode();
    mutation.set("action", op.path("mutation").get("action"));
    if (!op.path("mutation").path("action").asText().equals("delete"))
      mutation.set("content", sort(json, op.path("mutation").get("content")));
    ordered.set("mutation", mutation);
    return ordered.toString();
  }

  private static JsonNode sort(ObjectMapper json, JsonNode value) {
    if (value.isObject()) {
      ObjectNode result = json.createObjectNode();
      var keys = new TreeSet<String>();
      value.fieldNames().forEachRemaining(keys::add);
      for (String key : keys) result.set(key, sort(json, value.get(key)));
      return result;
    }
    if (value.isArray()) {
      var result = json.createArrayNode();
      value.forEach(item -> result.add(sort(json, item)));
      return result;
    }
    return value;
  }
}
