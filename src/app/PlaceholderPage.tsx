import { EmptyState } from '../components/ui';

interface PlaceholderPageProps {
  title: string;
  message: string;
}

/** Stands in for a page whose feature is not built yet, so its guarded route can exist. */
export function PlaceholderPage({ title, message }: PlaceholderPageProps) {
  return (
    <>
      <h1 className="text-title font-semibold">{title}</h1>
      <EmptyState message={message} />
    </>
  );
}
