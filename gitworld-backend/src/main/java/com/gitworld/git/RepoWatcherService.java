package com.gitworld.git;

import com.gitworld.config.RepoEventsWebSocketHandler;
import com.gitworld.workspace.WorkspaceService;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.file.FileSystems;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardWatchEventKinds;
import java.nio.file.WatchEvent;
import java.nio.file.WatchKey;
import java.nio.file.WatchService;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Watches open repository .git metadata directories for changes and notifies
 * the UI over WebSocket (debounced) so external terminal edits auto-refresh.
 */
@Service
public class RepoWatcherService {

    private final WorkspaceService workspaceService;
    private final RepoEventsWebSocketHandler eventsHandler;
    private final Map<WatchKey, String> keyToRepoId = new ConcurrentHashMap<>();
    private final Map<String, Long> lastNotified = new ConcurrentHashMap<>();
    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor();
    private WatchService watchService;
    private volatile boolean running = true;

    public RepoWatcherService(WorkspaceService workspaceService, RepoEventsWebSocketHandler eventsHandler) {
        this.workspaceService = workspaceService;
        this.eventsHandler = eventsHandler;
    }

    @PostConstruct
    public void start() {
        try {
            watchService = FileSystems.getDefault().newWatchService();
            for (Path repoPath : workspaceService.getAllOpenPaths()) {
                workspaceService.findIdByPath(repoPath).ifPresent(id -> registerRepo(id, repoPath));
            }
            Thread.startVirtualThread(this::pollLoop);
        } catch (IOException ignored) {
        }
    }

    public void registerRepo(String repoId, Path repoPath) {
        if (watchService == null) return;
        registerDir(repoId, repoPath);
        registerDir(repoId, repoPath.resolve(".git"));
        registerDir(repoId, repoPath.resolve(".git/refs/heads"));
        registerDir(repoId, repoPath.resolve(".git/refs/tags"));
    }

    private void registerDir(String repoId, Path dir) {
        if (!Files.isDirectory(dir)) return;
        try {
            WatchKey key = dir.register(
                    watchService,
                    StandardWatchEventKinds.ENTRY_CREATE,
                    StandardWatchEventKinds.ENTRY_MODIFY,
                    StandardWatchEventKinds.ENTRY_DELETE
            );
            keyToRepoId.put(key, repoId);
        } catch (IOException ignored) {
        }
    }

    private void pollLoop() {
        while (running) {
            try {
                WatchKey key = watchService.take();
                String repoId = keyToRepoId.get(key);
                for (WatchEvent<?> ignored : key.pollEvents()) {
                    // Drain events
                }
                key.reset();
                if (repoId != null) {
                    scheduleDebouncedRefresh(repoId);
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            } catch (Exception ignored) {
            }
        }
    }

    private void scheduleDebouncedRefresh(String repoId) {
        long now = System.currentTimeMillis();
        lastNotified.put(repoId, now);
        scheduler.schedule(() -> {
            Long recorded = lastNotified.get(repoId);
            if (recorded != null && recorded == now) {
                eventsHandler.broadcastRefresh(repoId);
            }
        }, 350, TimeUnit.MILLISECONDS);
    }

    @PreDestroy
    public void stop() {
        running = false;
        scheduler.shutdownNow();
        if (watchService != null) {
            try {
                watchService.close();
            } catch (IOException ignored) {
            }
        }
    }
}
