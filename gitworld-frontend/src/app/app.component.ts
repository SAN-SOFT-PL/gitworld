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
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'o') {
      event.preventDefault();
      this.store.showHome();
    }
  }
}
