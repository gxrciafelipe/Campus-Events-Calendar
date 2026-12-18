import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode, RefObject } from 'react';

interface AdminDialogProps {
  title: string;
  /** Read out after the title. Leave out when the form itself says everything. */
  description?: ReactNode;
  /** Called on Esc, a click on the backdrop or the close action. */
  onClose: () => void;
  /** Gets focus when the dialog opens. Without it, Radix focuses the first control. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Confirmations that need an answer announce themselves as an alert dialog. */
  role?: 'dialog' | 'alertdialog';
  children: ReactNode;
}

const OVERLAY = 'fixed inset-0 bg-bg/80 animate-fade-in';

// A bottom sheet below 768px (top corners only), a centered modal from there up. Same as the event dialog.
const CONTENT = [
  'fixed inset-x-0 bottom-0 flex max-h-[90dvh] w-full flex-col gap-4 overflow-y-auto p-4',
  'rounded-t-dialog bg-bg text-text shadow-dialog dark:bg-bg-subtle',
  'pb-[calc(var(--space-4)+env(safe-area-inset-bottom))] animate-sheet-in',
  'md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:max-h-[85dvh] md:max-w-md md:p-6',
  'md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-dialog md:animate-dialog-in',
].join(' ');

/** The modal chrome shared by the organization form and its confirmations. Mounted means open. */
export function AdminDialog({
  title,
  description,
  onClose,
  initialFocus,
  role = 'dialog',
  children,
}: AdminDialogProps) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={OVERLAY} />
        <Dialog.Content
          role={role}
          // Radix links the description by default; without one, say so to silence its warning.
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={CONTENT}
          onOpenAutoFocus={(event) => {
            const target = initialFocus?.current;
            if (!target) return;
            event.preventDefault();
            target.focus();
          }}
        >
          <div className="flex flex-col gap-2">
            <Dialog.Title className="text-title font-semibold text-balance">{title}</Dialog.Title>
            {description ? (
              <Dialog.Description className="m-0 text-body text-text-muted text-pretty">
                {description}
              </Dialog.Description>
            ) : null}
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
