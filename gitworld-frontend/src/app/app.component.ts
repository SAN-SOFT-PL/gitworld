import { Component, HostListener, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LucideAngularModule } from 'lucide-angular';
import { RepoStore } from './core/state/repo.store';
import { TabBarComponent } from './layout/tab-bar/tab-bar.component';
import { ActionToolbarComponent } from './layout/action-toolbar/action-toolbar.component';
import { LeftSidebarComponent } from './features/left-sidebar/left-sidebar.component';
import { CommitGraphComponent } from './features/commit-graph/commit-graph.component';
import { RightSidebarComponent } from './features/right-sidebar/right-sidebar.component';
import { DiffViewerComponent } from './features/diff-viewer/diff-viewer.component';
import { ConflictResolverComponent } from './features/conflict-resolver/conflict-resolver.component';
import { TerminalDrawerComponent } from './features/terminal-drawer/terminal-drawer.component';
import { FolderPickerModalComponent } from './features/folder-picker/folder-picker-modal.component';
import { PromptModalComponent } from './shared/prompt-modal/prompt-modal.component';
import { RemoteConflictModalComponent } from './shared/remote-conflict-modal/remote-conflict-modal.component';
import { StatusBarComponent } from './layout/status-bar/status-bar.component';
import { SettingsModalComponent } from './features/settings-modal/settings-modal.component';
import { CloneModalComponent } from './features/clone-modal/clone-modal.component';
import { ReviewDrawerComponent } from './features/review-drawer/review-drawer.component';
import { RepoFilePickerComponent } from './features/repo-file-picker/repo-file-picker.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    LucideAngularModule,
    TabBarComponent,
    ActionToolbarComponent,
    LeftSidebarComponent,
    CommitGraphComponent,
    RightSidebarComponent,
    DiffViewerComponent,
    ConflictResolverComponent,
    TerminalDrawerComponent,
    FolderPickerModalComponent,
    PromptModalComponent,
    RemoteConflictModalComponent,
    StatusBarComponent,
    SettingsModalComponent,
    CloneModalComponent,
    ReviewDrawerComponent,
    RepoFilePickerComponent
  ],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent implements OnInit {
  readonly store = inject(RepoStore);
  readonly leftPaneWidth = signal(this.loadPaneWidth('gitworld.leftWidth', 260, 170, 520));
  readonly rightPaneWidth = signal(this.loadPaneWidth('gitworld.rightWidth', 340, 220, 720));
  readonly resizingSide = signal<'left' | 'right' | null>(null);
  readonly isNarrowViewport = signal(this.checkNarrowViewport());
  private paneResize: { side: 'left' | 'right'; startX: number; startWidth: number } | null = null;

  ngOnInit(): void {
    this.store.bootstrap();
  }

  @HostListener('document:keydown', ['$event'])
  onGlobalKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
      if (this.store.activeTabId()) {
        event.preventDefault();
        this.store.repoFilePickerOpen.set(!this.store.repoFilePickerOpen());
      }
    }
  }

  @HostListener('document:mousedown', ['$event'])
  @HostListener('document:auxclick', ['$event'])
  onExtraMouseButtonDown(event: MouseEvent): void {
    if (event.button === 3 || event.button === 4) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  @HostListener('document:mouseup', ['$event'])
  onExtraMouseButtonUp(event: MouseEvent): void {
    if (event.button === 3) {
      event.preventDefault();
      event.stopPropagation();
      this.store.navigateBack();
    } else if (event.button === 4) {
      event.preventDefault();
      event.stopPropagation();
      this.store.navigateForward();
    }
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.isNarrowViewport.set(this.checkNarrowViewport());
  }

  private checkNarrowViewport(): boolean {
    if (typeof window === 'undefined') return false;
    const avail = window.screen?.availWidth || window.innerWidth;
    return window.innerWidth < Math.round(avail * 0.75);
  }

  startPaneResize(side: 'left' | 'right', event: MouseEvent): void {
    event.preventDefault();
    this.resizingSide.set(side);
    this.paneResize = {
      side,
      startX: event.clientX,
      startWidth: side === 'left' ? this.leftPaneWidth() : this.rightPaneWidth()
    };
  }

  @HostListener('document:mousemove', ['$event'])
  onPaneResizeMove(event: MouseEvent): void {
    if (!this.paneResize) return;
    const dx = event.clientX - this.paneResize.startX;
    if (this.paneResize.side === 'left') {
      const maxW = Math.max(220, Math.min(540, window.innerWidth - 420));
      this.leftPaneWidth.set(Math.max(170, Math.min(maxW, this.paneResize.startWidth + dx)));
    } else {
      const maxW = Math.max(260, Math.min(760, window.innerWidth - 380));
      this.rightPaneWidth.set(Math.max(220, Math.min(maxW, this.paneResize.startWidth - dx)));
    }
  }

  @HostListener('document:mouseup')
  onPaneResizeEnd(): void {
    if (!this.paneResize) return;
    const side = this.paneResize.side;
    this.paneResize = null;
    this.resizingSide.set(null);
    try {
      if (side === 'left') {
        localStorage.setItem('gitworld.leftWidth', String(this.leftPaneWidth()));
      } else {
        localStorage.setItem('gitworld.rightWidth', String(this.rightPaneWidth()));
      }
    } catch {
    }
  }

  private loadPaneWidth(key: string, fallback: number, min: number, max: number): number {
    try {
      const raw = Number(localStorage.getItem(key));
      if (Number.isFinite(raw) && raw >= min && raw <= max) {
        return raw;
      }
    } catch {
    }
    return fallback;
  }

  @HostListener('window:keydown', ['$event'])
  onWindowKeydown(event: KeyboardEvent): void {
    const mod = event.ctrlKey || event.metaKey;
    if (!mod || event.altKey) return;

    const key = event.key.toLowerCase();
    if (!event.shiftKey && key === 'o') {
      event.preventDefault();
      this.store.showHome();
      return;
    }

    if (this.store.activeConflict()) {
      return;
    }

    const target = event.target as HTMLElement | null;
    if (!event.shiftKey && key === 'f' && this.store.activeTabId() && !target?.closest('.xterm')) {
      event.preventDefault();
      this.store.openSearch();
      return;
    }

    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable ||
        !!target.closest('.xterm'))
    ) {
      return;
    }

    if (!event.shiftKey && key === 'z') {
      if (this.store.undoState().canUndo && !this.store.busyAction()) {
        event.preventDefault();
        this.store.undo();
      }
    } else if ((!event.shiftKey && key === 'y') || (event.shiftKey && key === 'z')) {
      if (this.store.undoState().canRedo && !this.store.busyAction()) {
        event.preventDefault();
        this.store.redo();
      }
    }
  }
}
