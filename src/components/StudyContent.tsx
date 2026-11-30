import { useRef } from 'react';
import { RichText } from './RichText';
import { VocabularyImage } from './VocabularyImage';
import { PdfCropImage } from './PdfCropImage';
import type { StudyItem } from '../../shared/monty';
export function StudyContent({
  item,
  sourceDocumentId,
}: {
  item: StudyItem;
  sourceDocumentId?: string;
}) {
  const card = useRef<HTMLDivElement>(null);
  return (
    <div ref={card}>
      {item.visualRegion && (
        <PdfCropImage
          region={item.visualRegion}
          attachmentId={sourceDocumentId}
          itemKeyPrefix={item.id}
          alt={item.title || 'Slide panel'}
          caption={
            item.panelIndex
              ? `Slide panel ${item.panelIndex} · PDF page ${item.page}`
              : `PDF page ${item.page}`
          }
        />
      )}
      <h3>Meaning / study content</h3>
      <p>
        <RichText text={item.text} />
      </p>
      {sourceDocumentId && !item.visualRegion && (
        <VocabularyImage
          word={item.title}
          sources={[{ documentId: sourceDocumentId, page: item.page }]}
          card={card}
          sourceDocumentId={sourceDocumentId}
        />
      )}
      {item.hindi && (
        <p className="hindi" lang="hi">
          {item.hindi}
        </p>
      )}
      {item.mnemonic && (
        <div className="memory">
          <h3>Memory trick</h3>
          <p>{item.mnemonic}</p>
        </div>
      )}
      {item.synonyms?.length ? (
        <div className="relation-group synonyms">
          <h3>Synonyms</h3>
          <div className="chips">
            {item.synonyms.map((s) => (
              <span className="relation-chip syn" key={s}>
                <span className="chip-tag" aria-hidden="true">SYN</span>
                <span className="chip-term">{s}</span>
              </span>
            ))}
          </div>
        </div>
      ) : null}
      {item.antonyms?.length ? (
        <div className="relation-group antonyms">
          <h3>Antonyms</h3>
          <div className="chips">
            {item.antonyms.map((s) => (
              <span className="relation-chip ant" key={s}>
                <span className="chip-tag" aria-hidden="true">ANT</span>
                <span className="chip-term">{s}</span>
              </span>
            ))}
          </div>
        </div>
      ) : null}
      {item.example && (
        <div className="example">
          <h3>Example</h3>
          <p>{item.example}</p>
        </div>
      )}
      <small>Source page {item.page}</small>
    </div>
  );
}
