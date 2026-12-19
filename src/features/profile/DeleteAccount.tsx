import { useState } from 'react';
import { Button } from '../../components/ui';
import { DeleteAccountDialog } from './DeleteAccountDialog';

/** The profile page's last section: deleting one's own account, behind a typed confirmation. */
export function DeleteAccount() {
  const [confirming, setConfirming] = useState(false);

  return (
    <section aria-labelledby="delete-account-heading" className="flex flex-col items-start gap-4">
      <h2 id="delete-account-heading" className="text-section font-semibold text-balance">
        Delete account
      </h2>
      <p className="m-0 max-w-prose text-body text-pretty">
        Removes your account and everything stored about you. If you&apos;re the only host of an
        upcoming event, add another host or cancel it first.
      </p>
      <Button variant="danger" onClick={() => setConfirming(true)}>
        Delete account
      </Button>
      {confirming ? <DeleteAccountDialog onClose={() => setConfirming(false)} /> : null}
    </section>
  );
}
