import { Injectable, signal } from '@angular/core';

export interface PromptOptions {
  title: string;
  label: string;
  placeholder?: string;
  defaultValue?: string;
  confirmText?: string;
}

interface PendingPrompt extends PromptOptions {
  resolve: (value: string | null) => void;
}

@Injectable({ providedIn: 'root' })
export class PromptDialogService {
  readonly current = signal<PendingPrompt | null>(null);

  ask(options: PromptOptions): Promise<string | null> {
    return new Promise((resolve) => {
      this.current.set({
        confirmText: 'Confirm',
        ...options,
        resolve
      });
    });
  }

  submit(value: string): void {
    const cur = this.current();
    if (!cur) return;
    this.current.set(null);
    cur.resolve(value);
  }

  cancel(): void {
    const cur = this.current();
    if (!cur) return;
    this.current.set(null);
    cur.resolve(null);
  }
}
