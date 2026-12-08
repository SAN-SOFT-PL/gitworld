package com.gitworld.api.dto;

import java.util.List;

public final class GitDtos {
    private GitDtos() {}

    public record RepoTabDto(String id, String name, String path, String currentBranch, boolean dirty) {}

    public record OpenTabRequest(String path) {}

    public record CloneRepoRequest(String url, String parentDir, String folderName) {}

    public record RefBadgeDto(String name, String fullName, String type, boolean head) {}

    public record GraphEdgeDto(String fromSha, String toSha, int fromLane, int toLane, String color) {}

    public record PassingLaneDto(int lane, String color) {}

    public record CommitNodeDto(
            String sha,
            String shortSha,
            String message,
            String fullMessage,
            String authorName,
            String authorEmail,
            long timestamp,
            List<String> parentIds,
            int lane,
            String color,
            List<RefBadgeDto> refs,
            List<GraphEdgeDto> incomingEdges,
            List<PassingLaneDto> passingLanes,
            List<GraphEdgeDto> edges
    ) {}

    public record GraphResponseDto(List<CommitNodeDto> commits, boolean hasMore, int wipCount, String headSha) {}

    public record FileStatusDto(String path, String oldPath, String changeType, boolean staged) {}

    public record StatusResponseDto(
            String currentBranch,
            List<FileStatusDto> unstaged,
            List<FileStatusDto> staged,
            int ahead,
            int behind,
            String inProgressOp
    ) {}

    public record CommitDetailsDto(
            String sha,
            String fullMessage,
            String authorName,
            String authorEmail,
            long timestamp,
            List<String> parentIds,
            List<FileStatusDto> files
    ) {}

    public record BranchDto(
            String name,
            String fullName,
            String targetSha,
            boolean current,
            String upstream,
            int ahead,
            int behind
    ) {}

    public record RemoteDto(String name, String fetchUrl, String pushUrl, List<BranchDto> branches) {}

    public record TagDto(String name, String fullName, String targetSha, boolean annotated, String message) {}

    public record StashDto(int index, String id, String message, long timestamp) {}

    public record RefsResponseDto(
            String currentBranch,
            List<BranchDto> localBranches,
            List<RemoteDto> remotes,
            List<TagDto> tags,
            List<StashDto> stashes
    ) {}

    public record CommitRequest(String message, boolean amend) {}

    public record GitCommandResult(boolean success, String stdout, String stderr, int exitCode) {}

    public record CreateBranchRequest(String name, String startPoint, boolean checkout) {}

    public record RemoteRequest(String name, String url) {}

    public record TagRequest(String name, String targetSha, String message) {}

    public record PathsRequest(List<String> paths) {}

    public record BranchActionRequest(String branchName) {}

    public record RenameBranchRequest(String oldName, String newName) {}

    public record CheckoutRemoteRequest(String branchName, String newLocalName, boolean resetLocal) {}

    public record CommitActionRequest(String sha, String mode, boolean noCommit) {}

    public record StashRequest(String message, boolean includeUntracked) {}

    public record DiffResponseDto(String path, String content) {}

    public record ConflictFileDto(
            String path,
            String oursLabel,
            String theirsLabel,
            String baseContent,
            String oursContent,
            String theirsContent,
            String workingContent,
            boolean oursDeleted,
            boolean theirsDeleted
    ) {}

    public record CommitSearchHitDto(
            String sha,
            String shortSha,
            String message,
            String authorName,
            long timestamp
    ) {}

    public record CommitSearchResponseDto(
            String query,
            int totalMatches,
            List<CommitSearchHitDto> hits
    ) {}
}
