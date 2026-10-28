import { Text } from '@/components/ui/text';
import type { TextVariant } from '@/components/ui/text';

/** Post text with tappable, brand-coloured #hashtags. */
export function RichText({ text, onTag, variant = 'body' }: { text: string; onTag?: (tag: string) => void; variant?: TextVariant }) {
  const parts = text.split(/(#[A-Za-z0-9_]+)/g);
  return (
    <Text variant={variant} style={{ fontSize: 16, lineHeight: 24 }}>
      {parts.map((part, i) =>
        part.startsWith('#') ? (
          <Text key={i} variant="bodyStrong" color="primary" style={{ fontSize: 16, lineHeight: 24 }} onPress={() => onTag?.(part)}>
            {part}
          </Text>
        ) : (
          part
        ),
      )}
    </Text>
  );
}
