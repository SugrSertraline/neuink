package org.neuink.server;

import java.util.Map;

/** Both incremental reads and long polls use the same committed cursor bounds. */
record RevisionRange(long minimum, long current) {
  static RevisionRange from(Map<String, Object> row) {
    return new RevisionRange(
        ((Number) row.get("minimum_revision")).longValue(),
        ((Number) row.get("revision")).longValue());
  }

  void validate(long cursor) {
    if (cursor < 0 || cursor > current) throw Api.fail(400, "invalid_cursor");
    if (cursor < minimum) throw Api.fail(409, "cursor_expired");
  }
}
