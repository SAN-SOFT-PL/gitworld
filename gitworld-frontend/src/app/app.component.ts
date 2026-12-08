import { Component, HostListener, OnInit, inject } from '@angular/core';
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
    CloneModalComponent
  ],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent implements OnInit {
  readonly store = inject(RepoStore);

  ngOnInit(): void {
    this.store.bootstrap();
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
