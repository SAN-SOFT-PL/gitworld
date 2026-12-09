import { ChangeDetectionStrategy, Component, ElementRef, HostListener, NgZone, OnDestroy, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import { firstValueFrom } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { GitApiService } from '../../core/services/git-api.service';
import { PromptDialogService } from '../../core/services/prompt-dialog.service';
import { RepoStore } from '../../core/state/repo.store';
import { CommitNode, CommitSearchHit, RefBadge } from '../../core/models/git.models';
import { AuthorAvatarComponent } from '../../shared/author-avatar/author-avatar.component';
import { getBranchBadgeColors, isMainBranchName } from '../../core/utils/branch-colors';

@Component({
  selector: 'app-commit-graph',
  standalone: true,
  imports: [CommonModule, FormsModule, ScrollingModule, LucideAngularModule, AuthorAvatarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="graph-container">
      @if (store.searchOpen()) {
        <div class="graph-search-bar" (click)="$event.stopPropagation()">
          <lucide-icon name="search" [size]="13" class="search-ic"></lucide-icon>
          <input
            #searchInput
            type="text"
            class="search-input"
            [ngModel]="searchQuery()"
            (ngModelChange)="onSearchQueryChange($event)"
            (keydown.enter)="onSearchEnter($event)"
            (keydown.escape)="closeSearch()"
            placeholder="Search commits (* and ? wildcards)..."
          />
          <span class="search-count">
            @if (searching()) {
              ...
            } @else if (searchQuery().trim()) {
              {{ searchHits().length > 0 ? (activeMatchIdx() + 1) + ' of ' + searchTotal() : '0 results' }}
            }
          </span>
          <button
            type="button"
            class="search-nav-btn"
            [disabled]="searchHits().length === 0"
            (click)="prevSearchMatch()"
            title="Previous match (Shift+Enter)"
          >
            <lucide-icon name="arrow-up" [size]="13"></lucide-icon>
          </button>
          <button
            type="button"
            class="search-nav-btn"
            [disabled]="searchHits().length === 0"
            (click)="nextSearchMatch()"
            title="Next match (Enter)"
          >
            <lucide-icon name="arrow-down" [size]="13"></lucide-icon>
          </button>
          <button type="button" class="search-nav-btn" (click)="closeSearch()" title="Close (Esc)">
            <lucide-icon name="x" [size]="13"></lucide-icon>
          </button>
        </div>
      }
      <div class="graph-header" (contextmenu)="openHeaderMenu($event)">
        @if (visibleCols().branch) {
          <div class="col-cell col-branch" [style.width.px]="branchColWidth()">
            <span>Branch / Tag</span>
            <span class="col-resizer" (mousedown)="startResize($event, 'branch')" title="Drag to resize"></span>
          </div>
        }
        @if (visibleCols().graph) {
          <div class="col-cell col-graph" [style.width.px]="effectiveGraphWidth()">
            <span>Graph</span>
            <span class="col-resizer" (mousedown)="startResize($event, 'graph')" title="Drag to resize"></span>
          </div>
        }
        @if (visibleCols().message) {
          <div class="col-cell col-msg">
            <span>Commit Message</span>
            <span class="col-resizer" (mousedown)="startResize($event, 'author-left')" title="Drag to resize"></span>
          </div>
        }
        @if (visibleCols().author) {
          <div class="col-cell col-author" [style.width.px]="authorColWidth()">
            <span>Author</span>
            <span class="col-resizer" (mousedown)="startResize($event, 'author-right')" title="Drag to resize"></span>
          </div>
        }
        @if (visibleCols().date) {
          <div class="col-cell col-date" [style.width.px]="dateColWidth()">
            <span>Date</span>
            <span class="col-resizer" (mousedown)="startResize($event, 'date')" title="Drag to resize"></span>
          </div>
        }
        @if (visibleCols().sha) {
          <div class="col-cell col-sha" [style.width.px]="shaColWidth()">
            <span>SHA</span>
          </div>
        }
      </div>

      <!-- WIP ROW -->
      @if (store.wipCount() > 0 || store.status()?.inProgressOp) {
        <div
          class="commit-row wip-row"
          [class.conflict-wip]="store.conflictedFiles().length > 0 || !!store.status()?.inProgressOp"
          [class.selected]="store.selectedMode() === 'WIP'"
          (click)="store.selectWip()"
        >
          @if (visibleCols().branch) {
            <div class="refs-cell" [style.width.px]="branchColWidth()">
              <span class="wip-badge">{{ store.conflictedFiles().length > 0 ? 'CONFLICT' : (store.status()?.inProgressOp || 'WIP') }}</span>
            </div>
          }
          @if (visibleCols().graph) {
            <div class="lane-cell" [style.width.px]="effectiveGraphWidth()">
              <svg [attr.width]="effectiveGraphWidth()" height="32">
                <circle cx="16" cy="16" r="5" fill="none" stroke="#d29922" stroke-width="2" stroke-dasharray="2,2" />
              </svg>
            </div>
          }
          @if (visibleCols().message) {
            <div class="msg-cell">
              @if (store.conflictedFiles().length > 0) {
                <span class="wip-text conflict-text">
                  ▲ {{ store.conflictedFiles().length }} file conflict{{ store.conflictedFiles().length === 1 ? '' : 's' }} found — click a file in Working Changes to resolve
                </span>
              } @else if (store.status()?.inProgressOp) {
                <span class="wip-text conflict-text">
                  ▲ {{ store.status()?.inProgressOp }} in progress — commit changes or Abort Merge in Working Changes
                </span>
              } @else {
                <span class="wip-summary">
                  <span class="wip-gold-chip">WIP</span>
                  @for (stat of wipBreakdown(); track stat.key) {
                    <span class="wip-stat" [title]="stat.count + ' ' + stat.label">
                      <span class="wip-stat-badge" [class]="stat.key">{{ stat.short }}</span>
                      <span class="wip-stat-count">{{ stat.count }}</span>
                    </span>
                  }
                </span>
              }
            </div>
          }
          @if (visibleCols().author) {
            <div class="author-cell" [style.width.px]="authorColWidth()">Working Tree</div>
          }
          @if (visibleCols().date) {
            <div class="date-cell" [style.width.px]="dateColWidth()">Now</div>
          }
          @if (visibleCols().sha) {
            <div class="sha-cell" [style.width.px]="shaColWidth()">-------</div>
          }
        </div>
      }

      <cdk-virtual-scroll-viewport itemSize="32" minBufferPx="320" maxBufferPx="640" class="graph-scroll">
        <!-- COMMIT ROWS -->
        <div
          *cdkVirtualFor="let c of store.commits(); trackBy: trackBySha"
          class="commit-row"
            [attr.data-sha]="c.sha"
            [class.selected]="store.selectedMode() === 'COMMIT' && store.selectedCommitSha() === c.sha"
            [class.head-row]="c.sha === store.headSha()"
            [class.search-match]="searchMatchSet().has(c.sha)"
            [class.search-current]="currentSearchSha() === c.sha"
            (click)="store.selectCommit(c.sha)"
            (dblclick)="onCommitDblClick(c)"
            (contextmenu)="openContextMenu($event, c)"
          >
            @if (visibleCols().branch) {
              <div
                class="refs-cell"
                [style.width.px]="branchColWidth()"
                (mouseenter)="onRefsHover($event, c)"
                (mouseleave)="scheduleRefsHoverClose()"
              >
              @if (c.refs.length > 0) {
                @let layout = fitRefsLayout(c);
                <div class="refs-chips">
                  @for (ref of layout.visible; track ref.fullName) {
                    <button
                      type="button"
                      class="ref-badge"
                      [class.head-badge]="ref.head"
                      [class.detached-head-badge]="ref.type === 'HEAD'"
                      [class.local-badge]="ref.type === 'LOCAL_BRANCH'"
                      [class.remote-badge]="ref.type === 'REMOTE_BRANCH'"
                      [class.tag-badge]="ref.type === 'TAG'"
                      [class.main-branch-badge]="isMainRef(ref)"
                      [ngStyle]="refChipStyle(ref)"
                      (click)="onRefBadgeClick($event, c)"
                      (contextmenu)="openChipMenu($event, c, ref)"
                      (dblclick)="onRefBadgeDblClick($event, ref)"
                      [title]="ref.name + ' — Click to select, right-click for actions, double-click to checkout'"
                    >
                      @if (ref.head) {
                        <lucide-icon name="check" [size]="11" class="chip-icon"></lucide-icon>
                      } @else if (ref.type === 'TAG') {
                        <lucide-icon name="tag" [size]="10" class="chip-icon"></lucide-icon>
                      } @else if (ref.type === 'REMOTE_BRANCH') {
                        <lucide-icon name="cloud" [size]="10" class="chip-icon"></lucide-icon>
                      } @else if (ref.type === 'LOCAL_BRANCH') {
                        <lucide-icon name="git-branch" [size]="10" class="chip-icon"></lucide-icon>
                      }
                      <span class="ref-name">{{ ref.name }}</span>
                    </button>
                  }

                  @if (layout.hiddenCount > 0) {
                    <span class="ref-more-badge" [title]="c.refs.length + ' refs on this commit'">
                      +{{ layout.hiddenCount }}
                    </span>
                  }
                </div>
                <span class="ref-connector" [style.background]="c.color"></span>
              }
            </div>
            }

            @if (visibleCols().graph) {
            <div class="lane-cell" [style.width.px]="effectiveGraphWidth()">
              <svg [attr.width]="effectiveGraphWidth()" height="32">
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
                @if (c.sha === store.headSha()) {
                  <circle
                    class="head-pulse-ring"
                    [attr.cx]="laneX(c.lane)"
                    cy="16"
                    r="8.5"
                    fill="none"
                    stroke="#fbbf24"
                    stroke-width="1.6"
                  />
                }
                <circle
                  [class.head-dot]="c.sha === store.headSha()"
                  [attr.cx]="laneX(c.lane)"
                  cy="16"
                  [attr.r]="c.sha === store.headSha() ? 6.2 : 4.5"
                  [attr.fill]="c.color"
                  [attr.stroke]="c.sha === store.headSha() ? '#fde047' : '#161920'"
                  [attr.stroke-width]="c.sha === store.headSha() ? 2.2 : 1.5"
                />
              </svg>
            </div>
            }

            @if (visibleCols().message) {
            <div class="msg-cell">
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
            }

            @if (visibleCols().author) {
              <div class="author-cell" [style.width.px]="authorColWidth()" [title]="c.authorName + ' <' + c.authorEmail + '>'">
                <app-author-avatar [name]="c.authorName" [email]="c.authorEmail" [size]="18" />
                <span class="author-name">{{ c.authorName }}</span>
              </div>
            }
            @if (visibleCols().date) {
              <div class="date-cell" [style.width.px]="dateColWidth()">{{ formatDate(c.timestamp) }}</div>
            }
            @if (visibleCols().sha) {
              <div class="sha-cell" [style.width.px]="shaColWidth()">{{ c.shortSha }}</div>
            }
          </div>
      </cdk-virtual-scroll-viewport>

      @if (store.hasMoreCommits()) {
        <div class="load-more-wrap">
          <button class="load-more-btn" (click)="store.loadMoreCommits()">Load older commits...</button>
        </div>
      }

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

      @if (hoverRefs(); as hr) {
        <div
          class="refs-popover"
          [style.left.px]="hr.x"
          [style.top.px]="hr.y"
          (mouseenter)="cancelRefsHoverClose()"
          (mouseleave)="scheduleRefsHoverClose()"
          (click)="$event.stopPropagation()"
        >
          @for (ref of orderedRefs(hr.commit); track ref.fullName) {
            <button
              type="button"
              class="ref-badge popover-chip"
              [class.head-badge]="ref.head"
              [class.detached-head-badge]="ref.type === 'HEAD'"
              [class.local-badge]="ref.type === 'LOCAL_BRANCH'"
              [class.remote-badge]="ref.type === 'REMOTE_BRANCH'"
              [class.tag-badge]="ref.type === 'TAG'"
              [class.main-branch-badge]="isMainRef(ref)"
              [ngStyle]="refChipStyle(ref)"
              (click)="onRefBadgeClick($event, hr.commit)"
              (contextmenu)="openChipMenu($event, hr.commit, ref)"
              (dblclick)="onRefBadgeDblClick($event, ref)"
            >
              @if (ref.head) {
                <lucide-icon name="check" [size]="11" class="chip-icon"></lucide-icon>
              } @else if (ref.type === 'TAG') {
                <lucide-icon name="tag" [size]="10" class="chip-icon"></lucide-icon>
              } @else if (ref.type === 'REMOTE_BRANCH') {
                <lucide-icon name="cloud" [size]="10" class="chip-icon"></lucide-icon>
              } @else if (ref.type === 'LOCAL_BRANCH') {
                <lucide-icon name="git-branch" [size]="10" class="chip-icon"></lucide-icon>
              }
              <span class="ref-name">{{ ref.name }}</span>
            </button>
          }
        </div>
      }

      @if (chipMenu(); as cm) {
        <div
          class="ctx-menu"
          [style.left.px]="cm.x"
          [style.top.px]="cm.y"
          (click)="$event.stopPropagation()"
        >
          <div class="ctx-chip-header">{{ cm.ref.name }}</div>
          @if (cm.ref.type === 'LOCAL_BRANCH') {
            @if (cm.ref.head) {
              <button class="ctx-item" (click)="ctxPull()">Pull ({{ cm.ref.name }})</button>
              <button class="ctx-item" (click)="ctxPush()">Push ({{ cm.ref.name }})</button>
              <button class="ctx-item" (click)="ctxRenameBranch(cm.ref.name)">Rename {{ cm.ref.name }}</button>
              <button class="ctx-item" (click)="ctxCopyText(cm.ref.name, 'branch name')">Copy branch name</button>
            } @else {
              <button class="ctx-item" (click)="ctxFastForward(cm.ref.name)">
                Fast-forward {{ currentBranchName() }} to {{ cm.ref.name }}
              </button>
              <button class="ctx-item" (click)="ctxMergeBranch(cm.ref.name)">
                Merge {{ cm.ref.name }} into {{ currentBranchName() }}
              </button>
              <button class="ctx-item" (click)="ctxRebaseBranch(cm.ref.name)">
                Rebase {{ currentBranchName() }} onto {{ cm.ref.name }}
              </button>
              <button class="ctx-item" (click)="ctxCheckoutBranch(cm.ref.name)">Checkout {{ cm.ref.name }}</button>
              <button class="ctx-item" (click)="ctxPushBranch(cm.ref.name)">Push {{ cm.ref.name }}</button>
              <button class="ctx-item" (click)="ctxRenameBranch(cm.ref.name)">Rename {{ cm.ref.name }}</button>
              <button class="ctx-item danger" (click)="ctxDeleteBranch(cm.ref.name)">Delete {{ cm.ref.name }}</button>
              <button class="ctx-item" (click)="ctxCopyText(cm.ref.name, 'branch name')">Copy branch name</button>
            }
          } @else if (cm.ref.type === 'REMOTE_BRANCH') {
            <button class="ctx-item" (click)="ctxFastForward(cm.ref.name)">
              Fast-forward {{ currentBranchName() }} to {{ cm.ref.name }}
            </button>
            <button class="ctx-item" (click)="ctxMergeBranch(cm.ref.name)">
              Merge {{ cm.ref.name }} into {{ currentBranchName() }}
            </button>
            <button class="ctx-item" (click)="ctxRebaseBranch(cm.ref.name)">
              Rebase {{ currentBranchName() }} onto {{ cm.ref.name }}
            </button>
            <button class="ctx-item" (click)="ctxCheckoutRemote(cm.ref.name)">Checkout {{ cm.ref.name }}</button>
            <button class="ctx-item danger" (click)="ctxDeleteRemoteBranch(cm.ref.name)">Delete {{ cm.ref.name }}</button>
            <button class="ctx-item" (click)="ctxCopyText(cm.ref.name, 'branch name')">Copy branch name</button>
          } @else if (cm.ref.type === 'TAG') {
            <button class="ctx-item" (click)="ctxPushTag(cm.ref.name)">Push tag {{ cm.ref.name }} to origin</button>
            <button class="ctx-item" (click)="ctxCheckoutTag(cm.ref.name)">Checkout tag {{ cm.ref.name }}</button>
            <button class="ctx-item danger" (click)="ctxDeleteTag(cm.ref.name)">Delete tag {{ cm.ref.name }}</button>
            <button class="ctx-item danger" (click)="ctxDeleteRemoteTag(cm.ref.name)">Delete tag {{ cm.ref.name }} on origin</button>
            <button class="ctx-item" (click)="ctxCopyText(cm.ref.name, 'tag name')">Copy tag name</button>
          } @else {
            <button class="ctx-item" (click)="ctxBranchAtCommit(cm.commit)">Create branch here</button>
            <button class="ctx-item" (click)="ctxCopySha(cm.commit.sha)">Copy commit SHA ({{ cm.commit.shortSha }})</button>
          }
        </div>
      }

      @if (headerMenu(); as hm) {
        <div
          class="ctx-menu col-vis-menu"
          [style.left.px]="hm.x"
          [style.top.px]="hm.y"
          (click)="$event.stopPropagation()"
        >
          <div class="ctx-chip-header">Visible Columns</div>
          @for (col of columnDefs; track col.key) {
            <label class="ctx-check-item" [class.disabled]="visibleCols()[col.key] && visibleColCount() <= 1">
              <input
                type="checkbox"
                [checked]="visibleCols()[col.key]"
                [disabled]="visibleCols()[col.key] && visibleColCount() <= 1"
                (change)="toggleColumn(col.key)"
              />
              <span>{{ col.label }}</span>
            </label>
          }
          @if (visibleColCount() < columnDefs.length) {
            <div class="ctx-sep"></div>
            <button type="button" class="ctx-item" (click)="resetColumns()">Show all columns</button>
          }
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
      user-select: none;
    }
    .col-cell {
      position: relative;
      display: flex;
      align-items: center;
      height: 100%;
      flex-shrink: 0;
      min-width: 0;
    }
    .col-branch, .col-graph, .col-author, .col-date {
      flex-shrink: 0;
    }
    .col-msg {
      flex: 1;
      min-width: 120px;
    }
    .col-sha {
      justify-content: flex-end;
      text-align: right;
    }
    .col-resizer {
      position: absolute;
      right: -7px;
      top: 0;
      bottom: 0;
      width: 7px;
      cursor: col-resize;
      z-index: 2;
    }
    .col-resizer::after {
      content: '';
      position: absolute;
      left: 3px;
      top: 5px;
      bottom: 5px;
      width: 1px;
      background: rgba(148, 163, 184, 0.16);
      transition: background 0.12s ease, width 0.12s ease;
    }
    .col-resizer:hover::after {
      width: 2px;
      left: 2px;
      background: var(--accent-blue);
    }

    .graph-scroll {
      flex: 1;
      overflow-y: auto;
      overflow-x: hidden;
      contain: layout style;
    }
    :host ::ng-deep .graph-scroll .cdk-virtual-scroll-content-wrapper {
      width: 100%;
      max-width: 100%;
      box-sizing: border-box;
    }
    .commit-row {
      display: flex;
      align-items: center;
      width: 100%;
      max-width: 100%;
      box-sizing: border-box;
      overflow: hidden;
      height: 32px;
      padding: 0 12px;
      gap: 8px;
      cursor: pointer;
      border-bottom: 1px solid rgba(255, 255, 255, 0.025);
      contain: layout style;
      content-visibility: auto;
      contain-intrinsic-size: 32px;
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
    .head-pulse-ring {
      opacity: 0.7;
    }
    .head-dot {
      filter: drop-shadow(0 0 4px rgba(250, 204, 21, 0.7));
    }
    .wip-row {
      background: rgba(210, 153, 34, 0.06);
    }
    .wip-row.conflict-wip {
      background: rgba(210, 153, 34, 0.14);
      box-shadow: inset 3px 0 0 var(--accent-orange);
    }
    .conflict-text {
      font-style: normal;
      font-weight: 600;
    }
    .refs-cell {
      flex-shrink: 0;
      height: 32px;
      display: flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
      overflow: hidden;
    }
    .refs-chips {
      display: flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
      max-width: 100%;
      overflow: hidden;
    }
    .ref-connector {
      flex: 1;
      min-width: 6px;
      height: 1px;
      opacity: 0.45;
    }
    .lane-cell {
      flex-shrink: 0;
      height: 32px;
      overflow: hidden;
    }
    .msg-cell {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .commit-title {
      flex: 1;
      min-width: 0;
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
      padding: 2px 7px;
      border-radius: 5px;
      flex-shrink: 1;
      min-width: 0;
      max-width: 100%;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      cursor: pointer;
    }
    .ref-badge:hover {
      filter: brightness(1.16);
    }
    .ref-name {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ref-more-badge {
      font-size: 10.5px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 5px;
      background: rgba(148, 163, 184, 0.16);
      color: var(--text-primary);
      border: 1px solid rgba(148, 163, 184, 0.28);
      flex-shrink: 0;
      cursor: pointer;
    }
    .refs-popover {
      position: fixed;
      z-index: 9995;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
      padding: 6px;
      border-radius: 8px;
      background: var(--bg-panel-alt);
      border: 1px solid var(--border-color);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
      max-width: 340px;
    }
    .popover-chip {
      width: 100%;
      justify-content: flex-start;
    }
    .chip-icon {
      flex-shrink: 0;
      opacity: 0.9;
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
      box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.55);
    }
    :host-context([data-theme='light']) .head-badge {
      box-shadow: 0 0 0 1.5px rgba(15, 23, 42, 0.5);
    }
    :host-context([data-theme='light']) .wip-gold-chip {
      color: #92400e;
      background: rgba(217, 119, 6, 0.18);
      border-color: rgba(180, 83, 9, 0.55);
      box-shadow: none;
    }
    .main-branch-badge {
      font-weight: 700;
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
      border-radius: 8px;
      padding: 5px 0;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
    }
    .ctx-chip-header {
      padding: 4px 12px 6px;
      font-size: 11px;
      font-weight: 700;
      color: var(--text-muted);
      border-bottom: 1px solid var(--border-color);
      margin-bottom: 4px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 280px;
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
    .col-vis-menu {
      min-width: 185px;
    }
    .col-graph {
      padding-right: 8px;
    }
    .ctx-check-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px;
      font-size: 12px;
      color: var(--text-primary);
      cursor: pointer;
      user-select: none;
    }
    .ctx-check-item:hover:not(.disabled) {
      background: rgba(56, 189, 248, 0.14);
    }
    .ctx-check-item.disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .ctx-check-item input[type='checkbox'] {
      accent-color: var(--accent-blue);
      cursor: inherit;
    }
    .graph-container {
      position: relative;
    }
    .graph-search-bar {
      position: absolute;
      top: 34px;
      right: 14px;
      z-index: 40;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 5px 8px;
      background: var(--bg-panel-alt);
      border: 1px solid var(--border-color);
      border-radius: 7px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
    }
    .search-ic {
      color: var(--text-muted);
    }
    .search-input {
      width: 240px;
      padding: 4px 8px;
      font-size: 12px;
      border-radius: 5px;
    }
    .search-count {
      font-size: 11px;
      color: var(--text-muted);
      min-width: 56px;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
    .search-nav-btn {
      width: 22px;
      height: 22px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 4px;
      color: var(--text-secondary);
    }
    .search-nav-btn:hover:not(:disabled) {
      background: var(--bg-hover);
      color: var(--text-primary);
    }
    .search-nav-btn:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }
    .commit-row.search-match {
      background: rgba(210, 153, 34, 0.12);
    }
    .commit-row.search-current {
      background: rgba(210, 153, 34, 0.24);
      box-shadow: inset 3px 0 0 var(--accent-orange);
    }
    .wip-summary {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      overflow: hidden;
    }
    .wip-gold-chip {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 18px;
      padding: 0 8px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.05em;
      color: #fef08a;
      background: rgba(250, 204, 21, 0.16);
      border: 1.5px solid #fde047;
      box-shadow: 0 0 8px rgba(251, 191, 36, 0.55);
      flex-shrink: 0;
    }
    .wip-stat {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
      color: var(--text-secondary);
      flex-shrink: 0;
    }
    .wip-stat-badge {
      width: 15px;
      height: 15px;
      border-radius: 3px;
      font-size: 9.5px;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .wip-stat-badge.modified { background: rgba(210, 153, 34, 0.22); color: var(--accent-orange); }
    .wip-stat-badge.added, .wip-stat-badge.untracked { background: rgba(63, 185, 80, 0.22); color: var(--accent); }
    .wip-stat-badge.deleted { background: rgba(248, 81, 73, 0.22); color: var(--accent-red); }
    .wip-stat-badge.renamed { background: rgba(120, 183, 234, 0.22); color: var(--accent-blue); }
    .wip-stat-count {
      font-variant-numeric: tabular-nums;
      font-weight: 600;
    }
  `]
})
export class CommitGraphComponent implements OnDestroy {
  readonly store = inject(RepoStore);
  private readonly api = inject(GitApiService);
  private readonly prompt = inject(PromptDialogService);
  private readonly ngZone = inject(NgZone);

  readonly contextMenu = signal<{ x: number; y: number; commit: CommitNode } | null>(null);
  readonly chipMenu = signal<{ x: number; y: number; commit: CommitNode; ref: RefBadge } | null>(null);
  readonly hoverRefs = signal<{ x: number; y: number; commit: CommitNode } | null>(null);
  readonly headerMenu = signal<{ x: number; y: number } | null>(null);
  private hoverCloseTimer: ReturnType<typeof setTimeout> | null = null;

  @ViewChild('searchInput') searchInputRef?: ElementRef<HTMLInputElement>;
  @ViewChild(CdkVirtualScrollViewport) viewport?: CdkVirtualScrollViewport;

  trackBySha(_index: number, c: CommitNode): string {
    return c.sha;
  }
  readonly searchQuery = signal('');
  readonly searchHits = signal<CommitSearchHit[]>([]);
  readonly searchTotal = signal(0);
  readonly activeMatchIdx = signal(0);
  readonly searching = signal(false);
  readonly searchMatchSet = computed(() => new Set(this.searchHits().map(h => h.sha)));
  readonly currentSearchSha = computed(() => {
    const hits = this.searchHits();
    const idx = this.activeMatchIdx();
    return hits.length > 0 && idx >= 0 && idx < hits.length ? hits[idx].sha : null;
  });

  readonly wipBreakdown = computed(() => {
    const s = this.store.status();
    if (!s) return [];
    const all = [...s.unstaged, ...s.staged];
    let modified = 0;
    let added = 0;
    let deleted = 0;
    let renamed = 0;
    let untracked = 0;
    for (const f of all) {
      const t = f.changeType;
      if (t === 'MODIFIED' || t === 'MODIFY') modified++;
      else if (t === 'ADDED' || t === 'ADD') added++;
      else if (t === 'DELETED' || t === 'DELETE') deleted++;
      else if (t === 'RENAMED' || t === 'RENAME') renamed++;
      else if (t === 'UNTRACKED') untracked++;
    }
    const items: Array<{ key: string; short: string; label: string; count: number }> = [];
    if (modified > 0) items.push({ key: 'modified', short: 'M', label: 'modified', count: modified });
    if (added > 0) items.push({ key: 'added', short: 'A', label: 'added', count: added });
    if (deleted > 0) items.push({ key: 'deleted', short: 'D', label: 'deleted', count: deleted });
    if (renamed > 0) items.push({ key: 'renamed', short: 'R', label: 'renamed', count: renamed });
    if (untracked > 0) items.push({ key: 'untracked', short: '?', label: 'untracked', count: untracked });
    return items;
  });
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private searchSeq = 0;

  constructor() {
    effect(() => {
      const seq = this.store.searchFocusSeq();
      if (seq > 0 && this.store.searchOpen()) {
        setTimeout(() => {
          const inp = this.searchInputRef?.nativeElement;
          inp?.focus();
          inp?.select();
        }, 0);
      }
    });
  }

  readonly columnDefs: Array<{ key: 'branch' | 'graph' | 'message' | 'author' | 'date' | 'sha'; label: string }> = [
    { key: 'branch', label: 'Branch / Tag' },
    { key: 'graph', label: 'Graph' },
    { key: 'message', label: 'Commit Message' },
    { key: 'author', label: 'Author' },
    { key: 'date', label: 'Date' },
    { key: 'sha', label: 'SHA' }
  ];

  readonly visibleCols = signal<Record<'branch' | 'graph' | 'message' | 'author' | 'date' | 'sha', boolean>>(
    this.loadVisibleCols()
  );

  readonly visibleColCount = computed(() => Object.values(this.visibleCols()).filter(Boolean).length);

  readonly branchColWidth = signal(170);
  readonly graphColWidth = signal<number | null>(null);
  readonly authorColWidth = signal(165);
  readonly dateColWidth = signal(66);
  readonly shaColWidth = signal(68);
  readonly effectiveGraphWidth = computed(() => this.graphColWidth() ?? this.graphWidth());

  private colDragCleanup: (() => void) | null = null;

  ngOnDestroy(): void {
    this.colDragCleanup?.();
  }

  @HostListener('document:click')
  @HostListener('document:keydown.escape')
  closeContextMenu(): void {
    this.contextMenu.set(null);
    this.chipMenu.set(null);
    this.hoverRefs.set(null);
    this.headerMenu.set(null);
  }

  openHeaderMenu(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.contextMenu.set(null);
    this.chipMenu.set(null);
    this.hoverRefs.set(null);
    const x = Math.min(event.clientX, window.innerWidth - 200);
    const y = Math.min(event.clientY, window.innerHeight - 240);
    this.headerMenu.set({ x, y });
  }

  toggleColumn(key: 'branch' | 'graph' | 'message' | 'author' | 'date' | 'sha'): void {
    const cur = this.visibleCols();
    if (cur[key] && this.visibleColCount() <= 1) return;
    const next = { ...cur, [key]: !cur[key] };
    this.visibleCols.set(next);
    this.saveVisibleCols(next);
  }

  resetColumns(): void {
    const next = { branch: true, graph: true, message: true, author: true, date: true, sha: true };
    this.visibleCols.set(next);
    this.saveVisibleCols(next);
  }

  private loadVisibleCols(): Record<'branch' | 'graph' | 'message' | 'author' | 'date' | 'sha', boolean> {
    const defaults = { branch: true, graph: true, message: true, author: true, date: true, sha: true };
    try {
      const raw = localStorage.getItem('gitworld.graphCols');
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      const merged = {
        branch: parsed.branch !== false,
        graph: parsed.graph !== false,
        message: parsed.message !== false,
        author: parsed.author !== false,
        date: parsed.date !== false,
        sha: parsed.sha !== false
      };
      return Object.values(merged).some(Boolean) ? merged : defaults;
    } catch {
      return defaults;
    }
  }

  private saveVisibleCols(cols: Record<'branch' | 'graph' | 'message' | 'author' | 'date' | 'sha', boolean>): void {
    try {
      localStorage.setItem('gitworld.graphCols', JSON.stringify(cols));
    } catch {
    }
  }

  onSearchQueryChange(q: string): void {
    this.searchQuery.set(q);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    const trimmed = q.trim();
    if (!trimmed) {
      this.searchHits.set([]);
      this.searchTotal.set(0);
      this.activeMatchIdx.set(0);
      this.searching.set(false);
      return;
    }
    this.searching.set(true);
    this.searchTimer = setTimeout(() => this.runCommitSearch(trimmed), 160);
  }

  private async runCommitSearch(query: string): Promise<void> {
    const repoId = this.store.activeTabId();
    if (!repoId) return;
    const seq = ++this.searchSeq;
    try {
      const res = await firstValueFrom(this.api.searchCommits(repoId, query, 100));
      if (seq !== this.searchSeq) return;
      this.searchHits.set(res.hits);
      this.searchTotal.set(res.totalMatches);
      this.activeMatchIdx.set(0);
      if (res.hits.length > 0) {
        await this.jumpToMatch(0);
      }
    } finally {
      if (seq === this.searchSeq) {
        this.searching.set(false);
      }
    }
  }

  onSearchEnter(event: Event): void {
    const kb = event as KeyboardEvent;
    if (kb.shiftKey) {
      this.prevSearchMatch();
    } else {
      this.nextSearchMatch();
    }
  }

  async nextSearchMatch(): Promise<void> {
    const hits = this.searchHits();
    if (hits.length === 0) return;
    const nextIdx = (this.activeMatchIdx() + 1) % hits.length;
    await this.jumpToMatch(nextIdx);
  }

  async prevSearchMatch(): Promise<void> {
    const hits = this.searchHits();
    if (hits.length === 0) return;
    const prevIdx = (this.activeMatchIdx() - 1 + hits.length) % hits.length;
    await this.jumpToMatch(prevIdx);
  }

  private async jumpToMatch(idx: number): Promise<void> {
    const hits = this.searchHits();
    if (idx < 0 || idx >= hits.length) return;
    this.activeMatchIdx.set(idx);
    const hit = hits[idx];
    await this.store.ensureCommitLoaded(hit.sha);
    this.store.selectCommit(hit.sha);
    setTimeout(() => {
      const commitIdx = this.store.commits().findIndex(c => c.sha === hit.sha);
      if (commitIdx >= 0 && this.viewport) {
        this.viewport.scrollToIndex(commitIdx, 'smooth');
      } else {
        const row = document.querySelector(`[data-sha="${hit.sha}"]`);
        row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }, 30);
  }

  closeSearch(): void {
    this.store.closeSearch();
  }

  orderedRefs(c: CommitNode): RefBadge[] {
    const score = (r: RefBadge) =>
      r.head ? 0 :
      r.type === 'LOCAL_BRANCH' ? 1 :
      r.type === 'REMOTE_BRANCH' ? 2 :
      r.type === 'TAG' ? 3 : 4;
    return [...(c.refs || [])].sort((a, b) => score(a) - score(b));
  }

  isMainRef(ref: RefBadge): boolean {
    if (ref.type !== 'LOCAL_BRANCH' && ref.type !== 'REMOTE_BRANCH') return false;
    return isMainBranchName(ref.name, ref.type === 'REMOTE_BRANCH');
  }

  refChipStyle(ref: RefBadge): Record<string, string> | null {
    if (ref.type !== 'LOCAL_BRANCH' && ref.type !== 'REMOTE_BRANCH') {
      return null;
    }
    this.store.settings();
    const c = getBranchBadgeColors(ref.name, ref.type === 'REMOTE_BRANCH');
    const style: Record<string, string> = {
      background: c.background,
      color: c.color,
      'border-color': c.borderColor
    };
    if (c.boxShadow) {
      style['box-shadow'] = ref.head
        ? `${c.boxShadow}, 0 0 0 1px var(--text-primary)`
        : c.boxShadow;
    }
    return style;
  }

  fitRefsLayout(c: CommitNode): { visible: RefBadge[]; hiddenCount: number } {
    const refs = this.orderedRefs(c);
    if (refs.length <= 1) {
      return { visible: refs, hiddenCount: 0 };
    }
    const available = this.branchColWidth() - 10;
    const estimateWidth = (r: RefBadge) => 30 + Math.ceil(r.name.length * 6.8);
    const visible: RefBadge[] = [refs[0]];
    let used = estimateWidth(refs[0]);

    for (let i = 1; i < refs.length; i++) {
      const nextW = 4 + estimateWidth(refs[i]);
      const remainingAfter = refs.length - 1 - i;
      const moreBadgeReserve = remainingAfter > 0 ? 34 : 0;
      if (used + nextW + moreBadgeReserve <= available) {
        visible.push(refs[i]);
        used += nextW;
      } else {
        break;
      }
    }
    return { visible, hiddenCount: refs.length - visible.length };
  }

  onRefsHover(event: MouseEvent, commit: CommitNode): void {
    this.cancelRefsHoverClose();
    if (!commit.refs || this.fitRefsLayout(commit).hiddenCount === 0) {
      this.hoverRefs.set(null);
      return;
    }
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const estHeight = commit.refs.length * 26 + 16;
    const y = Math.min(rect.top, window.innerHeight - estHeight - 8);
    this.hoverRefs.set({ x: rect.left, y: Math.max(8, y), commit });
  }

  scheduleRefsHoverClose(): void {
    this.cancelRefsHoverClose();
    this.hoverCloseTimer = setTimeout(() => {
      this.hoverRefs.set(null);
    }, 130);
  }

  cancelRefsHoverClose(): void {
    if (this.hoverCloseTimer) {
      clearTimeout(this.hoverCloseTimer);
      this.hoverCloseTimer = null;
    }
  }

  startResize(event: MouseEvent, col: 'branch' | 'graph' | 'author-left' | 'author-right' | 'date'): void {
    event.preventDefault();
    event.stopPropagation();
    this.colDragCleanup?.();
    const startWidth =
      col === 'branch' ? this.branchColWidth() :
      col === 'graph' ? this.effectiveGraphWidth() :
      col === 'date' ? this.dateColWidth() :
      this.authorColWidth();
    const startX = event.clientX;
    let latestX = startX;
    let rafId: number | null = null;

    this.ngZone.runOutsideAngular(() => {
      const applyWidth = () => {
        rafId = null;
        const dx = latestX - startX;
        this.ngZone.run(() => {
          if (col === 'branch') {
            this.branchColWidth.set(Math.max(80, Math.min(460, startWidth + dx)));
          } else if (col === 'graph') {
            this.graphColWidth.set(Math.max(60, Math.min(420, startWidth + dx)));
          } else if (col === 'author-left') {
            this.authorColWidth.set(Math.max(80, Math.min(360, startWidth - dx)));
          } else if (col === 'author-right') {
            this.authorColWidth.set(Math.max(80, Math.min(360, startWidth + dx)));
          } else if (col === 'date') {
            this.dateColWidth.set(Math.max(44, Math.min(240, startWidth + dx)));
          }
        });
      };

      const onMove = (e: MouseEvent) => {
        latestX = e.clientX;
        if (rafId === null) {
          rafId = requestAnimationFrame(applyWidth);
        }
      };

      const onUp = () => {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
          applyWidth();
        }
        cleanup();
      };

      const cleanup = () => {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        if (this.colDragCleanup === cleanup) {
          this.colDragCleanup = null;
        }
      };

      this.colDragCleanup = cleanup;
      document.addEventListener('mousemove', onMove, { passive: true });
      document.addEventListener('mouseup', onUp, { once: true });
    });
  }

  onRefBadgeClick(event: MouseEvent, commit: CommitNode): void {
    event.stopPropagation();
    this.closeContextMenu();
    this.store.selectCommit(commit.sha);
  }

  openChipMenu(event: MouseEvent, commit: CommitNode, ref: RefBadge): void {
    event.preventDefault();
    event.stopPropagation();
    this.contextMenu.set(null);
    const menuWidth = 260;
    const menuHeight = 280;
    const x = Math.min(event.clientX, window.innerWidth - menuWidth);
    const y = Math.min(event.clientY, window.innerHeight - menuHeight);
    this.chipMenu.set({ x: Math.max(8, x), y: Math.max(8, y), commit, ref });
  }

  openContextMenu(event: MouseEvent, commit: CommitNode): void {
    event.preventDefault();
    event.stopPropagation();
    this.chipMenu.set(null);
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

  ctxPushBranch(branch: string): void {
    this.closeContextMenu();
    this.store.pushBranch(branch, false);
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

  async ctxCherryPick(c: CommitNode): Promise<void> {
    this.closeContextMenu();
    const status = this.store.status();
    const changeCount = (status?.unstaged?.length ?? 0) + (status?.staged?.length ?? 0);
    const hasWipChanges = changeCount > 0;

    const choice = await this.prompt.askChoice<'commit' | 'wip'>({
      title: `Cherry-pick ${c.shortSha}`,
      message: `Commit changes from "${c.message}" immediately, or leave them unstaged in WIP?`,
      warning: hasWipChanges
        ? `You have ${changeCount} uncommitted ${changeCount === 1 ? 'change' : 'changes'} in WIP. They will be stashed before cherry-picking.`
        : undefined,
      choices: [
        { value: 'wip', label: 'No, keep in WIP', variant: 'secondary' },
        { value: 'commit', label: 'Yes, commit now', variant: 'primary' }
      ]
    });
    if (!choice) return;

    const noCommit = choice === 'wip';
    const res = await this.store.runGitAction(`Cherry-pick ${c.shortSha}`, async id => {
      if (hasWipChanges) {
        const stashRes = await firstValueFrom(
          this.api.stash(id, `Auto-stash before cherry-pick ${c.shortSha}`, true)
        );
        if (!stashRes.success) {
          return stashRes;
        }
      }
      return firstValueFrom(this.api.cherryPick(id, c.sha, noCommit));
    });
    if (noCommit && (res?.success || this.store.conflictedFiles().length > 0)) {
      this.store.setDraftCommitMessage(c.fullMessage || c.message);
      this.store.selectWip();
    }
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

  readonly graphWidth = computed(() => Math.max(136, (this.maxLane() + 2) * 16));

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
