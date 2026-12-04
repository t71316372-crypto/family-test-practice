'use strict';

const byId = (id) => document.getElementById(id);
const storageKey = 'family-test-practice.history.v1';
const maxImportSize = 1024 * 1024;
let test;
let lastResults;
let importVersion = 0;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function status(id, message) {
  const node = byId(id);
  node.hidden = !message;
  node.textContent = message;
}

function requiredText(value, label, maxLength) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength) {
    throw new Error(label + 'は1〜' + maxLength + '文字の文字列にしてください。');
  }
  return value.trim();
}

function normalize(value) {
  return value.normalize('NFKC').trim().toLowerCase();
}

function parseTest(source) {
  if (source.length > maxImportSize) throw new Error('JSONは1 MB以内にしてください。');
  let raw;
  try {
    raw = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('JSONの書き方を確認してください。前後に説明やコードブロックがあれば取りのぞいてください。');
  }
  const title = requiredText(raw?.title, 'テスト名（title）', 100);
  if (!Array.isArray(raw.questions) || raw.questions.length < 1 || raw.questions.length > 50) {
    throw new Error('問題（questions）は1〜50問にしてください。');
  }
  const questions = raw.questions.map((question, index) => {
    const label = '第' + (index + 1) + '問の';
    const prompt = requiredText(question?.prompt, label + '問題文（prompt）', 1500);
    const { type, answer } = question;
    const explanation = question.explanation === undefined ? '' :
      requiredText(question.explanation, label + '解説（explanation）', 1500);
    if (type === 'choice') {
      if (!Array.isArray(question.choices) || question.choices.length < 2 || question.choices.length > 8 ||
          !Number.isInteger(answer) || answer < 0 || answer >= question.choices.length) {
        throw new Error(label + 'choicesは2〜8個、answerは先頭を0とした選択肢の番号にしてください。');
      }
      const choices = question.choices.map((value) => requiredText(value, label + '選択肢', 250));
      if (new Set(choices.map(normalize)).size !== choices.length) {
        throw new Error(label + '選択肢が重複しています。');
      }
      return { type, prompt, explanation, choices, answer };
    }
    if (type === 'text' && Array.isArray(question.answers) &&
        question.answers.length >= 1 && question.answers.length <= 10) {
      const answers = question.answers.map((value) => requiredText(value, label + '正解', 250));
      return { type, prompt, explanation, answers };
    }
    throw new Error(label + 'typeはchoiceかtextにしてください。textの場合はanswersに正解を1〜10個入れてください。');
  });
  return { title, questions };
}

function updateProgress() {
  const questions = byId('questions').children;
  const answered = Array.from(questions).filter((group) =>
    group.querySelector('input:checked') || group.querySelector('input[type="text"]')?.value.trim()
  ).length;
  byId('progress').textContent = answered + ' / ' + questions.length + '問 解答ずみ';
}

function startTest(nextTest) {
  test = nextTest;
  lastResults = undefined;
  byId('test-title').textContent = test.title;
  const groups = test.questions.map((question, index) => {
    const group = element('fieldset');
    group.append(element('legend', (index + 1) + '. ' + question.prompt, 'prompt'));
    if (question.type === 'choice') {
      question.choices.forEach((choice, choiceIndex) => {
        const label = element('label', undefined, 'choice');
        const input = element('input');
        input.type = 'radio';
        input.name = 'question-' + index;
        input.value = String(choiceIndex);
        label.append(input, element('span', choice));
        group.append(label);
      });
    } else {
      const input = element('input');
      input.type = 'text';
      input.name = 'question-' + index;
      input.maxLength = 250;
      input.autocomplete = 'off';
      input.setAttribute('aria-label', '第' + (index + 1) + '問の答え');
      group.append(input);
    }
    return group;
  });
  byId('questions').replaceChildren(...groups);
  byId('test').hidden = false;
  byId('review').hidden = true;
  byId('answer-form').hidden = false;
  updateProgress();
  status('setup-status', '');
  renderPaper();
  byId('test-title').focus();
}

function useImport(attempt, source) {
  if (attempt !== importVersion) return;
  try {
    startTest(parseTest(source));
  } catch (error) {
    status('setup-status', error.message);
  }
}

function readHistory() {
  const history = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  if (!Array.isArray(history)) return [];
  return history.filter((entry) => entry && typeof entry.title === 'string' &&
    Number.isFinite(entry.time) && Number.isInteger(entry.score) && Number.isInteger(entry.total));
}

