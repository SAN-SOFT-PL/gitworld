package com.gitworld.git;

import com.gitworld.api.dto.GitDtos.CommitNodeDto;
import com.gitworld.api.dto.GitDtos.GraphEdgeDto;
import com.gitworld.api.dto.GitDtos.GraphResponseDto;
import com.gitworld.api.dto.GitDtos.PassingLaneDto;
import com.gitworld.api.dto.GitDtos.RefBadgeDto;
import org.eclipse.jgit.lib.Constants;
import org.eclipse.jgit.lib.ObjectId;
import org.eclipse.jgit.lib.Ref;
import org.eclipse.jgit.lib.Repository;
import org.eclipse.jgit.revwalk.RevCommit;
import org.eclipse.jgit.revwalk.RevSort;
import org.eclipse.jgit.revwalk.RevWalk;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Walks repository commits across all refs and assigns continuous visual lane
 * indices, passing-through lines, incoming curves, and outgoing parent edges.
 */
@Component
public class GraphLayoutBuilder {

    private static final List<String> LANE_COLORS = List.of(
            "#4ec9b0", "#569cd6", "#c586c0", "#dcdcaa",
            "#ce9178", "#4fc1ff", "#b5cea8", "#f44747"
    );

    private record LaneSlot(String sha, String color) {}

    public GraphResponseDto buildGraph(Repository repo, int skip, int limit, int wipCount) throws IOException {
        return buildGraph(repo, skip, limit, wipCount, false);
    }

    public GraphResponseDto buildGraph(Repository repo, int skip, int limit, int wipCount, boolean fullMode) throws IOException {
        Map<String, List<RefBadgeDto>> refsBySha = collectRefsBySha(repo);
        ObjectId headId = repo.resolve(Constants.HEAD);
        String headSha = headId != null ? headId.getName() : null;

        List<RevCommit> commits = new ArrayList<>();
        boolean hasMore = false;

        try (RevWalk walk = new RevWalk(repo)) {
            walk.sort(RevSort.COMMIT_TIME_DESC);
            walk.sort(RevSort.TOPO, true);

            for (Ref ref : repo.getRefDatabase().getRefs()) {
                if (ref.getObjectId() == null) continue;
                try {
                    Ref peeled = repo.getRefDatabase().peel(ref);
                    ObjectId oid = peeled.getPeeledObjectId() != null ? peeled.getPeeledObjectId() : peeled.getObjectId();
                    RevCommit c = walk.parseCommit(oid);
                    walk.markStart(c);
                } catch (Exception ignored) {
                }
            }

            int index = 0;
            for (RevCommit commit : walk) {
                if (index < skip) {
                    index++;
                    continue;
                }
                if (commits.size() >= limit) {
                    hasMore = true;
                    break;
                }
                commits.add(commit);
                index++;
            }
        }

        List<LaneSlot> activeLanes = new ArrayList<>();
        List<CommitNodeDto> nodes = new ArrayList<>(commits.size());
        int colorSeq = 0;

        for (RevCommit commit : commits) {
            String sha = commit.getId().getName();
            int lane = indexOfSha(activeLanes, sha);
            String color;
            if (lane == -1) {
                lane = firstFreeLane(activeLanes);
                color = fullMode ? LANE_COLORS.get((colorSeq++) % LANE_COLORS.size()) : colorForLane(lane);
                setLane(activeLanes, lane, null);
            } else {
                color = activeLanes.get(lane).color();
            }

            List<GraphEdgeDto> incomingEdges = new ArrayList<>();
            List<PassingLaneDto> passingLanes = new ArrayList<>();

            for (int l = 0; l < activeLanes.size(); l++) {
                LaneSlot slot = activeLanes.get(l);
                if (slot == null) continue;
                if (slot.sha().equals(sha)) {
                    incomingEdges.add(new GraphEdgeDto(sha, sha, l, lane, slot.color()));
                    activeLanes.set(l, null);
                } else {
                    passingLanes.add(new PassingLaneDto(l, slot.color()));
                }
            }

            List<String> parentIds = new ArrayList<>(commit.getParentCount());
            for (RevCommit parent : commit.getParents()) {
                parentIds.add(parent.getId().getName());
            }

            List<GraphEdgeDto> outgoingEdges = new ArrayList<>();
            for (int pIdx = 0; pIdx < parentIds.size(); pIdx++) {
                String parentSha = parentIds.get(pIdx);
                if (fullMode && pIdx == 0 && (lane >= activeLanes.size() || activeLanes.get(lane) == null)) {
                    setLane(activeLanes, lane, new LaneSlot(parentSha, color));
                    outgoingEdges.add(new GraphEdgeDto(sha, parentSha, lane, lane, color));
                    continue;
                }
                int targetLane = indexOfSha(activeLanes, parentSha);
                String edgeColor;
                if (targetLane == -1) {
                    String targetColor;
                    if (pIdx == 0 && (lane >= activeLanes.size() || activeLanes.get(lane) == null)) {
                        targetLane = lane;
                        targetColor = color;
                    } else {
                        targetLane = firstFreeLane(activeLanes);
                        targetColor = fullMode ? LANE_COLORS.get((colorSeq++) % LANE_COLORS.size()) : colorForLane(targetLane);
                    }
                    setLane(activeLanes, targetLane, new LaneSlot(parentSha, targetColor));
                    edgeColor = targetColor;
                } else {
                    edgeColor = fullMode ? color : activeLanes.get(targetLane).color();
                }
                outgoingEdges.add(new GraphEdgeDto(sha, parentSha, lane, targetLane, edgeColor));
            }

            while (!activeLanes.isEmpty() && activeLanes.get(activeLanes.size() - 1) == null) {
                activeLanes.remove(activeLanes.size() - 1);
            }

            nodes.add(new CommitNodeDto(
                    sha,
                    sha.substring(0, 7),
                    commit.getShortMessage(),
                    commit.getFullMessage(),
                    commit.getAuthorIdent().getName(),
                    commit.getAuthorIdent().getEmailAddress(),
                    commit.getCommitTime() * 1000L,
                    parentIds,
                    lane,
                    color,
                    refsBySha.getOrDefault(sha, List.of()),
                    incomingEdges,
                    passingLanes,
                    outgoingEdges
            ));
        }

        return new GraphResponseDto(nodes, hasMore, wipCount, headSha);
    }

