package com.gitworld.workspace;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gitworld.api.dto.GitDtos.RepoTabDto;
import jakarta.annotation.PostConstruct;
import org.eclipse.jgit.api.Git;
import org.eclipse.jgit.lib.Repository;
import org.eclipse.jgit.lib.RepositoryBuilder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Service
public class WorkspaceService {

    private static final int MAX_RECENT = 15;

    private final ObjectMapper objectMapper;
    private final Path stateFile;
    private final Map<String, Path> openTabs = new LinkedHashMap<>();
    private final List<Path> recentPaths = new ArrayList<>();
    private String activeTabId;

    @Autowired
    public WorkspaceService(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.stateFile = resolveConfigDir().resolve("workspace.json");
    }

    public WorkspaceService(ObjectMapper objectMapper, Path stateFile) {
        this.objectMapper = objectMapper;
        this.stateFile = stateFile;
    }

    private Path resolveConfigDir() {
        String os = System.getProperty("os.name", "").toLowerCase();
        if (os.contains("win")) {
            String appData = System.getenv("APPDATA");
            if (appData != null && !appData.isBlank()) {
                return Paths.get(appData, "GitWorld");
            }
        } else if (os.contains("mac")) {
            return Paths.get(System.getProperty("user.home"), "Library", "Application Support", "GitWorld");
        }
        return Paths.get(System.getProperty("user.home"), ".gitworld");
    }

    @PostConstruct
    public synchronized void loadState() {
        if (!Files.exists(stateFile)) {
            return;
        }
        try {
            WorkspaceState state = objectMapper.readValue(stateFile.toFile(), WorkspaceState.class);
            if (state.paths() != null) {
                for (String p : state.paths()) {
                    Path path = Paths.get(p).toAbsolutePath().normalize();
                    if (isValidGitRepo(path)) {
                        openTabs.put(idForPath(path), path);
                    }
                }
            }
            if (state.recentPaths() != null) {
                for (String p : state.recentPaths()) {
                    Path path = Paths.get(p).toAbsolutePath().normalize();
                    if (isValidGitRepo(path) && !recentPaths.contains(path)) {
                        recentPaths.add(path);
                    }
                }
            }
            if (state.activeTabId() != null && openTabs.containsKey(state.activeTabId())) {
                activeTabId = state.activeTabId();
            } else if (!openTabs.isEmpty()) {
                activeTabId = openTabs.keySet().iterator().next();
            }
        } catch (IOException ignored) {
        }
    }

    public synchronized WorkspaceSnapshot getSnapshot() {
        List<RepoTabDto> tabs = new ArrayList<>();
        for (Map.Entry<String, Path> entry : openTabs.entrySet()) {
            tabs.add(buildTabDto(entry.getKey(), entry.getValue()));
        }
        List<RecentRepoDto> recent = recentPaths.stream()
                .map(p -> new RecentRepoDto(
                        p.getFileName() != null ? p.getFileName().toString() : p.toString(),
                        p.toString()
                ))
                .toList();
        return new WorkspaceSnapshot(tabs, activeTabId, recent);
    }

    public synchronized RepoTabDto openRepository(String rawPath) {
        if (rawPath == null || rawPath.isBlank()) {
            throw new IllegalArgumentException("Repository path must not be empty");
        }
        Path path = Paths.get(rawPath).toAbsolutePath().normalize();
        if (!isValidGitRepo(path)) {
            throw new IllegalArgumentException("Not a valid Git repository: " + path);
        }
        String id = idForPath(path);
        openTabs.put(id, path);
        activeTabId = id;
        recordRecent(path);
        saveState();
        return buildTabDto(id, path);
    }

    private void recordRecent(Path path) {
        recentPaths.remove(path);
        recentPaths.add(0, path);
        while (recentPaths.size() > MAX_RECENT) {
            recentPaths.remove(recentPaths.size() - 1);
        }
    }

    public synchronized void closeTab(String id) {
        openTabs.remove(id);
        if (id.equals(activeTabId)) {
            activeTabId = openTabs.isEmpty() ? null : openTabs.keySet().iterator().next();
        }
        saveState();
    }

    public synchronized void activateTab(String id) {
        if (!openTabs.containsKey(id)) {
            throw new IllegalArgumentException("Unknown repository tab: " + id);
        }
        activeTabId = id;
        saveState();
    }

    public synchronized Path requireRepoPath(String id) {
        Path path = openTabs.get(id);
        if (path == null) {
            throw new IllegalArgumentException("Repository tab is not open: " + id);
        }
        return path;
    }

    public synchronized List<Path> getAllOpenPaths() {
        return new ArrayList<>(openTabs.values());
    }

    public synchronized Optional<String> findIdByPath(Path path) {
        Path normalized = path.toAbsolutePath().normalize();
        for (Map.Entry<String, Path> entry : openTabs.entrySet()) {
            if (entry.getValue().equals(normalized)) {
                return Optional.of(entry.getKey());
            }
        }
        return Optional.empty();
    }

    private boolean isValidGitRepo(Path path) {
        if (!Files.isDirectory(path)) {
            return false;
        }
        try (Repository repo = new RepositoryBuilder().setGitDir(path.resolve(".git").toFile()).build()) {
            return repo.getObjectDatabase().exists();
        } catch (IOException e) {
            return false;
        }
    }

    private RepoTabDto buildTabDto(String id, Path path) {
        String name = path.getFileName() != null ? path.getFileName().toString() : path.toString();
        String branch = "HEAD";
        boolean dirty = false;
        try (Repository repo = new RepositoryBuilder().setGitDir(path.resolve(".git").toFile()).build();
             Git git = new Git(repo)) {
            String b = repo.getBranch();
            if (b != null) {
                branch = b.matches("[0-9a-f]{40}") ? "HEAD (" + b.substring(0, 7) + ")" : b;
            }
            dirty = !git.status().call().isClean();
        } catch (Exception ignored) {
        }
        return new RepoTabDto(id, name, path.toString(), branch, dirty);
    }

    private String idForPath(Path path) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(path.toString().getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest).substring(0, 16);
        } catch (NoSuchAlgorithmException e) {
            return Integer.toHexString(path.toString().hashCode());
        }
    }

    private void saveState() {
        try {
            Files.createDirectories(stateFile.getParent());
            List<String> paths = openTabs.values().stream().map(Path::toString).toList();
            List<String> recent = recentPaths.stream().map(Path::toString).toList();
            objectMapper.writerWithDefaultPrettyPrinter()
                    .writeValue(stateFile.toFile(), new WorkspaceState(paths, activeTabId, recent));
        } catch (IOException ignored) {
        }
    }

    public record RecentRepoDto(String name, String path) {}

    public record WorkspaceState(List<String> paths, String activeTabId, List<String> recentPaths) {}

    public record WorkspaceSnapshot(List<RepoTabDto> tabs, String activeTabId, List<RecentRepoDto> recentRepos) {}
}