function renderHistory() {
  try {
    const history = readHistory().slice(0, 30);
    const entries = history.map((entry) => element('li',
      new Date(entry.time).toLocaleString('ja-JP') + '　' + entry.title + '　' + entry.score + ' / ' + entry.total + '問'
    ));
    byId('history').replaceChildren(...entries);
    byId('clear').hidden = !entries.length;
    status('history-status', entries.length ? '' : 'まだきろくはありません。');
  } catch {
    status('history-status', 'このブラウザではきろくを読み出せません。');
  }
}

function grade(event) {
  event.preventDefault();
  if (byId('answer-form').hidden) return;
  const inputs = new FormData(event.currentTarget);
  const results = test.questions.map((question, index) => {
    const value = inputs.get('question-' + index);
    if (question.type === 'choice') {
      return { correct: String(question.answer) === value, response: question.choices[value], expected: question.choices[question.answer] };
    }
    const response = value?.trim();
    return {
      correct: Boolean(response && question.answers.some((answer) => normalize(answer) === normalize(response))),
      response,
      expected: question.answers.join(' ／ ')
    };
  });
  const score = results.filter((item) => item.correct).length;
  byId('score').textContent = score + ' / ' + results.length + '問 正解';
  byId('feedback').replaceChildren(...results.map((item, index) => feedback(item, index)));
  byId('answer-form').hidden = true;
  byId('review').hidden = false;
  lastResults = results;
  renderPaper(results);
  try {
    const history = readHistory();
    history.unshift({ title: test.title, time: Date.now(), score, total: results.length });
    localStorage.setItem(storageKey, JSON.stringify(history.slice(0, 30)));
    status('save-status', '学習のきろくを保存しました。');
  } catch {
    status('save-status', '採点できましたが、きろくは保存できませんでした。');
  }
  renderHistory();
  byId('score').focus();
}

function feedback(result, index) {
  const question = test.questions[index];
  const outcome = result.correct ? '正解' : result.response ? 'まちがい' : '未解答';
  const block = element('section', undefined, result.correct ? 'feedback' : 'feedback missed');
  block.append(
    element('h3', '第' + (index + 1) + '問　' + outcome),
    element('p', question.prompt),
    element('p', 'あなたの答え　' + (result.response || 'なし')),
    element('p', '正しい答え　' + result.expected)
  );
  if (question.explanation) block.append(element('p', question.explanation));
  return block;
}

function renderPaper(results) {
  const heading = element('h2', test.title);
  const intro = results ? byId('score').textContent : '名前　　　　　　　　　　　日づけ　　　　　　';
  const sections = test.questions.map((question, index) => {
    if (results) {
      const section = feedback(results[index], index);
      section.className = 'paper-question feedback';
      return section;
    }
    const section = element('section', undefined, 'paper-question');
    section.append(element('p', (index + 1) + '. ' + question.prompt, 'prompt'));
    if (question.type === 'choice') {
      const choices = element('ol');
      question.choices.forEach((choice) => choices.append(element('li', choice, 'prompt')));
      section.append(choices, element('p', '答えの番号'));
    }
    section.append(element('p', undefined, 'answer-line'));
    return section;
  });
  byId('paper').replaceChildren(heading, element('p', intro), ...sections);
}

byId('sample').addEventListener('click', async () => {
  const attempt = ++importVersion;
  try {
    const response = await fetch('./sample.json');
    if (!response.ok) throw new Error('sample');
    useImport(attempt, await response.text());
  } catch {
    if (attempt === importVersion) status('setup-status', 'サンプルを開けませんでした。ページの読みこみを確認してください。');
  }
});
byId('import-form').addEventListener('submit', (event) => {
  event.preventDefault();
  useImport(++importVersion, byId('json').value);
});
byId('file').addEventListener('change', async (event) => {
  const input = event.currentTarget;
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  const attempt = ++importVersion;
  if (file.size > maxImportSize) {
    status('setup-status', 'JSONファイルは1 MB以内にしてください。');
    return;
  }
  try {
    useImport(attempt, await file.text());
  } catch {
    if (attempt === importVersion) status('setup-status', 'ファイルを読みこめませんでした。');
  }
});
byId('questions').addEventListener('input', updateProgress);
byId('answer-form').addEventListener('submit', grade);
byId('retry').addEventListener('click', () => startTest(test));
byId('print-test').addEventListener('click', () => {
  renderPaper();
  window.print();
});
byId('print-result').addEventListener('click', () => {
  renderPaper(lastResults);
  window.print();
});
byId('clear').addEventListener('click', () => {
  if (!window.confirm('学習のきろくをすべて消しますか？')) return;
  try {
    localStorage.removeItem(storageKey);
    renderHistory();
  } catch {
    status('history-status', 'きろくを消せませんでした。');
  }
});
renderHistory();
