import type React from 'react';
import { segmentQuoteText } from '@/utils/quoteText';

interface QuoteTextProps {
  text: string;
}

/**
 * Il corsivo del contenitore resta sul testo.
 * Emoji e icone ricevono font-style normale, così non vengono inclinate.
 */
export const QuoteText: React.FC<QuoteTextProps> = ({ text }) => {
  const segments = segmentQuoteText(text);
  let offset = 0;

  return (
    <>
      {segments.map((segment) => {
        const key = `${segment.kind}-${offset}`;
        offset += segment.value.length;
        if (segment.kind === 'emoji') {
          return (
            <span key={key} className="not-italic" style={{ fontStyle: 'normal' }}>
              {segment.value}
            </span>
          );
        }
        return <span key={key}>{segment.value}</span>;
      })}
    </>
  );
};
