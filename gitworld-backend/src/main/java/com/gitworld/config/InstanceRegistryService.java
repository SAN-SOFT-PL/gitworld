package com.gitworld.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.context.WebServerInitializedEvent;
import org.springframework.context.ApplicationListener;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Instant;
import java.util.Map;
import java.util.stream.Stream;

/**
 * Publishes the active backend port and session token to ~/.gitworld/instances/<port>.json
 * so local MCP servers (e.g. gitworld-mcp) can automatically discover the running backend.
 */
@Component
public class InstanceRegistryService implements ApplicationListener<WebServerInitializedEvent> {

    private final SettingsService settingsService;
    private final ObjectMapper objectMapper;
    private final String authToken;
    private volatile Path instanceFile;

    public InstanceRegistryService(
            SettingsService settingsService,
            ObjectMapper objectMapper,
            @Value("${gitworld.auth.token:}") String authToken
    ) {
        this.settingsService = settingsService;
        this.objectMapper = objectMapper;
        this.authToken = authToken == null ? "" : authToken.trim();
    }

    @Override
    public void onApplicationEvent(WebServerInitializedEvent event) {
        int port = event.getWebServer().getPort();
        Path dir = settingsService.getConfigDir().resolve("instances");
        try {
            Files.createDirectories(dir);
            cleanupStaleInstances(dir);

            Path file = dir.resolve(port + ".json");
            long pid = ProcessHandle.current().pid();
            Map<String, Object> payload = Map.of(
                    "pid", pid,
                    "port", port,
                    "token", authToken,
                    "startedAt", Instant.now().toString()
            );
            objectMapper.writerWithDefaultPrettyPrinter().writeValue(file.toFile(), payload);
            try {
                Files.setPosixFilePermissions(file, PosixFilePermissions.fromString("rw-------"));
            } catch (UnsupportedOperationException | IOException ignored) {
            }
            file.toFile().deleteOnExit();
            this.instanceFile = file;
        } catch (IOException ignored) {
        }
    }

    private void cleanupStaleInstances(Path dir) {
        try (Stream<Path> files = Files.list(dir)) {
            files.filter(p -> p.getFileName().toString().endsWith(".json")).forEach(p -> {
                try {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> data = objectMapper.readValue(p.toFile(), Map.class);
                    Object pidObj = data.get("pid");
                    if (pidObj instanceof Number num) {
                        long pid = num.longValue();
                        boolean alive = ProcessHandle.of(pid).map(ProcessHandle::isAlive).orElse(false);
                        if (!alive) {
                            Files.deleteIfExists(p);
                        }
                    }
                } catch (Exception ignored) {
                }
            });
        } catch (IOException ignored) {
        }
    }

    @PreDestroy
    public void cleanup() {
        if (instanceFile != null) {
            try {
                Files.deleteIfExists(instanceFile);
            } catch (IOException ignored) {
            }
        }
    }
}
