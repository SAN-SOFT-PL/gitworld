import { Injectable, computed, effect, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { GitApiService } from '../services/git-api.service';
import {
  AppSettings,
  CommitDetails,
  CommitNode,
  ConflictFile,
  GitCommandResult,
  QuickLink,
  RecentRepo,
  RefsResponse,
  RepoTab,
  ReviewComment,
  SmartSession,
  StatusResponse,
  TerminalTab
} from '../models/git.models';

export interface ToastNotice {
  type: 'success' | 'error' | 'info';
  text: string;
}

@Injectable({ providedIn: 'root' })
export class RepoStore {
  readonly tabs = signal<RepoTab[]>([]);
  readonly recentRepos = signal<RecentRepo[]>([]);
  readonly activeTabId = signal<string | null>(null);
  readonly activeTab = computed(() => this.tabs().find(t => t.id === this.activeTabId()) ?? null);

  readonly commits = signal<CommitNode[]>([]);
  readonly hasMoreCommits = signal(false);
  readonly wipCount = signal(0);
  readonly headSha = signal<string | null>(null);

  readonly status = signal<StatusResponse | null>(null);
  readonly refs = signal<RefsResponse | null>(null);
  readonly quickLinks = signal<QuickLink[]>([]);

  readonly selectedMode = signal<'WIP' | 'COMMIT'>('WIP');
  readonly selectedCommitSha = signal<string | null>(null);
  readonly commitDetails = signal<CommitDetails | null>(null);

  readonly activeDiff = signal<{
    path: string;
    content: string;
    editable?: boolean;
    staged?: boolean;
    commitSha?: string;
    fullFileView?: boolean;
    targetLine?: number;
    openBlame?: boolean;
  } | null>(null);
  readonly activeConflict = signal<ConflictFile | null>(null);
  readonly conflictedFiles = computed(() => (this.status()?.unstaged ?? []).filter(f => f.changeType === 'CONFLICT'));
  readonly sortedUnstaged = computed(() => {
    const all = this.status()?.unstaged ?? [];
    return [
      ...all.filter(f => f.changeType === 'CONFLICT'),
      ...all.filter(f => f.changeType !== 'CONFLICT')
    ];
  });
  readonly pushForcePrompt = signal<{ branch: string } | null>(null);
  readonly undoState = signal<{ canUndo: boolean; canRedo: boolean; undoLabel: string; redoLabel: string }>({
    canUndo: false,
    canRedo: false,
    undoLabel: '',
    redoLabel: ''
  });
  readonly busyAction = signal<string | null>(null);
  readonly toast = signal<ToastNotice | null>(null);
  readonly terminalOpen = signal(false);
  readonly smartView = signal(false);
  private readonly tabSessionIds = signal<Record<string, string | null>>({});
  readonly smartSessionId = computed(() => {
    const tabId = this.activeTabId();
    return tabId ? (this.tabSessionIds()[tabId] ?? null) : null;
  });
  readonly activeSession = signal<SmartSession | null>(null);
  readonly sessionReviews = signal<ReviewComment[]>([]);
  readonly openSessionReviews = computed(() => this.sessionReviews().filter(r => r.status === 'open'));
  readonly resolvedSessionReviews = computed(() => this.sessionReviews().filter(r => r.status === 'resolved'));
  readonly reviewDrawerOpen = signal(false);
  readonly focusedLine = signal<number | null>(null);
  readonly graphMode = signal<'compact' | 'full'>(this.loadGraphMode());
  readonly terminalTabs = signal<TerminalTab[]>([]);
  readonly activeTerminalTabId = signal<string | null>(null);
  private terminalTabSeq = 0;
  readonly folderPickerOpen = signal(false);
  readonly repoFilePickerOpen = signal(false);
  readonly cloneModalOpen = signal(false);
  readonly searchOpen = signal(false);
  readonly searchFocusSeq = signal(0);
  readonly cloneLogs = signal<string[]>([]);
  readonly clonePercent = signal<number | null>(null);
  readonly commitSummary = signal('');
  readonly commitDescription = signal('');
  readonly settingsOpen = signal(false);
  readonly settings = signal<AppSettings>({
    defaultPullMode: 'ff-possible',
    activeProfileId: null,
    profiles: [],
    sshKeyPath: '',
    githubClientId: '',
    githubUser: '',
    githubConnected: false,
    aiCommand: '',
    theme: 'dark',
    graphMode: 'compact'
  });
  readonly activeProfile = computed(() => {
    const s = this.settings();
    if (!s.profiles.length) return null;
    return s.profiles.find(p => p.id === s.activeProfileId) ?? s.profiles[0];
  });
  readonly remoteConflict = signal<{ remoteBranch: string; localName: string } | null>(null);

  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private navHistory: Array<{ tabId: string; path: string; line: number | null; side: string }> = [];
  private navIndex = -1;
  private restoringNav = false;
  private themeMediaQuery = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: light)')
    : null;

  constructor(private api: GitApiService) {
    effect(() => {
      this.applyTheme(this.settings().theme || 'dark');
    });

    effect(() => {
      const sid = this.smartSessionId();
      if (sid) {
        this.loadSmartSession(sid);
      } else {
        this.activeSession.set(null);
        this.sessionReviews.set([]);
        this.reviewDrawerOpen.set(false);
        this.focusedLine.set(null);
        if (typeof document !== 'undefined') {
          document.title = 'GitWorld';
        }
      }
    });

    this.themeMediaQuery?.addEventListener('change', () => {
      if ((this.settings().theme || 'dark') === 'system') {
        this.applyTheme('system');
      }
    });

    this.api.repoRefresh$.subscribe((repoId) => {
      if (repoId === this.activeTabId()) {
        this.refreshActiveRepo(false);
      }
    });

    this.api.sessionUpdated$.subscribe((sessionId) => {
      if (sessionId && sessionId === this.smartSessionId()) {
        this.loadSmartSession(sessionId);
      }
    });

    this.api.sessionFocus$.subscribe((evt) => {
      if (evt.sessionId && evt.sessionId === this.smartSessionId()) {
        this.jumpToFile(evt.filePath, evt.line ?? null, evt.side || 'unstaged');
      }
    });

    this.api.cloneProgress$.subscribe(({ line, percent }) => {
      if (percent !== null) {
        this.clonePercent.set(percent);
      }
      const trimmed = line.trim();
      if (!trimmed) return;
      const phase = trimmed.split(':')[0];
      this.cloneLogs.update(logs => {
        if (logs.length > 0 && phase && logs[logs.length - 1].startsWith(phase + ':')) {
          return [...logs.slice(0, -1), trimmed];
        }
        const next = [...logs, trimmed];
        return next.length > 50 ? next.slice(-50) : next;
      });
    });
  }

  applyTheme(mode: 'dark' | 'light' | 'system' = 'dark'): void {
    if (typeof document === 'undefined') return;
    const resolved = mode === 'system'
      ? (this.themeMediaQuery?.matches ? 'light' : 'dark')
      : mode;
    document.documentElement.setAttribute('data-theme', resolved);
  }

  async bootstrap(): Promise<void> {
    await this.api.init();
    this.smartView.set(this.api.isSmartView());
    const sid = this.api.getSessionId();
    try {
      const s = await firstValueFrom(this.api.getSettings());
      this.settings.set(s);
      if (s.graphMode === 'full' || s.graphMode === 'compact') {
        this.graphMode.set(s.graphMode);
      }
    } catch {
    }
    await this.loadTabs();
    if (sid && this.activeTabId()) {
      this.setSmartSessionForTab(this.activeTabId(), sid);
    }
  }

  private setSmartSessionForTab(tabId: string | null, sessionId: string | null): void {
    if (!tabId) return;
    this.tabSessionIds.update(map => ({ ...map, [tabId]: sessionId }));
  }

  buildSmartSessionUrl(sessionId: string): string {
    const tab = this.activeTab();
    const base = this.api.getHttpBaseUrl().replace(/\/+$/, '');
    const token = this.api.getToken();
    const qs = new URLSearchParams({ smartview: '1', session: sessionId });
    if (token) qs.set('token', token);
    if (tab?.id) qs.set('tab', tab.id);
    return `${base}/?${qs.toString()}`;
  }

  async createSmartSessionAndGetUrl(): Promise<string> {
    const tab = this.activeTab();
    const session = await firstValueFrom(
      this.api.createSmartSession(tab?.id || '', tab?.path || '')
    );
    if (tab?.id) {
      this.setSmartSessionForTab(tab.id, session.id);
    }
    return this.buildSmartSessionUrl(session.id);
  }

  async loadSmartSession(sessionId: string): Promise<void> {
    try {
      const res = await firstValueFrom(this.api.getSmartSession(sessionId));
      this.activeSession.set(res.session);
      this.sessionReviews.set(res.reviews || []);
      this.publishSmartSessionMeta(sessionId, res.session?.repoPath);
    } catch {
    }
  }

  private publishSmartSessionMeta(sessionId: string, repoPath?: string): void {
    if (typeof document === 'undefined') return;
    document.title = `GitWorld SmartView · Session ${sessionId} (MCP)`;
    this.upsertMeta('gitworld-smart-session', sessionId);
    this.upsertMeta('gitworld-mcp-server', 'gitworld');
    this.upsertMeta(
      'gitworld-mcp-hint',
      `Use gitworld MCP tools (list_reviews, wait_for_review, reply_to_review) with sessionId=${sessionId}${repoPath ? ' repoPath=' + repoPath : ''}`
    );
  }

  private upsertMeta(name: string, content: string): void {
    let el = document.head.querySelector(`meta[name="${name}"]`) as HTMLMetaElement | null;
    if (!el) {
      el = document.createElement('meta');
      el.name = name;
      document.head.appendChild(el);
    }
    el.content = content;
  }

  async addSessionReview(payload: {
    filePath: string;
    line?: number | null;
    endLine?: number | null;
    side?: string;
    commitSha?: string | null;
    hunkHeader?: string | null;
    codeSnippet?: string | null;
    text: string;
  }): Promise<void> {
    const sid = this.smartSessionId();
    if (!sid) return;
    const repoPath = this.activeTab()?.path || '';
    await firstValueFrom(this.api.addReviewComment(sid, { ...payload, repoPath, author: 'user' }));
    await this.loadSmartSession(sid);
  }

  async replyToReview(reviewId: string, message: string, resolve = false): Promise<void> {
    await firstValueFrom(this.api.replyToReview(reviewId, message, resolve, 'user'));
    const sid = this.smartSessionId();
    if (sid) await this.loadSmartSession(sid);
  }

  async toggleReviewStatus(review: ReviewComment): Promise<void> {
    const nextStatus = review.status === 'open' ? 'resolved' : 'open';
    await firstValueFrom(this.api.updateReview(review.id, { status: nextStatus }));
    const sid = this.smartSessionId();
    if (sid) await this.loadSmartSession(sid);
  }

  async deleteReview(reviewId: string): Promise<void> {
    await firstValueFrom(this.api.deleteReview(reviewId));
    const sid = this.smartSessionId();
    if (sid) await this.loadSmartSession(sid);
  }

  async clearSessionReviews(scope: 'resolved' | 'all' = 'resolved'): Promise<void> {
    const sid = this.smartSessionId();
    if (!sid) return;
    const res = await firstValueFrom(this.api.clearSessionReviews(sid, scope));
    await this.loadSmartSession(sid);
    if (res.deletedCount > 0) {
      this.showToast(
        'info',
        scope === 'all'
          ? `Cleared all ${res.deletedCount} comments`
          : `Cleared ${res.deletedCount} closed comments`
      );
    }
  }

  async jumpToFile(filePath: string, line: number | null, side = 'unstaged', repoPath?: string): Promise<void> {
    if (repoPath && this.activeTab()?.path !== repoPath) {
      const targetTab = this.tabs().find(t => t.path === repoPath);
      if (targetTab) {
        this.setSmartSessionForTab(targetTab.id, this.smartSessionId());
        await this.activateTab(targetTab.id);
      }
    }
    const id = this.activeTabId();
    if (!id) return;
    this.activeConflict.set(null);
    this.focusedLine.set(line);

    const preferStaged = side === 'staged';
    const order = [preferStaged, !preferStaged];
    for (const stagedFlag of order) {
      try {
        const diff = await firstValueFrom(this.api.getWorkingDiff(id, filePath, stagedFlag));
        if (diff.content && diff.content.trim().length > 0) {
          this.activeDiff.set({
            ...diff,
            editable: true,
            staged: stagedFlag,
            targetLine: line ?? undefined
          });
          this.recordCodeClick(filePath, line, stagedFlag ? 'staged' : 'unstaged');
          return;
        }
      } catch {
      }
    }

    try {
      const file = await firstValueFrom(this.api.getWorkingFile(id, filePath));
      this.activeDiff.set({
        path: filePath,
        content: file.content,
        editable: true,
        staged: false,
        fullFileView: true,
        targetLine: line ?? undefined
      });
      this.recordCodeClick(filePath, line, 'unstaged');
    } catch {
    }
  }

  async openRepoFile(path: string, targetLine?: number): Promise<void> {
    await this.jumpToFile(path, targetLine ?? null, 'unstaged');
  }

  async jumpToSymbolLocation(path: string, line: number): Promise<void> {
    await this.jumpToFile(path, line, 'unstaged');
  }

  recordCodeClick(path: string, line: number | null, side = 'unstaged'): void {
    if (this.restoringNav) return;
    const tabId = this.activeTabId();
    if (!tabId || !path) return;
    const cur = this.navIndex >= 0 ? this.navHistory[this.navIndex] : null;
    if (cur && cur.tabId === tabId && cur.path === path && cur.line === line && cur.side === side) {
      return;
    }
    if (this.navIndex < this.navHistory.length - 1) {
      this.navHistory = this.navHistory.slice(0, this.navIndex + 1);
    }
    this.navHistory.push({ tabId, path, line, side });
    if (this.navHistory.length > 60) {
      this.navHistory.shift();
    }
    this.navIndex = this.navHistory.length - 1;
  }

  async navigateBack(): Promise<void> {
    if (this.navIndex <= 0) return;
    this.navIndex--;
    await this.restoreNavEntry(this.navHistory[this.navIndex]);
  }

  async navigateForward(): Promise<void> {
    if (this.navIndex >= this.navHistory.length - 1) return;
    this.navIndex++;
    await this.restoreNavEntry(this.navHistory[this.navIndex]);
  }

  private async restoreNavEntry(entry: { tabId: string; path: string; line: number | null; side: string }): Promise<void> {
    if (!entry) return;
    this.restoringNav = true;
    try {
      if (this.activeTabId() !== entry.tabId) {
        await this.activateTab(entry.tabId);
      }
      await this.jumpToFile(entry.path, entry.line, entry.side);
    } finally {
      this.restoringNav = false;
    }
  }

  attachSmartSession(sessionId: string): void {
    this.setSmartSessionForTab(this.activeTabId(), sessionId);
  }

  leaveSmartSession(): void {
    this.setSmartSessionForTab(this.activeTabId(), null);
    this.showToast('info', 'Closed Smart Session');
  }

  async saveSettings(next: Partial<AppSettings>): Promise<void> {
    const saved = await firstValueFrom(this.api.updateSettings(next));
    this.settings.set(saved);
    if (saved.graphMode === 'full' || saved.graphMode === 'compact') {
      this.graphMode.set(saved.graphMode);
    }
    this.settingsOpen.set(false);
    this.showToast('success', 'Settings saved');
  }

  async activateProfile(profileId: string): Promise<void> {
    const updated = await firstValueFrom(this.api.activateProfile(profileId));
    this.settings.set(updated);
    const active = updated.profiles.find(p => p.id === updated.activeProfileId);
    if (active) {
      this.showToast('info', `Switched profile to ${active.label}`);
    }
  }

  async loadTabs(): Promise<void> {
    const snapshot = await firstValueFrom(this.api.getTabs());
    this.tabs.set(snapshot.tabs);
    this.recentRepos.set(snapshot.recentRepos || []);
    const urlTab = new URLSearchParams(window.location.search).get('tab');
    const targetTabId = (urlTab && snapshot.tabs.some(t => t.id === urlTab))
      ? urlTab
      : snapshot.activeTabId;
    this.activeTabId.set(targetTabId);
    if (targetTabId) {
      await this.refreshActiveRepo(true);
    }
  }

  async openRepositoryDialog(): Promise<void> {
    if (this.api.hasNativeDialog()) {
      const dir = await this.api.pickDirectory();
      if (dir) {
        await this.openRepositoryPath(dir);
      }
      return;
    }
    this.folderPickerOpen.set(true);
  }

  async openRepositoryPath(dir: string): Promise<void> {
    try {
      const tab = await firstValueFrom(this.api.openTab(dir));
      await this.loadTabs();
      this.activeTabId.set(tab.id);
      await this.refreshActiveRepo(true);
      this.showToast('success', `Opened repository ${tab.name}`);
    } catch (err: any) {
      this.showToast('error', err?.error?.error || 'Failed to open Git repository');
    }
  }

  async cloneRepository(url: string, parentDir: string, folderName: string): Promise<boolean> {
    this.cloneLogs.set([`Cloning ${url} ...`]);
    this.clonePercent.set(null);
    this.busyAction.set('Cloning repository');
    try {
      const tab = await firstValueFrom(this.api.cloneRepo(url, parentDir, folderName));
      await this.loadTabs();
      this.activeTabId.set(tab.id);
      await this.refreshActiveRepo(true);
      this.showToast('success', `Cloned ${tab.name}`);
      return true;
    } catch (err: any) {
      this.showToast('error', err?.error?.error || 'Failed to clone Git repository');
      return false;
    } finally {
      this.busyAction.set(null);
    }
  }

  async cancelClone(): Promise<void> {
    try {
      await firstValueFrom(this.api.cancelClone());
      this.showToast('info', 'Clone cancelled');
    } catch {
    }
  }

  showHome(): void {
    this.activeTabId.set(null);
  }

  async activateTab(id: string): Promise<void> {
    if (this.activeTabId() === id) return;
    await firstValueFrom(this.api.activateTab(id));
    this.activeTabId.set(id);
    this.selectedMode.set('WIP');
    this.selectedCommitSha.set(null);
    this.commitDetails.set(null);
    this.activeDiff.set(null);
    await this.refreshActiveRepo(true);
  }

  async closeTab(id: string): Promise<void> {
    await firstValueFrom(this.api.closeTab(id));
    this.activeDiff.set(null);
    this.selectedCommitSha.set(null);
    this.commitDetails.set(null);
    await this.loadTabs();
  }

  async refreshActiveRepo(resetGraph = false): Promise<void> {
    const id = this.activeTabId();
    if (!id) return;

    const [graphRes, statusRes, refsRes, undoRes, linksRes] = await Promise.all([
      firstValueFrom(this.api.getGraph(id, 0, resetGraph ? 500 : Math.max(500, this.commits().length), this.graphMode())),
      firstValueFrom(this.api.getStatus(id)),
      firstValueFrom(this.api.getRefs(id)),
      firstValueFrom(this.api.getUndoState(id)).catch(() => ({ canUndo: false, canRedo: false, undoLabel: '', redoLabel: '' })),
      firstValueFrom(this.api.getQuickLinks(id)).catch(() => [] as QuickLink[])
    ]);

    this.commits.set(graphRes.commits);
    this.hasMoreCommits.set(graphRes.hasMore);
    this.wipCount.set(graphRes.wipCount);
    this.headSha.set(graphRes.headSha);
    this.status.set(statusRes);
    this.refs.set(refsRes);
    this.undoState.set(undoRes);
    this.quickLinks.set(linksRes);

    // Update current tab badge
    this.tabs.update(list =>
      list.map(t =>
        t.id === id
          ? {
              ...t,
              currentBranch: statusRes.currentBranch || t.currentBranch,
              dirty: statusRes.unstaged.length > 0 || statusRes.staged.length > 0
            }
          : t
      )
    );
  }

  async loadMoreCommits(): Promise<void> {
    const id = this.activeTabId();
    if (!id || !this.hasMoreCommits()) return;
    const current = this.commits();
    const res = await firstValueFrom(this.api.getGraph(id, current.length, 500, this.graphMode()));
    this.commits.set([...current, ...res.commits]);
    this.hasMoreCommits.set(res.hasMore);
  }

  async setGraphMode(mode: 'compact' | 'full'): Promise<void> {
    if (this.graphMode() === mode) return;
    this.graphMode.set(mode);
    try {
      localStorage.setItem('gitworld.graphMode', mode);
    } catch {
    }
    try {
      const saved = await firstValueFrom(this.api.updateSettings({ graphMode: mode }));
      this.settings.set(saved);
    } catch {
    }
    await this.refreshActiveRepo(false);
  }

  private loadGraphMode(): 'compact' | 'full' {
    try {
      return localStorage.getItem('gitworld.graphMode') === 'full' ? 'full' : 'compact';
    } catch {
      return 'compact';
    }
  }

  openSearch(): void {
    if (!this.activeTabId()) return;
    this.searchOpen.set(true);
    this.searchFocusSeq.update(n => n + 1);
  }

  closeSearch(): void {
    this.searchOpen.set(false);
  }

  async ensureCommitLoaded(sha: string): Promise<boolean> {
    if (this.commits().some(c => c.sha === sha)) return true;
    let pages = 0;
    while (this.hasMoreCommits() && pages < 12) {
      await this.loadMoreCommits();
      pages++;
      if (this.commits().some(c => c.sha === sha)) {
        return true;
      }
    }
    return false;
  }

  async scrollToHead(): Promise<void> {
    const sha = this.headSha();
    if (!sha) return;
    this.activeDiff.set(null);
    let el = document.querySelector(`[data-sha="${sha}"]`);
    while (!el && this.hasMoreCommits()) {
      await this.loadMoreCommits();
      await new Promise(r => setTimeout(r, 30));
      el = document.querySelector(`[data-sha="${sha}"]`);
    }
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async addQuickLink(name: string, url: string): Promise<void> {
    const id = this.activeTabId();
    if (!id) return;
    try {
      const updated = await firstValueFrom(this.api.addQuickLink(id, name, url));
      this.quickLinks.set(updated);
      this.showToast('success', 'Quick link added');
    } catch (err: any) {
      this.showToast('error', err?.error?.error || 'Failed to add quick link');
    }
  }

  async deleteQuickLink(linkId: string): Promise<void> {
    const id = this.activeTabId();
    if (!id) return;
    try {
      const updated = await firstValueFrom(this.api.deleteQuickLink(id, linkId));
      this.quickLinks.set(updated);
    } catch {
    }
  }

  checkoutRemoteBranch(remoteBranch: string): void {
    const slash = remoteBranch.indexOf('/');
    const localName = slash > 0 ? remoteBranch.substring(slash + 1) : remoteBranch;
    const existsLocally = (this.refs()?.localBranches ?? []).some(b => b.name === localName);
    if (existsLocally) {
      this.remoteConflict.set({ remoteBranch, localName });
      return;
    }
    this.runGitAction(`Checkout ${remoteBranch}`, id =>
      firstValueFrom(this.api.checkoutRemote(id, remoteBranch))
    );
  }

  selectWip(): void {
    this.selectedMode.set('WIP');
    this.selectedCommitSha.set(null);
    this.commitDetails.set(null);
    this.activeDiff.set(null);
  }

  setDraftCommitMessage(fullMessage: string): void {
    const lines = (fullMessage || '').split('\n');
    this.commitSummary.set(lines[0] || '');
    this.commitDescription.set(lines.slice(1).join('\n').trim());
  }

  async selectCommit(sha: string): Promise<void> {
    const id = this.activeTabId();
    if (!id) return;
    this.selectedMode.set('COMMIT');
    this.selectedCommitSha.set(sha);
    this.activeDiff.set(null);
    try {
      const details = await firstValueFrom(this.api.getCommitDetails(id, sha));
      this.commitDetails.set(details);
    } catch (err: any) {
      this.commitDetails.set(null);
      this.showToast('error', err?.error?.error || 'Failed to load commit details');
    }
  }

  async openWorkingDiff(path: string, staged: boolean): Promise<void> {
    const id = this.activeTabId();
    if (!id) return;
    this.activeConflict.set(null);
    const diff = await firstValueFrom(this.api.getWorkingDiff(id, path, staged));
    this.activeDiff.set({ ...diff, editable: true, staged });
    this.recordCodeClick(path, null, staged ? 'staged' : 'unstaged');
    const sid = this.smartSessionId();
    if (sid) {
      this.api.updateSessionContext(sid, {
        activeFile: path,
        activeSide: staged ? 'staged' : 'unstaged',
        broadcastFocus: false
      }).subscribe({ error: () => {} });
    }
  }

  async openCommitFileDiff(sha: string, path: string): Promise<void> {
    const id = this.activeTabId();
    if (!id) return;
    this.activeConflict.set(null);
    const diff = await firstValueFrom(this.api.getCommitFileDiff(id, sha, path));
    this.activeDiff.set({ ...diff, editable: false, commitSha: sha });
    const sid = this.smartSessionId();
    if (sid) {
      this.api.updateSessionContext(sid, {
        activeFile: path,
        activeSide: 'commit',
        broadcastFocus: false
      }).subscribe({ error: () => {} });
    }
  }

  closeDiff(): void {
    this.activeDiff.set(null);
  }

  async applyHunk(path: string, patch: string, staged: boolean, reverse: boolean, label: string): Promise<void> {
    const res = await this.runGitAction(label, id => firstValueFrom(this.api.applyHunk(id, patch, staged, reverse)));
    if (res?.success) {
      const id = this.activeTabId();
      if (!id) return;
      try {
        const refreshed = await firstValueFrom(this.api.getWorkingDiff(id, path, staged));
        if (refreshed.content && refreshed.content.trim().length > 0) {
          this.activeDiff.set({ ...refreshed, editable: true, staged });
        } else {
          this.activeDiff.set(null);
        }
      } catch {
        this.activeDiff.set(null);
      }
    }
  }

  async openConflictResolver(path: string): Promise<void> {
    const id = this.activeTabId();
    if (!id) return;
    this.activeDiff.set(null);
    const conflict = await firstValueFrom(this.api.getConflict(id, path));
    this.activeConflict.set(conflict);
  }

  closeConflictResolver(): void {
    this.activeConflict.set(null);
  }

  async resolveConflictFile(path: string, content: string, deleteFile = false): Promise<void> {
    const label = deleteFile ? `Delete ${path}` : `Resolve ${path}`;
    const res = await this.runGitAction(label, id => firstValueFrom(this.api.resolveConflict(id, path, content, deleteFile)));
    if (res?.success) {
      const remaining = this.conflictedFiles();
      if (remaining.length > 0) {
        await this.openConflictResolver(remaining[0].path);
      } else {
        this.activeConflict.set(null);
      }
    }
  }

  async savePartialConflictFile(path: string, content: string): Promise<boolean> {
    const id = this.activeTabId();
    if (!id) return false;
    try {
      await firstValueFrom(this.api.saveWorkingFile(id, path, content));
      this.showToast('success', `Saved partial resolution for ${path}`);
      return true;
    } catch {
      this.showToast('error', `Failed to save ${path}`);
      return false;
    }
  }

  async abortMerge(): Promise<void> {
    const op = this.status()?.inProgressOp;
    const label =
      op === 'REBASE' ? 'Abort rebase' :
      op === 'CHERRY_PICK' ? 'Abort cherry-pick' :
      op === 'REVERT' ? 'Abort revert' : 'Abort merge';
    const res = await this.runGitAction(label, id => firstValueFrom(this.api.abortMerge(id)));
    if (res?.success) {
      this.activeConflict.set(null);
      this.activeDiff.set(null);
    }
  }

  async continueOperation(): Promise<void> {
    const op = this.status()?.inProgressOp;
    const label =
      op === 'REBASE' ? 'Continue rebase' :
      op === 'CHERRY_PICK' ? 'Continue cherry-pick' :
      op === 'REVERT' ? 'Continue revert' : 'Continue merge';
    const res = await this.runGitAction(label, id => firstValueFrom(this.api.continueOperation(id)));
    if (res?.success) {
      this.activeConflict.set(null);
    }
  }

  async undo(): Promise<void> {
    await this.runGitAction('Undo', id => firstValueFrom(this.api.undo(id)));
  }

  async redo(): Promise<void> {
    await this.runGitAction('Redo', id => firstValueFrom(this.api.redo(id)));
  }

  async pushBranch(branch: string, force = false): Promise<void> {
    await this.runGitAction(`Push ${branch}`, id => firstValueFrom(this.api.push(id, force, branch)));
  }

  async pushActiveRepo(force = false): Promise<void> {
    const res = await this.runGitAction(
      force ? 'Force Push' : 'Push',
      id => firstValueFrom(this.api.push(id, force))
    );
    if (!force && res && !res.success) {
      const output = `${res.stderr || ''}\n${res.stdout || ''}`;
      if (/non-fast-forward|fetch first|updates were rejected|tip of your current branch is behind|failed to push some refs/i.test(output)) {
        this.pushForcePrompt.set({
          branch: this.activeTab()?.currentBranch || 'current branch'
        });
      }
    }
  }

  async runGitAction(label: string, action: (repoId: string) => Promise<GitCommandResult>): Promise<GitCommandResult | null> {
    const id = this.activeTabId();
    if (!id) return null;
    this.busyAction.set(label);
    try {
      const res = await action(id);
      if (this.busyAction() === null) {
        return null;
      }
      if (res.success) {
        this.showToast('success', this.formatToastOutput(res.stdout, `${label} completed`));
      } else {
        this.showToast('error', this.formatToastOutput(res.stderr || res.stdout, `${label} failed`));
      }
      await this.refreshActiveRepo(false);
      return res;
    } catch (err: any) {
      if (this.busyAction() !== null) {
        this.showToast('error', err?.error?.error || `${label} failed`);
      }
      return null;
    } finally {
      this.busyAction.set(null);
    }
  }

  async cancelActiveAction(): Promise<void> {
    const id = this.activeTabId();
    const label = this.busyAction();
    this.busyAction.set(null);
    if (!id) return;
    try {
      await firstValueFrom(this.api.cancelOperation(id));
    } catch {
    }
    this.showToast('info', label ? `Stopped: ${label}` : 'Operation stopped');
    await this.refreshActiveRepo(false);
  }

  async fetchLastCommitMessage(): Promise<string> {
    const id = this.activeTabId();
    if (!id) return '';
    const res = await firstValueFrom(this.api.getLastCommitMessage(id));
    return res.message || '';
  }

  async openExternalTerminal(): Promise<void> {
    const id = this.activeTabId();
    if (!id) return;
    const res = await firstValueFrom(this.api.openExternalTerminal(id));
    if (!res.success) {
      this.showToast('error', res.stderr || 'Could not open external terminal');
    }
  }

  toggleTerminal(): void {
    if (this.terminalOpen()) {
      this.terminalOpen.set(false);
      return;
    }
    const repoId = this.activeTabId();
    if (!repoId) return;
    const normalTabs = this.terminalTabs().filter(t => t.repoId === repoId && !t.isAi);
    if (normalTabs.length === 0) {
      this.addTerminalTab(false);
    } else {
      const currentActive = this.activeTerminalTabId();
      if (!currentActive || !normalTabs.some(t => t.id === currentActive)) {
        this.activeTerminalTabId.set(normalTabs[normalTabs.length - 1].id);
      }
      this.terminalOpen.set(true);
    }
  }

  addTerminalTab(isAi = false, initialCommand?: string): void {
    const repoId = this.activeTabId();
    if (!repoId) return;
    const repoTabs = this.terminalTabs().filter(t => t.repoId === repoId);
    const sameKindCount = repoTabs.filter(t => t.isAi === isAi).length;
    const id = `term-${++this.terminalTabSeq}`;
    const title = isAi
      ? (sameKindCount === 0 ? 'AI' : `AI ${sameKindCount + 1}`)
      : `Terminal ${sameKindCount + 1}`;
    this.terminalTabs.update(list => [...list, { id, repoId, title, isAi, initialCommand }]);
    this.activeTerminalTabId.set(id);
    this.terminalOpen.set(true);
  }

  selectTerminalTab(tabId: string): void {
    this.activeTerminalTabId.set(tabId);
  }

  closeTerminalTab(tabId: string): void {
    const remainingAll = this.terminalTabs().filter(t => t.id !== tabId);
    this.terminalTabs.set(remainingAll);
    const repoId = this.activeTabId();
    const repoTabs = repoId ? remainingAll.filter(t => t.repoId === repoId) : [];
    if (this.activeTerminalTabId() === tabId) {
      this.activeTerminalTabId.set(repoTabs.length > 0 ? repoTabs[repoTabs.length - 1].id : null);
    }
    if (repoTabs.length === 0) {
      this.terminalOpen.set(false);
    }
  }

  async openAiTerminal(): Promise<void> {
    const tab = this.activeTab();
    if (!tab) return;
    const rawCmd = (this.settings().aiCommand || '').trim();
    if (!rawCmd) {
      this.showToast('info', 'Configure your AI agent command in Settings first (e.g. codex -C {dir}, claude, agy)');
      this.settingsOpen.set(true);
      return;
    }

    let sid = this.smartSessionId();
    if (!sid) {
      try {
        const session = await firstValueFrom(this.api.createSmartSession(tab.id, tab.path));
        sid = session.id;
        this.setSmartSessionForTab(tab.id, sid);
      } catch {
      }
    }

    const quotedDir = /\s/.test(tab.path) ? `"${tab.path}"` : tab.path;
    const resolved = rawCmd
      .replace(/\{dir\}|\{path\}|\{repo\}/gi, quotedDir)
      .replace(/\{branch\}/gi, tab.currentBranch || '')
      .replace(/\{session\}|\{sessionId\}/gi, sid || '');
    const finalCmd = sid ? `export GITWORLD_SESSION_ID=${sid}; ${resolved}` : resolved;
    this.addTerminalTab(true, finalCmd);
  }

  private formatToastOutput(raw: string | undefined | null, fallback: string): string {
    const trimmed = (raw || '').trim();
    if (!trimmed) return fallback;
    const lines = trimmed.split(/\r?\n/).map(l => l.trimEnd()).filter(Boolean);
    if (lines.length <= 3 && trimmed.length <= 260) {
      return trimmed;
    }
    const summaryLine = lines.find(l => /\d+\s+files?\s+changed/i.test(l));
    const head = lines.slice(0, 2);
    if (summaryLine && !head.includes(summaryLine)) {
      head.push(summaryLine);
    } else if (lines.length > 2) {
      head.push(`… (+${lines.length - 2} more lines)`);
    }
    const result = head.join('\n');
    return result.length > 280 ? result.slice(0, 277) + '...' : result;
  }

  async addToGitignore(pattern: string): Promise<void> {
    const id = this.activeTabId();
    if (!id || !pattern.trim()) return;
    try {
      const res = await firstValueFrom(this.api.addToGitignore(id, pattern));
      await this.refreshActiveRepo(false);
      if (res.added) {
        this.showToast('success', `Added "${res.pattern}" to .gitignore`);
      } else {
        this.showToast('info', `"${res.pattern}" is already in .gitignore`);
      }
    } catch (e: any) {
      this.showToast('error', e?.error?.message || e?.message || 'Failed to update .gitignore');
    }
  }

  showToast(type: ToastNotice['type'], text: string): void {
    this.toast.set({ type, text });
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => {
      this.toast.set(null);
    }, 5000);
  }

  dismissToast(): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.toast.set(null);
  }
}
