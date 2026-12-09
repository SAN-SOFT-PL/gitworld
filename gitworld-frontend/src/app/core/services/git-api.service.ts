import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, Subject } from 'rxjs';
import {
  AppSettings,
  BlameLine,
  CommitDetails,
  CommitSearchResponse,
  DiffResponse,
  ConflictFile,
  GitCommandResult,
  GraphResponse,
  QuickLink,
  RefsResponse,
  RepoTab,
  ReviewComment,
  SmartSession,
  SmartSessionSummary,
  StatusResponse,
  SymbolMatch,
  WorkspaceSnapshot
} from '../models/git.models';

declare global {
  interface Window {
    gitworldDesktop?: {
      openDirectoryDialog: () => Promise<string | null>;
      openFileDialog: (defaultSubdir?: string) => Promise<string | null>;
      getConfig: () => Promise<{ token: string; apiBase: string }>;
    };
  }
}

@Injectable({ providedIn: 'root' })
export class GitApiService {
  private token = '';
  private apiBase = '';
  private smartViewFlag = false;
  private sessionIdParam: string | null = null;
  private ws: WebSocket | null = null;
  readonly repoRefresh$ = new Subject<string>();
  readonly cloneProgress$ = new Subject<{ line: string; percent: number | null }>();
  readonly sessionUpdated$ = new Subject<string>();
  readonly sessionFocus$ = new Subject<{ sessionId: string; filePath: string; line?: number; side?: string }>();

  constructor(private http: HttpClient) {}

  async init(): Promise<void> {
    const params = new URLSearchParams(window.location.search);
    this.smartViewFlag = params.get('smartview') === '1';
    this.sessionIdParam = params.get('session');
    if (window.gitworldDesktop) {
      const cfg = await window.gitworldDesktop.getConfig();
      this.token = cfg.token || '';
      this.apiBase = cfg.apiBase || '';
    } else {
      const urlToken = params.get('token');
      if (urlToken) {
        this.token = urlToken;
      }
      if (window.location.port === '4200') {
        this.apiBase = 'http://127.0.0.1:8080';
      }
    }
    this.connectEventsWebSocket();
  }

  isSmartView(): boolean {
    return this.smartViewFlag;
  }

  getSessionId(): string | null {
    return this.sessionIdParam;
  }

  getHttpBaseUrl(): string {
    return this.apiBase || window.location.origin;
  }

  getToken(): string {
    return this.token;
  }

