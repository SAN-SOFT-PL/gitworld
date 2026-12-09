package com.gitworld.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
public class SettingsService {

    public record ProfileDto(
            String id,
            String label,
            String githubUser,
            boolean githubConnected,
            String sshKeyPath
    ) {}

    public record AppSettingsDto(
            String defaultPullMode,
            String activeProfileId,
            List<ProfileDto> profiles,
            String sshKeyPath,
            String githubClientId,
            String githubUser,
            boolean githubConnected,
            String aiCommand,
            String theme,
            String graphMode
    ) {}

    public record StoredProfile(
            String id,
            String label,
            String githubUser,
            String githubToken,
            String sshKeyPath
    ) {}

    public record StoredSettings(
            String defaultPullMode,
            String activeProfileId,
            List<StoredProfile> profiles,
            String githubClientId,
            String aiCommand,
            String theme,
            String graphMode,
            // Legacy single-profile fields for automatic migration
            String sshKeyPath,
            String githubUser,
            String githubToken
    ) {}

    private final ObjectMapper objectMapper;
    private final Path settingsFile;
    private volatile StoredSettings current = new StoredSettings(
            "ff-possible", null, new ArrayList<>(), "", "", "dark", "compact", "", "", ""
    );

    public SettingsService(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.settingsFile = resolveConfigDir().resolve("settings.json");
    }

