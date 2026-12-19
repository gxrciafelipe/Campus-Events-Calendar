import { useQuery } from '@tanstack/react-query';
import type { Tables } from '../../lib/database.types';
import type { AppSupabaseClient } from '../../lib/supabase';
import { useSupabase } from '../auth';

export type InstagramPost = Pick<Tables<'instagram_posts'>, 'id' | 'url' | 'sort_order'>;

export const instagramPostKeys = {
  /** Every Instagram post query starts here, so a write in the admin area refreshes them all. */
  all: ['instagram-posts'] as const,
  list: ['instagram-posts', 'list'] as const,
};

/** Every saved post, first to show first. Only our own database is asked. */
export async function fetchInstagramPosts(client: AppSupabaseClient): Promise<InstagramPost[]> {
  const { data, error } = await client
    .from('instagram_posts')
    .select('id, url, sort_order')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return data;
}

export function useInstagramPosts() {
  const client = useSupabase();
  return useQuery<InstagramPost[], Error>({
    queryKey: instagramPostKeys.list,
    queryFn: () => fetchInstagramPosts(client),
  });
}
