import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { GitApiService } from '../../core/services/git-api.service';
import { PromptDialogService } from '../../core/services/prompt-dialog.service';
import { RepoStore } from '../../core/state/repo.store';
import { getBranchBadgeColors, isMainBranchName } from '../../core/utils/branch-colors';

@Component({
  selector: 'app-left-sidebar',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="left-sidebar">
      <div class="search-box">
        <input
          type="text"
          [ngModel]="filterText()"
          (ngModelChange)="filterText.set($event)"
          placeholder="Filter branches, remotes, tags..."
        />
      </div>

      <div class="sections">
        <!-- QUICK LINKS -->
        <div class="section">
          <div class="section-header" (click)="quickLinksOpen.set(!quickLinksOpen())">
            <lucide-icon [name]="quickLinksOpen() ? 'chevron-down' : 'chevron-right'" [size]="13"></lucide-icon>
            <span class="title">QUICK LINKS</span>
            <span class="count">{{ filteredQuickLinks().length }}</span>
            <button class="mini-add" title="Add Quick Link" (click)="toggleAddQuickLink($event)">
              <lucide-icon name="plus" [size]="12"></lucide-icon>
            </button>
          </div>
          @if (quickLinksOpen()) {
            <div class="section-body">
              @if (addingQuickLink()) {
                <div class="ql-add-form" (click)="$event.stopPropagation()">
                  <input
                    type="text"
                    class="ql-input"
                    [ngModel]="qlName()"
                    (ngModelChange)="qlName.set($event)"
                    (keydown.escape)="cancelAddQuickLink()"
                    placeholder="Name (e.g. Miro, Confluence)"
                  />
                  <input
                    type="text"
                    class="ql-input"
                    [ngModel]="qlUrl()"
                    (ngModelChange)="qlUrl.set($event)"
                    (keydown.enter)="submitQuickLink()"
                    (keydown.escape)="cancelAddQuickLink()"
                    placeholder="https://..."
                  />
                  <div class="ql-form-actions">
                    <button type="button" class="ql-btn-cancel" (click)="cancelAddQuickLink()">Cancel</button>
                    <button type="button" class="ql-btn-add" [disabled]="!qlUrl().trim()" (click)="submitQuickLink()">Add</button>
                  </div>
                </div>
              }
              @for (ql of filteredQuickLinks(); track ql.id) {
                <div class="item ql-item" (click)="openQuickLink(ql.url)" [title]="ql.url">
                  @if (!failedFavicons().has(ql.id)) {
                    <img
                      class="ql-favicon"
                      [src]="faviconUrl(ql.url)"
                      alt=""
                      (error)="markFaviconFailed(ql.id)"
                    />
                  } @else {
                    <lucide-icon name="external-link" [size]="13" class="icon"></lucide-icon>
                  }
                  <span class="label">{{ ql.name }}</span>
                  <div class="item-actions" (click)="$event.stopPropagation()">
                    <button title="Remove quick link" (click)="removeQuickLink(ql.id)">
                      <lucide-icon name="trash-2" [size]="11"></lucide-icon>
                    </button>
                  </div>
                </div>
              }
              @if (filteredQuickLinks().length === 0 && !addingQuickLink()) {
                <div class="ql-empty">No quick links yet — click + to add</div>
              }
            </div>
          }
        </div>

        <!-- LOCAL BRANCHES -->
        <div class="section">
          <div class="section-header" (click)="localOpen.set(!localOpen())">
            <lucide-icon [name]="localOpen() ? 'chevron-down' : 'chevron-right'" [size]="13"></lucide-icon>
            <span class="title">LOCAL</span>
            <span class="count">{{ filteredLocalBranches().length }}</span>
            <button class="mini-add" title="New Branch" (click)="createBranch($event)">
              <lucide-icon name="plus" [size]="12"></lucide-icon>
            </button>
          </div>
          @if (localOpen()) {
            <div class="section-body">
              @for (b of filteredLocalBranches(); track b.name) {
                <div
                  class="item"
                  [class.current]="b.current"
                  (dblclick)="checkoutBranch(b.name)"
                  title="Double-click to checkout"
                >
                  <span
                    class="branch-color-dot"
                    [style.background]="branchColor(b.name, false)"
                    [style.boxShadow]="branchGlow(b.name, false)"
                  ></span>
                  <span class="label" [class.main-branch-label]="isMainBranch(b.name, false)" [style.color]="branchTextColor(b.name, false)">{{ b.name }}</span>
                  @if (isMainBranch(b.name, false)) {
                    <span class="main-pill">MAIN</span>
                  }
                  @if (b.ahead > 0 || b.behind > 0) {
                    <span class="ahead-behind">↑{{ b.ahead }} ↓{{ b.behind }}</span>
                  }
                  <div class="item-actions">
                    @if (!b.current) {
                      <button title="Checkout" (click)="checkoutBranch(b.name)">
                        <lucide-icon name="check" [size]="11"></lucide-icon>
                      </button>
                      <button title="Merge into current" (click)="mergeBranch(b.name)">
                        <lucide-icon name="git-merge" [size]="11"></lucide-icon>
                      </button>
                      <button title="Delete branch" (click)="deleteBranch(b.name)">
                        <lucide-icon name="trash-2" [size]="11"></lucide-icon>
                      </button>
                    }
                  </div>
                </div>
              }
            </div>
          }
        </div>

        <!-- REMOTES / ORIGINS -->
        <div class="section">
          <div class="section-header" (click)="remotesOpen.set(!remotesOpen())">
            <lucide-icon [name]="remotesOpen() ? 'chevron-down' : 'chevron-right'" [size]="13"></lucide-icon>
            <span class="title">REMOTE / ORIGINS</span>
            <span class="count">{{ filteredRemotes().length }}</span>
            <button class="mini-add" title="Add Remote" (click)="addRemote($event)">
              <lucide-icon name="plus" [size]="12"></lucide-icon>
            </button>
          </div>
          @if (remotesOpen()) {
            <div class="section-body">
              @for (r of filteredRemotes(); track r.name) {
                <div class="remote-group">
                  <div class="item remote-header" [title]="r.fetchUrl">
                    <lucide-icon name="cloud" [size]="13" class="icon"></lucide-icon>
                    <span class="label">{{ r.name }}</span>
                    <div class="item-actions">
                      <button title="Edit remote URL" (click)="editRemote(r.name, r.fetchUrl)">
                        <lucide-icon name="pencil" [size]="11"></lucide-icon>
                      </button>
                      <button title="Remove remote" (click)="removeRemote(r.name)">
                        <lucide-icon name="trash-2" [size]="11"></lucide-icon>
                      </button>
                    </div>
                  </div>
                  @for (rb of r.branches; track rb.name) {
                    <div
                      class="item sub-item"
                      (dblclick)="checkoutRemoteBranch(rb.name)"
                      title="Double-click to checkout local tracking branch"
                    >
                      <span
                        class="branch-color-dot remote"
                        [style.background]="branchColor(rb.name, true)"
                      ></span>
                      <span class="label" [style.color]="branchTextColor(rb.name, true)">{{ rb.name }}</span>
                      <div class="item-actions">
                        <button title="Checkout local branch" (click)="checkoutRemoteBranch(rb.name)">
                          <lucide-icon name="check" [size]="11"></lucide-icon>
                        </button>
                      </div>
                    </div>
                  }
                </div>
              }
            </div>
          }
        </div>

        <!-- TAGS -->
        <div class="section">
          <div class="section-header" (click)="tagsOpen.set(!tagsOpen())">
            <lucide-icon [name]="tagsOpen() ? 'chevron-down' : 'chevron-right'" [size]="13"></lucide-icon>
            <span class="title">TAGS</span>
            <span class="count">{{ filteredTags().length }}</span>
            <button class="mini-add" title="Create Tag on HEAD" (click)="createTag($event)">
              <lucide-icon name="plus" [size]="12"></lucide-icon>
            </button>
          </div>
          @if (tagsOpen()) {
            <div class="section-body">
              @for (t of filteredTags(); track t.name) {
                <div class="item" (dblclick)="checkoutTag(t.name)">
                  <lucide-icon name="tag" [size]="13" class="icon"></lucide-icon>
                  <span class="label">{{ t.name }}</span>
                  <div class="item-actions">
                    <button title="Push tag to origin" (click)="pushTag(t.name)">
                      <lucide-icon name="arrow-up" [size]="11"></lucide-icon>
                    </button>
                    <button title="Delete tag" (click)="deleteTag(t.name)">
                      <lucide-icon name="trash-2" [size]="11"></lucide-icon>
                    </button>
                  </div>
                </div>
              }
            </div>
          }
        </div>

        <!-- STASHES -->
        <div class="section">
          <div class="section-header" (click)="stashesOpen.set(!stashesOpen())">
            <lucide-icon [name]="stashesOpen() ? 'chevron-down' : 'chevron-right'" [size]="13"></lucide-icon>
            <span class="title">STASHES</span>
            <span class="count">{{ stashes().length }}</span>
          </div>
          @if (stashesOpen()) {
            <div class="section-body">
              @for (s of stashes(); track s.id) {
                <div class="item" [title]="s.message">
                  <lucide-icon name="archive" [size]="13" class="icon"></lucide-icon>
                  <span class="label">{{ s.id }}: {{ s.message }}</span>
                  <div class="item-actions">
                    <button title="Pop stash" (click)="popStash(s.id)">
                      <lucide-icon name="archive-restore" [size]="11"></lucide-icon>
                    </button>
                    <button title="Apply stash" (click)="applyStash(s.id)">
                      <lucide-icon name="check" [size]="11"></lucide-icon>
                    </button>
                    <button title="Drop stash" (click)="dropStash(s.id)">
                      <lucide-icon name="trash-2" [size]="11"></lucide-icon>
                    </button>
                  </div>
                </div>
              }
            </div>
          }
        </div>
      </div>
    </div>
  `,
  styles: [`
    .left-sidebar {
      display: flex;
      flex-direction: column;
      height: 100%;
      background: var(--bg-panel);
      border-right: 1px solid var(--border-color);
      overflow: hidden;
    }
    .search-box {
      padding: 8px;
      border-bottom: 1px solid var(--border-color);
    }
    .search-box input {
      width: 100%;
      padding: 5px 8px;
      font-size: 12px;
    }
    .sections {
      flex: 1;
      overflow-y: auto;
      padding: 4px 0;
    }
    .section-header {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.5px;
      color: var(--text-secondary);
      cursor: pointer;
    }
    .section-header:hover {
      background: var(--bg-hover);
      color: var(--text-primary);
    }
    .title {
      flex: 1;
    }
    .count {
      font-size: 10px;
      padding: 1px 5px;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.08);
      color: var(--text-muted);
    }
    .mini-add {
      width: 18px;
      height: 18px;
      border-radius: 4px;
      font-size: 14px;
      line-height: 1;
      color: var(--text-secondary);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .mini-add:hover {
      background: rgba(88, 166, 255, 0.2);
      color: var(--accent-blue);
    }
    .item {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px 4px 18px;
      font-size: 12px;
      color: var(--text-secondary);
      cursor: pointer;
    }
    .item:hover {
      background: var(--bg-hover);
      color: var(--text-primary);
    }
    .item.current {
      color: var(--accent);
      font-weight: 600;
      background: rgba(63, 185, 80, 0.08);
    }
    .item.sub-item {
      padding-left: 28px;
    }
    .remote-header {
      font-weight: 600;
      color: var(--accent-blue);
    }
    .label {
      flex: 1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ahead-behind {
      font-size: 10px;
      font-family: var(--font-mono);
      color: var(--accent-purple);
    }
    .branch-color-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .branch-color-dot.remote {
      width: 7px;
      height: 7px;
      opacity: 0.88;
    }
    .main-branch-label {
      font-weight: 700;
    }
    .main-pill {
      font-size: 9px;
      font-weight: 800;
      letter-spacing: 0.04em;
      padding: 0 5px;
      border-radius: 4px;
      background: rgba(248, 81, 73, 0.25);
      color: #ff6b6b;
      border: 1px solid rgba(255, 92, 92, 0.65);
      box-shadow: 0 0 6px rgba(248, 81, 73, 0.4);
      flex-shrink: 0;
    }
    .item-actions {
      display: none;
      gap: 3px;
    }
    .item:hover .item-actions {
      display: flex;
    }
    .item-actions button {
      font-size: 11px;
      padding: 1px 4px;
      border-radius: 3px;
      color: var(--text-secondary);
    }
    .item-actions button:hover {
      background: rgba(255, 255, 255, 0.12);
      color: var(--text-primary);
    }
    .ql-add-form {
      display: flex;
      flex-direction: column;
      gap: 5px;
      padding: 6px 10px 8px;
      background: rgba(148, 163, 184, 0.06);
      border-bottom: 1px solid var(--border-color);
    }
    .ql-input {
      width: 100%;
      padding: 4px 7px;
      font-size: 11.5px;
      border-radius: 5px;
    }
    .ql-form-actions {
      display: flex;
      justify-content: flex-end;
      gap: 6px;
    }
    .ql-btn-cancel,
    .ql-btn-add {
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 4px;
    }
    .ql-btn-cancel {
      background: rgba(148, 163, 184, 0.12);
      color: var(--text-secondary);
    }
    .ql-btn-add {
      background: var(--accent-blue);
      color: #09101c;
      font-weight: 700;
    }
    .ql-btn-add:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .ql-favicon {
      width: 14px;
      height: 14px;
      border-radius: 3px;
      flex-shrink: 0;
      object-fit: contain;
    }
    .ql-empty {
      padding: 5px 14px 7px;
      font-size: 11px;
      color: var(--text-muted);
      font-style: italic;
    }
  `]
})
export class LeftSidebarComponent {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);
  private readonly prompt = inject(PromptDialogService);

  readonly filterText = signal('');
  readonly quickLinksOpen = signal(true);
  readonly addingQuickLink = signal(false);
  readonly qlName = signal('');
  readonly qlUrl = signal('');
  readonly failedFavicons = signal<Set<string>>(new Set());
  readonly localOpen = signal(true);
  readonly remotesOpen = signal(true);
  readonly tagsOpen = signal(true);
  readonly stashesOpen = signal(true);

  readonly filteredQuickLinks = computed(() => {
    const q = this.filterText().trim().toLowerCase();
    const list = this.store.quickLinks();
    return q ? list.filter(l => l.name.toLowerCase().includes(q) || l.url.toLowerCase().includes(q)) : list;
  });

  readonly filteredLocalBranches = computed(() => {
    const q = this.filterText().trim().toLowerCase();
    const list = this.store.refs()?.localBranches ?? [];
    return q ? list.filter(b => b.name.toLowerCase().includes(q)) : list;
  });

  readonly filteredRemotes = computed(() => {
    const q = this.filterText().trim().toLowerCase();
    const list = this.store.refs()?.remotes ?? [];
    if (!q) return list;
    return list
      .map(r => ({
        ...r,
        branches: r.branches.filter(b => b.name.toLowerCase().includes(q) || r.name.toLowerCase().includes(q))
      }))
      .filter(r => r.name.toLowerCase().includes(q) || r.branches.length > 0);
  });

  readonly filteredTags = computed(() => {
    const q = this.filterText().trim().toLowerCase();
    const list = this.store.refs()?.tags ?? [];
    return q ? list.filter(t => t.name.toLowerCase().includes(q)) : list;
  });

  readonly stashes = computed(() => this.store.refs()?.stashes ?? []);

  toggleAddQuickLink(event: MouseEvent): void {
    event.stopPropagation();
    this.quickLinksOpen.set(true);
    this.addingQuickLink.update(v => !v);
    if (!this.addingQuickLink()) {
      this.qlName.set('');
      this.qlUrl.set('');
    }
  }

  cancelAddQuickLink(): void {
    this.addingQuickLink.set(false);
    this.qlName.set('');
    this.qlUrl.set('');
  }

  async submitQuickLink(): Promise<void> {
    const url = this.qlUrl().trim();
    if (!url) return;
    await this.store.addQuickLink(this.qlName().trim(), url);
    this.cancelAddQuickLink();
  }

  openQuickLink(url: string): void {
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  removeQuickLink(id: string): void {
    this.store.deleteQuickLink(id);
  }

  faviconUrl(targetUrl: string): string {
    const repoId = this.store.activeTabId();
    return repoId ? this.api.quickLinkFaviconUrl(repoId, targetUrl) : '';
  }

  markFaviconFailed(id: string): void {
    this.failedFavicons.update(set => {
      const next = new Set(set);
      next.add(id);
      return next;
    });
  }

  isMainBranch(name: string, isRemote: boolean): boolean {
    return isMainBranchName(name, isRemote);
  }

  branchColor(name: string, isRemote: boolean): string {
    this.store.settings();
    return getBranchBadgeColors(name, isRemote).color;
  }

  branchTextColor(name: string, isRemote: boolean): string {
    this.store.settings();
    return getBranchBadgeColors(name, isRemote).color;
  }

  branchGlow(name: string, isRemote: boolean): string {
    this.store.settings();
    return getBranchBadgeColors(name, isRemote).boxShadow || 'none';
  }

  checkoutBranch(name: string): void {
    this.store.runGitAction(`Checkout ${name}`, id => firstValueFrom(this.api.checkout(id, name)));
  }

  checkoutRemoteBranch(name: string): void {
    this.store.checkoutRemoteBranch(name);
  }

  async createBranch(event: MouseEvent): Promise<void> {
    event.stopPropagation();
    const name = await this.prompt.ask({
      title: 'Create Branch',
      label: 'New branch name (from HEAD):',
      placeholder: 'feature/my-branch',
      confirmText: 'Create & Checkout'
    });
    if (!name?.trim()) return;
    this.store.runGitAction(`Create branch ${name}`, id => firstValueFrom(this.api.createBranch(id, name.trim(), 'HEAD', true)));
  }

  mergeBranch(name: string): void {
    this.store.runGitAction(`Merge ${name}`, id => firstValueFrom(this.api.mergeBranch(id, name)));
  }

  deleteBranch(name: string): void {
    if (!window.confirm(`Delete local branch "${name}"?`)) return;
    this.store.runGitAction(`Delete branch ${name}`, id => firstValueFrom(this.api.deleteBranch(id, name, false)));
  }

  async addRemote(event: MouseEvent): Promise<void> {
    event.stopPropagation();
    const name = await this.prompt.ask({
      title: 'Add Remote',
      label: 'Remote name:',
      placeholder: 'origin',
      defaultValue: 'origin',
      confirmText: 'Next'
    });
    if (!name?.trim()) return;
    const url = await this.prompt.ask({
      title: `Remote URL for "${name.trim()}"`,
      label: 'Repository URL (SSH or HTTPS):',
      placeholder: 'git@github.com:user/repo.git',
      confirmText: 'Add Remote'
    });
    if (!url?.trim()) return;
    this.store.runGitAction(`Add remote ${name}`, id => firstValueFrom(this.api.addRemote(id, name.trim(), url.trim())));
  }

  async editRemote(name: string, currentUrl: string): Promise<void> {
    const url = await this.prompt.ask({
      title: `Edit Remote "${name}"`,
      label: 'New URL:',
      defaultValue: currentUrl,
      confirmText: 'Save'
    });
    if (!url?.trim()) return;
    this.store.runGitAction(`Update remote ${name}`, id => firstValueFrom(this.api.updateRemote(id, name, url.trim())));
  }

  removeRemote(name: string): void {
    if (!window.confirm(`Remove remote "${name}"?`)) return;
    this.store.runGitAction(`Remove remote ${name}`, id => firstValueFrom(this.api.removeRemote(id, name)));
  }

  async createTag(event: MouseEvent): Promise<void> {
    event.stopPropagation();
    const name = await this.prompt.ask({
      title: 'Create Tag',
      label: 'Tag name (on HEAD):',
      placeholder: 'v1.0.0',
      confirmText: 'Next'
    });
    if (!name?.trim()) return;
    const msg = (await this.prompt.ask({
      title: `Tag "${name.trim()}" Message`,
      label: 'Optional annotation message (leave empty for lightweight tag):',
      confirmText: 'Create Tag'
    })) ?? '';
    this.store.runGitAction(`Create tag ${name}`, id => firstValueFrom(this.api.createTag(id, name.trim(), 'HEAD', msg)));
  }

  checkoutTag(name: string): void {
    this.store.runGitAction(`Checkout tag ${name}`, id => firstValueFrom(this.api.checkout(id, name)));
  }

  pushTag(name: string): void {
    this.store.runGitAction(`Push tag ${name}`, id => firstValueFrom(this.api.pushTag(id, name)));
  }

  deleteTag(name: string): void {
    if (!window.confirm(`Delete tag "${name}"?`)) return;
    this.store.runGitAction(`Delete tag ${name}`, id => firstValueFrom(this.api.deleteTag(id, name)));
  }

  popStash(ref: string): void {
    this.store.runGitAction(`Pop ${ref}`, id => firstValueFrom(this.api.stashPop(id, ref)));
  }

  applyStash(ref: string): void {
    this.store.runGitAction(`Apply ${ref}`, id => firstValueFrom(this.api.stashApply(id, ref)));
  }

  dropStash(ref: string): void {
    if (!window.confirm(`Drop ${ref}?`)) return;
    this.store.runGitAction(`Drop ${ref}`, id => firstValueFrom(this.api.stashDrop(id, ref)));
  }
}
