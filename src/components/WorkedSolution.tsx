import { useEffect, useRef, useState } from 'react';
import type { MCQ } from '../../shared/monty';
import { workedSolutionImages } from '../services/workedSolutionImage';
import { PdfCropImage } from './PdfCropImage';
import { RichText } from './RichText';

export function WorkedSolution({
  question,
  attachmentId,
}: {
  question: MCQ;
  attachmentId?: string;
}) {
  const solution = question.sourceSolution!;
  const [images, setImages] = useState<Awaited<ReturnType<typeof workedSolutionImages>> | null>(
    null,
  );
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let current = true;
    void workedSolutionImages(question, attachmentId)
      .then((result) => {
        if (current) setImages(result);
      })
      .catch(() => {
        if (current) setImages([]);
      });
    return () => {
      current = false;
    };
  }, [question.id, question.number, question.page, solution, attachmentId]);
  const text = (
    <p>
      <RichText text={solution.text} />
    </p>
  );
  const figures = images?.map(({ page, url }, index) => (
    <figure key={`${page}-${index}`}>
      <img src={url} alt={`Worked solution from PDF page ${page}`} />
      <figcaption>PDF page {page}</figcaption>
    </figure>
  ));
  const isSlideImage = (images !== null && images.length > 0) || !!question.solutionRegion;
  return (
    <div className="worked-solution">
      <strong>
        {isSlideImage ? 'Original solution from the PDF' : 'Worked solution from the PDF'}
      </strong>
      {images === null ? (
        <p role="status">Loading the original solution…</p>
      ) : images.length ? (
        <>
          {figures}
          <button className="text-button" type="button" onClick={() => dialog.current?.showModal()}>
            Enlarge solution
          </button>
          <details>
            <summary>Read as text</summary>
            {text}
          </details>
          <dialog
            ref={dialog}
            className="worked-solution-dialog"
            aria-label="Original worked solution"
          >
            <div className="worked-solution-toolbar">
              <strong>Original worked solution</strong>
              <form method="dialog">
                <button className="secondary">Close</button>
              </form>
            </div>
            <div className="worked-solution-scroll">{figures}</div>
          </dialog>
        </>
      ) : question.solutionRegion ? (
        <>
          <PdfCropImage
            region={question.solutionRegion}
            attachmentId={attachmentId}
            itemKeyPrefix={question.id}
            alt={`Worked solution for question ${question.number}`}
            caption={`PDF page ${question.solutionRegion.page}`}
          />
          <details>
            <summary>Read solution notes</summary>
            {text}
          </details>
        </>
      ) : (
        <>
          {text}
          <small>
            {solution.pages.length === 1 ? 'Page' : 'Pages'} {solution.pages.join(', ')}
          </small>
        </>
      )}
    </div>
  );
}
