import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MAX_QUIZ_HTML_IMPORT_BYTES,
  normalizeEmbeddedImage,
  parseQuizContent,
} from '../src/services/quizImport';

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

  it('parses Parmar SSC HTML schema with object options, q_img/a_img WebP base64, topic, and multi-line solution', () => {
    const html = `<!doctype html><html><body><script>
      const QUESTIONS = [
        {
          "id": 1,
          "topic": "Basic Profit & Loss",
          "question": "A shopkeeper bought 5 watches for ₹6000. He sold each at ₹1100. Find the overall loss %.",
          "options": {"a": "8% loss", "b": "8.33% loss", "c": "7.5% loss", "d": "6.67% loss"},
          "correct": "b",
          "solution": "Total CP = 6000\\nSP = 5500\\nLoss% = 8.33%",
          "q_img": "UklGRihCAABXRUJQVlA4IBxCAACw4ACd",
          "a_img": "UklGRgghAABXRUJQVlA4IPwgAACwggCd"
        },
        {
          "id": 2,
          "topic": "Discount",
          "question": "Text-only question with no images",
          "options": {"d": "40%", "a": "10%", "c": "30%", "b": "20%"},
          "correct": "c",
          "solution": "Single line solution",
          "q_img": "",
          "a_img": ""
        }
      ];
    </script></body></html>`;
    const quiz = parseQuizContent('Profit & Loss MCQ Practice.html', html);
    expect(quiz.questions).toHaveLength(2);
    expect(quiz.questions[0].topic).toBe('Basic Profit & Loss');
    expect(quiz.questions[0].options).toEqual(['8% loss', '8.33% loss', '7.5% loss', '6.67% loss']);
    expect(quiz.questions[0].correctIndex).toBe(1);
    expect(quiz.questions[0].explanation).toContain('Total CP = 6000\nSP = 5500');
    expect(quiz.questions[0].questionImage).toBe(
      'data:image/webp;base64,UklGRihCAABXRUJQVlA4IBxCAACw4ACd',
    );
    expect(quiz.questions[0].solutionImage).toBe(
      'data:image/webp;base64,UklGRgghAABXRUJQVlA4IPwgAACwggCd',
    );
    expect(quiz.questions[1].options).toEqual(['10%', '20%', '30%', '40%']);
    expect(quiz.questions[1].correctIndex).toBe(2);
    expect(quiz.questions[1].questionImage).toBeUndefined();
    expect(quiz.questions[1].solutionImage).toBeUndefined();
  });

  it('parses QUIZ_DATA exports that use prompt and object options', () => {
    const html = `<!doctype html><html><body><script>
      const filler = [{"x":1},{"x":2}];
      const QUIZ_DATA = [
        {"id":1,"type":"Error Spotting","prompt":"I walked around the lake, (a)/ watching birds, (b)/ and then I get on a bus (c)/ No error (d)","options":{"a":"I walked around the lake,","b":"watching birds,","c":"and then I get on a bus","d":"No error"},"answer":"c","correction":"Use 'got' instead of 'get'.","explanation":"Keep past tense parallel.","noteId":"parallelism"},
        {"id":2,"type":"Tense","prompt":"She ____ here since 2019.","options":{"a":"works","b":"worked","c":"has worked","d":"working"},"answer":"c","explanation":"Present perfect with since."}
      ];
    </script></body></html>`;
    const quiz = parseQuizContent('tense_practice_quiz.html', html);
    expect(quiz.questions).toHaveLength(2);
    expect(quiz.questions[0].stem).toContain('I walked around the lake');
    expect(quiz.questions[0].options).toEqual([
      'I walked around the lake,',
      'watching birds,',
      'and then I get on a bus',
      'No error',
    ]);
    expect(quiz.questions[0].correctIndex).toBe(2);
    expect(quiz.questions[0].topic).toBe('Error Spotting');
    expect(quiz.questions[0].explanation).toContain('Keep past tense parallel.');
    expect(quiz.questions[1].correctIndex).toBe(2);
  });

  it('detects question arrays under any variable name and ignores unrelated arrays', () => {
    const html = `<html><body><script>
      const colors = ['red', 'blue'];
      let bank = [
        { question: 'Capital of India?', options: ['Mumbai', 'Delhi'], answer: 'b' }
      ];
      var other = [1, 2, 3];
    </script></body></html>`;
    const quiz = parseQuizContent('generic.html', html);
    expect(quiz.questions).toHaveLength(1);
    expect(quiz.questions[0].correctIndex).toBe(1);
  });

  it('keeps brackets inside single-quoted option text when finding the array end', () => {
    const html = `<html><body><script>
      const QUIZ_DATA = [
        { prompt: 'Choose the correct set', options: ['[a, b]', '(c, d)', '{e, f}'], answer: 'a' },
      ];
    </script></body></html>`;
    const quiz = parseQuizContent('brackets.html', html);
    expect(quiz.questions).toHaveLength(1);
    expect(quiz.questions[0].options).toEqual(['[a, b]', '(c, d)', '{e, f}']);
    expect(quiz.questions[0].correctIndex).toBe(0);
  });

  it('parses tolerant JavaScript array literals without executing them', () => {
    const html = `<html><body><script>
      const QUIZ_DATA = [
        { id: 1, prompt: 'Pick the verb', options: { a: 'Blue', b: 'Runs' }, answer: 'b', },
      ];
    </script></body></html>`;
    const quiz = parseQuizContent('loose.html', html);
    expect(quiz.questions).toHaveLength(1);
    expect(quiz.questions[0].options).toEqual(['Blue', 'Runs']);
    expect(quiz.questions[0].correctIndex).toBe(1);
  });

  it('parses the real Parmar SSC reference HTML fixture (139 questions) when available on disk', () => {
    const fixturePath = 'd:\\Profit & Loss MCQ Practice (Q1–Q139) — Parmar SSC.html';
    if (!fs.existsSync(fixturePath)) return;
    const content = fs.readFileSync(fixturePath, 'utf-8');
    const quiz = parseQuizContent('Profit & Loss MCQ Practice (Q1–Q139) — Parmar SSC.html', content);
    expect(quiz.questions).toHaveLength(139);
    expect(quiz.questions[0].topic).toBe('Basic Profit & Loss');
    expect(quiz.questions[0].options).toEqual(['8% loss', '8.33% loss', '7.5% loss', '6.67% loss']);
    expect(quiz.questions[0].correctIndex).toBe(1);
    expect(quiz.questions[0].questionImage).toMatch(/^data:image\/webp;base64,UklGR/);
    expect(quiz.questions[0].solutionImage).toMatch(/^data:image\/webp;base64,UklGR/);
  });

  it('parses HTML DOM question cards with embedded <img> tags when const QUESTIONS is absent', () => {
    const html = `<!doctype html><html><body>
      <div class="question-card" data-answer="B">
        <p class="question-text">1. Find the missing angle.</p>
        <img src="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=" />
        <ul><li>a) 30°</li><li>b) 60°</li><li>c) 90°</li></ul>
        <div class="solution">Sum of angles is 180°. <img src="data:image/png;base64,AAAA" /></div>
      </div>
    </body></html>`;
    const quiz = parseQuizContent('dom-cards.html', html);
    expect(quiz.questions).toHaveLength(1);
    expect(quiz.questions[0].options).toEqual(['30°', '60°', '90°']);
    expect(quiz.questions[0].correctIndex).toBe(1);
    expect(quiz.questions[0].questionImage).toMatch(/^data:image\/png;base64,/);
  });

  it('accepts HTML/JSON files larger than 15 MB without capping at 500 questions', () => {
    expect(MAX_QUIZ_HTML_IMPORT_BYTES).toBeGreaterThanOrEqual(15 * 1024 * 1024);
    const padding = 'x'.repeat(15 * 1024 * 1024);
    const items = Array.from({ length: 600 }, (_, i) => ({
      question: `Question ${i + 1}`,
      options: { a: 'Opt A', b: 'Opt B', c: 'Opt C', d: 'Opt D' },
      correct: 'a',
    }));
    const largeHtml = `<html><body><!-- ${padding} --><script>const QUESTIONS = ${JSON.stringify(items)};</script></body></html>`;
    const quiz = parseQuizContent('large.html', largeHtml);
    expect(quiz.questions).toHaveLength(600);
    expect(normalizeEmbeddedImage('/9j/abc1234567890123')).toBe(
      'data:image/jpeg;base64,/9j/abc1234567890123',
    );
  });
});
