import type { Author } from '@/data/feed';
import { useTheme } from '@/theme/use-theme';

import { Icon } from './icon';

/** The small mark after a name: official (shield), vendor (store), club, or a verified creator tick. */
export function AuthorMark({ author, size = 15 }: { author?: Author; size?: number }) {
  const t = useTheme();
  if (!author) return null;
  if (author.badge === 'official') return <Icon name="shield-checkmark" size={size} tint={t.primary} />;
  if (author.badge === 'vendor') return <Icon name="storefront" size={size - 1} tint={t.primary} />;
  if (author.badge === 'club') return <Icon name="people" size={size - 1} tint={t.violet} />;
  if (author.verified) return <Icon name="checkmark-circle" size={size} tint={t.info} />;
  return null;
}

/** What the mark means, for chat info and message requests. */
export function authorMarkLabel(author?: Author) {
  if (!author) return undefined;
  if (author.badge === 'official') return 'Official account';
  if (author.badge === 'vendor') return 'Verified vendor';
  if (author.badge === 'club') return 'Verified club';
  if (author.verified) return 'Verified creator';
  return undefined;
}
