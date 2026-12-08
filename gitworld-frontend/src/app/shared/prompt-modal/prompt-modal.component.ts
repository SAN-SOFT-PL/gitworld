import { Component, ElementRef, ViewChild, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { PromptDialogService } from '../../core/services/prompt-dialog.service';

@Component({
  selector: 'app-prompt-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  host: {
    '(document:keydown.escape)': 'onEscape()'
  },
  template: `
    @if (dialog.current(); as req) {
      <div class="prompt-backdrop" (click)="dialog.cancel()">
        <div class="prompt-card" (click)="$event.stopPropagation()">
          <div class="prompt-header">
            <span>{{ req.title }}</span>
            <button class="close-x" (click)="dialog.cancel()">
              <lucide-icon name="x" [size]="15"></lucide-icon>
            </button>
          </div>
          <div class="prompt-body">
            <label>{{ req.label }}</label>
            <input
              #promptInput
              type="text"
              [ngModel]="value()"
              (ngModelChange)="value.set($event)"
              [placeholder]="req.placeholder || ''"
              (keydown.enter)="confirm()"
              (keydown.escape)="dialog.cancel()"
            />
          </div>
          <div class="prompt-footer">
            <button class="btn-cancel" (click)="dialog.cancel()">Cancel</button>
            <button class="btn-ok" (click)="confirm()">{{ req.confirmText || 'Confirm' }}</button>
          </div>
        </div>
      </div>
    }

    @if (dialog.currentChoice(); as choiceReq) {
      <div class="prompt-backdrop" (click)="dialog.cancelChoice()">
        <div class="prompt-card" (click)="$event.stopPropagation()">
          <div class="prompt-header">
            <span>{{ choiceReq.title }}</span>
            <button class="close-x" (click)="dialog.cancelChoice()">
              <lucide-icon name="x" [size]="15"></lucide-icon>
            </button>
          </div>
          <div class="prompt-body">
            <p class="choice-message">{{ choiceReq.message }}</p>
            @if (choiceReq.warning) {
              <div class="choice-warning">
                <lucide-icon name="archive" [size]="15"></lucide-icon>
                <span>{{ choiceReq.warning }}</span>
              </div>
            }
          </div>
          <div class="prompt-footer">
            <button class="btn-cancel" (click)="dialog.cancelChoice()">Cancel</button>
            @for (ch of choiceReq.choices; track ch.value) {
              <button
                [class]="ch.variant === 'primary' ? 'btn-ok' : 'btn-secondary'"
                (click)="dialog.choose(ch.value)"
              >
                {{ ch.label }}
              </button>
            }
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .prompt-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.65);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 10050;
    }
    .prompt-card {
      width: 420px;
      max-width: 92vw;
      background: var(--bg-panel);
      border: 1px solid #3a4254;
      border-radius: 8px;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
      overflow: hidden;
    }
    .prompt-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 14px;
      background: #141820;
      border-bottom: 1px solid var(--border-color);
      font-weight: 700;
      font-size: 13px;
    }
    .close-x {
      color: var(--text-muted);
      font-size: 14px;
    }
    .close-x:hover { color: var(--text-primary); }
    .prompt-body {
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .prompt-body label {
      font-size: 12px;
      color: var(--text-secondary);
    }
    .prompt-body input {
      width: 100%;
      padding: 7px 10px;
      font-size: 13px;
    }
    .prompt-footer {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      padding: 10px 14px;
      background: #141820;
      border-top: 1px solid var(--border-color);
    }
    .btn-cancel {
      padding: 6px 12px;
      border-radius: 5px;
      background: rgba(255, 255, 255, 0.08);
      font-size: 12px;
    }
    .btn-secondary {
      padding: 6px 12px;
      border-radius: 5px;
      background: rgba(255, 255, 255, 0.14);
      color: var(--text-primary);
      font-weight: 600;
      font-size: 12px;
    }
    .btn-secondary:hover {
      background: rgba(255, 255, 255, 0.2);
    }
    .choice-message {
      margin: 0;
      font-size: 13px;
      line-height: 1.45;
      color: var(--text-primary);
    }
    .choice-warning {
      margin-top: 10px;
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid rgba(245, 158, 11, 0.4);
      background: rgba(245, 158, 11, 0.12);
      color: #fbbf24;
      font-size: 12px;
      line-height: 1.4;
      display: flex;
      align-items: flex-start;
      gap: 8px;
    }
    .choice-warning lucide-icon {
      flex-shrink: 0;
      margin-top: 1px;
    }
    .btn-ok {
      padding: 6px 14px;
      border-radius: 5px;
      background: var(--accent-blue);
      color: #0d1117;
      font-weight: 700;
      font-size: 12px;
    }
  `]
})
export class PromptModalComponent {
  readonly dialog = inject(PromptDialogService);
  readonly value = signal('');

  @ViewChild('promptInput') set inputRef(el: ElementRef<HTMLInputElement> | undefined) {
    if (el) {
      setTimeout(() => {
        el.nativeElement.focus();
        el.nativeElement.select();
      }, 0);
    }
  }

  constructor() {
    effect(() => {
      const cur = this.dialog.current();
      this.value.set(cur?.defaultValue ?? '');
    });
  }

  confirm(): void {
    this.dialog.submit(this.value());
  }

  onEscape(): void {
    if (this.dialog.currentChoice()) {
      this.dialog.cancelChoice();
    } else if (this.dialog.current()) {
      this.dialog.cancel();
    }
  }
}
