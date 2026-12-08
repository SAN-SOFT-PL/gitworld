package com.gitworld.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.io.IOException;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

@Component
public class RepoEventsWebSocketHandler extends TextWebSocketHandler {

    private final Set<WebSocketSession> sessions = ConcurrentHashMap.newKeySet();
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        sessions.add(session);
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        sessions.remove(session);
    }

    public void broadcastRefresh(String repoId) {
        broadcastJson(Map.of("type", "REFRESH", "repoId", repoId));
    }

    public void broadcastCloneProgress(String line, int percent) {
        broadcastJson(Map.of("type", "CLONE_PROGRESS", "line", line == null ? "" : line, "percent", percent));
    }

    public void broadcastSessionUpdated(String sessionId) {
        broadcastJson(Map.of("type", "SESSION_UPDATED", "sessionId", sessionId == null ? "" : sessionId));
    }

    public void broadcastSessionFocus(String sessionId, String filePath, Integer line, String side) {
        java.util.Map<String, Object> payload = new java.util.HashMap<>();
        payload.put("type", "SESSION_FOCUS");
        payload.put("sessionId", sessionId == null ? "" : sessionId);
        payload.put("filePath", filePath == null ? "" : filePath);
        if (line != null) payload.put("line", line);
        if (side != null) payload.put("side", side);
        broadcastJson(payload);
    }

    private void broadcastJson(Map<String, Object> body) {
        try {
            String payload = objectMapper.writeValueAsString(body);
            TextMessage msg = new TextMessage(payload);
            for (WebSocketSession session : sessions) {
                if (session.isOpen()) {
                    try {
                        synchronized (session) {
                            session.sendMessage(msg);
                        }
                    } catch (IOException ignored) {
                    }
                }
            }
        } catch (IOException ignored) {
        }
    }
}
