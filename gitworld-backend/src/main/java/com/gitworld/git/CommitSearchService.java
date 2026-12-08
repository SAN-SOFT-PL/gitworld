package com.gitworld.git;

import com.gitworld.api.dto.GitDtos.CommitSearchHitDto;
import com.gitworld.api.dto.GitDtos.CommitSearchResponseDto;
import com.gitworld.workspace.WorkspaceService;
import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Predicate;
import java.util.regex.Pattern;

@Service
public class CommitSearchService {

    private record IndexedCommit(
            String sha,
            String shortSha,
            String shortMessage,
            String authorName,
            long timestamp,
            String lowerText
    ) {}

    private record CachedIndex(String fingerprint, List<IndexedCommit> commits) {}

    private final WorkspaceService workspaceService;
    private final Map<String, CachedIndex> indexCache = new ConcurrentHashMap<>();

    public CommitSearchService(WorkspaceService workspaceService) {
        this.workspaceService = workspaceService;
    }

    public CommitSearchResponseDto search(String repoId, String query, int limit) throws IOException {
        String trimmed = query == null ? "" : query.trim();
        if (trimmed.isEmpty()) {
            return new CommitSearchResponseDto("", 0, List.of());
        }

        Path repoDir = workspaceService.requireRepoPath(repoId);
        List<IndexedCommit> index = getOrBuildIndex(repoId, repoDir);
        Predicate<IndexedCommit> matcher = buildMatcher(trimmed);

        int maxHits = Math.max(1, Math.min(limit, 500));
        List<CommitSearchHitDto> hits = new ArrayList<>();
        int total = 0;

        for (IndexedCommit c : index) {
            if (matcher.test(c)) {
                total++;
                if (hits.size() < maxHits) {
                    hits.add(new CommitSearchHitDto(
                            c.sha(),
                            c.shortSha(),
                            c.shortMessage(),
                            c.authorName(),
                            c.timestamp()
                    ));
                }
            }
        }
        return new CommitSearchResponseDto(trimmed, total, hits);
    }

    public void invalidate(String repoId) {
        if (repoId != null) {
            indexCache.remove(repoId);
        }
    }

    private List<IndexedCommit> getOrBuildIndex(String repoId, Path repoDir) throws IOException {
        String fp = computeRefsFingerprint(repoDir);
        CachedIndex cached = indexCache.get(repoId);
        if (cached != null && cached.fingerprint().equals(fp)) {
            return cached.commits();
        }
        List<IndexedCommit> built = buildIndex(repoDir);
        indexCache.put(repoId, new CachedIndex(fp, built));
        return built;
    }

    private String computeRefsFingerprint(Path repoDir) {
        ProcessBuilder pb = new ProcessBuilder("git", "show-ref");
        pb.directory(repoDir.toFile());
        try {
            Process p = pb.start();
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            try (BufferedReader r = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = r.readLine()) != null) {
                    md.update(line.getBytes(StandardCharsets.UTF_8));
                    md.update((byte) '\n');
                }
            }
            p.waitFor();
            return HexFormat.of().formatHex(md.digest());
        } catch (IOException | InterruptedException | NoSuchAlgorithmException e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            return String.valueOf(System.nanoTime());
        }
    }

    private List<IndexedCommit> buildIndex(Path repoDir) throws IOException {
        ProcessBuilder pb = new ProcessBuilder(
                "git", "log", "--all", "--date-order",
                "--format=%H%x1f%h%x1f%an%x1f%ct%x1f%s%x1f%b%x1e"
        );
        pb.directory(repoDir.toFile());
        Process process = pb.start();

        StringBuilder raw = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8), 65536)) {
            char[] buf = new char[16384];
            int n;
            while ((n = reader.read(buf)) != -1) {
                raw.append(buf, 0, n);
            }
        }
        try {
            process.waitFor();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }

        String[] records = raw.toString().split("\u001e");
        List<IndexedCommit> list = new ArrayList<>(records.length);
        for (String rec : records) {
            String trimmedRec = rec.stripLeading();
            if (trimmedRec.isEmpty()) continue;
            String[] parts = trimmedRec.split("\u001f", -1);
            if (parts.length < 5) continue;

            String sha = parts[0];
            String shortSha = parts[1];
            String author = parts[2];
            long ts = 0L;
            try {
                ts = Long.parseLong(parts[3].trim()) * 1000L;
            } catch (NumberFormatException ignored) {
            }
            String subject = parts[4];
            String body = parts.length > 5 ? parts[5] : "";
            String lower = (subject + "\n" + body + "\n" + sha + "\n" + author).toLowerCase(Locale.ROOT);
            list.add(new IndexedCommit(sha, shortSha, subject, author, ts, lower));
        }
        return list;
    }

    private Predicate<IndexedCommit> buildMatcher(String query) {
        String lowerQuery = query.toLowerCase(Locale.ROOT);
        if (lowerQuery.indexOf('*') >= 0 || lowerQuery.indexOf('?') >= 0) {
            String regex = wildcardToRegex(lowerQuery);
            Pattern pattern = Pattern.compile(regex, Pattern.DOTALL);
            return c -> pattern.matcher(c.lowerText()).find();
        }
        String[] terms = lowerQuery.split("\\s+");
        return c -> {
            String text = c.lowerText();
            for (String term : terms) {
                if (!term.isEmpty() && !text.contains(term)) {
                    return false;
                }
            }
            return true;
        };
    }

    private String wildcardToRegex(String wildcard) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < wildcard.length(); i++) {
            char ch = wildcard.charAt(i);
            if (ch == '*') {
                sb.append(".*");
            } else if (ch == '?') {
                sb.append('.');
            } else {
                if ("\\^$.|()+[]{ }".indexOf(ch) >= 0) {
                    sb.append('\\');
                }
                sb.append(ch);
            }
        }
        return sb.toString();
    }
}
