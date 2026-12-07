'use strict';

const $ = id => document.getElementById(id);
const prefix = 'family-test-practice.test.v1.';
const norm = text => text.normalize('NFKC').trim().toLowerCase();
const isText = value => typeof value === 'string' && Boolean(value.trim());
const isId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
const integer = value => Number.isSafeInteger(value) && value > 0;
let record, revision, selected = 0, importToken = 0;
function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

// 整数部分と小数部分を文字列のまま扱い、大きい数でも丸めない。
function decimal(value) {
  const text = norm(value);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const [whole, part = ''] = text.replace(/^[+-]/, '').split('.');
  const digits = whole.replace(/^0+/, '') || '0';
  const fraction = part.replace(/0+$/, '');
  const sign = text.startsWith('-') && (digits !== '0' || fraction) ? '-' : '';
  return sign + digits + (fraction ? '.' + fraction : '');
}

function validateDiagram(diagram, check) {
  check(diagram && isText(diagram.alt) && Array.isArray(diagram.items) &&
    diagram.items.length >= 1 && diagram.items.length <= 100, '図には説明と1〜100個の要素が必要です。');
  for (const item of diagram.items) {
    check(item && ['line', 'rect', 'circle', 'label'].includes(item.kind), '図の要素の種類を確認してください。');
    const fields = {
      line: ['x', 'y', 'x2', 'y2'],
      rect: ['x', 'y', 'width', 'height'],
      circle: ['x', 'y', 'radius'],
      label: ['x', 'y']
    }[item.kind];
    check(fields.every(field => Number.isFinite(item[field]) && item[field] >= 0 &&
      item[field] <= (['y', 'y2', 'height'].includes(field) ? 220 : 360)), '図の座標や大きさを確認してください。');
    if (item.kind === 'label') check(isText(item.text) && item.text.length <= 60, '図のラベルは1〜60文字にしてください。');
    if (item.kind === 'rect') check(item.width > 0 && item.height > 0 && item.x + item.width <= 360 && item.y + item.height <= 220, '長方形は図の範囲内に描いてください。');
    if (item.kind === 'circle') check(item.radius > 0 && item.radius <= Math.min(item.x, 360-item.x, item.y, 220-item.y), '円は図の範囲内に描いてください。');
  }
}

function appendDiagram(container, question) {
  if (!question.diagram) return;
  const canvas = el('canvas', undefined, 'diagram');
  canvas.width = 1080;
  canvas.height = 660;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', question.diagram.alt);
  canvas.textContent = question.diagram.alt;
  const ctx = canvas.getContext('2d');
  ctx.scale(3, 3);
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, 360, 220);
  ctx.fillStyle = 'black';
  ctx.lineWidth = 2;
  ctx.font = '17px sans-serif';
  for (const item of question.diagram.items) {
    const {kind, x, y} = item;
    if (kind === 'label') {
      ctx.fillText(item.text, x, y);
      continue;
    }
    ctx.beginPath();
    if (kind === 'line') {
      ctx.moveTo(x, y);
      ctx.lineTo(item.x2, item.y2);
    } else if (kind === 'rect') {
      ctx.rect(x, y, item.width, item.height);
    } else {
      ctx.arc(x, y, item.radius, 0, Math.PI * 2);
    }
    ctx.stroke();
  }
  container.append(canvas);
}

