package com.gitworld.api;

import com.gitworld.workspace.SmartSessionService;
import com.gitworld.workspace.SmartSessionService.ReviewComment;
import com.gitworld.workspace.SmartSessionService.SmartSession;
import com.gitworld.workspace.SmartSessionService.SmartSessionSummary;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class SmartSessionController {

    public record CreateSessionRequest(String repoId, String repoPath, String title) {}
    public record UpdateContextRequest(String activeFile, Integer activeLine, String activeSide, Boolean broadcastFocus) {}
    public record CreateReviewRequest(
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
    ) {}
    public record ReplyReviewRequest(String author, String message, Boolean resolve) {}
    public record UpdateReviewRequest(String status, String text) {}

    private final SmartSessionService sessionService;
    private final String configuredMcpPath;

    public SmartSessionController(
            SmartSessionService sessionService,
            @Value("${gitworld.mcp.path:}") String configuredMcpPath
    ) {
        this.sessionService = sessionService;
        this.configuredMcpPath = configuredMcpPath == null ? "" : configuredMcpPath.trim();
    }

    @GetMapping("/sessions")
    public List<SmartSessionSummary> listSessions(@RequestParam(required = false) String repoPath) {
        return sessionService.listSessions(repoPath);
    }

    @PostMapping("/sessions")
    public SmartSession createSession(@RequestBody(required = false) CreateSessionRequest req) {
        String repoId = req == null ? "" : req.repoId();
        String repoPath = req == null ? "" : req.repoPath();
        String title = req == null ? null : req.title();
        return sessionService.createSession(repoId, repoPath, title);
    }

    @GetMapping("/sessions/{sessionId}")
    public Map<String, Object> getSession(@PathVariable String sessionId) {
        SmartSession session = sessionService.getSession(sessionId);
        List<ReviewComment> reviews = sessionService.listReviews(sessionId, "all", null);
        return Map.of("session", session, "reviews", reviews);
    }

    @DeleteMapping("/sessions/{sessionId}")
    public Map<String, Boolean> deleteSession(@PathVariable String sessionId) {
        sessionService.deleteSession(sessionId);
        return Map.of("deleted", true);
    }

    @GetMapping("/mcp-info")
    public Map<String, Object> getMcpInfo() {
        String resolved = resolveMcpScriptPath();
        return Map.of(
                "command", "node",
                "args", List.of(resolved),
                "mcpPath", resolved
        );
    }

    private String resolveMcpScriptPath() {
        if (!configuredMcpPath.isEmpty()) {
            java.nio.file.Path configured = java.nio.file.Paths.get(configuredMcpPath).toAbsolutePath().normalize();
            if (java.nio.file.Files.exists(configured)) {
                return configured.toString();
            }
        }
        List<java.nio.file.Path> candidates = List.of(
                java.nio.file.Paths.get("resources", "mcp", "index.mjs"),
                java.nio.file.Paths.get("..", "mcp", "index.mjs"),
                java.nio.file.Paths.get("gitworld-mcp", "index.mjs"),
                java.nio.file.Paths.get("..", "gitworld-mcp", "index.mjs"),
                java.nio.file.Paths.get(System.getProperty("user.home"), "projects", "gitworld", "gitworld-mcp", "index.mjs")
        );
        for (java.nio.file.Path p : candidates) {
            java.nio.file.Path abs = p.toAbsolutePath().normalize();
            if (java.nio.file.Files.exists(abs)) {
                return abs.toString();
            }
        }
        return candidates.get(0).toAbsolutePath().normalize().toString();
    }

    @PatchMapping("/sessions/{sessionId}/context")
    public SmartSession updateContext(@PathVariable String sessionId, @RequestBody UpdateContextRequest req) {
        boolean broadcast = Boolean.TRUE.equals(req.broadcastFocus());
        return sessionService.updateSessionContext(
                sessionId,
                req.activeFile(),
                req.activeLine(),
                req.activeSide(),
                broadcast
        );
    }

    @GetMapping("/sessions/{sessionId}/reviews")
    public List<ReviewComment> listReviews(
            @PathVariable String sessionId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String filePath
    ) {
        return sessionService.listReviews(sessionId, status, filePath);
    }

    @GetMapping("/sessions/{sessionId}/wait")
    public Map<String, Object> waitForReviews(
            @PathVariable String sessionId,
            @RequestParam(required = false) String after,
            @RequestParam(defaultValue = "55") int timeoutSeconds
    ) {
        List<ReviewComment> reviews = sessionService.waitForReviews(sessionId, after, timeoutSeconds);
        return Map.of(
                "sessionId", sessionId,
                "timedOut", reviews.isEmpty(),
                "reviews", reviews,
                "serverTime", java.time.Instant.now().toString()
        );
    }

    @PostMapping("/sessions/{sessionId}/reviews")
    public ReviewComment addReview(@PathVariable String sessionId, @RequestBody CreateReviewRequest req) {
        return sessionService.addReview(
                sessionId,
                req.repoPath(),
                req.filePath(),
                req.line(),
                req.endLine(),
                req.side(),
                req.commitSha(),
                req.hunkHeader(),
                req.codeSnippet(),
                req.author(),
                req.text()
        );
    }

    @GetMapping("/reviews/{reviewId}")
    public ReviewComment getReview(@PathVariable String reviewId) {
        return sessionService.getReview(reviewId);
    }

    @PostMapping("/reviews/{reviewId}/reply")
    public ReviewComment replyToReview(@PathVariable String reviewId, @RequestBody ReplyReviewRequest req) {
        return sessionService.replyToReview(
                reviewId,
                req.author(),
                req.message(),
                Boolean.TRUE.equals(req.resolve())
        );
    }

    @PatchMapping("/reviews/{reviewId}")
    public ReviewComment updateReview(@PathVariable String reviewId, @RequestBody UpdateReviewRequest req) {
        return sessionService.updateReview(reviewId, req.status(), req.text());
    }

    @DeleteMapping("/sessions/{sessionId}/reviews")
    public Map<String, Object> clearSessionReviews(
            @PathVariable String sessionId,
            @RequestParam(defaultValue = "resolved") String scope
    ) {
        int removed = sessionService.clearSessionReviews(sessionId, scope);
        return Map.of("deletedCount", removed, "scope", scope);
    }

    @DeleteMapping("/reviews/{reviewId}")
    public Map<String, Boolean> deleteReview(@PathVariable String reviewId) {
        sessionService.deleteReview(reviewId);
        return Map.of("deleted", true);
    }
}
