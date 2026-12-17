/** A message for the toast, with an optional button (usually Undo). */
export interface ToastMessage {
  message: string;
  action?: { label: string; run: () => void };
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
