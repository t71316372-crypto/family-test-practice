'use strict';

const $ = id => document.getElementById(id);
const prefix = 'family-test-practice.test.v1.';
const hiddenPrefix = 'family-test-practice.hidden.';
let publicTests = null;
let publicTestsFailed = false;
let catalogBase = null;
let catalogDraft = null;
const catalogApi = 'https://api.github.com/repos/t71316372-crypto/family-test-practice/contents/public-tests.json?ref=feature%2Fmock-test-app';

function testKey(test, published) {
  return prefix + (published ? 'public.' : '') + test.id;
}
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

// 画像データは端末内の IndexedDB に保存し、解答の保存領域と分離する。
const imageLimit = 4 * 1024 * 1024;
let dbPromise;
function imageDB() {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open('family-test-practice-images', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('assets');
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); dbPromise = undefined; };
      resolve(db);
    };
    request.onerror = request.onblocked = () => reject(new Error('画像保存領域を開けません。ブラウザの保存設定を確認してください。'));
  }).catch(error => { dbPromise = undefined; throw error; });
  return dbPromise;
}
async function imageStore(mode, key, images) {
  const db = await imageDB();
  return new Promise((resolve,reject) => {
    const tx = db.transaction('assets', mode === 'get' ? 'readonly' : 'readwrite');
    const store = tx.objectStore('assets');
    const req = mode === 'get' ? store.get(key) : mode === 'put' ? store.put(images,key) : store.delete(key);
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = tx.onerror = () => reject(new Error('画像を保存・読み込みできません。端末の空き容量や保存設定を確認してください。'));
  });
}
function validateImages(test) {
  if (test.images === undefined) return new Set();
  requireThat(Array.isArray(test.images) && test.images.length >= 1 && test.images.length <= 20, 'images は1〜20個の画像配列にしてください。');
  const ids = new Set();
  let total = 0;
  for (const a of test.images) {
    requireThat(a && isId(a.id) && !ids.has(a.id), '画像IDは重複しない半角英数字・ハイフン・下線にしてください。');
    ids.add(a.id);
    requireThat(['image/jpeg','image/png'].includes(a.mimeType), '画像はJPEGまたはPNGにしてください。');
    requireThat(isText(a.alt) && a.alt.length <= 200 && (a.caption === undefined || (isText(a.caption) && a.caption.length <= 200)), '画像の説明・出典は200文字以内にしてください。');
    requireThat(typeof a.data === 'string' && a.data.length <= 1398104 && a.data.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(a.data), '画像データは1MB以下のBase64にしてください。');
    const bytes = atob(a.data);
    requireThat(bytes.length > 0 && bytes.length <= 1024*1024 &&
      (a.mimeType === 'image/jpeg' ? bytes.startsWith('\xff\xd8\xff') : bytes.startsWith('\x89PNG\r\n\x1a\n')), '画像の形式が正しくありません。');
    total += bytes.length;
    requireThat(total <= imageLimit, '画像はテスト全体で4MB以下にしてください。');
  }
  return ids;
}
function picture(asset) {
  const img = el('img');
  img.alt = asset.alt;
  img.src = 'data:' + asset.mimeType + ';base64,' + asset.data;
  return img;
}
function zoomImage(asset, trigger) {
  const dialog = el('dialog', undefined, 'image-dialog');
  dialog.setAttribute('aria-label','資料画像の拡大表示');
  const close = button('閉じる', () => dialog.close(), true);
  const scroll = el('div',undefined,'zoom-scroll');
  const img = picture(asset);
  scroll.append(img);
  dialog.append(close, scroll);
  if (asset.caption) dialog.append(el('p',asset.caption,'small'));
  dialog.addEventListener('close', () => { dialog.remove(); trigger.focus(); }, {once:true});
  document.body.append(dialog);
  dialog.showModal();
}
function appendImages(container, question, printing = false) {
  for (const id of question.imageIds || []) {
    const asset = record.test.images?.find(a => a.id === id);
    if (!asset) continue;
    const figure = el('figure',undefined,'source-image');
    figure.append(picture(asset));
    if (asset.caption) figure.append(el('figcaption',asset.caption));
    if (!printing) {
      const zoom = button('画像を拡大', () => zoomImage(asset, zoom), true);
      figure.append(zoom);
    }
    container.append(figure);
  }
}
function validate(test) {
  requireThat(test && test.version === 1, 'version は数字の 1 を指定してください。');
  requireThat(isId(test.id), 'テストIDは半角英数字・ハイフン・下線の1〜80文字にしてください。');
  requireThat(isText(test.title) && isText(test.subject), '題名（title）と教科（subject）が必要です。');
  requireThat(integer(test.minutes), '目安時間（minutes）は正の整数にしてください。');
  requireThat(Array.isArray(test.questions) && test.questions.length, 'questions に1問以上入れてください。');
  const imageIds = validateImages(test);
  const ids = new Set();
  let total = 0;
  for (const [i,q] of test.questions.entries()) {
    const check = (ok,msg) => requireThat(ok, '第' + (i+1) + '問：' + msg);
    check(q && isId(q.id) && !ids.has(q.id), '重複しない問題IDを指定してください。');
    ids.add(q.id);
    if (q.diagram !== undefined) validateDiagram(q.diagram, check);
    if (q.imageIds !== undefined) check(Array.isArray(q.imageIds) && q.imageIds.length >= 1 && q.imageIds.length <= 4 &&
      new Set(q.imageIds).size === q.imageIds.length && q.imageIds.every(id => imageIds.has(id)), '画像IDは images に登録された重複しない1〜4個を指定してください。');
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
function save(report = announce) {
  try {
    const key = testKey(record.test, record.published);
    requireThat(localStorage.getItem(key) === revision, '別の画面で更新されています。ホームから開き直してください。');
    // 画像本体を毎回 localStorage に書き込まない。
    const {images, ...metadata} = record.test;
    const next = JSON.stringify(record.assetKey ? {...record, test:metadata} : record);
    localStorage.setItem(key, next);
    revision = next;
    return true;
  } catch (error) {
    report(error.message.startsWith('別の画面') ? error.message : '端末に保存できません。ブラウザの保存設定や空き容量を確認してください。');
    return false;
  }
}
async function openRecord(raw, index, token = importToken) {
  const loaded = JSON.parse(raw);
  if (loaded.assetKey) {
    const images = await imageStore('get',loaded.assetKey);
    requireThat(Array.isArray(images), '画像データが見つかりません。元のJSONを別のIDで取り込んでください。');
    loaded.test = {...loaded.test, images};
    validate(loaded.test);
  }
  if (token !== importToken) return;
  record = loaded;
  revision = raw;
  selected = index ?? record.attempts.length - 1;
  $('home').hidden = true;
  $('archive').hidden = true;
  $('publish').hidden = true;
  $('work').hidden = false;
  $('prints').open = false;
  $('pdf-links').hidden = !record.published || record.test.id !== 'social-g4-minamichita-mock-2026';
  closePrintPreview();
  $('title').textContent = record.test.title;
  $('meta').textContent = metadata(record.test);
  render();
  window.scrollTo(0,0);
}
function metadata(t) { return t.subject + '　·　' + t.questions.length + '問　·　目安 ' + t.minutes + '分'; }
function home(focusArchive = false) {
  ++importToken;
  announce('');
  const archived = location.hash === '#archive';
  const managing = location.hash === '#publish';
  $('work').hidden = true;
  $('archive').hidden = !archived;
  $('publish').hidden = !managing;
  $('home').hidden = archived || managing;
  closePrintPreview();
  renderTestLists();
  if (managing) {
    if (focusArchive) $('publish').querySelector('h2').focus();
    loadCatalogDraft();
  }
  if (archived && focusArchive) $('archive').querySelector('h2').focus();
  window.scrollTo(0,0);
}

function renderTestLists() {
  const library = $('library');
  const listing = $('public-tests');
  const archive = $('archived-tests');
  library.replaceChildren();
  listing.replaceChildren();
  archive.replaceChildren();
  try {
    const archivedKeys = new Set();
    const isHidden = key => localStorage.getItem(hiddenPrefix + key) === '1';
    for (const test of publicTests || []) {
      const key = testKey(test, true);
      const hidden = isHidden(key);
      const saved = localStorage.getItem(key);
      const inArchive = hidden || test.archived === true;
      if (inArchive) archivedKeys.add(key);
      (inArchive ? archive : listing).append(testCard(test, key, hidden, true, saved && JSON.parse(saved)));
    }
    for (const key of Object.keys(localStorage).filter(k => k.startsWith(prefix)).sort()) {
      const saved = JSON.parse(localStorage.getItem(key));
      const hidden = isHidden(key);
      if (archivedKeys.has(key)) continue;
      (hidden ? archive : library).append(testCard(saved.test, key, hidden, false, saved));
    }

    const old = JSON.parse(localStorage.getItem('family-test-practice.history.v1') || '[]');
    if (Array.isArray(old) && old.length) {
      $('legacy').hidden = false;
      $('legacy').querySelector('ol').replaceChildren(...old.map(r => el('li',r.title + '　' + r.score + ' / ' + r.total + '問')));
    }
  } catch {
    announce('端末の記録を読み出せませんでした。');
  }
  if (!library.children.length) library.textContent = 'まだテストがありません。';
  if (!listing.children.length) {
    listing.textContent = publicTestsFailed ? '公開テストを読み込めませんでした。ページを開き直してください。'
      : publicTests ? '表示できる公開テストはありません。' : '読み込み中…';
  }
  if (!archive.children.length) archive.textContent = publicTests === null && !publicTestsFailed
    ? '読み込み中…' : '非表示のテストはありません。';
}

function testCard(test, key, hidden, fromCatalog, saved) {
  const card = el('article');
  const actions = el('div', undefined, 'actions');
  const last = saved?.attempts.at(-1);
  const openLabel = last ? (last.submitted ? '結果を見る' : 'つづきから開く') : 'このテストを開く';
  actions.append(button(openLabel, async () => {
    ++importToken;
    announce('');
    try {
      if (fromCatalog) await openTest(test, true);
      else {
        const raw = localStorage.getItem(key);
        if (raw === null) { renderTestLists(); return; }
        await openRecord(raw);
      }
    } catch (error) { announce(error.message || '端末の記録を読み出せませんでした。'); }
  }));
  if (!fromCatalog || !test.archived) actions.append(button(hidden ? '一覧に戻す' : '非表示', () => {
    updateTestList(() => {
      if (hidden) localStorage.removeItem(hiddenPrefix + key);
      else localStorage.setItem(hiddenPrefix + key, '1');
    }, hidden ? '一覧に戻しました。' : '過去テスト倉庫に移しました。');
  }, true));
  if (saved) {
    actions.append(button('テストのJSONを保存', () => downloadTest(test, saved.assetKey), true));
    if (!saved.published && !saved.assetKey && !test.images) actions.append(button('公開管理へ', () => {
      $('publish-input').value = JSON.stringify(test, null, 2);
      location.hash = '#publish';
    }, true));
    actions.append(button(saved.published ? '記録を削除' : '削除', () => {
      const target = saved.published ? 'この端末の解答や進捗' : 'この端末のテストと解答・進捗';
      if (!confirm('「' + test.title + '」の' + target + 'を削除しますか？ 元には戻せません。')) return;
      updateTestList(() => {
        localStorage.removeItem(key);
        if (!saved.published) localStorage.removeItem(hiddenPrefix + key);
      }, '削除しました。');
      if (saved.assetKey) imageStore('delete',saved.assetKey).catch(() => announce('記録は削除しましたが、画像の保存領域を整理できませんでした。'));
    }, true));
  }
  card.append(el('h3', test.title), el('p', metadata(test)));
  if (saved?.assetKey || test.images) card.append(el('p','画像つき・この端末のみ','small'));
  card.append(actions);
  return card;
}

function updateTestList(change, message) {
  try {
    change();
    renderTestLists();
    announce(message);
  } catch { announce('変更を保存できませんでした。'); }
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
function parseTest(text) {
  const source = text.trim();
  requireThat(source, 'JSONが空です。ChatGPTのJSONを貼り付けるか、ファイルを選んでください。');
  requireThat(!source.startsWith('%PDF-'), 'PDFが選ばれています。ChatGPTから出力したJSONを選んでください。');
  // ChatGPTの回答をコードブロックごとコピーした場合にも読み込む。
  const fence = source.match(/^```(?:json)?[ \t]*\r?\n([\s\S]+?)\r?\n```$/i);
  let data;
  try { data = JSON.parse(fence ? fence[1] : source); }
  catch { throw new Error('JSONの形式を読み取れません。ChatGPTの出力からJSONの部分だけをコピーするか、JSONファイルを選んでください。'); }
  return validate(legacyTest(data));
}

async function openTest(test, published = false, report = announce) {
  const token = importToken;
  let existing;
  try { existing = localStorage.getItem(testKey(test, published)); }
  catch {
    report('ブラウザの保存領域を開けません。サイトデータの保存設定を確認してください。');
    return;
  }
  if (existing !== null) {
    if (published || confirm('同じテストIDが保存されています。取り込み済みの内容と進み具合を開きますか？')) await openRecord(existing, undefined, token);
    else report('取り込みを取りやめました。別のテストとして保存するには、新しいテストIDを付けてください。');
    return;
  }
  const next = {test, published, attempts:[attempt(test.questions.map((_,i) => i))]};
  if (test.images) {
    requireThat(!published, '画像つきテストはこの端末への取り込み専用です。');
    // 実際にブラウザで画像をデコードできることを確認してから保存する。
    await Promise.all(test.images.map(a => picture(a).decode().catch(() => { throw new Error('画像「'+a.id+'」を表示できません。'); })));
    next.assetKey = test.id + '-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    await imageStore('put',next.assetKey,test.images);
  }
  if (token !== importToken) {
    if (next.assetKey) await imageStore('delete',next.assetKey);
    return;
  }
  record = next;
  revision = null;
  if (save(report)) await openRecord(revision, undefined, token);
  else if (next.assetKey) await imageStore('delete',next.assetKey);
}

function reportImport(text) { $('import-status').textContent = text; }

async function loadImport(read, report = reportImport) {
  const token = ++importToken;
  announce('');
  report('JSONを読み込み中…');
  try {
    const text = await read();
    if (token === importToken) {
      report('');
      await openTest(parseTest(text), false, report);
    }
  } catch (e) {
    if (token === importToken) report(e instanceof Error && /[ぁ-龯]/.test(e.message)
      ? e.message : 'ファイルを読み込めませんでした。もう一度選ぶか、JSONを貼り付けてください。');
  }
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
  appendImages(group, q);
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
    appendImages(block, q);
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
      appendImages(block, q, true);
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
$('import').onclick = () => {
  const importer = $('importer');
  importer.hidden = !importer.hidden;
  $('import').setAttribute('aria-expanded', String(!importer.hidden));
};
function readTestFile(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return null;
  return new Promise((resolve, reject) => {
    if (file.size > 8 * 1024 * 1024) { reject(new Error('JSONファイルは8MB以下にしてください。')); return; }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.onabort = () => reject(reader.error);
    reader.readAsText(file);
  });
}
$('file').onchange = event => {
  const fileText = readTestFile(event.target);
  if (fileText) loadImport(() => fileText);
};
$('paste').onclick = () => loadImport(() => $('json').value);
$('sample').onclick = () => loadImport(() => asset('./sample-test.json'), announce);
$('back').onclick = () => home(true);
window.addEventListener('hashchange', () => home(true));
let previewVersion = 0;

function closePrintPreview() {
  ++previewVersion;
  $('print-preview').hidden = true;
  $('paper').replaceChildren();
}

async function showPrintPreview(key) {
  const version = ++previewVersion;
  const message = $('print-message');
  const printButton = $('do-print');
  printPaper(key);
  $('print-preview').hidden = false;
  printButton.disabled = true;
  const images = [...$('paper').querySelectorAll('img')];
  message.textContent = images.length ? '印刷用の画像を読み込み中…' : '';
  $('close-preview').focus();
  $('print-preview').scrollIntoView();
  try {
    await Promise.all(images.map(image => new Promise((resolve, reject) => {
      if (image.complete) {
        if (image.naturalWidth) resolve();
        else reject(new Error('Image failed to load'));
        return;
      }
      image.addEventListener('load', resolve, {once:true});
      image.addEventListener('error', reject, {once:true});
    })));
    if (version !== previewVersion) return;
    printButton.disabled = false;
    message.textContent = '';
  } catch {
    if (version === previewVersion) message.textContent = '印刷用の画像が読み込めませんでした。プレビューを開き直してください。';
  }
}

$('worksheet').onclick = () => showPrintPreview(false);
$('key').onclick = () => showPrintPreview(true);
$('close-preview').onclick = () => {
  closePrintPreview();
  $('prints').querySelector('summary').focus();
};
$('do-print').onclick = () => {
  $('print-message').textContent = $('pdf-links').hidden
    ? '印刷画面が開かない場合は、このページをSafariやChromeで開いてください。'
    : '印刷画面が開かない場合は、テスト画面のPDFリンクから開けます。';
  window.print();
};
async function prepareCopy() {
  const btn = $('copy');
  btn.disabled = true;
  try {
    const prompt = await asset('./generate-test-prompt.md?v=3');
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

async function downloadTest(test, assetKey) {
  try {
    if (assetKey) {
      const images = await imageStore('get',assetKey);
      requireThat(Array.isArray(images), '画像データが見つかりません。');
      test = validate({...test, images});
    }
  } catch (error) { announce(error.message); return; }
  const url = URL.createObjectURL(new Blob([JSON.stringify(test, null, 2)], {type:'application/json'}));
  const link = el('a');
  link.href = url;
  link.download = test.id + '.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function publishStatus(text) { $('publish-status').textContent = text; }

async function fetchCatalog() {
  const response = await fetch(catalogApi, {
    cache:'no-store',
    headers:{Accept:'application/vnd.github.raw+json'}
  });
  requireThat(response.ok, 'GitHubから公開一覧を取得できませんでした。時間をおいてページを開き直してください。');
  return (await response.json()).map(validate);
}

async function loadCatalogDraft() {
  if (catalogDraft !== null) return;
  publishStatus('GitHubから現在の公開一覧を確認しています…');
  try {
    catalogBase = await fetchCatalog();
    catalogDraft = [...catalogBase];
    $('publish-controls').disabled = false;
    publishStatus('');
    renderCatalogDraft();
  } catch { publishStatus('公開一覧を取得できませんでした。ページを開き直してください。'); }
}

function renderCatalogDraft() {
  const dirty = JSON.stringify(catalogBase) !== JSON.stringify(catalogDraft);
  $('publish-save').hidden = !dirty;
  $('publish-output').value = dirty ? JSON.stringify(catalogDraft, null, 2) + '\n' : '';
  $('publish-list').replaceChildren(...catalogDraft.map((test, index) => {
    const row = el('article');
    const actions = el('div', undefined, 'actions');
    actions.append(button(test.archived ? '全員の一覧に戻す' : '全員の倉庫へ移す', () => {
      const {archived, ...active} = test;
      catalogDraft[index] = archived ? active : {...active, archived:true};
      renderCatalogDraft();
      publishStatus('移動を準備しました。GitHubで保存すると全端末に反映されます。');
    }, true), button('公開一覧から削除', () => {
      if (!confirm('「' + test.title + '」を全員の公開一覧と倉庫から外しますか？')) return;
      catalogDraft.splice(index, 1);
      renderCatalogDraft();
      publishStatus('削除を準備しました。GitHubで保存すると全端末に反映されます。');
    }, true));
    row.append(el('h3', test.title), el('p', test.archived ? '過去テスト倉庫' : '公開一覧'), actions);
    return row;
  }));
}

function addCatalogTest() {
  try {
    const test = parseTest($('publish-input').value);
    requireThat(!test.images, '画像つきテストは公開できません。教科書などの資料は端末にJSONを取り込んで使用してください。');
    requireThat(!catalogDraft.some(item => item.id === test.id), '同じIDのテストが公開一覧にあります。別のテストには新しいIDを付けてください。');
    const {version, id, subject, title, minutes} = test;
    const questions = test.questions.map(question => {
      const {id, type, prompt, points, choices, answer, accepted, modelAnswer, explanation} = question;
      let diagram;
      if (question.diagram) {
        const {alt, items} = question.diagram;
        diagram = {alt, items:items.map(({kind, x, y, x2, y2, width, height, radius, text}) =>
          ({kind, x, y, x2, y2, width, height, radius, text}))};
      }
      return {id, type, prompt, points, choices, answer, accepted, modelAnswer, explanation, diagram};
    });
    catalogDraft.push({version, id, subject, title, minutes, questions});
    $('publish-input').value = '';
    renderCatalogDraft();
    publishStatus('「' + test.title + '」の追加を準備しました。GitHubで保存してください。');
  } catch (e) { publishStatus(e.message); }
}

$('publish-file').onchange = async event => {
  try {
    const fileText = readTestFile(event.target);
    if (!fileText) return;
    $('publish-input').value = await fileText;
    addCatalogTest();
  } catch { publishStatus('ファイルを読み込めませんでした。もう一度選ぶか、JSONを貼り付けてください。'); }
};
$('publish-add').onclick = addCatalogTest;
$('publish-copy').onclick = async () => {
  const field = $('publish-output');
  try {
    const latest = await fetchCatalog();
    requireThat(JSON.stringify(latest) === JSON.stringify(catalogBase), '別の更新がGitHubに保存されました。公開一覧の上書きを防ぐため、ページを開き直して操作をやり直してください。');
    try {
      await navigator.clipboard.writeText(field.value);
      publishStatus('コピーしました。GitHubの編集画面に貼り付けて保存してください。');
    } catch {
      field.focus();
      field.select();
      publishStatus('選択された更新内容をコピーし、GitHubの編集画面に貼り付けてください。');
    }
  } catch (e) { publishStatus(e.message); }
};

async function loadPublicTests() {
  try {
    const response = await fetch('./public-tests.json', {cache:'no-cache'});
    requireThat(response.ok, '公開テストを読み込めませんでした。');
    publicTests = (await response.json()).map(validate);
  } catch { publicTestsFailed = true; }
  if ($('work').hidden) renderTestLists();
}
home();
prepareCopy();
loadPublicTests();
