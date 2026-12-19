import { ExternalLink } from 'lucide-react';
import { Icon } from '../../components/ui';
import type { InstagramAccount } from '../../lib/config';

const LINK_CLASS = 'inline-flex min-h-12 items-center gap-1 text-primary underline';

interface InstagramLinkProps {
  account: InstagramAccount;
}

/** One account as a text link that opens in a new tab. */
export function InstagramLink({ account }: InstagramLinkProps) {
  return (
    <a href={account.url} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
      @{account.handle} on Instagram
      <Icon icon={ExternalLink} size={16} aria-hidden />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
