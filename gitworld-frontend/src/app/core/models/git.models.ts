export interface RepoTab {
  id: string;
  name: string;
  path: string;
  currentBranch: string;
  dirty: boolean;
}

export interface RecentRepo {
  name: string;
  path: string;
}

export interface WorkspaceSnapshot {
  tabs: RepoTab[];
  activeTabId: string | null;
  recentRepos: RecentRepo[];
}

export interface RefBadge {
  name: string;
  fullName: string;
  type: 'LOCAL_BRANCH' | 'REMOTE_BRANCH' | 'TAG' | 'HEAD';
  head: boolean;
}

export interface GraphEdge {
  fromSha: string;
  toSha: string;
  fromLane: number;
  toLane: number;
  color: string;
}

export interface PassingLane {
  lane: number;
  color: string;
}

export interface CommitNode {
  sha: string;
  shortSha: string;
  message: string;
  fullMessage: string;
  authorName: string;
  authorEmail: string;
  timestamp: number;
  parentIds: string[];
  lane: number;
  color: string;
  refs: RefBadge[];
  incomingEdges: GraphEdge[];
  passingLanes: PassingLane[];
  edges: GraphEdge[];
}

export interface GraphResponse {
  commits: CommitNode[];
  hasMore: boolean;
  wipCount: number;
  headSha: string | null;
}

export interface FileStatus {
  path: string;
  oldPath?: string | null;
  changeType: 'MODIFIED' | 'ADDED' | 'DELETED' | 'RENAMED' | 'UNTRACKED' | 'CONFLICT' | 'MODIFY' | 'ADD' | 'DELETE' | 'RENAME';
  staged: boolean;
}

export interface StatusResponse {
  currentBranch: string;
  unstaged: FileStatus[];
  staged: FileStatus[];
  ahead: number;
  behind: number;
  inProgressOp?: 'MERGE' | 'REBASE' | 'CHERRY_PICK' | 'REVERT' | null;
}

export interface CommitDetails {
  sha: string;
  fullMessage: string;
  authorName: string;
  authorEmail: string;
  timestamp: number;
  parentIds: string[];
  files: FileStatus[];
}

export interface BranchInfo {
  name: string;
  fullName: string;
  targetSha: string;
  current: boolean;
  upstream?: string | null;
  ahead: number;
  behind: number;
}

export interface RemoteInfo {
  name: string;
  fetchUrl: string;
  pushUrl: string;
  branches: BranchInfo[];
}

export interface TagInfo {
  name: string;
  fullName: string;
  targetSha: string;
  annotated: boolean;
  message?: string | null;
}

export interface StashInfo {
  index: number;
  id: string;
  message: string;
  timestamp: number;
}

export interface RefsResponse {
  currentBranch: string;
  localBranches: BranchInfo[];
  remotes: RemoteInfo[];
  tags: TagInfo[];
  stashes: StashInfo[];
}

export interface GitCommandResult {
  success: boolean;
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface DiffResponse {
  path: string;
  content: string;
}

export interface ConflictFile {
  path: string;
  oursLabel: string;
  theirsLabel: string;
  baseContent: string;
  oursContent: string;
  theirsContent: string;
  workingContent: string;
  oursDeleted?: boolean;
  theirsDeleted?: boolean;
}

export interface GitProfile {
  id: string;
  label: string;
  githubUser: string;
  githubConnected: boolean;
  sshKeyPath: string;
}

export interface AppSettings {
  defaultPullMode: string;
  activeProfileId: string | null;
  profiles: GitProfile[];
  sshKeyPath: string;
  githubClientId: string;
  githubUser: string;
  githubConnected: boolean;
  aiCommand?: string;
  theme?: 'dark' | 'light' | 'system';
  graphMode?: 'compact' | 'full';
}

export interface TerminalTab {
  id: string;
  repoId: string;
  title: string;
  isAi: boolean;
  initialCommand?: string;
}

export interface CommitSearchHit {
  sha: string;
  shortSha: string;
  message: string;
  authorName: string;
  timestamp: number;
}

export interface BlameLine {
  line: number;
  sha: string;
  shortSha: string;
  author: string;
  authorEmail: string;
  authorTime: number;
  summary: string;
}

export interface CommitSearchResponse {
  query: string;
  totalMatches: number;
  hits: CommitSearchHit[];
}

export interface QuickLink {
  id: string;
  name: string;
  url: string;
}

export interface ReviewReply {
  id: string;
  author: string;
  message: string;
  createdAt: string;
}

export interface ReviewComment {
  id: string;
  sessionId: string;
  repoPath: string;
  filePath: string;
  line?: number | null;
  endLine?: number | null;
  side: string;
  commitSha?: string | null;
  hunkHeader?: string | null;
  codeSnippet?: string | null;
  author: string;
  text: string;
  status: 'open' | 'resolved';
  replies: ReviewReply[];
  createdAt: string;
  updatedAt: string;
}

export interface SmartSession {
  id: string;
  title: string;
  repoId: string;
  repoPath: string;
  activeFile?: string | null;
  activeLine?: number | null;
  activeSide?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SmartSessionSummary extends SmartSession {
  openCount: number;
  totalCount: number;
}

export interface SymbolMatch {
  path: string;
  line: number;
  kind: 'definition' | 'file' | 'usage';
  preview: string;
}
