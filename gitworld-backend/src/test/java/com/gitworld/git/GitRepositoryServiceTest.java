package com.gitworld.git;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gitworld.api.dto.GitDtos.*;
import com.gitworld.workspace.WorkspaceService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class GitRepositoryServiceTest {

    @TempDir
    Path tempDir;

    @Test
    void shouldInspectGraphStageCommitAmendAndRefs() throws Exception {
        GitCliExecutor cli = new GitCliExecutor();
        Path repoDir = tempDir.resolve("sample-repo");
        Files.createDirectories(repoDir);

        assertTrue(cli.run(repoDir, "init", "-b", "main").success());
        assertTrue(cli.run(repoDir, "config", "user.name", "Test User").success());
        assertTrue(cli.run(repoDir, "config", "user.email", "test@example.com").success());

        Files.writeString(repoDir.resolve("README.md"), "# Hello GitWorld\n");
        assertTrue(cli.run(repoDir, "add", "README.md").success());
        assertTrue(cli.run(repoDir, "commit", "-m", "Initial commit").success());

        WorkspaceService workspaceService = new WorkspaceService(
                new ObjectMapper(),
                tempDir.resolve("test-workspace.json")
        );
        RepoTabDto tab = workspaceService.openRepository(repoDir.toString());

        GitRepositoryService gitService = new GitRepositoryService(
                workspaceService,
                new GraphLayoutBuilder(),
                cli
        );

        // Modify file -> check unstaged -> stage -> commit -> amend -> last message
        Files.writeString(repoDir.resolve("README.md"), "# Hello GitWorld v2\n");
        StatusResponseDto status = gitService.getStatus(tab.id());
        assertEquals("main", status.currentBranch());
        assertEquals(1, status.unstaged().size());
        assertEquals(0, status.staged().size());

        assertTrue(gitService.stage(tab.id(), List.of("README.md")).success());
        StatusResponseDto stagedStatus = gitService.getStatus(tab.id());
        assertEquals(0, stagedStatus.unstaged().size());
        assertEquals(1, stagedStatus.staged().size());

        assertTrue(gitService.commit(tab.id(), "Second commit", false).success());
        assertEquals("Second commit", gitService.getLastCommitMessage(tab.id()));

        assertTrue(gitService.commit(tab.id(), "Second commit amended", true).success());
        assertEquals("Second commit amended", gitService.getLastCommitMessage(tab.id()));

        // Create branch and tag
        assertTrue(gitService.createBranch(tab.id(), "feature/ui", "HEAD", false).success());
        assertTrue(gitService.createTag(tab.id(), "v0.1.0", "HEAD", "First release").success());

        RefsResponseDto refs = gitService.getRefs(tab.id());
        assertEquals(2, refs.localBranches().size());
        assertEquals(1, refs.tags().size());
        assertEquals("v0.1.0", refs.tags().get(0).name());

        GraphResponseDto graph = gitService.getGraph(tab.id(), 0, 50);
        assertEquals(2, graph.commits().size());
        assertEquals("Second commit amended", graph.commits().get(0).message());

        CommitDetailsDto details = gitService.getCommitDetails(tab.id(), graph.commits().get(0).sha());
        assertEquals(1, details.files().size());
        assertEquals("README.md", details.files().get(0).path());
    }
}
