import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { GitApiService } from '../../core/services/git-api.service';
import { PromptDialogService } from '../../core/services/prompt-dialog.service';
import { RepoStore } from '../../core/state/repo.store';
import { CommitNode, RefBadge } from '../../core/models/git.models';
import { AuthorAvatarComponent } from '../../shared/author-avatar/author-avatar.component';

@Component({
  selector: 'app-commit-graph',
  standalone: true,
  imports: [CommonModule, LucideAngularModule, AuthorAvatarComponent],
  template: `
    <div class="graph-container">
      <div class="graph-header">
        <span class="col-graph">Graph</span>
        <span class="col-msg">Commit Message & Refs</span>
        <span class="col-author">Author</span>
        <span class="col-date">Date</span>
        <span class="col-sha">SHA</span>
      </div>

      <div class="graph-scroll">
        <!-- WIP ROW -->
        @if (store.wipCount() > 0) {
          <div
            class="commit-row wip-row"
            [class.selected]="store.selectedMode() === 'WIP'"
            (click)="store.selectWip()"
          >
            <div class="lane-cell" [style.width.px]="graphWidth()">
              <svg [attr.width]="graphWidth()" height="32">
                <circle cx="16" cy="16" r="5" fill="none" stroke="#d29922" stroke-width="2" stroke-dasharray="2,2" />
              </svg>
            </div>
            <div class="msg-cell">
              <span class="wip-badge">WIP</span>
              <span class="wip-text">// Work in progress ({{ store.wipCount() }} changed file{{ store.wipCount() === 1 ? '' : 's' }})</span>
            </div>
            <div class="author-cell">Working Tree</div>
            <div class="date-cell">Now</div>
            <div class="sha-cell">-------</div>
          </div>
        }

        <!-- COMMIT ROWS -->
        @for (c of store.commits(); track c.sha) {
          <div
            class="commit-row"
            [attr.data-sha]="c.sha"
            [class.selected]="store.selectedMode() === 'COMMIT' && store.selectedCommitSha() === c.sha"
            [class.head-row]="c.sha === store.headSha()"
            (click)="store.selectCommit(c.sha)"
            (dblclick)="onCommitDblClick(c)"
            (contextmenu)="openContextMenu($event, c)"
          >
            <div class="lane-cell" [style.width.px]="graphWidth()">
              <svg [attr.width]="graphWidth()" height="32">
                @for (pl of c.passingLanes; track pl.lane) {
                  <line
                    [attr.x1]="laneX(pl.lane)"
                    y1="0"
                    [attr.x2]="laneX(pl.lane)"
                    y2="32"
                    [attr.stroke]="pl.color"
                    stroke-width="2"
                  />
                }
                @for (ie of c.incomingEdges; track ie.fromLane + '_' + ie.toLane) {
                  <path
                    [attr.d]="incomingEdgePath(ie.fromLane, ie.toLane)"
                    fill="none"
                    [attr.stroke]="ie.color"
                    stroke-width="2"
                  />
                }
                @for (e of c.edges; track e.toSha + '_' + e.toLane) {
                  <path
                    [attr.d]="edgePath(e.fromLane, e.toLane)"
                    fill="none"
                    [attr.stroke]="e.color"
                    stroke-width="2"
                  />
                }
                <circle
                  [attr.cx]="laneX(c.lane)"
                  cy="16"
                  [attr.r]="c.sha === store.headSha() ? 6 : 4.5"
                  [attr.fill]="c.color"
                  [attr.stroke]="c.sha === store.headSha() ? '#ffffff' : '#161920'"
                  stroke-width="1.5"
                />
              </svg>
            </div>

            <div class="msg-cell">
              @for (ref of c.refs; track ref.fullName) {
                <span
                  class="ref-badge"
                  [class.head-badge]="ref.head"
                  [class.detached-head-badge]="ref.type === 'HEAD'"
                  [class.local-badge]="ref.type === 'LOCAL_BRANCH'"
                  [class.remote-badge]="ref.type === 'REMOTE_BRANCH'"
                  [class.tag-badge]="ref.type === 'TAG'"
                  (dblclick)="onRefBadgeDblClick($event, ref)"
                  title="Double-click to checkout"
                >
                  @if (ref.head) {
                    <span class="head-dot">●</span>
                  }
                  {{ ref.name }}
                </span>
              }
              <span class="commit-title" [title]="c.fullMessage">{{ c.message }}</span>
              <div class="row-actions" (click)="$event.stopPropagation()">
                <button title="Create branch here" (click)="branchAtCommit(c)">
                  <lucide-icon name="git-branch" [size]="12"></lucide-icon>
                </button>
                <button title="Create tag here" (click)="tagAtCommit(c)">
                  <lucide-icon name="tag" [size]="12"></lucide-icon>
                </button>
                <button title="Checkout commit" (click)="checkoutCommit(c)">
                  <lucide-icon name="check" [size]="12"></lucide-icon>
                </button>
              </div>
            </div>

            <div class="author-cell" [title]="c.authorName + ' <' + c.authorEmail + '>'">
              <app-author-avatar [name]="c.authorName" [email]="c.authorEmail" [size]="18" />
              <span class="author-name">{{ c.authorName }}</span>
            </div>
            <div class="date-cell">{{ formatDate(c.timestamp) }}</div>
            <div class="sha-cell">{{ c.shortSha }}</div>
          </div>
        }

        @if (store.hasMoreCommits()) {
          <div class="load-more-wrap">
            <button class="load-more-btn" (click)="store.loadMoreCommits()">Load older commits...</button>
          </div>
        }
      </div>

      @if (contextMenu(); as cm) {
        <div
          class="ctx-menu"
          [style.left.px]="cm.x"
          [style.top.px]="cm.y"
          (click)="$event.stopPropagation()"
        >
          @if (localBranchesFor(cm.commit).length > 0) {
            @for (b of localBranchesFor(cm.commit); track b.fullName) {
              @if (b.head) {
                <button class="ctx-item" (click)="ctxPull()">Pull ({{ b.name }})</button>
                <button class="ctx-item" (click)="ctxPush()">Push ({{ b.name }})</button>
                <button class="ctx-item" (click)="ctxRenameBranch(b.name)">Rename {{ b.name }}</button>
                <button class="ctx-item" (click)="ctxCopyText(b.name, 'branch name')">Copy branch name</button>
              } @else {
                <button class="ctx-item" (click)="ctxFastForward(b.name)">
                  Fast-forward {{ currentBranchName() }} to {{ b.name }}
                </button>
                <button class="ctx-item" (click)="ctxMergeBranch(b.name)">
                  Merge {{ b.name }} into {{ currentBranchName() }}
                </button>
                <button class="ctx-item" (click)="ctxRebaseBranch(b.name)">
                  Rebase {{ currentBranchName() }} onto {{ b.name }}
                </button>
                <button class="ctx-item" (click)="ctxCheckoutBranch(b.name)">Checkout {{ b.name }}</button>
                <button class="ctx-item" (click)="ctxRenameBranch(b.name)">Rename {{ b.name }}</button>
                <button class="ctx-item danger" (click)="ctxDeleteBranch(b.name)">Delete {{ b.name }}</button>
                <button class="ctx-item" (click)="ctxCopyText(b.name, 'branch name')">Copy branch name</button>
              }
            }
            <div class="ctx-sep"></div>
          }

          @for (rb of remoteBranchesFor(cm.commit); track rb.fullName) {
            <button class="ctx-item" (click)="ctxFastForward(rb.name)">
              Fast-forward {{ currentBranchName() }} to {{ rb.name }}
            </button>
            <button class="ctx-item" (click)="ctxMergeBranch(rb.name)">
              Merge {{ rb.name }} into {{ currentBranchName() }}
            </button>
            <button class="ctx-item" (click)="ctxRebaseBranch(rb.name)">
              Rebase {{ currentBranchName() }} onto {{ rb.name }}
            </button>
            <button class="ctx-item" (click)="ctxCheckoutRemote(rb.name)">Checkout {{ rb.name }}</button>
            <button class="ctx-item danger" (click)="ctxDeleteRemoteBranch(rb.name)">Delete {{ rb.name }}</button>
            <button class="ctx-item" (click)="ctxCopyText(rb.name, 'branch name')">Copy branch name</button>
          }
          @if (remoteBranchesFor(cm.commit).length > 0) {
            <div class="ctx-sep"></div>
          }

          @for (t of tagsFor(cm.commit); track t.fullName) {
            <button class="ctx-item" (click)="ctxPushTag(t.name)">Push tag {{ t.name }} to origin</button>
            <button class="ctx-item" (click)="ctxCheckoutTag(t.name)">Checkout tag {{ t.name }}</button>
            <button class="ctx-item danger" (click)="ctxDeleteTag(t.name)">Delete tag {{ t.name }}</button>
            <button class="ctx-item danger" (click)="ctxDeleteRemoteTag(t.name)">Delete tag {{ t.name }} on origin</button>
          }
          @if (tagsFor(cm.commit).length > 0) {
            <div class="ctx-sep"></div>
          }

          <button class="ctx-item" (click)="ctxCheckoutCommit(cm.commit)">Checkout this commit</button>
          <button class="ctx-item" (click)="ctxBranchAtCommit(cm.commit)">Create branch here</button>
          <button class="ctx-item" (click)="ctxCherryPick(cm.commit)">Cherry-pick commit</button>
          <button class="ctx-item" (click)="ctxRevert(cm.commit)">Revert commit</button>

          <div class="ctx-submenu-wrap">
            <button class="ctx-item has-sub">
              <span>Reset {{ currentBranchName() }} to this commit</span>
              <span>▸</span>
            </button>
            <div class="ctx-submenu">
              <button class="ctx-item" (click)="ctxReset(cm.commit, 'soft')">
                Soft (keep all changes staged)
              </button>
              <button class="ctx-item" (click)="ctxReset(cm.commit, 'mixed')">
                Mixed (keep working tree changes)
              </button>
              <button class="ctx-item danger" (click)="ctxReset(cm.commit, 'hard')">
                Hard (discard all changes)
              </button>
            </div>
          </div>

          <div class="ctx-sep"></div>
          <button class="ctx-item" (click)="ctxTagAtCommit(cm.commit, false)">Create tag here</button>
          <button class="ctx-item" (click)="ctxTagAtCommit(cm.commit, true)">Create annotated tag here</button>

          <div class="ctx-sep"></div>
          <button class="ctx-item" (click)="ctxCopySha(cm.commit.sha)">Copy commit SHA ({{ cm.commit.shortSha }})</button>
          <button class="ctx-item" (click)="ctxCopyMessage(cm.commit.fullMessage)">Copy commit message</button>
        </div>
      }
    </div>
  `,
  styles: [`
    .graph-container {
      display: flex;
      flex-direction: column;
      height: 100%;
      background: var(--bg-app);
      overflow: hidden;
    }
    .graph-header {
      display: flex;
      align-items: center;
      height: 28px;
      padding: 0 12px;
      font-size: 11px;
      font-weight: 600;
      color: var(--text-muted);
      background: var(--bg-panel);
      border-bottom: 1px solid var(--border-color);
      gap: 8px;
      flex-shrink: 0;
    }
    .col-graph { width: 110px; }
    .col-msg { flex: 1; }
    .col-author { width: 165px; }
    .col-date { width: 100px; }
    .col-sha { width: 68px; text-align: right; }

    .graph-scroll {
      flex: 1;
      overflow-y: auto;
      overflow-x: hidden;
    }
    .commit-row {
      display: flex;
      align-items: center;
      height: 32px;
      padding: 0 12px;
      gap: 8px;
      cursor: pointer;
      border-bottom: 1px solid rgba(255, 255, 255, 0.025);
      transition: background 0.1s;
    }
    .commit-row:hover {
      background: var(--bg-hover);
    }
    .commit-row.selected {
      background: var(--bg-active);
    }
    .commit-row.head-row {
      background: rgba(63, 185, 80, 0.08);
      box-shadow: inset 3px 0 0 var(--accent);
    }
    .commit-row.head-row.selected {
      background: rgba(63, 185, 80, 0.16);
    }
    .wip-row {
      background: rgba(210, 153, 34, 0.06);
    }
    .lane-cell {
      flex-shrink: 0;
      height: 32px;
      overflow: hidden;
    }
    .msg-cell {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .commit-title {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--text-primary);
      font-size: 12.5px;
    }
    .wip-badge {
      font-size: 10px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 4px;
      background: rgba(210, 153, 34, 0.22);
      color: var(--accent-orange);
    }
    .wip-text {
      color: var(--accent-orange);
      font-style: italic;
      font-size: 12px;
    }
    .ref-badge {
      font-size: 11px;
      font-weight: 600;
      padding: 1px 7px;
      border-radius: 10px;
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .local-badge {
      background: rgba(63, 185, 80, 0.18);
      color: var(--accent);
      border: 1px solid rgba(63, 185, 80, 0.35);
    }
    .remote-badge {
      background: rgba(88, 166, 255, 0.16);
      color: var(--accent-blue);
      border: 1px solid rgba(88, 166, 255, 0.3);
    }
    .tag-badge {
      background: rgba(210, 153, 34, 0.18);
      color: var(--accent-orange);
      border: 1px solid rgba(210, 153, 34, 0.35);
    }
    .head-badge {
      box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.45);
    }
    .detached-head-badge {
      background: rgba(240, 136, 62, 0.25);
      color: #ffa657;
      border: 1px solid #f0883e;
    }
    .head-dot {
      font-size: 8px;
    }
    .row-actions {
      display: none;
      margin-left: auto;
      gap: 4px;
      flex-shrink: 0;
    }
    .commit-row:hover .row-actions {
      display: flex;
    }
    .row-actions button {
      font-size: 11px;
      padding: 2px 5px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.08);
      color: var(--text-secondary);
    }
    .row-actions button:hover {
      background: rgba(88, 166, 255, 0.25);
      color: var(--text-primary);
    }
    .author-cell {
      width: 165px;
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      color: var(--text-secondary);
      flex-shrink: 0;
      min-width: 0;
    }
    .author-name {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .date-cell {
      width: 100px;
      font-size: 11px;
      color: var(--text-muted);
      flex-shrink: 0;
    }
    .sha-cell {
      width: 68px;
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--text-muted);
      text-align: right;
      flex-shrink: 0;
    }
    .load-more-wrap {
      padding: 12px;
      display: flex;
      justify-content: center;
    }
    .load-more-btn {
      padding: 6px 14px;
      border-radius: 5px;
      background: var(--bg-panel-alt);
      border: 1px solid var(--border-color);
      color: var(--text-secondary);
      font-size: 12px;
    }
    .load-more-btn:hover {
      background: var(--bg-hover);
      color: var(--text-primary);
    }
    .ctx-menu {
      position: fixed;
      z-index: 10000;
      min-width: 240px;
      background: var(--bg-panel-alt);
      border: 1px solid var(--border-color);
      border-radius: 6px;
      padding: 5px 0;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
    }
    .ctx-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      text-align: left;
      padding: 6px 14px;
      font-size: 12px;
      color: var(--text-primary);
    }
    .ctx-item:hover {
      background: var(--accent-blue);
      color: #0d1117;
      font-weight: 500;
    }
    .ctx-item.danger:hover {
      background: var(--accent-red);
      color: #ffffff;
    }
    .ctx-sep {
      height: 1px;
      background: var(--border-color);
      margin: 4px 0;
    }
    .ctx-submenu-wrap {
      position: relative;
    }
    .ctx-submenu {
      display: none;
      position: absolute;
      left: 100%;
      top: -4px;
      min-width: 230px;
      background: var(--bg-panel-alt);
      border: 1px solid var(--border-color);
      border-radius: 6px;
      padding: 5px 0;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
    }
    .ctx-submenu-wrap:hover .ctx-submenu {
      display: block;
    }
  `]
})
export class CommitGraphComponent {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);
  private readonly prompt = inject(PromptDialogService);

  readonly contextMenu = signal<{ x: number; y: number; commit: CommitNode } | null>(null);

  @HostListener('document:click')
  @HostListener('document:keydown.escape')
  closeContextMenu(): void {
    this.contextMenu.set(null);
  }

  openContextMenu(event: MouseEvent, commit: CommitNode): void {
    event.preventDefault();
    event.stopPropagation();
    const menuWidth = 260;
    const menuHeight = 360;
    const x = Math.min(event.clientX, window.innerWidth - menuWidth);
    const y = Math.min(event.clientY, window.innerHeight - menuHeight);
    this.contextMenu.set({ x: Math.max(8, x), y: Math.max(8, y), commit });
  }

  currentBranchName(): string {
    return this.store.status()?.currentBranch || 'HEAD';
  }

  localBranchesFor(c: CommitNode): RefBadge[] {
    return (c.refs || []).filter(r => r.type === 'LOCAL_BRANCH');
  }

  remoteBranchesFor(c: CommitNode): RefBadge[] {
    return (c.refs || []).filter(r => r.type === 'REMOTE_BRANCH');
  }

  ctxCheckoutBranch(name: string): void {
    this.closeContextMenu();
    this.store.runGitAction(`Checkout ${name}`, id => firstValueFrom(this.api.checkout(id, name)));
  }

  ctxCheckoutRemote(name: string): void {
    this.closeContextMenu();
    this.store.checkoutRemoteBranch(name);
  }

  ctxFastForward(name: string): void {
    this.closeContextMenu();
    this.store.runGitAction(`Fast-forward to ${name}`, id => firstValueFrom(this.api.fastForwardBranch(id, name)));
  }

  ctxPull(): void {
    this.closeContextMenu();
    this.store.runGitAction('Pull', id => firstValueFrom(this.api.pull(id, 'ff-possible')));
  }

  ctxPush(): void {
    this.closeContextMenu();
    this.store.pushActiveRepo(false);
  }

  async ctxRenameBranch(oldName: string): Promise<void> {
    this.closeContextMenu();
    const newName = await this.prompt.ask({
      title: `Rename Branch "${oldName}"`,
      label: 'New branch name:',
      defaultValue: oldName,
      confirmText: 'Rename'
    });
    if (!newName?.trim() || newName.trim() === oldName) return;
    this.store.runGitAction(`Rename ${oldName}`, id =>
      firstValueFrom(this.api.renameBranch(id, oldName, newName.trim()))
    );
  }

  ctxDeleteRemoteBranch(name: string): void {
    this.closeContextMenu();
    if (!window.confirm(`Delete remote branch "${name}" from server?`)) return;
    this.store.runGitAction(`Delete ${name}`, id => firstValueFrom(this.api.deleteRemoteBranch(id, name)));
  }

  ctxCopyText(text: string, label: string): void {
    this.closeContextMenu();
    navigator.clipboard?.writeText(text);
    this.store.showToast('info', `Copied ${label}: ${text}`);
  }

  ctxMergeBranch(name: string): void {
    this.closeContextMenu();
    this.store.runGitAction(`Merge ${name}`, id => firstValueFrom(this.api.mergeBranch(id, name)));
  }

  ctxRebaseBranch(name: string): void {
    this.closeContextMenu();
    this.store.runGitAction(`Rebase onto ${name}`, id => firstValueFrom(this.api.rebaseBranch(id, name)));
  }

  ctxDeleteBranch(name: string): void {
    this.closeContextMenu();
    if (!window.confirm(`Delete local branch "${name}"?`)) return;
    this.store.runGitAction(`Delete branch ${name}`, id => firstValueFrom(this.api.deleteBranch(id, name, false)));
  }

  ctxCheckoutCommit(c: CommitNode): void {
    this.closeContextMenu();
    this.checkoutCommit(c);
  }

  ctxBranchAtCommit(c: CommitNode): void {
    this.closeContextMenu();
    this.branchAtCommit(c);
  }

  ctxCherryPick(c: CommitNode): void {
    this.closeContextMenu();
    this.store.runGitAction(`Cherry-pick ${c.shortSha}`, id =>
      firstValueFrom(this.api.cherryPick(id, c.sha))
    );
  }

  ctxRevert(c: CommitNode): void {
    this.closeContextMenu();
    this.store.runGitAction(`Revert ${c.shortSha}`, id =>
      firstValueFrom(this.api.revertCommit(id, c.sha))
    );
  }

  ctxReset(c: CommitNode, mode: 'soft' | 'mixed' | 'hard'): void {
    this.closeContextMenu();
    if (mode === 'hard' && !window.confirm(`Hard reset ${this.currentBranchName()} to ${c.shortSha}? All uncommitted changes will be lost.`)) {
      return;
    }
    this.store.runGitAction(`Reset (${mode}) to ${c.shortSha}`, id =>
      firstValueFrom(this.api.resetToCommit(id, c.sha, mode))
    );
  }

  async ctxTagAtCommit(c: CommitNode, annotated: boolean): Promise<void> {
    this.closeContextMenu();
    const name = await this.prompt.ask({
      title: annotated ? 'Create Annotated Tag' : 'Create Tag',
      label: `Tag name at ${c.shortSha}:`,
      placeholder: 'v1.0.0',
      confirmText: annotated ? 'Next' : 'Create Tag'
    });
    if (!name?.trim()) return;
    const message = annotated
      ? ((await this.prompt.ask({
          title: `Annotation for "${name.trim()}"`,
          label: 'Tag annotation message:',
          confirmText: 'Create Tag'
        })) ?? '')
      : '';
    this.store.runGitAction(`Create tag ${name}`, id =>
      firstValueFrom(this.api.createTag(id, name.trim(), c.sha, message))
    );
  }

  ctxCopySha(sha: string): void {
    this.closeContextMenu();
    navigator.clipboard?.writeText(sha);
    this.store.showToast('info', `Copied ${sha.substring(0, 10)}`);
  }

  ctxCopyMessage(msg: string): void {
    this.closeContextMenu();
    navigator.clipboard?.writeText(msg);
    this.store.showToast('info', 'Copied commit message');
  }

  readonly maxLane = computed(() => {
    let max = 0;
    for (const c of this.store.commits()) {
      if (c.lane > max) max = c.lane;
      for (const pl of c.passingLanes || []) {
        if (pl.lane > max) max = pl.lane;
      }
      for (const e of c.edges) {
        if (e.toLane > max) max = e.toLane;
      }
    }
    return Math.min(max, 12);
  });

  readonly graphWidth = computed(() => Math.max(110, (this.maxLane() + 2) * 16));

  laneX(lane: number): number {
    return 14 + lane * 16;
  }

  incomingEdgePath(fromLane: number, toLane: number): string {
    const x1 = this.laneX(fromLane);
    const x2 = this.laneX(toLane);
    if (x1 === x2) {
      return `M ${x1} 0 L ${x2} 16`;
    }
    return `M ${x1} 0 C ${x1} 9, ${x2} 7, ${x2} 16`;
  }

  edgePath(fromLane: number, toLane: number): string {
    const x1 = this.laneX(fromLane);
    const x2 = this.laneX(toLane);
    if (x1 === x2) {
      return `M ${x1} 16 L ${x2} 32`;
    }
    return `M ${x1} 16 C ${x1} 25, ${x2} 23, ${x2} 32`;
  }

  formatDate(ts: number): string {
    const d = new Date(ts);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' });
  }

  async branchAtCommit(c: CommitNode): Promise<void> {
    const name = await this.prompt.ask({
      title: 'Create Branch',
      label: `New branch name at commit ${c.shortSha}:`,
      placeholder: 'feature/my-branch',
      confirmText: 'Create & Checkout'
    });
    if (!name?.trim()) return;
    this.store.runGitAction(`Create branch ${name}`, id =>
      firstValueFrom(this.api.createBranch(id, name.trim(), c.sha, true))
    );
  }

  tagsFor(c: CommitNode): RefBadge[] {
    return (c.refs || []).filter(r => r.type === 'TAG');
  }

  ctxPushTag(name: string): void {
    this.closeContextMenu();
    this.store.runGitAction(`Push tag ${name}`, id => firstValueFrom(this.api.pushTag(id, name)));
  }

  ctxCheckoutTag(name: string): void {
    this.closeContextMenu();
    this.store.runGitAction(`Checkout tag ${name}`, id => firstValueFrom(this.api.checkout(id, name)));
  }

  ctxDeleteTag(name: string): void {
    this.closeContextMenu();
    if (!window.confirm(`Delete local tag "${name}"?`)) return;
    this.store.runGitAction(`Delete tag ${name}`, id => firstValueFrom(this.api.deleteTag(id, name, false)));
  }

  ctxDeleteRemoteTag(name: string): void {
    this.closeContextMenu();
    if (!window.confirm(`Delete tag "${name}" on origin?`)) return;
    this.store.runGitAction(`Delete remote tag ${name}`, id => firstValueFrom(this.api.deleteTag(id, name, true)));
  }

  async tagAtCommit(c: CommitNode): Promise<void> {
    const name = await this.prompt.ask({
      title: 'Create Tag',
      label: `Tag name at commit ${c.shortSha}:`,
      placeholder: 'v1.0.0',
      confirmText: 'Create Tag'
    });
    if (!name?.trim()) return;
    this.store.runGitAction(`Create tag ${name}`, id =>
      firstValueFrom(this.api.createTag(id, name.trim(), c.sha, ''))
    );
  }

  checkoutCommit(c: CommitNode): void {
    this.store.runGitAction(`Checkout ${c.shortSha}`, id =>
      firstValueFrom(this.api.checkout(id, c.sha))
    );
  }

  onRefBadgeDblClick(event: MouseEvent, ref: RefBadge): void {
    event.stopPropagation();
    if (ref.type === 'LOCAL_BRANCH' || ref.type === 'TAG') {
      this.store.runGitAction(`Checkout ${ref.name}`, id => firstValueFrom(this.api.checkout(id, ref.name)));
    } else if (ref.type === 'REMOTE_BRANCH') {
      this.store.checkoutRemoteBranch(ref.name);
    }
  }

  onCommitDblClick(c: CommitNode): void {
    const local = this.localBranchesFor(c)[0];
    if (local) {
      this.store.runGitAction(`Checkout ${local.name}`, id => firstValueFrom(this.api.checkout(id, local.name)));
      return;
    }
    const remote = this.remoteBranchesFor(c)[0];
    if (remote) {
      this.store.checkoutRemoteBranch(remote.name);
      return;
    }
    this.checkoutCommit(c);
  }
}
