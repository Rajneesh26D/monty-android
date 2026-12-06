import { describe, expect, it } from 'vitest';
import { parseQuizContent } from '../src/services/quizImport';

describe('quiz file import', () => {
  it('reads the JSON question array shape used by Monty HTML exports', () => {
    const html = `<!doctype html><html><body><script>
      const QUESTIONS = [
        {"id":1,"type":"Error Spotting","question":"Rashmi and me are (a)/ planning (b)/ a trip (c)/ next summer. (d)","options":["Rashmi and me are","planning","a trip","next summer."],"correct":0,"pyqAnswer":"Ans (a) — use I","theoryExplanation":"Subjective case."},
        {"id":2,"type":"Sentence Improvement","question":"The company decided to sell their stake.","options":["sell their stake","No substitution","sell its stake","sell stake"],"correct":2,"explanation":"Use its for a company."}
      ];
    </script></body></html>`;
    const quiz = parseQuizContent('Pronoun_PYQ_Test.html', html);
    expect(quiz.questions).toHaveLength(2);
    expect(quiz.questions[0].options).toEqual([
      'Rashmi and me are',
      'planning',
      'a trip',
      'next summer.',
    ]);
    expect(quiz.questions[0].correctIndex).toBe(0);
    expect(quiz.questions[0].explanation).toContain('Subjective case.');
    expect(quiz.questions[1].correctIndex).toBe(2);
  });

  it('uses theoryExplanation even when explanation is an empty string', () => {
    const html = `<!doctype html><html><body><script>
      const QUESTIONS = [
        {"id":7,"question":"Each of the boys ____ present.","options":["was","were"],"correct":0,"explanation":"","theoryExplanation":"Singular verb with each of."}
      ];
    </script></body></html>`;
    const quiz = parseQuizContent('Pronoun_PYQ_Test.html', html);
    expect(quiz.questions[0].explanation).toBe('Singular verb with each of.');
  });

  it('accepts a plain JSON array and a { questions } wrapper', () => {
    const raw = [
      { question: '2 + 2 = ?', options: ['2', '3', '4', '5'], answer: 'C' },
      { question: 'Capital of India?', options: ['Mumbai', 'Delhi', 'Pune'], correctIndex: 1 },
    ];
    expect(parseQuizContent('maths.json', JSON.stringify(raw)).questions).toHaveLength(2);
    const wrapped = parseQuizContent(
      'history.json',
      JSON.stringify({ name: 'History', questions: raw }),
    );
    expect(wrapped.questions[1].correctIndex).toBe(1);
  });

  it('parses Markdown and text questions with an answer key', () => {
    const text = `1. Which one is a pronoun?
(a) Table
(b) She
(c) Quickly
(d) Blue

2. Choose the correct spelling.
A. Recieve
B. Receive
C. Receeve
D. Receve

Answer key
1. b
2. B`;
    const quiz = parseQuizContent('grammar.md', text);
    expect(quiz.questions).toHaveLength(2);
    expect(quiz.questions[0].options).toEqual(['Table', 'She', 'Quickly', 'Blue']);
    expect(quiz.questions[0].correctIndex).toBe(1);
    expect(quiz.questions[1].options).toEqual(['Recieve', 'Receive', 'Receeve', 'Receve']);
    expect(quiz.questions[1].correctIndex).toBe(1);
  });

  it('splits inline options inside text questions', () => {
    const text = '1. What is 2,120.50 + 400?\n(a) 2,120.50 (b) 2,520.50 (c) 2,820.50 (d) 1,920.50\nAnswer: b';
    const quiz = parseQuizContent('numbers.txt', text);
    expect(quiz.questions[0].options).toEqual([
      '2,120.50',
      '2,520.50',
      '2,820.50',
      '1,920.50',
    ]);
    expect(quiz.questions[0].correctIndex).toBe(1);
  });

  it('splits inline options in a JSON question and keeps its answer', () => {
    const quiz = parseQuizContent(
      'inline.json',
      JSON.stringify([
        {
          question: 'What is 2 + 2? (a) 3 (b) 4 (c) 5 (d) 6',
          answer: 'b',
        },
      ]),
    );
    expect(quiz.questions[0].options).toEqual(['3', '4', '5', '6']);
    expect(quiz.questions[0].correctIndex).toBe(1);
  });

  it('reads questions from the visible text of an HTML page', () => {
    const html = `<html><body>
      <p>1. Which word is a noun?</p>
      <p>(a) Run</p><p>(b) Happy</p><p>(c) Garden</p><p>(d) Quickly</p>
      <p>2. Choose the pronoun.</p>
      <p>(a) They</p><p>(b) Table</p><p>(c) Green</p><p>(d) Slowly</p>
      <p>Answer key</p><p>1. c</p><p>2. a</p>
    </body></html>`;
    const quiz = parseQuizContent('visible.html', html);
    expect(quiz.questions).toHaveLength(2);
    expect(quiz.questions[0].options).toEqual(['Run', 'Happy', 'Garden', 'Quickly']);
    expect(quiz.questions[0].correctIndex).toBe(2);
    expect(quiz.questions[1].correctIndex).toBe(0);
  });

  it('reads Markdown headings and bullet options', () => {
    const text = `# Grammar quiz

## 1. Pick the verb
- (a) Blue
- (b) Runs
- (c) Slowly
- (d) Table

## 2. Pick the adverb
- A) Happy
- B) Garden
- C) Quickly
- D) Stone

## Answer key

1. b
2. c`;
    const quiz = parseQuizContent('grammar.md', text);
    expect(quiz.questions).toHaveLength(2);
    expect(quiz.questions[0].options).toEqual(['Blue', 'Runs', 'Slowly', 'Table']);
    expect(quiz.questions[0].correctIndex).toBe(1);
    expect(quiz.questions[0].stem).toContain('Pick the verb');
    expect(quiz.questions[1].correctIndex).toBe(2);
  });

  it('rejects files without questions', () => {
    expect(() => parseQuizContent('empty.txt', 'Just a note with no questions.')).toThrow(
      /No quiz questions were found/i,
    );
  });
});
