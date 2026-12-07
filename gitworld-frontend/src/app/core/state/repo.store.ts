import { Injectable, computed, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { GitApiService } from '../services/git-api.service';
import {
  AppSettings,
  CommitDetails,
  CommitNode,
  GitCommandResult,
  RecentRepo,
  RefsResponse,
  RepoTab,
  StatusResponse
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

  readonly selectedMode = signal<'WIP' | 'COMMIT'>('WIP');
  readonly selectedCommitSha = signal<string | null>(null);
  readonly commitDetails = signal<CommitDetails | null>(null);

  readonly activeDiff = signal<{ path: string; content: string; editable?: boolean; staged?: boolean } | null>(null);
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
  readonly folderPickerOpen = signal(false);
  readonly cloneModalOpen = signal(false);
  readonly settingsOpen = signal(false);
  readonly settings = signal<AppSettings>({
    defaultPullMode: 'ff-possible',
    activeProfileId: null,
    profiles: [],
    sshKeyPath: '',
    githubClientId: '',
    githubUser: '',
    githubConnected: false
  });
  readonly activeProfile = computed(() => {
    const s = this.settings();
    if (!s.profiles.length) return null;
    return s.profiles.find(p => p.id === s.activeProfileId) ?? s.profiles[0];
  });
  readonly remoteConflict = signal<{ remoteBranch: string; localName: string } | null>(null);

  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private api: GitApiService) {
    this.api.repoRefresh$.subscribe((repoId) => {
      if (repoId === this.activeTabId()) {
        this.refreshActiveRepo(false);
      }
    });
  }

  async bootstrap(): Promise<void> {
    await this.api.init();
    try {
      const s = await firstValueFrom(this.api.getSettings());
      this.settings.set(s);
    } catch {
    }
    await this.loadTabs();
  }

  async saveSettings(next: Partial<AppSettings>): Promise<void> {
    const saved = await firstValueFrom(this.api.updateSettings(next));
    this.settings.set(saved);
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
    this.activeTabId.set(snapshot.activeTabId);
    if (snapshot.activeTabId) {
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

    const [graphRes, statusRes, refsRes, undoRes] = await Promise.all([
      firstValueFrom(this.api.getGraph(id, 0, resetGraph ? 500 : Math.max(500, this.commits().length))),
      firstValueFrom(this.api.getStatus(id)),
      firstValueFrom(this.api.getRefs(id)),
      firstValueFrom(this.api.getUndoState(id)).catch(() => ({ canUndo: false, canRedo: false, undoLabel: '', redoLabel: '' }))
    ]);

    this.commits.set(graphRes.commits);
    this.hasMoreCommits.set(graphRes.hasMore);
    this.wipCount.set(graphRes.wipCount);
    this.headSha.set(graphRes.headSha);
    this.status.set(statusRes);
    this.refs.set(refsRes);
    this.undoState.set(undoRes);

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
    const res = await firstValueFrom(this.api.getGraph(id, current.length, 500));
    this.commits.set([...current, ...res.commits]);
    this.hasMoreCommits.set(res.hasMore);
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
    const diff = await firstValueFrom(this.api.getWorkingDiff(id, path, staged));
    this.activeDiff.set({ ...diff, editable: true, staged });
  }

  async openCommitFileDiff(sha: string, path: string): Promise<void> {
    const id = this.activeTabId();
    if (!id) return;
    const diff = await firstValueFrom(this.api.getCommitFileDiff(id, sha, path));
    this.activeDiff.set({ ...diff, editable: false });
  }

  closeDiff(): void {
    this.activeDiff.set(null);
  }

  async undo(): Promise<void> {
    await this.runGitAction('Undo', id => firstValueFrom(this.api.undo(id)));
  }

  async redo(): Promise<void> {
    await this.runGitAction('Redo', id => firstValueFrom(this.api.redo(id)));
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
    this.terminalOpen.update(v => !v);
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

  showToast(type: ToastNotice['type'], text: string): void {
    this.toast.set({ type, text });
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => {
      this.toast.set(null);
    }, 5000);
  }
}
