import { useEffect, useState } from 'react';
import { Check, Image as ImageIcon } from 'lucide-react';
import { englishMathText, flowMathText } from '../core/mathsText';
import type { MCQ } from '../../shared/monty';
import { WorkedSolution } from './WorkedSolution';
import { RichText } from './RichText';
import { PdfCropImage, ZoomableImageBox } from './PdfCropImage';
import { triggerHaptic } from '../services/haptics';

export function MCQView({
  question,
  questionLabel,
  selected,
  onSelect,
  reveal = false,
  disabled = false,
  maths = false,
  exam = false,
  sourceAttachmentId,
}: {
  question: MCQ;
  questionLabel?: string;
  selected?: string;
  onSelect?: (id: string) => void;
  reveal?: boolean;
  disabled?: boolean;
  maths?: boolean;
  exam?: boolean;
  sourceAttachmentId?: string;
}) {
  const [sourceText, setSourceText] = useState(
    () => typeof localStorage !== 'undefined' && localStorage.getItem('monty-maths-source') === 'true',
  );
  const [showQuestionImage, setShowQuestionImage] = useState(false);
  const [showAnswerImage, setShowAnswerImage] = useState(false);

  useEffect(() => {
    setShowQuestionImage(false);
    setShowAnswerImage(false);
  }, [question.id]);

  const display = (text: string) =>
    maths && !sourceText ? flowMathText(englishMathText(text)) : text;
  const verified = question.answerVerified !== false;
  const imported = question.origin === 'import' || question.answerOrigin === 'import';
  const slideCropRegion =
    question.solutionRegion ??
    question.questionRegion ?? {
      page: question.page,
      bounds: [0.02, 0.02, 0.98, 0.98] as [number, number, number, number],
    };
  const hasQuestionImage = !!(question.questionImage || question.questionRegion);
  const hasAnswerImage = !!(question.solutionImage || question.solutionRegion);

  return (
    <>
      <div className={'quiz-head ' + (maths ? 'maths-content' : '')}>
        {maths && (
          <div className="segmented question-language" aria-label="Question language">
            <button
              className={!sourceText ? 'selected' : ''}
              onClick={() => {
                setSourceText(false);
                localStorage?.setItem('monty-maths-source', 'false');
              }}
            >
              English
            </button>
            <button
              className={sourceText ? 'selected' : ''}
              onClick={() => {
                setSourceText(true);
                localStorage?.setItem('monty-maths-source', 'true');
              }}
            >
              Source text
            </button>
          </div>
        )}
        {question.topic && <span className="topic-pill">{question.topic}</span>}
        {question.origin === 'ai' && (
          <span className="ai-label">AI-generated · source page {question.page}</span>
        )}
        {question.passage && (
          <div className="passage">
            <RichText text={display(question.passage)} />
          </div>
        )}
        {exam && (
          <p className="muted">
            {question.origin === 'import'
              ? `Imported question ${question.number}`
              : `Sheet question ${question.number} · page ${question.page}`}
          </p>
        )}
        {questionLabel && <div className="practice-question-number">Question {questionLabel}</div>}
        <h2 className="question-stem">
          <RichText text={display(question.stem)} />
        </h2>
        {!exam && hasQuestionImage && (
          <div className="qa-image-toggles">
            <button
              type="button"
              className="secondary qa-image-toggle"
              aria-expanded={showQuestionImage}
              onClick={() => setShowQuestionImage((v) => !v)}
            >
              <ImageIcon size={15} />{' '}
              {showQuestionImage ? 'Hide Question Image' : 'Show Question Image'}
            </button>
            {showQuestionImage &&
              (question.questionImage ? (
                <ZoomableImageBox
                  url={question.questionImage}
                  alt={`Question ${question.number} image`}
                />
              ) : (
                <PdfCropImage
                  region={question.questionRegion}
                  attachmentId={sourceAttachmentId}
                  itemKeyPrefix={question.id}
                  alt={`Original slide box for question ${question.number}`}
                  caption={`PDF page ${question.questionRegion!.page}`}
                />
              ))}
          </div>
        )}
      </div>
      <div
        className="mcq-options"
        role={exam ? undefined : 'radiogroup'}
        aria-label={exam ? undefined : 'Answer options'}
      >
        {question.options.map((option) =>
          exam ? (
            <label
              className={'cbt-option ' + (selected === option.id ? 'is-selected' : '')}
              key={option.id}
            >
              <input
                type="radio"
                name={'answer-' + question.id}
                value={option.id}
                checked={selected === option.id}
                disabled={disabled}
                onChange={() => onSelect?.(option.id)}
              />
              <span className="cbt-option-letter">({option.label.toLowerCase()})</span>
              <RichText text={display(option.text)} />
            </label>
          ) : (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected === option.id}
              disabled={disabled}
              className={
                'mcq-option ' +
                (selected === option.id ? 'chosen ' : '') +
                (reveal && verified
                  ? option.id === question.answerId
                    ? 'correct '
                    : selected === option.id
                      ? 'incorrect '
                      : ''
                  : '')
              }
              onClick={() => {
                triggerHaptic('light');
                onSelect?.(option.id);
              }}
            >
              <span className="option-letter">{option.label}</span>
              <span className="mcq-option-body">
                <RichText text={display(option.text)} />
                {reveal && verified && option.id === question.answerId && (
                  <small>Correct answer</small>
                )}
                {reveal && verified && selected === option.id && option.id !== question.answerId && (
                  <small>Your answer</small>
                )}
              </span>
              {selected === option.id && (
                <Check className="mcq-option-check" size={18} strokeWidth={3} aria-hidden="true" />
              )}
            </button>
          ),
        )}
      </div>
      {reveal && (
        <div className="answer-note">
          <strong>
            {!verified
              ? 'Answer review'
              : selected
                ? selected === question.answerId
                  ? 'Correct'
                  : 'Incorrect'
                : 'Answer review'}
          </strong>
          {question.meaningHi && <p lang="hi">{question.meaningHi}</p>}
          {!verified ? (
            <>
              <p>The answer isn&apos;t marked in this PDF.</p>
              {question.origin === 'pdf' && (
                <div className="worked-solution">
                  <strong>Original solution from the PDF</strong>
                  <PdfCropImage
                    region={slideCropRegion}
                    attachmentId={sourceAttachmentId}
                    itemKeyPrefix={question.id}
                    alt={`Original slide for question ${question.number}`}
                    caption={`PDF page ${slideCropRegion.page}`}
                  />
                </div>
              )}
            </>
          ) : question.sourceSolution ? (
            <WorkedSolution
              key={question.id}
              question={question}
              attachmentId={sourceAttachmentId}
            />
          ) : question.explanation ? (
            <p className="answer-explanation-text">
              <RichText text={question.explanation} />
            </p>
          ) : imported && question.evidence ? (
            <p className="muted">
              <RichText text={question.evidence} />
            </p>
          ) : null}

          {verified && hasAnswerImage && (
            <div className="qa-image-toggles">
              <button
                type="button"
                className="secondary qa-image-toggle"
                aria-expanded={showAnswerImage}
                onClick={() => setShowAnswerImage((v) => !v)}
              >
                <ImageIcon size={15} />{' '}
                {showAnswerImage ? 'Hide Answer Image' : 'Show Answer Image'}
              </button>
              {showAnswerImage &&
                (question.solutionImage ? (
                  <ZoomableImageBox
                    url={question.solutionImage}
                    alt={`Answer ${question.number} image`}
                  />
                ) : (
                  <PdfCropImage
                    region={question.solutionRegion}
                    attachmentId={sourceAttachmentId}
                    itemKeyPrefix={`${question.id}-sol`}
                    alt={`Answer crop for question ${question.number}`}
                    caption={`PDF page ${question.solutionRegion!.page}`}
                  />
                ))}
            </div>
          )}

          {(!question.sourceSolution || !verified || imported || question.answerOrigin === 'ai') && (
            <small>
              {!verified
                ? `Original slide · Page ${question.page}`
                : imported
                  ? `Answer from the imported quiz · Question ${question.number}`
                  : question.answerOrigin === 'ai'
                    ? `AI-solved from the source · Page ${question.page}`
                    : `Answer key in the PDF · Page ${question.page}`}
            </small>
          )}
        </div>
      )}
    </>
  );
}
