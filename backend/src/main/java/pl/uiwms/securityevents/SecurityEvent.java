package pl.uiwms.securityevents;

import java.util.UUID;

public record SecurityEvent(
    String schema,
    UUID eventId,
    UUID requestId,
    String timestamp,
    SecurityEventType eventType,
    SecurityReason reason,
    String severity,
    Long actorUserId,
    Long targetUserId,
    String method,
    String route,
    int status,
    String peerIp,
    long durationMs
) {}
