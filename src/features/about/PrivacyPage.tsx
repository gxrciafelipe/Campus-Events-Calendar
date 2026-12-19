import { CONTACT_EMAIL, INDEPENDENCE_NOTICE } from '../../lib/config';

export function PrivacyPage() {
  return (
    <article className="flex max-w-prose flex-col gap-6">
      <h1 className="text-title font-semibold">Privacy</h1>
      <p className="text-body text-pretty">{INDEPENDENCE_NOTICE}</p>
      <section className="flex flex-col gap-2">
        <h2 className="text-section font-semibold">What is stored</h2>
        <ul className="flex list-disc flex-col gap-1 pl-6 text-body">
          <li>Your email address, from the account you sign in with.</li>
          <li>Your display name.</li>
          <li>Which events you mark as going (RSVPs).</li>
          <li>The events a host checked you in to, and the badges they earn you.</li>
          <li>Whether you show your attended events on your profile.</li>
        </ul>
        <p className="text-body text-pretty">
          Nothing else about you is collected, and no university ID is asked for.
        </p>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-section font-semibold">Who sees what</h2>
        <ul className="flex list-disc flex-col gap-1 pl-6 text-body">
          <li>
            Your name: anyone signed in who opens your profile, everyone on the events you host, and
            the people who manage an event you are going to or attended.
          </li>
          <li>
            Your attended events and badges: hidden until you turn on &ldquo;Show my attended events
            on my profile&rdquo;. Then anyone signed in who opens your profile sees them. People
            without an account never do. The people who manage an event always see who attended it.
          </li>
          <li>
            Your email: never shown to other users. The events you mark as going: never shown on
            your profile. The people who manage an event see who is going to it; everyone else sees
            only the count. The site&apos;s admin can see everything stored.
          </li>
        </ul>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-section font-semibold">Delete your data</h2>
        <p className="text-body text-pretty">
          To delete your account and everything stored about you, email{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="text-primary underline">
            {CONTACT_EMAIL}
          </a>{' '}
          from the address on your account.
        </p>
      </section>
    </article>
  );
}