    public Path getConfigDir() {
        return resolveConfigDir();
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
    public synchronized void load() {
        if (!Files.exists(settingsFile)) {
            ensureDefaultSshProfile();
            return;
        }
        try {
            StoredSettings loaded = objectMapper.readValue(settingsFile.toFile(), StoredSettings.class);
            List<StoredProfile> profiles = new ArrayList<>();
            if (loaded.profiles() != null) {
                profiles.addAll(loaded.profiles());
            }
            // Migrate legacy single-profile fields if profiles list is empty
            if (profiles.isEmpty() && (!isBlank(loaded.githubToken()) || !isBlank(loaded.sshKeyPath()))) {
                String id = UUID.randomUUID().toString().substring(0, 8);
                String label = !isBlank(loaded.githubUser()) ? loaded.githubUser() : "Default";
                profiles.add(new StoredProfile(
                        id,
                        label,
                        safeTrim(loaded.githubUser()),
                        safeTrim(loaded.githubToken()),
                        safeTrim(loaded.sshKeyPath())
                ));
            }
            String candidateActiveId = loaded.activeProfileId();
            String activeId = (candidateActiveId != null && profiles.stream().anyMatch(p -> p.id().equals(candidateActiveId)))
                    ? candidateActiveId
                    : (profiles.isEmpty() ? null : profiles.get(0).id());
            current = new StoredSettings(
                    isBlank(loaded.defaultPullMode()) ? "ff-possible" : loaded.defaultPullMode().trim(),
                    activeId,
                    profiles,
                    safeTrim(loaded.githubClientId()),
                    safeTrim(loaded.aiCommand()),
                    isBlank(loaded.theme()) ? "dark" : loaded.theme().trim(),
                    safeGraphMode(loaded.graphMode()),
                    "",
                    "",
                    ""
            );
        } catch (IOException ignored) {
        }
        ensureDefaultSshProfile();
    }

    private void ensureDefaultSshProfile() {
        if (!current.profiles().isEmpty()) {
            return;
        }
        String detectedKey = detectDefaultSshKey();
        String label = detectedKey.isBlank()
                ? "System Default"
                : "Default (" + Paths.get(detectedKey).getFileName() + ")";
        String id = "default";
        List<StoredProfile> list = List.of(new StoredProfile(id, label, "", "", detectedKey));
        current = new StoredSettings(current.defaultPullMode(), id, list, current.githubClientId(), safeTrim(current.aiCommand()), safeTheme(current.theme()), safeGraphMode(current.graphMode()), "", "", "");
        persist();
    }

    private String detectDefaultSshKey() {
        Path sshDir = Paths.get(System.getProperty("user.home"), ".ssh");
        if (!Files.isDirectory(sshDir)) {
            return "";
        }
        for (String candidate : List.of("id_ed25519", "id_rsa", "id_ecdsa", "id_dsa")) {
            Path p = sshDir.resolve(candidate);
            if (Files.isRegularFile(p)) {
                return p.toAbsolutePath().normalize().toString();
            }
        }
        return "";
    }

    public AppSettingsDto getSettings() {
        return toPublicDto(current);
    }

    public Optional<StoredProfile> getActiveProfile() {
        List<StoredProfile> list = current.profiles();
        if (list == null || list.isEmpty()) return Optional.empty();
        String activeId = current.activeProfileId();
        if (activeId != null) {
            for (StoredProfile p : list) {
                if (p.id().equals(activeId)) return Optional.of(p);
            }
        }
        return Optional.of(list.get(0));
    }

    public Optional<StoredProfile> findProfile(String profileId) {
        if (profileId == null) return Optional.empty();
        return current.profiles().stream().filter(p -> p.id().equals(profileId)).findFirst();
    }

    public String getSshKeyPath() {
        return getActiveProfile().map(StoredProfile::sshKeyPath).orElse("");
    }

    public String getGithubToken() {
        return getActiveProfile().map(StoredProfile::githubToken).orElse("");
    }

    public String getGithubClientId() {
        return current.githubClientId();
    }

    public synchronized AppSettingsDto updateGeneralSettings(AppSettingsDto incoming) {
        if (incoming == null) return toPublicDto(current);
        String pullMode = isBlank(incoming.defaultPullMode()) ? safeTrim(current.defaultPullMode()) : incoming.defaultPullMode().trim();
        if (isBlank(pullMode)) pullMode = "ff-possible";
        String clientId = incoming.githubClientId() != null ? incoming.githubClientId().trim() : current.githubClientId();
        String aiCommand = incoming.aiCommand() != null ? incoming.aiCommand().trim() : safeTrim(current.aiCommand());
        String theme = !isBlank(incoming.theme()) ? incoming.theme().trim() : safeTheme(current.theme());
        String graphMode = !isBlank(incoming.graphMode()) ? safeGraphMode(incoming.graphMode()) : safeGraphMode(current.graphMode());
        current = new StoredSettings(
                pullMode,
                current.activeProfileId(),
                new ArrayList<>(current.profiles()),
                clientId,
                aiCommand,
                theme,
                graphMode,
                "", "", ""
        );
        persist();
        return toPublicDto(current);
    }

    public synchronized AppSettingsDto saveGithubProfile(String profileId, String label, String clientId, String user, String token, String sshKeyPath) {
        List<StoredProfile> list = new ArrayList<>(current.profiles());
        String resolvedId = profileId;

        // If no explicit profileId, update existing profile with same GitHub username if present
        if (isBlank(resolvedId) && !isBlank(user)) {
            for (StoredProfile existing : list) {
                if (user.equalsIgnoreCase(existing.githubUser())) {
                    resolvedId = existing.id();
                    break;
                }
            }
        }

        if (isBlank(resolvedId)) {
            resolvedId = UUID.randomUUID().toString().substring(0, 8);
            String resolvedLabel = isBlank(label) ? (!isBlank(user) ? user : "Profile " + (list.size() + 1)) : label.trim();
            list.add(new StoredProfile(resolvedId, resolvedLabel, safeTrim(user), safeTrim(token), safeTrim(sshKeyPath)));
        } else {
            boolean replaced = false;
            for (int i = 0; i < list.size(); i++) {
                StoredProfile old = list.get(i);
                if (old.id().equals(resolvedId)) {
                    String resolvedLabel = isBlank(label) ? old.label() : label.trim();
                    String resolvedSsh = sshKeyPath != null ? sshKeyPath.trim() : old.sshKeyPath();
                    String resolvedToken = !isBlank(token) ? token.trim() : old.githubToken();
                    String resolvedUser = !isBlank(user) ? user.trim() : old.githubUser();
                    list.set(i, new StoredProfile(resolvedId, resolvedLabel, resolvedUser, resolvedToken, resolvedSsh));
                    replaced = true;
                    break;
                }
            }
            if (!replaced) {
                String resolvedLabel = isBlank(label) ? (!isBlank(user) ? user : "Profile") : label.trim();
                list.add(new StoredProfile(resolvedId, resolvedLabel, safeTrim(user), safeTrim(token), safeTrim(sshKeyPath)));
            }
        }

        String nextClientId = isBlank(clientId) ? current.githubClientId() : clientId.trim();
        current = new StoredSettings(current.defaultPullMode(), resolvedId, list, nextClientId, safeTrim(current.aiCommand()), safeTheme(current.theme()), safeGraphMode(current.graphMode()), "", "", "");
        persist();
        return toPublicDto(current);
    }

    public synchronized AppSettingsDto updateProfile(String profileId, String label, String sshKeyPath) {
        List<StoredProfile> list = new ArrayList<>(current.profiles());
        for (int i = 0; i < list.size(); i++) {
            StoredProfile old = list.get(i);
            if (old.id().equals(profileId)) {
                list.set(i, new StoredProfile(
                        old.id(),
                        isBlank(label) ? old.label() : label.trim(),
                        old.githubUser(),
                        old.githubToken(),
                        sshKeyPath != null ? sshKeyPath.trim() : old.sshKeyPath()
                ));
                break;
            }
        }
        current = new StoredSettings(current.defaultPullMode(), current.activeProfileId(), list, current.githubClientId(), safeTrim(current.aiCommand()), safeTheme(current.theme()), safeGraphMode(current.graphMode()), "", "", "");
        persist();
        return toPublicDto(current);
    }

    public synchronized AppSettingsDto activateProfile(String profileId) {
        if (current.profiles().stream().anyMatch(p -> p.id().equals(profileId))) {
            current = new StoredSettings(current.defaultPullMode(), profileId, new ArrayList<>(current.profiles()), current.githubClientId(), safeTrim(current.aiCommand()), safeTheme(current.theme()), safeGraphMode(current.graphMode()), "", "", "");
            persist();
        }
        return toPublicDto(current);
    }

    public synchronized AppSettingsDto deleteProfile(String profileId) {
        List<StoredProfile> list = new ArrayList<>(current.profiles());
        list.removeIf(p -> p.id().equals(profileId));
        String nextActive = current.activeProfileId();
        if (profileId.equals(nextActive)) {
            nextActive = list.isEmpty() ? null : list.get(0).id();
        }
        current = new StoredSettings(current.defaultPullMode(), nextActive, list, current.githubClientId(), safeTrim(current.aiCommand()), safeTheme(current.theme()), safeGraphMode(current.graphMode()), "", "", "");
        persist();
        return toPublicDto(current);
    }

    private void persist() {
        try {
            Files.createDirectories(settingsFile.getParent());
            objectMapper.writerWithDefaultPrettyPrinter().writeValue(settingsFile.toFile(), current);
            try {
                Files.setPosixFilePermissions(settingsFile, PosixFilePermissions.fromString("rw-------"));
            } catch (UnsupportedOperationException ignored) {
            }
        } catch (IOException ignored) {
        }
    }

    private AppSettingsDto toPublicDto(StoredSettings s) {
        List<ProfileDto> publicProfiles = s.profiles().stream()
                .map(p -> new ProfileDto(p.id(), p.label(), p.githubUser(), !isBlank(p.githubToken()), p.sshKeyPath()))
                .toList();
        Optional<StoredProfile> active = getActiveProfile();
        return new AppSettingsDto(
                s.defaultPullMode(),
                s.activeProfileId(),
                publicProfiles,
                active.map(StoredProfile::sshKeyPath).orElse(""),
                s.githubClientId(),
                active.map(StoredProfile::githubUser).orElse(""),
                active.map(p -> !isBlank(p.githubToken())).orElse(false),
                safeTrim(s.aiCommand()),
                safeTheme(s.theme()),
                safeGraphMode(s.graphMode())
        );
    }

    private String safeGraphMode(String m) {
        if (m == null) return "compact";
        return "full".equalsIgnoreCase(m.trim()) ? "full" : "compact";
    }

    private String safeTheme(String t) {
        if (t == null) return "dark";
        String v = t.trim().toLowerCase();
        return (v.equals("light") || v.equals("system") || v.equals("dark")) ? v : "dark";
    }

    private String safeTrim(String v) {
        return v == null ? "" : v.trim();
    }

    private boolean isBlank(String v) {
        return v == null || v.isBlank();
    }
}