    private String colorForLane(int lane) {
        return LANE_COLORS.get(lane % LANE_COLORS.size());
    }

    private int indexOfSha(List<LaneSlot> lanes, String sha) {
        for (int i = 0; i < lanes.size(); i++) {
            LaneSlot slot = lanes.get(i);
            if (slot != null && slot.sha().equals(sha)) {
                return i;
            }
        }
        return -1;
    }

    private void setLane(List<LaneSlot> lanes, int index, LaneSlot slot) {
        while (lanes.size() <= index) {
            lanes.add(null);
        }
        lanes.set(index, slot);
    }

    private int firstFreeLane(List<LaneSlot> lanes) {
        for (int i = 0; i < lanes.size(); i++) {
            if (lanes.get(i) == null) {
                return i;
            }
        }
        return lanes.size();
    }

    private Map<String, List<RefBadgeDto>> collectRefsBySha(Repository repo) throws IOException {
        Map<String, List<RefBadgeDto>> map = new HashMap<>();
        String headTarget = null;
        Ref headRef = repo.exactRef(Constants.HEAD);
        if (headRef != null) {
            if (headRef.isSymbolic()) {
                headTarget = headRef.getTarget().getName();
            } else if (headRef.getObjectId() != null) {
                map.computeIfAbsent(headRef.getObjectId().getName(), k -> new ArrayList<>())
                        .add(new RefBadgeDto("HEAD (detached)", "HEAD", "HEAD", true));
            }
        }

        for (Ref ref : repo.getRefDatabase().getRefs()) {
            String fullName = ref.getName();
            if (fullName.equals(Constants.HEAD) || fullName.equals("refs/stash") || fullName.endsWith("/HEAD")) {
                continue;
            }
            Ref peeled = repo.getRefDatabase().peel(ref);
            ObjectId id = peeled.getPeeledObjectId() != null ? peeled.getPeeledObjectId() : peeled.getObjectId();
            if (id == null) continue;

            String sha = id.getName();
            String type;
            String shortName;
            if (fullName.startsWith(Constants.R_HEADS)) {
                type = "LOCAL_BRANCH";
                shortName = fullName.substring(Constants.R_HEADS.length());
            } else if (fullName.startsWith(Constants.R_REMOTES)) {
                type = "REMOTE_BRANCH";
                shortName = fullName.substring(Constants.R_REMOTES.length());
            } else if (fullName.startsWith(Constants.R_TAGS)) {
                type = "TAG";
                shortName = fullName.substring(Constants.R_TAGS.length());
            } else {
                continue;
            }

            boolean isHead = fullName.equals(headTarget);
            map.computeIfAbsent(sha, k -> new ArrayList<>())
                    .add(new RefBadgeDto(shortName, fullName, type, isHead));
        }
        return map;
    }
}
