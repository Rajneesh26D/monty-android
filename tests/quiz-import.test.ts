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
    expect(quiz.questions[0].explanation).toContain('subjective case'.replace('s', 'S'));
    expect(quiz.questions[1].correctIndex).toBe(2);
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

  it('rejects files without questions', () => {
    expect(() => parseQuizContent('empty.txt', 'Just a note with no questions.')).toThrow(
      /No quiz questions were found/i,
    );
  });
});
