package com.gitworld.workspace;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gitworld.config.RepoEventsWebSocketHandler;
import com.gitworld.config.SettingsService;
import jakarta.annotation.PostConstruct;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

@Service
public class SmartSessionService {

    public record ReviewReply(
            String id,
            String author,
            String message,
            String createdAt
    ) {}

    public record ReviewComment(
            String id,
            String sessionId,
            String repoPath,
            String filePath,
            Integer line,
            Integer endLine,
            String side,
            String commitSha,
            String hunkHeader,
            String codeSnippet,
            String author,
            String text,
            String status,
            List<ReviewReply> replies,
            String createdAt,
            String updatedAt
    ) {}

    public record SmartSession(
            String id,
            String title,
            String repoId,
            String repoPath,
            String activeFile,
            Integer activeLine,
            String activeSide,
            String createdAt,
            String updatedAt
    ) {}

    public record SmartSessionSummary(
            String id,
            String title,
            String repoId,
            String repoPath,
            String activeFile,
            Integer activeLine,
            String activeSide,
            long openCount,
            long totalCount,
            String createdAt,
            String updatedAt
    ) {}

    public record SmartSessionState(
            List<SmartSession> sessions,
            List<ReviewComment> reviews
    ) {}

    private final ObjectMapper objectMapper;
    private final RepoEventsWebSocketHandler wsHandler;
    private final Path storageFile;

    private final List<SmartSession> sessions = new ArrayList<>();
    private final List<ReviewComment> reviews = new ArrayList<>();
    private final ConcurrentHashMap<String, CopyOnWriteArrayList<CompletableFuture<Void>>> waiters = new ConcurrentHashMap<>();

    public SmartSessionService(
            ObjectMapper objectMapper,
            SettingsService settingsService,
            RepoEventsWebSocketHandler wsHandler
    ) {
        this.objectMapper = objectMapper;
        this.wsHandler = wsHandler;
        this.storageFile = settingsService.getConfigDir().resolve("smart-sessions.json");
    }

    @PostConstruct
    public synchronized void load() {
        if (!Files.exists(storageFile)) {
            return;
        }
        try {
            SmartSessionState state = objectMapper.readValue(storageFile.toFile(), SmartSessionState.class);
            if (state.sessions() != null) {
                sessions.clear();
                sessions.addAll(state.sessions());
            }
            if (state.reviews() != null) {
                reviews.clear();
                reviews.addAll(state.reviews());
            }
        } catch (IOException ignored) {
        }
    }

    private synchronized void persist() {
        try {
            Files.createDirectories(storageFile.getParent());
            objectMapper.writerWithDefaultPrettyPrinter()
                    .writeValue(storageFile.toFile(), new SmartSessionState(List.copyOf(sessions), List.copyOf(reviews)));
        } catch (IOException ignored) {
        }
    }

    public synchronized SmartSession createSession(String repoId, String repoPath, String title) {
        String id = "s-" + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        String now = Instant.now().toString();
        String resolvedTitle = (title != null && !title.isBlank())
                ? title.trim()
                : deriveRepoName(repoPath) + " (" + id + ")";
        SmartSession session = new SmartSession(
                id,
                resolvedTitle,
                repoId == null ? "" : repoId,
                repoPath == null ? "" : repoPath,
                null,
                null,
                null,
                now,
                now
        );
        sessions.add(session);
        persist();
        return session;
    }

    public synchronized List<SmartSessionSummary> listSessions(String repoPath) {
        return sessions.stream()
                .filter(s -> repoPath == null || repoPath.isBlank() || repoPath.equals(s.repoPath()))
                .sorted(Comparator.comparing(SmartSession::updatedAt).reversed())
                .map(s -> {
                    long total = reviews.stream().filter(r -> r.sessionId().equals(s.id())).count();
                    long open = reviews.stream().filter(r -> r.sessionId().equals(s.id()) && "open".equals(r.status())).count();
                    return new SmartSessionSummary(
                            s.id(), s.title(), s.repoId(), s.repoPath(),
                            s.activeFile(), s.activeLine(), s.activeSide(),
                            open, total, s.createdAt(), s.updatedAt()
                    );
                })
                .toList();
    }