function validate(test) {
  requireThat(test && test.version === 1, 'version は数字の 1 を指定してください。');
  requireThat(isId(test.id), 'テストIDは半角英数字・ハイフン・下線の1〜80文字にしてください。');
  requireThat(isText(test.title) && isText(test.subject), '題名（title）と教科（subject）が必要です。');
  requireThat(integer(test.minutes), '目安時間（minutes）は正の整数にしてください。');
  requireThat(Array.isArray(test.questions) && test.questions.length, 'questions に1問以上入れてください。');
  const ids = new Set();
  let total = 0;
  for (const [i,q] of test.questions.entries()) {
    const check = (ok,msg) => requireThat(ok, '第' + (i+1) + '問：' + msg);
    check(q && isId(q.id) && !ids.has(q.id), '重複しない問題IDを指定してください。');
    ids.add(q.id);
    if (q.diagram !== undefined) validateDiagram(q.diagram, check);
    check(isText(q.prompt) && integer(q.points), '問題文と正の整数の配点が必要です。');
    total += q.points;
    check(Number.isSafeInteger(total), '合計点が大きすぎます。');
    check(q.explanation === undefined || isText(q.explanation), '解説を文字列にしてください。');
    check(['choice','number','short','written'].includes(q.type), '形式が未対応です。');
    if (q.type === 'written') {
      check(isText(q.modelAnswer), '記述式には模範解答が必要です。');
      continue;
    }
    check(isText(q.answer), 'answer は正答を表す文字列にしてください。');
    if (q.type === 'choice') {
      check(Array.isArray(q.choices) && q.choices.length >= 2 && q.choices.every(isText), '選択肢を2個以上指定してください。');
      const options = new Set(q.choices.map(norm));
      check(options.size === q.choices.length && options.has(norm(q.answer)), '選択肢の重複と正答を確認してください。');
      check(q.accepted === undefined, '選択式の正答は answer に1つ指定してください。');
    } else {
      check(q.accepted === undefined || (Array.isArray(q.accepted) && q.accepted.every(isText)), '許容解は文字列の配列にしてください。');
      if (q.type === 'number') check([q.answer,...(q.accepted || [])].every(v => decimal(v) !== null), '数値解は整数か小数の文字列にしてください。');
    }
  }
  return test;
}

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function button(label, action, secondary = false) {
  const node = el('button', label, secondary ? 'secondary' : '');
  node.onclick = action;
  return node;
}
function announce(text) { $('notice').textContent = text; }
function attempt(indices) {
  return {indices, position:0, answers:indices.map(() => ''), marks:indices.map(() => null), submitted:false};
}
function save() {
  try {
    const key = prefix + (record.published ? 'public.' : '') + record.test.id;
    requireThat(localStorage.getItem(key) === revision, '別の画面で更新されています。ホームから開き直してください。');
    const next = JSON.stringify(record);
    localStorage.setItem(key, next);
    revision = next;
    return true;
  } catch (error) {
    announce(error.message.startsWith('別の画面') ? error.message : '端末に保存できません。ブラウザの保存設定や空き容量を確認してください。');
    return false;
  }
}
function openRecord(raw, index) {
  record = JSON.parse(raw);
  revision = raw;
  selected = index ?? record.attempts.length - 1;
  $('home').hidden = true;
  $('work').hidden = false;
  $('prints').open = false;
  $('title').textContent = record.test.title;
  $('meta').textContent = metadata(record.test);
  render();
  printPaper(false);
  window.scrollTo(0,0);
}
function metadata(t) { return t.subject + '　·　' + t.questions.length + '問　·　目安 ' + t.minutes + '分'; }
function home() {
  ++importToken;
  announce('');
  $('work').hidden = true;
  $('home').hidden = false;
  $('paper').replaceChildren();
  const library = $('library');
  library.replaceChildren();
  try {
    for (const key of Object.keys(localStorage).filter(k => k.startsWith(prefix)).sort()) {
      const raw = localStorage.getItem(key);
      const data = JSON.parse(raw);
      const card = el('article');
      const last = data.attempts.at(-1);
      card.append(el('h3',data.test.title), el('p',metadata(data.test)),
        button(last.submitted ? '結果を見る' : 'つづきから開く', () => openRecord(localStorage.getItem(key))));
      card.append(button('テストのJSONを保存', () => downloadTest(data.test), true));
      library.append(card);
    }
    if (!library.children.length) library.append(el('p','まだテストがありません。'));
    const old = JSON.parse(localStorage.getItem('family-test-practice.history.v1') || '[]');
    if (Array.isArray(old) && old.length) {
      $('legacy').hidden = false;
      $('legacy').querySelector('ol').replaceChildren(...old.map(r => el('li',r.title + '　' + r.score + ' / ' + r.total + '問')));
    }
  } catch { announce('端末の記録を読み出せませんでした。'); }
  window.scrollTo(0,0);
}
// 旧版の choice は0始まりの番号、text は正答の配列を使っていた。
function legacyTest(data) {
  if (!data || data.version !== undefined || data.id !== undefined ||
      !isText(data.title) || !Array.isArray(data.questions)) return data;
  let hash = 2166136261;
  for (const char of JSON.stringify(data)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return {
    version:1, id:'legacy-' + (hash >>> 0).toString(16), subject:'旧形式', title:data.title,
    minutes:45, questions:data.questions.map((q,i) => {
      requireThat(q && (q.type === 'choice' || q.type === 'text'), '旧形式の問題の種類を確認してください。');
      const item = {id:'q' + (i+1), prompt:q.prompt, points:1, explanation:q.explanation};
      if (q.type === 'choice') {
        requireThat(Array.isArray(q.choices) && Number.isInteger(q.answer), '旧形式の選択肢と正答番号を確認してください。');
        return {...item, type:'choice', choices:q.choices, answer:q.choices[q.answer]};
      }
      requireThat(Array.isArray(q.answers), '旧形式の正答リストが必要です。');
      return {...item,type:'short',answer:q.answers[0],accepted:q.answers.slice(1)};
    })
  };
}
function importText(text) {
  let data;
  try { data = JSON.parse(text.replace(/^\uFEFF/,'')); }
  catch { throw new Error('JSONを読み取れません。かっこや引用符、前後の説明文を確認してください。'); }
  openTest(validate(legacyTest(data)));
}
function openTest(test, published = false) {
  const existing = localStorage.getItem(prefix + (published ? 'public.' : '') + test.id);
  if (existing !== null) {
    if (published || confirm('同じテストIDが保存されています。取り込み済みの内容と進み具合を開きますか？')) openRecord(existing);
    return;
  }
  record = {test, published, attempts:[attempt(test.questions.map((_,i) => i))]};
  revision = null;
  if (save()) openRecord(revision);
}
async function loadImport(read) {
  const token = ++importToken;
  announce('');
  try {
    const text = await read();
    if (token === importToken) importText(text);
  } catch (e) { if (token === importToken) announce(e instanceof Error && /[ぁ-龯]/.test(e.message) ? e.message : 'ファイルを読みこめませんでした。'); }
}
function render() {
  const body = $('body');
  body.replaceChildren();
  const a = record.attempts[selected];
  if (a.submitted) review(body,a);
  else questionView(body,a);
}
function questionView(body,a) {
  const i = a.position;
  const q = record.test.questions[a.indices[i]];
  body.append(el('h3',(selected ? '解き直し　' : '') + (i+1) + ' / ' + a.indices.length + '問'));
  const group = el('fieldset');
  group.append(el('legend',q.prompt + '（' + q.points + '点）','prompt'));
  appendDiagram(group, q);
  function answer(value) { a.answers[i] = value; save(); }
  if (q.type === 'choice') {
    q.choices.forEach(option => {
      const label = el('label',undefined,'choice');
      const input = el('input');
      input.type = 'radio';
      input.name = 'choice';
      input.checked = a.answers[i] === option;
      input.onchange = () => answer(option);
      label.append(input,el('span',option));
      group.append(label);
    });
  } else {
    const input = el(q.type === 'written' ? 'textarea' : 'input');
    if (q.type === 'written') input.rows = 5;
    else input.type = 'text';
    input.setAttribute('aria-label','あなたの答え');
    input.value = a.answers[i];
    input.oninput = () => answer(input.value);
    group.append(input);
  }
  const nav = el('div',undefined,'actions');
  function move(step) { a.position += step; save(); render(); focusHeading(); }
  if (i > 0) nav.append(button('前の問題',() => move(-1),true));
  if (i+1 < a.indices.length) nav.append(button('次の問題',() => move(1)));
  else nav.append(button('提出して採点する',() => {
    const blanks = a.answers.filter(v => !v.trim()).length;
    if (blanks && !confirm('まだ答えていない問題が' + blanks + '問あります。このまま提出しますか？')) return;
    a.submitted = true;
    save(); render(); focusHeading();
  }));
  body.append(group,nav);
}
function focusHeading() {
  const heading = $('body').querySelector('h3');
  heading.tabIndex = -1;
  heading.focus();
}
function mark(q,value,manual) {
  if (q.type === 'written') return manual;
  const compare = q.type === 'number' ? decimal : norm;
  return [q.answer,...(q.accepted || [])].some(v => compare(v) === compare(value));
}
function solution(q) { return q.type === 'written' ? q.modelAnswer : [q.answer,...(q.accepted || [])].join(' ／ '); }
function review(body,a) {
  let earned = 0, total = 0, pending = 0;
  const missed = [];
  const blocks = a.indices.map((idx,i) => {
    const q = record.test.questions[idx];
    const result = mark(q,a.answers[i],a.marks[i]);
    total += q.points;
    if (result === null) pending++;
    else if (result) earned += q.points;
    else missed.push(idx);
    const block = el('section',undefined,result ? 'feedback' : 'feedback missed');
    block.append(el('h4','第' + (idx+1) + '問　' + (result === null ? '親子で採点' : result ? '正解' : '不正解') + '（' + q.points + '点）'),
      el('p',q.prompt));
    appendDiagram(block, q);
    block.append(el('p','あなたの答え　' + (a.answers[i].trim() || '未回答')),
      el('p',(q.type === 'written' ? '模範解答　' : '正答　') + solution(q)));
    if (q.explanation) block.append(el('p',q.explanation));
    if (q.type === 'written') {
      const actions = el('div',undefined,'actions');
      for (const good of [true,false]) {
        const btn = button(good ? '正解にする' : '不正解にする',() => { a.marks[i] = good; save(); render(); },true);
        btn.setAttribute('aria-pressed',String(result === good));
        actions.append(btn);
      }
      block.append(actions);
    }
    return block;
  });
  body.append(el('h3',(selected ? '解き直しの結果　' : 'テストの結果　') + (pending ? '暫定 ' : '確定 ') + earned + ' / ' + total + '点'));
  if (pending) body.append(el('p','未採点が' + pending + '問あります。模範解答を見て、親子で採点しましょう。'));
  if (missed.length && !pending && selected === record.attempts.length-1) {
    body.append(button('まちがえた問題だけ解き直す',() => {
      record.attempts.push(attempt(missed)); selected++; save(); render(); focusHeading();
    }));
  }
  if (record.attempts.length > 1) {
    const nav = el('div',undefined,'actions');
    record.attempts.forEach((_,i) => {
      if (i !== selected) nav.append(button(i ? '解き直し ' + i + ' を見る' : 'はじめの結果を見る',() => { selected=i; render(); },true));
    });
    body.append(nav);
  }
  body.append(...blocks);
}
function printPaper(key) {
  const t = record.test;
  const paper = $('paper');
  paper.replaceChildren(el('h2',t.title + (key ? '　解答・解説' : '　問題用紙')),el('p',metadata(t)));
  if (!key) paper.append(el('p','氏名　＿＿＿＿＿＿＿＿＿＿＿＿　日付　＿＿＿＿＿＿'));
  t.questions.forEach((q,i) => {
    const block = el('section',undefined,'paper-question');
    block.append(el('h3','第' + (i+1) + '問（' + q.points + '点）'));
    if (key) {
      block.append(el('p',solution(q)));
      if (q.explanation) block.append(el('p',q.explanation));
    } else {
      block.append(el('p',q.prompt));
      appendDiagram(block, q);
      if (q.type === 'choice') {
        const list = el('ol'); q.choices.forEach(v => list.append(el('li',v))); block.append(list);
      }
      block.append(el('p','答え・考え方',q.type === 'written' ? 'answer-line long' : 'answer-line'));
    }
    paper.append(block);
  });
}
async function asset(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error('ファイルを読みこめませんでした。');
  return response.text();
}
$('import').onclick = () => { $('importer').hidden = false; $('file').click(); };
$('file').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) loadImport(() => file.text());
};
$('paste').onclick = () => loadImport(() => $('json').value);
$('sample').onclick = () => loadImport(() => asset('./sample-test.json'));
$('back').onclick = home;
$('worksheet').onclick = () => { printPaper(false); window.print(); };
$('key').onclick = () => { printPaper(true); window.print(); };
async function prepareCopy() {
  const btn = $('copy');
  btn.disabled = true;
  try {
    const prompt = await asset('./generate-test-prompt.md');
    btn.onclick = async () => {
      try { await navigator.clipboard.writeText(prompt); announce('問題作成の指示をコピーしました。'); }
      catch {
        const field = $('manual-copy');
        field.hidden = false; field.value = prompt; field.focus(); field.select();
        announce('選択された指示文をコピーしてください。');
      }
    };
    btn.disabled = false;
  } catch { announce('指示文を読み込めません。もう一度ページを開いてください。'); }
}
home();
prepareCopy();

function downloadTest(test) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(test, null, 2)], {type:'application/json'}));
  const link = el('a');
  link.href = url;
  link.download = test.id + '.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function loadPublicTests() {
  const listing = $('public-tests');
  try {
    const response = await fetch('./public-tests.json', {cache:'no-cache'});
    requireThat(response.ok, '公開テストを読み込めませんでした。');
    const tests = (await response.json()).map(validate);
    listing.replaceChildren(...tests.map(test => {
      const card = el('article');
      card.append(el('h3',test.title), el('p',metadata(test)), button('このテストを開く', () => {
        ++importToken;
        announce('');
        try { openTest(test, true); }
        catch { announce('端末の記録を読み出せませんでした。'); }
      }));
      return card;
    }));
    if (!tests.length) listing.textContent = '公開テストはまだありません。';
  } catch {
    listing.textContent = '公開テストを読み込めませんでした。ページを開き直してください。';
  }
}
loadPublicTests();
