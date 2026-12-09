import { ChangeDetectionStrategy, Component, HostListener, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { GitApiService } from '../../core/services/git-api.service';
import { PromptDialogService } from '../../core/services/prompt-dialog.service';
import { RepoStore } from '../../core/state/repo.store';
import { AuthorAvatarComponent } from '../../shared/author-avatar/author-avatar.component';

type PullMode = 'fetch' | 'ff-possible' | 'ff-only' | 'rebase';

@Component({
  selector: 'app-action-toolbar',
  standalone: true,
  imports: [CommonModule, LucideAngularModule, AuthorAvatarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toolbar">
      <!-- LEFT BREADCRUMB -->
      <div class="breadcrumbs">
        @if (store.activeTab(); as tab) {
          <div class="crumb">
            <span class="crumb-label">repository</span>
            <span class="crumb-val">{{ tab.name }}</span>
          </div>
          <lucide-icon name="chevron-right" [size]="14" class="crumb-sep"></lucide-icon>
          <div class="crumb">
            <span class="crumb-label">branch</span>
            <span class="crumb-val branch">{{ tab.currentBranch }}</span>
          </div>
        } @else {
          <span class="crumb-label">No repository open</span>
        }
      </div>

      <!-- CENTER STACKED TOOLBAR BUTTONS -->
      <div class="actions">
        <button
          class="gk-btn"
          [disabled]="!canRun() || !store.undoState().canUndo"
          (click)="store.undo()"
          [title]="store.undoState().undoLabel ? 'Undo: ' + store.undoState().undoLabel : 'Nothing to undo'"
        >
          <span class="gk-label">Undo</span>
          <lucide-icon name="undo-2" [size]="16"></lucide-icon>
        </button>

        <button
          class="gk-btn"
          [disabled]="!canRun() || !store.undoState().canRedo"
          (click)="store.redo()"
          [title]="store.undoState().redoLabel ? 'Redo: ' + store.undoState().redoLabel : 'Nothing to redo'"
        >
          <span class="gk-label">Redo</span>
          <lucide-icon name="redo-2" [size]="16"></lucide-icon>
        </button>

        <div class="gk-sep"></div>

        <div class="split-group" (click)="$event.stopPropagation()">
          <button
            class="gk-btn"
            [disabled]="!canRun()"
            (click)="runSelectedPull()"
            [title]="pullModeLabel()"
          >
            <span class="gk-label">{{ defaultPullMode() === 'fetch' ? 'Fetch' : 'Pull' }}</span>
            <lucide-icon [name]="defaultPullMode() === 'fetch' ? 'refresh-cw' : 'arrow-down'" [size]="16"></lucide-icon>
          </button>
          <button
            class="gk-caret"
            [disabled]="!store.activeTabId()"
            (click)="pullMenuOpen.set(!pullMenuOpen())"
            title="Select default pull/fetch operation"
          >
            <lucide-icon name="chevron-down" [size]="13"></lucide-icon>
          </button>

          @if (pullMenuOpen()) {
            <div class="pull-menu">
              <div class="pull-menu-title">
                Select a default pull/fetch operation to execute when clicking this button
              </div>
              <button
                class="pull-option"
                [class.selected]="defaultPullMode() === 'fetch'"
                (click)="selectAndRunPull('fetch')"
              >
                <span class="radio">{{ defaultPullMode() === 'fetch' ? '◉' : '○' }}</span>
                <span>Fetch All</span>
              </button>
              <button
                class="pull-option"
                [class.selected]="defaultPullMode() === 'ff-possible'"
                (click)="selectAndRunPull('ff-possible')"
              >
                <span class="radio">{{ defaultPullMode() === 'ff-possible' ? '◉' : '○' }}</span>
                <span>Pull (fast-forward if possible)</span>
              </button>
              <button
                class="pull-option"
                [class.selected]="defaultPullMode() === 'ff-only'"
                (click)="selectAndRunPull('ff-only')"
              >
                <span class="radio">{{ defaultPullMode() === 'ff-only' ? '◉' : '○' }}</span>
                <span>Pull (fast-forward only)</span>
              </button>
              <button
                class="pull-option"
                [class.selected]="defaultPullMode() === 'rebase'"
                (click)="selectAndRunPull('rebase')"
              >
                <span class="radio">{{ defaultPullMode() === 'rebase' ? '◉' : '○' }}</span>
                <span>Pull (rebase)</span>
              </button>
            </div>
          }
        </div>

        <button class="gk-btn" [disabled]="!canRun()" (click)="onPush()" title="Push to remote">
          <span class="gk-label">Push</span>
          <lucide-icon name="arrow-up" [size]="16"></lucide-icon>
        </button>

        <button class="gk-btn" [disabled]="!canRun()" (click)="onBranch()" title="Create new branch at HEAD">
          <span class="gk-label">Branch</span>
          <lucide-icon name="git-branch" [size]="16"></lucide-icon>
        </button>

        <button class="gk-btn" [disabled]="!canRun()" (click)="onStash()" title="Stash current changes">
          <span class="gk-label">Stash</span>
          <lucide-icon name="archive" [size]="16"></lucide-icon>
        </button>

        <button class="gk-btn" [disabled]="!canRun()" (click)="onPopStash()" title="Pop latest stash">
          <span class="gk-label">Pop</span>
          <lucide-icon name="archive-restore" [size]="16"></lucide-icon>
        </button>

        @if (store.status()?.inProgressOp; as op) {
          <button
            class="gk-btn abort-op-btn"
            [disabled]="!canRun()"
            (click)="store.abortMerge()"
            [title]="'Abort ' + op.toLowerCase()"
          >
            <span class="gk-label">{{ op === 'REBASE' ? 'Abort Rebase' : op === 'CHERRY_PICK' ? 'Abort Pick' : op === 'REVERT' ? 'Abort Revert' : 'Abort Merge' }}</span>
            <lucide-icon name="rotate-ccw" [size]="16"></lucide-icon>
          </button>
        }

        <button
          class="gk-btn"
          [class.active-btn]="store.terminalOpen()"
          [disabled]="!store.activeTabId()"
          (click)="store.toggleTerminal()"
          title="Toggle built-in terminal in repository"
        >
          <span class="gk-label">Terminal</span>
          <lucide-icon name="terminal" [size]="16"></lucide-icon>
        </button>

        <button
          class="gk-btn ai-launch-btn"
          [disabled]="!store.activeTabId()"
          (click)="store.openAiTerminal()"
          title="Open AI Agent in terminal (configure command in Settings)"
        >
          <span class="gk-label ai-label">AI</span>
          <lucide-icon name="sparkles" [size]="16" class="ai-icon"></lucide-icon>
        </button>
      </div>

      <!-- RIGHT LOCATE HEAD, PROFILE SELECTOR & SETTINGS -->
      <div class="right-tools">
        <button
          class="gk-btn"
          [disabled]="!store.headSha()"
          (click)="store.scrollToHead()"
          title="Scroll graph to current HEAD commit"
        >
          <span class="gk-label">Locate</span>
          <lucide-icon name="crosshair" [size]="16"></lucide-icon>
        </button>

        <div class="profile-picker-wrap" (click)="$event.stopPropagation()">
          <button
            class="gk-btn profile-btn"
            (click)="profileMenuOpen.set(!profileMenuOpen()); pullMenuOpen.set(false)"
            title="Select Git / SSH profile"
          >
            <span class="gk-label">{{ store.activeProfile()?.label || 'Profile' }}</span>
            <div class="profile-icon-row">
              @if (store.activeProfile(); as prof) {
                <app-author-avatar [name]="prof.githubUser || prof.label" [email]="prof.label" [size]="17" />
              } @else {
                <lucide-icon name="user" [size]="16"></lucide-icon>
              }
              <lucide-icon name="chevron-down" [size]="11"></lucide-icon>
            </div>
          </button>

          @if (profileMenuOpen()) {
            <div class="profile-menu">
              <div class="pull-menu-title">Git &amp; SSH Profiles</div>
              @for (p of store.settings().profiles; track p.id) {
                <button
                  class="pull-option"
                  [class.selected]="p.id === store.settings().activeProfileId"
                  (click)="selectProfile(p.id)"
                >
                  <app-author-avatar [name]="p.githubUser || p.label" [email]="p.label" [size]="18" />
                  <div class="pm-meta">
                    <span class="pm-label">{{ p.label }}</span>
                    @if (p.githubConnected) {
                      <span class="pm-sub">&#64;{{ p.githubUser }}</span>
                    } @else if (p.sshKeyPath) {
                      <span class="pm-sub">SSH Key</span>
                    }
                  </div>
                  @if (p.id === store.settings().activeProfileId) {
                    <lucide-icon name="check" [size]="13" class="pm-check"></lucide-icon>
                  }
                </button>
              }
              @if (store.settings().profiles.length === 0) {
                <div class="pm-empty">No profiles configured</div>
              }
              <div class="pm-sep"></div>
              <button class="pull-option" (click)="openProfileSettings()">
                <lucide-icon name="settings" [size]="13"></lucide-icon>
                <span>Manage Profiles...</span>
              </button>
            </div>
          }
        </div>

        <button
          class="gk-btn"
          (click)="store.settingsOpen.set(true)"
          title="Application settings (Profiles, SSH key, defaults)"
        >
          <span class="gk-label">Settings</span>
          <lucide-icon name="settings" [size]="16"></lucide-icon>
        </button>
      </div>
    </div>
  `,
  styles: [`
    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 50px;
      padding: 0 12px;
      background: var(--bg-panel);
      border-bottom: 1px solid var(--border-color);
      gap: 12px;
      flex-shrink: 0;
    }
    .breadcrumbs {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .crumb {
      display: flex;
      flex-direction: column;
      line-height: 1.25;
      min-width: 0;
    }
    .crumb-label {
      font-size: 10px;
      color: var(--text-muted);
    }
    .crumb-val {
      font-size: 12.5px;
      font-weight: 700;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .crumb-val.branch {
      color: var(--accent-blue);
    }
    .crumb-sep {
      color: var(--text-muted);
      font-size: 15px;
    }
    .actions {
      flex: 0 0 auto;
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .split-group {
      position: relative;
      display: flex;
      align-items: stretch;
    }
    .gk-btn {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-width: 52px;
      height: 42px;
      padding: 3px 8px;
      border-radius: 5px;
      color: var(--text-primary);
      transition: background 0.15s;
      gap: 2px;
    }
    .gk-btn:hover:not(:disabled) {
      background: var(--bg-hover);
    }
    .gk-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .ai-launch-btn:not(:disabled) .ai-icon {
      color: #a78bfa;
      filter: drop-shadow(0 0 6px rgba(167, 139, 250, 0.55));
    }
    .ai-launch-btn:not(:disabled) .ai-label {
      background: linear-gradient(90deg, #7dd3fc, #c084fc);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      font-weight: 700;
    }
    .gk-sep {
      width: 1px;
      height: 22px;
      background: var(--border-color);
      margin: 0 4px;
    }
    .gk-btn.active-btn {
      background: rgba(63, 185, 80, 0.16);
      color: var(--accent);
    }
    .gk-btn.abort-op-btn {
      background: rgba(248, 81, 73, 0.16);
      border: 1px solid rgba(248, 81, 73, 0.45);
      color: #ff7b72;
    }
    .gk-btn.abort-op-btn:hover:not(:disabled) {
      background: rgba(248, 81, 73, 0.28);
      color: #ffdcd7;
    }
    :host-context([data-theme='light']) .gk-btn.abort-op-btn {
      background: rgba(207, 34, 46, 0.12);
      border-color: rgba(207, 34, 46, 0.45);
      color: #cf222e;
    }
    :host-context([data-theme='light']) .gk-btn.abort-op-btn:hover:not(:disabled) {
      background: rgba(207, 34, 46, 0.22);
      color: #a40e26;
    }
    .gk-label {
      font-size: 10px;
      color: var(--text-secondary);
      font-weight: 500;
    }
    .gk-icon {
      font-size: 14px;
      line-height: 1.1;
    }
    .gk-icon.mono {
      font-family: var(--font-mono);
      font-weight: 700;
      font-size: 13px;
    }
    .gk-caret {
      width: 18px;
      height: 42px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 4px;
      color: var(--text-secondary);
      font-size: 11px;
    }
    .gk-caret:hover:not(:disabled) {
      background: var(--bg-hover);
      color: var(--text-primary);
    }
    .pull-menu {
      position: absolute;
      top: 46px;
      left: 0;
      z-index: 10000;
      width: 270px;
      background: #232834;
      border: 1px solid #3a4254;
      border-radius: 6px;
      padding: 6px 0;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
    }
    .pull-menu-title {
      padding: 6px 12px 8px;
      font-size: 11px;
      color: var(--text-muted);
      border-bottom: 1px solid var(--border-color);
      line-height: 1.35;
    }
    .pull-option {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      text-align: left;
      padding: 7px 12px;
      font-size: 12px;
      color: var(--text-primary);
    }
    .pull-option:hover {
      background: var(--bg-hover);
    }
    .pull-option.selected {
      background: rgba(63, 185, 80, 0.2);
      color: #ffffff;
    }
    .radio {
      font-size: 13px;
      color: var(--accent);
    }
    .right-tools {
      flex: 1;
      min-width: 0;
      display: flex;
      justify-content: flex-end;
      align-items: center;
      gap: 2px;
    }
    .profile-picker-wrap {
      position: relative;
    }
    .profile-btn {
      min-width: 60px;
    }
    .profile-icon-row {
      display: flex;
      align-items: center;
      gap: 3px;
    }
    .profile-menu {
      position: absolute;
      top: 46px;
      right: 0;
      z-index: 10000;
      width: 240px;
      background: #232834;
      border: 1px solid #3a4254;
      border-radius: 6px;
      padding: 6px 0;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
    }
    .pm-meta {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .pm-label {
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .pm-sub {
      font-size: 10.5px;
      color: var(--text-muted);
    }
    .pm-check {
      color: var(--accent);
    }
    .pm-empty {
      padding: 8px 12px;
      font-size: 11.5px;
      color: var(--text-muted);
    }
    .pm-sep {
      height: 1px;
      background: var(--border-color);
      margin: 4px 0;
    }
  `]
})
export class ActionToolbarComponent {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);
  private readonly prompt = inject(PromptDialogService);

  readonly defaultPullMode = signal<PullMode>('ff-possible');
  readonly pullMenuOpen = signal(false);
  readonly profileMenuOpen = signal(false);

  constructor() {
    effect(() => {
      const m = this.store.settings().defaultPullMode as PullMode;
      if (m) {
        this.defaultPullMode.set(m);
      }
    });
  }

  @HostListener('document:click')
  closeMenus(): void {
    this.pullMenuOpen.set(false);
    this.profileMenuOpen.set(false);
  }

  selectProfile(profileId: string): void {
    this.profileMenuOpen.set(false);
    this.store.activateProfile(profileId);
  }

  openProfileSettings(): void {
    this.profileMenuOpen.set(false);
    this.store.settingsOpen.set(true);
  }

  canRun(): boolean {
    return !!this.store.activeTabId() && !this.store.busyAction();
  }

  pullModeLabel(): string {
    return switchLabel(this.defaultPullMode());
  }

  selectAndRunPull(mode: PullMode): void {
    this.defaultPullMode.set(mode);
    this.pullMenuOpen.set(false);
    this.runSelectedPull();
  }

  runSelectedPull(): void {
    const mode = this.defaultPullMode();
    if (mode === 'fetch') {
      this.store.runGitAction('Fetch All', id => firstValueFrom(this.api.fetch(id)));
      return;
    }
    this.store.runGitAction(switchLabel(mode), id => firstValueFrom(this.api.pull(id, mode)));
  }

  onPush(): void {
    this.store.pushActiveRepo(false);
  }

  async onBranch(): Promise<void> {
    const name = await this.prompt.ask({
      title: 'Create Branch',
      label: 'New branch name (from HEAD):',
      placeholder: 'feature/my-branch',
      confirmText: 'Create & Checkout'
    });
    if (!name?.trim()) return;
    this.store.runGitAction(`Create branch ${name}`, id =>
      firstValueFrom(this.api.createBranch(id, name.trim(), 'HEAD', true))
    );
  }

  async onStash(): Promise<void> {
    const msg = await this.prompt.ask({
      title: 'Stash Changes',
      label: 'Optional stash message:',
      placeholder: 'WIP: description...',
      confirmText: 'Stash'
    });
    if (msg === null) return;
    this.store.runGitAction('Stash', id => firstValueFrom(this.api.stash(id, msg, true)));
  }

  onPopStash(): void {
    this.store.runGitAction('Pop Stash', id => firstValueFrom(this.api.stashPop(id)));
  }
}

function switchLabel(mode: PullMode): string {
  switch (mode) {
    case 'fetch': return 'Fetch All';
    case 'ff-only': return 'Pull (fast-forward only)';
    case 'rebase': return 'Pull (rebase)';
    default: return 'Pull (fast-forward if possible)';
  }
}