    public synchronized SmartSession getSession(String sessionId) {
        return findSession(sessionId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Session not found: " + sessionId));
    }

    public synchronized SmartSession updateSessionContext(
            String sessionId,
            String activeFile,
            Integer activeLine,
            String activeSide,
            boolean broadcastFocus
    ) {
        SmartSession existing = getSession(sessionId);
        String now = Instant.now().toString();
        SmartSession updated = new SmartSession(
                existing.id(),
                existing.title(),
                existing.repoId(),
                existing.repoPath(),
                activeFile != null ? activeFile : existing.activeFile(),
                activeLine != null ? activeLine : existing.activeLine(),
                activeSide != null ? activeSide : existing.activeSide(),
                existing.createdAt(),
                now
        );
        replaceSession(updated);
        persist();
        if (broadcastFocus && activeFile != null && !activeFile.isBlank()) {
            wsHandler.broadcastSessionFocus(sessionId, activeFile, activeLine, activeSide);
        }
        return updated;
    }

    public synchronized List<ReviewComment> listReviews(String sessionId, String status, String filePath) {
        getSession(sessionId);
        return reviews.stream()
                .filter(r -> r.sessionId().equals(sessionId))
                .filter(r -> status == null || status.isBlank() || "all".equalsIgnoreCase(status) || status.equalsIgnoreCase(r.status()))
                .filter(r -> filePath == null || filePath.isBlank() || filePath.equals(r.filePath()))
                .sorted(Comparator.comparing(ReviewComment::createdAt))
                .toList();
    }

    public synchronized ReviewComment addReview(
            String sessionId,
            String repoPath,
            String filePath,
            Integer line,
            Integer endLine,
            String side,
            String commitSha,
            String hunkHeader,
            String codeSnippet,
            String author,
            String text
    ) {
        SmartSession session = getSession(sessionId);
        if (text == null || text.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Comment text is required");
        }
        String now = Instant.now().toString();
        String id = "r-" + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        Integer normalizedEnd = (line != null && endLine != null && endLine > line) ? endLine : null;
        String resolvedRepoPath = (repoPath != null && !repoPath.isBlank()) ? repoPath : session.repoPath();
        ReviewComment comment = new ReviewComment(
                id,
                sessionId,
                resolvedRepoPath,
                filePath == null ? "" : filePath,
                line,
                normalizedEnd,
                (side == null || side.isBlank()) ? "unstaged" : side,
                commitSha,
                hunkHeader,
                codeSnippet,
                (author == null || author.isBlank()) ? "user" : author,
                text.trim(),
                "open",
                new ArrayList<>(),
                now,
                now
        );
        reviews.add(comment);
        touchSession(sessionId, now);
        persist();
        wsHandler.broadcastSessionUpdated(sessionId);
        notifyWaiters(sessionId);
        return comment;
    }

    public synchronized ReviewComment getReview(String reviewId) {
        return findReview(reviewId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Review comment not found: " + reviewId));
    }

    public synchronized ReviewComment replyToReview(String reviewId, String author, String message, boolean resolve) {
        if (message == null || message.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Reply message is required");
        }
        ReviewComment existing = getReview(reviewId);
        String now = Instant.now().toString();
        List<ReviewReply> nextReplies = new ArrayList<>(existing.replies() == null ? List.of() : existing.replies());
        nextReplies.add(new ReviewReply(
                "rep-" + UUID.randomUUID().toString().replace("-", "").substring(0, 8),
                (author == null || author.isBlank()) ? "agent" : author,
                message.trim(),
                now
        ));
        ReviewComment updated = new ReviewComment(
                existing.id(),
                existing.sessionId(),
                existing.repoPath(),
                existing.filePath(),
                existing.line(),
                existing.endLine(),
                existing.side(),
                existing.commitSha(),
                existing.hunkHeader(),
                existing.codeSnippet(),
                existing.author(),
                existing.text(),
                resolve ? "resolved" : existing.status(),
                nextReplies,
                existing.createdAt(),
                now
        );
        replaceReview(updated);
        touchSession(existing.sessionId(), now);
        persist();
        wsHandler.broadcastSessionUpdated(existing.sessionId());
        if (!"agent".equalsIgnoreCase(author)) {
            notifyWaiters(existing.sessionId());
        }
        return updated;
    }

    public synchronized ReviewComment updateReview(String reviewId, String status, String text) {
        ReviewComment existing = getReview(reviewId);
        String now = Instant.now().toString();
        String nextStatus = (status != null && (status.equals("open") || status.equals("resolved")))
                ? status
                : existing.status();
        String nextText = (text != null && !text.isBlank()) ? text.trim() : existing.text();
        ReviewComment updated = new ReviewComment(
                existing.id(),
                existing.sessionId(),
                existing.repoPath(),
                existing.filePath(),
                existing.line(),
                existing.endLine(),
                existing.side(),
                existing.commitSha(),
                existing.hunkHeader(),
                existing.codeSnippet(),
                existing.author(),
                nextText,
                nextStatus,
                existing.replies(),
                existing.createdAt(),
                now
        );
        replaceReview(updated);
        touchSession(existing.sessionId(), now);
        persist();
        wsHandler.broadcastSessionUpdated(existing.sessionId());
        if ("open".equals(nextStatus)) {
            notifyWaiters(existing.sessionId());
        }
        return updated;
    }

    public List<ReviewComment> waitForReviews(String sessionId, String afterTimestamp, int timeoutSeconds) {
        int clampedTimeout = Math.max(1, Math.min(120, timeoutSeconds));
        CompletableFuture<Void> future = new CompletableFuture<>();
        List<ReviewComment> immediate = checkAndRegisterWaiter(sessionId, afterTimestamp, future);
        if (!immediate.isEmpty()) {
            return immediate;
        }
        try {
            future.get(clampedTimeout, TimeUnit.SECONDS);
        } catch (TimeoutException | InterruptedException ignored) {
            if (Thread.currentThread().isInterrupted()) {
                Thread.currentThread().interrupt();
            }
        } catch (Exception ignored) {
        } finally {
            CopyOnWriteArrayList<CompletableFuture<Void>> list = waiters.get(sessionId);
            if (list != null) {
                list.remove(future);
            }
        }
        return findMatchingOpenReviews(sessionId, afterTimestamp);
    }

    private synchronized List<ReviewComment> checkAndRegisterWaiter(
            String sessionId,
            String afterTimestamp,
            CompletableFuture<Void> future
    ) {
        List<ReviewComment> existing = findMatchingOpenReviews(sessionId, afterTimestamp);
        if (!existing.isEmpty()) {
            return existing;
        }
        waiters.computeIfAbsent(sessionId, k -> new CopyOnWriteArrayList<>()).add(future);
        return List.of();
    }

    private synchronized List<ReviewComment> findMatchingOpenReviews(String sessionId, String afterTimestamp) {
        getSession(sessionId);
        return reviews.stream()
                .filter(r -> r.sessionId().equals(sessionId))
                .filter(r -> "open".equalsIgnoreCase(r.status()))
                .filter(r -> afterTimestamp == null || afterTimestamp.isBlank()
                        || r.updatedAt().compareTo(afterTimestamp) > 0)
                .sorted(Comparator.comparing(ReviewComment::createdAt))
                .toList();
    }

    private void notifyWaiters(String sessionId) {
        CopyOnWriteArrayList<CompletableFuture<Void>> list = waiters.remove(sessionId);
        if (list != null) {
            for (CompletableFuture<Void> f : list) {
                f.complete(null);
            }
        }
    }

    public synchronized void deleteReview(String reviewId) {
        ReviewComment existing = getReview(reviewId);
        reviews.removeIf(r -> r.id().equals(reviewId));
        touchSession(existing.sessionId(), Instant.now().toString());
        persist();
        wsHandler.broadcastSessionUpdated(existing.sessionId());
    }

    public synchronized int clearSessionReviews(String sessionId, String scope) {
        getSession(sessionId);
        boolean clearAll = "all".equalsIgnoreCase(scope);
        int before = reviews.size();
        reviews.removeIf(r -> r.sessionId().equals(sessionId)
                && (clearAll || "resolved".equalsIgnoreCase(r.status())));
        int removed = before - reviews.size();
        if (removed > 0) {
            touchSession(sessionId, Instant.now().toString());
            persist();
            wsHandler.broadcastSessionUpdated(sessionId);
        }
        return removed;
    }

    public synchronized void deleteSession(String sessionId) {
        getSession(sessionId);
        sessions.removeIf(s -> s.id().equals(sessionId));
        reviews.removeIf(r -> r.sessionId().equals(sessionId));
        persist();
        wsHandler.broadcastSessionUpdated(sessionId);
    }

    private Optional<SmartSession> findSession(String id) {
        return sessions.stream().filter(s -> s.id().equals(id)).findFirst();
    }

    private Optional<ReviewComment> findReview(String id) {
        return reviews.stream().filter(r -> r.id().equals(id)).findFirst();
    }

    private void replaceSession(SmartSession updated) {
        for (int i = 0; i < sessions.size(); i++) {
            if (sessions.get(i).id().equals(updated.id())) {
                sessions.set(i, updated);
                return;
            }
        }
    }

    private void replaceReview(ReviewComment updated) {
        for (int i = 0; i < reviews.size(); i++) {
            if (reviews.get(i).id().equals(updated.id())) {
                reviews.set(i, updated);
                return;
            }
        }
    }

    private void touchSession(String sessionId, String now) {
        findSession(sessionId).ifPresent(s -> replaceSession(new SmartSession(
                s.id(), s.title(), s.repoId(), s.repoPath(),
                s.activeFile(), s.activeLine(), s.activeSide(),
                s.createdAt(), now
        )));
    }

    private String deriveRepoName(String repoPath) {
        if (repoPath == null || repoPath.isBlank()) return "Smart Session";
        String normalized = repoPath.replace('\\', '/').replaceAll("/+$", "");
        int idx = normalized.lastIndexOf('/');
        return idx >= 0 ? normalized.substring(idx + 1) : normalized;
    }
}
