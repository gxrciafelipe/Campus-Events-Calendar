import { useRef } from 'react';
import { Button } from '../../components/ui';
import { AdminDialog } from './AdminDialog';

interface RemoveMemberDialogProps {
  userName: string;
  organizationName: string;
  onConfirm: () => void;
  onClose: () => void;
}

/** Confirms taking someone out of an organization. Cancel has the focus, so a stray Enter removes nobody. */
export function RemoveMemberDialog({
  userName,
  organizationName,
  onConfirm,
  onClose,
}: RemoveMemberDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <AdminDialog
      role="alertdialog"
      title={`Remove ${userName} from ${organizationName}?`}
      description={`They will also be removed as host from ${organizationName}'s upcoming events. Events that have already started keep their hosts.`}
      initialFocus={cancelRef}
      onClose={onClose}
    >
      <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
        <Button ref={cancelRef} variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          Remove
        </Button>
      </div>
    </AdminDialog>
  );
}
