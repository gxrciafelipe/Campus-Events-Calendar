import { configuredInstagramAccounts } from './accounts';
import { InstagramLink } from './InstagramLink';
import { PostEmbeds } from './PostEmbeds';

/** The Instagram section of the About page. Renders nothing until an account is configured. */
export function InstagramSection() {
  const accounts = configuredInstagramAccounts();
  if (accounts.length === 0) {
    return null;
  }
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-section font-semibold">Instagram</h2>
      <p className="text-body text-pretty">
        These accounts belong to their owners, not to this app.
      </p>
      <ul className="flex flex-col gap-2">
        {accounts.map((account) => (
          <li key={account.handle}>
            <InstagramLink account={account} />
          </li>
        ))}
      </ul>
      <PostEmbeds />
    </section>
  );
}
