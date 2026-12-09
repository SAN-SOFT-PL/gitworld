package com.gitworld.terminal;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gitworld.config.SettingsService;
import com.gitworld.workspace.WorkspaceService;
import com.pty4j.PtyProcess;
import com.pty4j.PtyProcessBuilder;
import com.pty4j.WinSize;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Component
public class TerminalWebSocketHandler extends TextWebSocketHandler {

    private final WorkspaceService workspaceService;
    private final ObjectMapper objectMapper;
    private final SettingsService settingsService;
    private final Map<String, PtySession> activeSessions = new ConcurrentHashMap<>();

    public TerminalWebSocketHandler(
            WorkspaceService workspaceService,
            ObjectMapper objectMapper,
            SettingsService settingsService
    ) {
        this.workspaceService = workspaceService;
        this.objectMapper = objectMapper;
        this.settingsService = settingsService;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) throws Exception {
        String repoId = extractQueryParam(session.getUri(), "repoId");
        Path workDir = workspaceService.requireRepoPath(repoId);

        String shell = System.getProperty("os.name").toLowerCase().contains("win")
                ? "powershell.exe"
                : System.getenv().getOrDefault("SHELL", "/bin/bash");

        Map<String, String> env = new HashMap<>(System.getenv());
        env.put("TERM", "xterm-256color");
        String sshKey = settingsService.getSshKeyPath();
        if (sshKey != null && !sshKey.isBlank()) {
            String normalized = sshKey.replace('\\', '/').replace("\"", "\\\"");
            env.put("GIT_SSH_COMMAND", "ssh -i \"" + normalized + "\" -o IdentitiesOnly=yes");
        }
        String token = settingsService.getGithubToken();
        if (token != null && !token.isBlank()) {
            env.put("GITWORLD_OAUTH_TOKEN", token);
        }

        PtyProcess pty = new PtyProcessBuilder(new String[]{shell})
                .setDirectory(workDir.toString())
                .setEnvironment(env)
                .setInitialColumns(100)
                .setInitialRows(24)
                .start();

        PtySession ptySession = new PtySession(pty, pty.getOutputStream());
        activeSessions.put(session.getId(), ptySession);

        Thread.startVirtualThread(() -> pumpOutput(session, pty));
    }

    private void pumpOutput(WebSocketSession session, PtyProcess pty) {
        try (InputStream in = pty.getInputStream()) {
            byte[] buf = new byte[32768];
            int read;
            while (session.isOpen() && (read = in.read(buf)) != -1) {
                String text = new String(buf, 0, read, StandardCharsets.UTF_8);
                synchronized (session) {
                    if (session.isOpen()) {
                        session.sendMessage(new TextMessage(text));
                    }
                }
            }
        } catch (IOException ignored) {
        }
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) throws Exception {
        PtySession ptySession = activeSessions.get(session.getId());
        if (ptySession == null) return;

        String payload = message.getPayload();
        if (payload.startsWith("{\"type\":\"resize\"")) {
            JsonNode node = objectMapper.readTree(payload);
            int cols = node.path("cols").asInt(100);
            int rows = node.path("rows").asInt(24);
            ptySession.process().setWinSize(new WinSize(cols, rows));
            return;
        }

        ptySession.outputStream().write(payload.getBytes(StandardCharsets.UTF_8));
        ptySession.outputStream().flush();
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        PtySession ptySession = activeSessions.remove(session.getId());
        if (ptySession != null) {
            ptySession.process().destroyForcibly();
        }
    }

    private String extractQueryParam(URI uri, String key) {
        if (uri == null || uri.getQuery() == null) return "";
        for (String pair : uri.getQuery().split("&")) {
            String[] parts = pair.split("=", 2);
            if (parts.length == 2 && parts[0].equals(key)) {
                return parts[1];
            }
        }
        return "";
    }

    private record PtySession(PtyProcess process, OutputStream outputStream) {}
}
