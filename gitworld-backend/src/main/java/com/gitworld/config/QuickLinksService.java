package com.gitworld.config;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gitworld.workspace.WorkspaceService;
import jakarta.annotation.PostConstruct;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

@Service
public class QuickLinksService {

    public record QuickLinkDto(String id, String name, String url) {}

    private record CachedFavicon(byte[] bytes, String contentType) {}

    private final ObjectMapper objectMapper;
    private final SettingsService settingsService;
    private final WorkspaceService workspaceService;
    private final Path storageFile;
    private final HttpClient httpClient;
    private final Map<String, List<QuickLinkDto>> linksByRepoPath = new LinkedHashMap<>();
    private final Map<String, CachedFavicon> faviconCache = new ConcurrentHashMap<>();

    public QuickLinksService(
            ObjectMapper objectMapper,
            SettingsService settingsService,
            WorkspaceService workspaceService
    ) {
        this.objectMapper = objectMapper;
        this.settingsService = settingsService;
        this.workspaceService = workspaceService;
        this.storageFile = settingsService.getConfigDir().resolve("quicklinks.json");
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
    }

    @PostConstruct
    public synchronized void load() {
        if (!Files.exists(storageFile)) {
            return;
        }
        try {
            Map<String, List<QuickLinkDto>> loaded = objectMapper.readValue(
                    storageFile.toFile(),
                    new TypeReference<Map<String, List<QuickLinkDto>>>() {}
            );
            if (loaded != null) {
                linksByRepoPath.clear();
                linksByRepoPath.putAll(loaded);
            }
        } catch (IOException ignored) {
        }
    }

    public synchronized List<QuickLinkDto> list(String repoId) {
        String key = repoKey(repoId);
        return List.copyOf(linksByRepoPath.getOrDefault(key, List.of()));
    }

    public synchronized List<QuickLinkDto> add(String repoId, String name, String rawUrl) {
        String cleanUrl = normalizeUrl(rawUrl);
        if (cleanUrl.isBlank()) {
            throw new IllegalArgumentException("URL must not be empty");
        }
        String cleanName = (name == null || name.isBlank()) ? inferName(cleanUrl) : name.trim();
        String key = repoKey(repoId);
        List<QuickLinkDto> list = new ArrayList<>(linksByRepoPath.getOrDefault(key, List.of()));
        list.add(new QuickLinkDto(UUID.randomUUID().toString().substring(0, 8), cleanName, cleanUrl));
        linksByRepoPath.put(key, list);
        persist();
        return List.copyOf(list);
    }

    public synchronized List<QuickLinkDto> delete(String repoId, String linkId) {
        String key = repoKey(repoId);
        List<QuickLinkDto> existing = linksByRepoPath.get(key);
        if (existing == null) return List.of();
        List<QuickLinkDto> updated = existing.stream()
                .filter(l -> !l.id().equals(linkId))
                .toList();
        if (updated.isEmpty()) {
            linksByRepoPath.remove(key);
        } else {
            linksByRepoPath.put(key, new ArrayList<>(updated));
        }
        persist();
        return updated;
    }

    public ResponseEntity<byte[]> fetchFavicon(String targetUrl) {
        String clean = normalizeUrl(targetUrl);
        if (clean.isBlank()) {
            return ResponseEntity.notFound().build();
        }
        URI uri;
        try {
            uri = URI.create(clean);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.notFound().build();
        }
        String host = uri.getHost();
        if (host == null || host.isBlank()) {
            return ResponseEntity.notFound().build();
        }
        String origin = uri.getScheme() + "://" + host + (uri.getPort() > 0 ? ":" + uri.getPort() : "");
        CachedFavicon cached = faviconCache.get(origin);
        if (cached != null) {
            return okFavicon(cached);
        }

        // 1. Try direct /favicon.ico on the target origin
        CachedFavicon direct = downloadImage(origin + "/favicon.ico");
        if (direct != null) {
            faviconCache.put(origin, direct);
            return okFavicon(direct);
        }

        // 2. Fallback to Google S2 favicon service
        String s2Url = "https://www.google.com/s2/favicons?domain="
                + URLEncoder.encode(host, StandardCharsets.UTF_8)
                + "&sz=32";
        CachedFavicon s2 = downloadImage(s2Url);
        if (s2 != null) {
            faviconCache.put(origin, s2);
            return okFavicon(s2);
        }

        return ResponseEntity.notFound().build();
    }

    private CachedFavicon downloadImage(String url) {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(3))
                    .header("User-Agent", "GitWorld/1.0")
                    .GET()
                    .build();
            HttpResponse<byte[]> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofByteArray());
            if (resp.statusCode() >= 200 && resp.statusCode() < 300 && resp.body() != null && resp.body().length > 0) {
                String ct = resp.headers().firstValue("Content-Type").orElse("image/x-icon");
                if (ct.contains("text/html") || ct.contains("application/json")) {
                    return null;
                }
                return new CachedFavicon(resp.body(), ct);
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private ResponseEntity<byte[]> okFavicon(CachedFavicon fav) {
        MediaType mediaType;
        try {
            mediaType = MediaType.parseMediaType(fav.contentType());
        } catch (Exception e) {
            mediaType = MediaType.IMAGE_PNG;
        }
        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(1, TimeUnit.DAYS))
                .contentType(mediaType)
                .body(fav.bytes());
    }

    private String repoKey(String repoId) {
        return workspaceService.requireRepoPath(repoId).toAbsolutePath().normalize().toString();
    }

    private String normalizeUrl(String raw) {
        if (raw == null) return "";
        String t = raw.trim();
        if (t.isEmpty()) return "";
        if (!t.startsWith("http://") && !t.startsWith("https://")) {
            return "https://" + t;
        }
        return t;
    }

    private String inferName(String url) {
        try {
            String host = URI.create(url).getHost();
            return (host != null && !host.isBlank()) ? host.replaceFirst("^www\\.", "") : url;
        } catch (Exception e) {
            return url;
        }
    }

    private void persist() {
        try {
            Files.createDirectories(storageFile.getParent());
            objectMapper.writerWithDefaultPrettyPrinter().writeValue(storageFile.toFile(), linksByRepoPath);
        } catch (IOException ignored) {
        }
    }
}