  getWsBaseUrl(): string {
    if (this.apiBase) {
      return this.apiBase.replace(/^http/, 'ws');
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}`;
  }

  private headers(): HttpHeaders {
    return this.token ? new HttpHeaders({ 'X-App-Token': this.token }) : new HttpHeaders();
  }

  private url(path: string): string {
    return `${this.apiBase}${path}`;
  }

  private connectEventsWebSocket(): void {
    const wsUrl = `${this.getWsBaseUrl()}/ws/events${this.token ? '?token=' + encodeURIComponent(this.token) : ''}`;
    try {
      this.ws = new WebSocket(wsUrl);
      this.ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data?.type === 'REFRESH' && data.repoId) {
            this.repoRefresh$.next(data.repoId);
          } else if (data?.type === 'CLONE_PROGRESS') {
            this.cloneProgress$.next({
              line: data.line || '',
              percent: typeof data.percent === 'number' && data.percent >= 0 ? data.percent : null
            });
          } else if (data?.type === 'SESSION_UPDATED' && data.sessionId) {
            this.sessionUpdated$.next(data.sessionId);
          } else if (data?.type === 'SESSION_FOCUS' && data.sessionId && data.filePath) {
            this.sessionFocus$.next({
              sessionId: data.sessionId,
              filePath: data.filePath,
              line: typeof data.line === 'number' ? data.line : undefined,
              side: data.side || undefined
            });
          }
        } catch {
        }
      };
      this.ws.onclose = () => {
        setTimeout(() => this.connectEventsWebSocket(), 3000);
      };
    } catch {
    }
  }

  async pickDirectory(): Promise<string | null> {
    if (window.gitworldDesktop) {
      return window.gitworldDesktop.openDirectoryDialog();
    }
    return null;
  }

  async pickFile(defaultSubdir = '.ssh'): Promise<string | null> {
    if (window.gitworldDesktop?.openFileDialog) {
      return window.gitworldDesktop.openFileDialog(defaultSubdir);
    }
    return null;
  }

  getSettings(): Observable<AppSettings> {
    return this.http.get<AppSettings>(this.url('/api/settings'), { headers: this.headers() });
  }

  updateSettings(settings: Partial<AppSettings>): Observable<AppSettings> {
    return this.http.put<AppSettings>(this.url('/api/settings'), settings, { headers: this.headers() });
  }

  startGithubOAuth(clientId: string): Observable<{
    deviceCode: string;
    userCode: string;
    verificationUri: string;
    expiresIn: number;
    interval: number;
  }> {
    return this.http.post<{
      deviceCode: string;
      userCode: string;
      verificationUri: string;
      expiresIn: number;
      interval: number;
    }>(this.url('/api/oauth/github/start'), { clientId }, { headers: this.headers() });
  }

  pollGithubOAuth(clientId: string, deviceCode: string, profileId?: string, label?: string): Observable<{
    status: 'PENDING' | 'SUCCESS' | 'ERROR';
    error?: string;
    interval?: number;
    settings?: AppSettings;
  }> {
    return this.http.post<{
      status: 'PENDING' | 'SUCCESS' | 'ERROR';
      error?: string;
      interval?: number;
      settings?: AppSettings;
    }>(
      this.url('/api/oauth/github/poll'),
      { clientId, deviceCode, profileId: profileId || null, label: label || null },
      { headers: this.headers() }
    );
  }

  createSshProfile(label: string, sshKeyPath: string): Observable<AppSettings> {
    return this.http.post<AppSettings>(
      this.url('/api/settings/profiles'),
      { label, sshKeyPath },
      { headers: this.headers() }
    );
  }

  updateProfile(profileId: string, label: string, sshKeyPath: string): Observable<AppSettings> {
    return this.http.put<AppSettings>(
      this.url(`/api/settings/profiles/${profileId}`),
      { label, sshKeyPath },
      { headers: this.headers() }
    );
  }

  activateProfile(profileId: string): Observable<AppSettings> {
    return this.http.put<AppSettings>(
      this.url(`/api/settings/profiles/${profileId}/activate`),
      {},
      { headers: this.headers() }
    );
  }

  deleteProfile(profileId: string): Observable<AppSettings> {
    return this.http.delete<AppSettings>(
      this.url(`/api/settings/profiles/${profileId}`),
      { headers: this.headers() }
    );
  }

  syncGithubToSystemGit(profileId?: string): Observable<{ synced: boolean }> {
    const q = profileId ? `?profileId=${encodeURIComponent(profileId)}` : '';
    return this.http.post<{ synced: boolean }>(
      this.url(`/api/oauth/github/sync-system-git${q}`),
      {},
      { headers: this.headers() }
    );
  }

  hasNativeDialog(): boolean {
    return !!window.gitworldDesktop;
  }

  browseDirectory(path?: string): Observable<{
    currentPath: string;
    parentPath: string | null;
    isGitRepo: boolean;
    entries: { name: string; path: string; isGitRepo: boolean }[];
  }> {
    const q = path ? `?path=${encodeURIComponent(path)}` : '';
    return this.http.get<{
      currentPath: string;
      parentPath: string | null;
      isGitRepo: boolean;
      entries: { name: string; path: string; isGitRepo: boolean }[];
    }>(this.url(`/api/fs/browse${q}`), { headers: this.headers() });
  }

  getTabs(): Observable<WorkspaceSnapshot> {
    return this.http.get<WorkspaceSnapshot>(this.url('/api/tabs'), { headers: this.headers() });
  }

  openTab(path: string): Observable<RepoTab> {
    return this.http.post<RepoTab>(this.url('/api/tabs/open'), { path }, { headers: this.headers() });
  }

  cloneRepo(url: string, parentDir: string, folderName: string): Observable<RepoTab> {
    return this.http.post<RepoTab>(
      this.url('/api/tabs/clone'),
      { url, parentDir, folderName },
      { headers: this.headers() }
    );
  }

  cancelClone(): Observable<{ cancelled: boolean }> {
    return this.http.post<{ cancelled: boolean }>(
      this.url('/api/tabs/clone/cancel'),
      {},
      { headers: this.headers() }
    );
  }

  closeTab(id: string): Observable<void> {
    return this.http.delete<void>(this.url(`/api/tabs/${id}`), { headers: this.headers() });
  }

  activateTab(id: string): Observable<void> {
    return this.http.put<void>(this.url(`/api/tabs/${id}/activate`), {}, { headers: this.headers() });
  }

  getGraph(repoId: string, skip = 0, limit = 200, mode: 'compact' | 'full' = 'compact'): Observable<GraphResponse> {
    return this.http.get<GraphResponse>(
      this.url(`/api/repos/${repoId}/graph?skip=${skip}&limit=${limit}&mode=${mode}`),
      { headers: this.headers() }
    );
  }

  searchCommits(repoId: string, query: string, limit = 100): Observable<CommitSearchResponse> {
    return this.http.get<CommitSearchResponse>(
      this.url(`/api/repos/${repoId}/search?q=${encodeURIComponent(query)}&limit=${limit}`),
      { headers: this.headers() }
    );
  }

  getQuickLinks(repoId: string): Observable<QuickLink[]> {
    return this.http.get<QuickLink[]>(
      this.url(`/api/repos/${repoId}/quicklinks`),
      { headers: this.headers() }
    );
  }

  addQuickLink(repoId: string, name: string, url: string): Observable<QuickLink[]> {
    return this.http.post<QuickLink[]>(
      this.url(`/api/repos/${repoId}/quicklinks`),
      { name, url },
      { headers: this.headers() }
    );
  }

  deleteQuickLink(repoId: string, linkId: string): Observable<QuickLink[]> {
    return this.http.delete<QuickLink[]>(
      this.url(`/api/repos/${repoId}/quicklinks/${encodeURIComponent(linkId)}`),
      { headers: this.headers() }
    );
  }

  quickLinkFaviconUrl(repoId: string, targetUrl: string): string {
    const tokenParam = this.token ? `&token=${encodeURIComponent(this.token)}` : '';
    return this.url(`/api/repos/${repoId}/quicklinks/favicon?url=${encodeURIComponent(targetUrl)}${tokenParam}`);
  }

  getStatus(repoId: string): Observable<StatusResponse> {
    return this.http.get<StatusResponse>(this.url(`/api/repos/${repoId}/status`), { headers: this.headers() });
  }

  getRefs(repoId: string): Observable<RefsResponse> {
    return this.http.get<RefsResponse>(this.url(`/api/repos/${repoId}/refs`), { headers: this.headers() });
  }

  getWorkingFile(repoId: string, path: string, sha?: string): Observable<{ path: string; content: string }> {
    const q = sha ? `&sha=${encodeURIComponent(sha)}` : '';
    return this.http.get<{ path: string; content: string }>(
      this.url(`/api/repos/${repoId}/file?path=${encodeURIComponent(path)}${q}`),
      { headers: this.headers() }
    );
  }

  getBlame(repoId: string, path: string, sha?: string): Observable<BlameLine[]> {
    const q = sha ? `&sha=${encodeURIComponent(sha)}` : '';
    return this.http.get<BlameLine[]>(
      this.url(`/api/repos/${repoId}/blame?path=${encodeURIComponent(path)}${q}`),
      { headers: this.headers() }
    );
  }

  addToGitignore(repoId: string, pattern: string): Observable<{ pattern: string; added: boolean }> {
    return this.http.post<{ pattern: string; added: boolean }>(
      this.url(`/api/repos/${repoId}/gitignore`),
      { pattern },
      { headers: this.headers() }
    );
  }

  searchSymbols(repoId: string, q: string): Observable<SymbolMatch[]> {
    return this.http.get<SymbolMatch[]>(
      this.url(`/api/repos/${repoId}/symbols?q=${encodeURIComponent(q)}`),
      { headers: this.headers() }
    );
  }

  listRepoFiles(repoId: string, q = ''): Observable<string[]> {
    return this.http.get<string[]>(
      this.url(`/api/repos/${repoId}/files?q=${encodeURIComponent(q)}`),
      { headers: this.headers() }
    );
  }

  saveWorkingFile(repoId: string, path: string, content: string): Observable<{ path: string; saved: boolean }> {
    return this.http.put<{ path: string; saved: boolean }>(
      this.url(`/api/repos/${repoId}/file`),
      { path, content },
      { headers: this.headers() }
    );
  }

  getConflict(repoId: string, path: string): Observable<ConflictFile> {
    return this.http.get<ConflictFile>(
      this.url(`/api/repos/${repoId}/conflict?path=${encodeURIComponent(path)}`),
      { headers: this.headers() }
    );
  }

  resolveConflict(repoId: string, path: string, content: string, deleteFile = false): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(
      this.url(`/api/repos/${repoId}/conflict/resolve`),
      { path, content, deleteFile },
      { headers: this.headers() }
    );
  }

  abortMerge(repoId: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(
      this.url(`/api/repos/${repoId}/merge/abort`),
      {},
      { headers: this.headers() }
    );
  }

  continueOperation(repoId: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(
      this.url(`/api/repos/${repoId}/merge/continue`),
      {},
      { headers: this.headers() }
    );
  }

  getWorkingDiff(repoId: string, path: string, staged: boolean): Observable<DiffResponse> {
    return this.http.get<DiffResponse>(
      this.url(`/api/repos/${repoId}/diff?path=${encodeURIComponent(path)}&staged=${staged}`),
      { headers: this.headers() }
    );
  }

  getCommitDetails(repoId: string, sha: string): Observable<CommitDetails> {
    return this.http.get<CommitDetails>(this.url(`/api/repos/${repoId}/commits/${sha}`), { headers: this.headers() });
  }

  getCommitFileDiff(repoId: string, sha: string, path: string): Observable<DiffResponse> {
    return this.http.get<DiffResponse>(
      this.url(`/api/repos/${repoId}/commits/${sha}/diff?path=${encodeURIComponent(path)}`),
      { headers: this.headers() }
    );
  }

  stage(repoId: string, paths: string[] = []): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/stage`), { paths }, { headers: this.headers() });
  }

  unstage(repoId: string, paths: string[] = []): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/unstage`), { paths }, { headers: this.headers() });
  }

  discard(repoId: string, paths: string[] = []): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/discard`), { paths }, { headers: this.headers() });
  }

  applyHunk(repoId: string, patch: string, staged: boolean, reverse: boolean): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(
      this.url(`/api/repos/${repoId}/hunk`),
      { patch, staged, reverse },
      { headers: this.headers() }
    );
  }

  commit(repoId: string, message: string, amend: boolean): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/commit`), { message, amend }, { headers: this.headers() });
  }

  getLastCommitMessage(repoId: string): Observable<{ message: string }> {
    return this.http.get<{ message: string }>(this.url(`/api/repos/${repoId}/last-commit-message`), { headers: this.headers() });
  }

  checkout(repoId: string, branchName: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/branches/checkout`), { branchName }, { headers: this.headers() });
  }

  checkoutRemote(
    repoId: string,
    branchName: string,
    newLocalName?: string,
    resetLocal = false
  ): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(
      this.url(`/api/repos/${repoId}/branches/checkout-remote`),
      { branchName, newLocalName: newLocalName || null, resetLocal },
      { headers: this.headers() }
    );
  }

  createBranch(repoId: string, name: string, startPoint = 'HEAD', checkout = true): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/branches`), { name, startPoint, checkout }, { headers: this.headers() });
  }

  deleteBranch(repoId: string, name: string, force = false): Observable<GitCommandResult> {
    return this.http.delete<GitCommandResult>(this.url(`/api/repos/${repoId}/branches/${encodeURIComponent(name)}?force=${force}`), { headers: this.headers() });
  }

  mergeBranch(repoId: string, branchName: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/branches/merge`), { branchName }, { headers: this.headers() });
  }

  fastForwardBranch(repoId: string, branchName: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/branches/fast-forward`), { branchName }, { headers: this.headers() });
  }

  renameBranch(repoId: string, oldName: string, newName: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/branches/rename`), { oldName, newName }, { headers: this.headers() });
  }

  deleteRemoteBranch(repoId: string, branchName: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/branches/delete-remote`), { branchName }, { headers: this.headers() });
  }

  rebaseBranch(repoId: string, branchName: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/branches/rebase`), { branchName }, { headers: this.headers() });
  }

  cherryPick(repoId: string, sha: string, noCommit = false): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/commits/cherry-pick`), { sha, noCommit }, { headers: this.headers() });
  }

  revertCommit(repoId: string, sha: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/commits/revert`), { sha }, { headers: this.headers() });
  }

  resetToCommit(repoId: string, sha: string, mode: 'soft' | 'mixed' | 'hard'): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/commits/reset`), { sha, mode }, { headers: this.headers() });
  }

  addRemote(repoId: string, name: string, url: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/remotes`), { name, url }, { headers: this.headers() });
  }

  updateRemote(repoId: string, name: string, url: string): Observable<GitCommandResult> {
    return this.http.put<GitCommandResult>(this.url(`/api/repos/${repoId}/remotes`), { name, url }, { headers: this.headers() });
  }

  removeRemote(repoId: string, name: string): Observable<GitCommandResult> {
    return this.http.delete<GitCommandResult>(this.url(`/api/repos/${repoId}/remotes/${encodeURIComponent(name)}`), { headers: this.headers() });
  }

  createTag(repoId: string, name: string, targetSha = 'HEAD', message = ''): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/tags`), { name, targetSha, message }, { headers: this.headers() });
  }

  deleteTag(repoId: string, name: string, remote = false, remoteName = 'origin'): Observable<GitCommandResult> {
    const q = remote ? `?remote=true&remoteName=${encodeURIComponent(remoteName)}` : '';
    return this.http.delete<GitCommandResult>(this.url(`/api/repos/${repoId}/tags/${encodeURIComponent(name)}${q}`), { headers: this.headers() });
  }

  pushTag(repoId: string, name: string, remote = 'origin'): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/tags/${encodeURIComponent(name)}/push?remote=${encodeURIComponent(remote)}`), {}, { headers: this.headers() });
  }

  fetch(repoId: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/fetch`), {}, { headers: this.headers() });
  }

  pull(repoId: string, mode: 'ff-possible' | 'ff-only' | 'rebase' = 'ff-possible'): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/pull?mode=${mode}`), {}, { headers: this.headers() });
  }

  push(repoId: string, force = false, branch?: string): Observable<GitCommandResult> {
    const params: string[] = [];
    if (force) params.push('force=true');
    if (branch) params.push(`branch=${encodeURIComponent(branch)}`);
    const q = params.length ? `?${params.join('&')}` : '';
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/push${q}`), {}, { headers: this.headers() });
  }

  cancelOperation(repoId: string): Observable<{ cancelled: boolean }> {
    return this.http.post<{ cancelled: boolean }>(this.url(`/api/repos/${repoId}/cancel`), {}, { headers: this.headers() });
  }

  getUndoState(repoId: string): Observable<{ canUndo: boolean; canRedo: boolean; undoLabel: string; redoLabel: string }> {
    return this.http.get<{ canUndo: boolean; canRedo: boolean; undoLabel: string; redoLabel: string }>(
      this.url(`/api/repos/${repoId}/undo-state`),
      { headers: this.headers() }
    );
  }

  undo(repoId: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/undo`), {}, { headers: this.headers() });
  }

  redo(repoId: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/redo`), {}, { headers: this.headers() });
  }

  stash(repoId: string, message = '', includeUntracked = false): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/stash`), { message, includeUntracked }, { headers: this.headers() });
  }

  stashPop(repoId: string, ref?: string): Observable<GitCommandResult> {
    const q = ref ? `?ref=${encodeURIComponent(ref)}` : '';
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/stash/pop${q}`), {}, { headers: this.headers() });
  }

  stashApply(repoId: string, ref: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/stash/apply?ref=${encodeURIComponent(ref)}`), {}, { headers: this.headers() });
  }

  stashDrop(repoId: string, ref: string): Observable<GitCommandResult> {
    return this.http.delete<GitCommandResult>(this.url(`/api/repos/${repoId}/stash?ref=${encodeURIComponent(ref)}`), { headers: this.headers() });
  }

  openExternalTerminal(repoId: string): Observable<GitCommandResult> {
    return this.http.post<GitCommandResult>(this.url(`/api/repos/${repoId}/terminal/external`), {}, { headers: this.headers() });
  }

  createSmartSession(repoId: string, repoPath: string, title?: string): Observable<SmartSession> {
    return this.http.post<SmartSession>(
      this.url('/api/sessions'),
      { repoId, repoPath, title },
      { headers: this.headers() }
    );
  }

  listSmartSessions(repoPath?: string): Observable<SmartSessionSummary[]> {
    const q = repoPath ? `?repoPath=${encodeURIComponent(repoPath)}` : '';
    return this.http.get<SmartSessionSummary[]>(
      this.url(`/api/sessions${q}`),
      { headers: this.headers() }
    );
  }

  deleteSmartSession(sessionId: string): Observable<{ deleted: boolean }> {
    return this.http.delete<{ deleted: boolean }>(
      this.url(`/api/sessions/${encodeURIComponent(sessionId)}`),
      { headers: this.headers() }
    );
  }

  getMcpInfo(): Observable<{ command: string; args: string[]; mcpPath: string }> {
    return this.http.get<{ command: string; args: string[]; mcpPath: string }>(
      this.url('/api/mcp-info'),
      { headers: this.headers() }
    );
  }

  getSmartSession(sessionId: string): Observable<{ session: SmartSession; reviews: ReviewComment[] }> {
    return this.http.get<{ session: SmartSession; reviews: ReviewComment[] }>(
      this.url(`/api/sessions/${encodeURIComponent(sessionId)}`),
      { headers: this.headers() }
    );
  }

  updateSessionContext(
    sessionId: string,
    payload: { activeFile?: string; activeLine?: number; activeSide?: string; broadcastFocus?: boolean }
  ): Observable<SmartSession> {
    return this.http.patch<SmartSession>(
      this.url(`/api/sessions/${encodeURIComponent(sessionId)}/context`),
      payload,
      { headers: this.headers() }
    );
  }

  listSessionReviews(sessionId: string, status = 'all'): Observable<ReviewComment[]> {
    return this.http.get<ReviewComment[]>(
      this.url(`/api/sessions/${encodeURIComponent(sessionId)}/reviews?status=${encodeURIComponent(status)}`),
      { headers: this.headers() }
    );
  }

  addReviewComment(
    sessionId: string,
    payload: {
      repoPath?: string;
      filePath: string;
      line?: number | null;
      endLine?: number | null;
      side?: string;
      commitSha?: string | null;
      hunkHeader?: string | null;
      codeSnippet?: string | null;
      author?: string;
      text: string;
    }
  ): Observable<ReviewComment> {
    return this.http.post<ReviewComment>(
      this.url(`/api/sessions/${encodeURIComponent(sessionId)}/reviews`),
      payload,
      { headers: this.headers() }
    );
  }

  replyToReview(reviewId: string, message: string, resolve = false, author = 'user'): Observable<ReviewComment> {
    return this.http.post<ReviewComment>(
      this.url(`/api/reviews/${encodeURIComponent(reviewId)}/reply`),
      { author, message, resolve },
      { headers: this.headers() }
    );
  }

  updateReview(reviewId: string, payload: { status?: 'open' | 'resolved'; text?: string }): Observable<ReviewComment> {
    return this.http.patch<ReviewComment>(
      this.url(`/api/reviews/${encodeURIComponent(reviewId)}`),
      payload,
      { headers: this.headers() }
    );
  }

  deleteReview(reviewId: string): Observable<{ deleted: boolean }> {
    return this.http.delete<{ deleted: boolean }>(
      this.url(`/api/reviews/${encodeURIComponent(reviewId)}`),
      { headers: this.headers() }
    );
  }

  clearSessionReviews(sessionId: string, scope: 'resolved' | 'all' = 'resolved'): Observable<{ deletedCount: number; scope: string }> {
    return this.http.delete<{ deletedCount: number; scope: string }>(
      this.url(`/api/sessions/${encodeURIComponent(sessionId)}/reviews?scope=${encodeURIComponent(scope)}`),
      { headers: this.headers() }
    );
  }
}
