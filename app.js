'use strict';

// Các chuỗi lấy từ JSON hoặc ô tìm kiếm luôn được mã hóa trước khi chèn vào HTML.
const $ = selector => document.querySelector(selector);
const main = $('#main');
const dialog = $('#confirm');
const letters = 'ABCDEF';
const number = n => n.toLocaleString('vi-VN');
const clean = value => String(value ?? '').trim();
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[ch]);
// Nhận diện chỗ nhắc đến phương án bằng chữ cái
const LETTER_REF = /(\b[cC]ả\s+[a-fA-F]\b)|(\b[a-fA-F]\s*,\s*[a-fA-F]\b)|(\(\s*[A-F]\s*\))|(\b[pP]hương án\s+[A-F]\b)|(\b[A-F]\s+(và|hay|hoặc)\s+[A-F]\b)|(\b[A-F]\s*,\s*[A-F]\b)|(\b[A-F]\s+(là|đúng|sai|thuộc|chỉ|nêu|mô tả|thiếu|quá)\b)/;
const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();

const paths = {
  book: 'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15',
  exam: 'M8 5H5v16h14V5h-3M9 3h6v4H9zM8.5 14l2.5 2.5 5-5',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  moon: 'M21 13a9 9 0 1 1-10-10 8 8 0 0 0 10 10Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  file: 'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4',
  down: 'm6 9 6 6 6-6',
  retry: 'M3 5v6h6M3 11a9 9 0 1 1 2 7',
  gear: 'M3 7h4m4 0h10M3 17h11m4 0h3M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  chart: 'M4 20v-6m7 6V4m7 16V9',
  play: 'M6 4v16l13-8z',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2'
};
function icon(name) {
  return `<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"
    stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
document.querySelectorAll('[data-icon]').forEach(el => el.innerHTML = icon(el.dataset.icon));

// Lưu lựa chọn theo vị trí gốc trong pa. Chặn cả lỗi truy cập lẫn lỗi hết dung lượng.
const storageKey = `trac-nghiem:v1:${location.pathname.replace(/index\.html$/, '')}`;
const saved = {
  theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  mixQuestions: false, mixOptions: false, answers: {}
};
try {
  const old = JSON.parse(localStorage.getItem(storageKey));
  if (old) {
    if (['light', 'dark'].includes(old.theme)) saved.theme = old.theme;
    saved.mixQuestions = old.mixQuestions === true;
    saved.mixOptions = old.mixOptions === true;
    if (old.answers && typeof old.answers === 'object' && !Array.isArray(old.answers)) {
      saved.answers = old.answers;
    }
  }
} catch {
  $('#memory').hidden = false;
}
function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(saved));
  } catch {
    $('#memory').hidden = false;
  }
}
function applyTheme() {
  document.documentElement.dataset.theme = saved.theme;
  const dark = saved.theme === 'dark';
  $('#theme').innerHTML = icon(dark ? 'sun' : 'moon');
  $('#theme').title = dark ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối';
  $('#theme').setAttribute('aria-label', $('#theme').title);
}
$('#theme').onclick = () => {
  saved.theme = saved.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  save();
};
applyTheme();

// id dùng trong đường dẫn chính là tên tệp ở bo-de/index.json.
const sets = new Map();
const issues = [];
let outline = [];
let bank = [];
let tree = [];
let session = null;
let timer = null;
let route = '';
let query = '';
const opened = new Map();

async function readJSON(path) {
  const response = await fetch(`./data/${path}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

// Dấu nhận diện thay đổi khi nội dung câu hỏi hay các phương án thay đổi.
function fingerprint(hoi, pa) {
  const text = JSON.stringify([hoi, pa]);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  }
  return (h >>> 0).toString(36);
}
async function readSet(id) {
  try {
    const raw = await readJSON(`bo-de/${encodeURIComponent(id)}.json`);
    if (!Array.isArray(raw?.cau)) throw new Error('Thiếu mảng cau');
    const name = clean(raw.ten) || id;
    const items = [];
    raw.cau.forEach((q, i) => {
      if (!q || !clean(q.hoi) || !Array.isArray(q.pa) || q.pa.length < 2 ||
          q.pa.length > 6 || !Number.isInteger(q.dung) || q.dung < 0 || q.dung >= q.pa.length) {
        issues.push(`${name} · Bỏ qua câu ${i + 1} vì dữ liệu không hợp lệ.`);
        return;
      }
      const pa = q.pa.map(String);
      const hoi = clean(q.hoi);
      items.push({
        key: JSON.stringify([id, i, fingerprint(hoi, pa)]),
        id, pos: i, hoi, pa, dung: q.dung, muc: clean(q.muc),
        level: clean(q.mucDo), explanation: clean(q.giaiThich),
        proposed: q.deXuat === true,
        // Không đảo phương án nếu phương án hoặc lời giải nhắc đến chữ cái ("Cả a, b, c", "phương án B"...)
        fixedOrder: LETTER_REF.test([...pa, clean(q.giaiThich)].join('\n')),
        search: fold([hoi, ...pa].join('\n'))
      });
    });
    if (!items.length) throw new Error('Không có câu hợp lệ');
    return { id, name, items, code: items.find(q => q.muc)?.muc || '' };
  } catch (error) {
    issues.push(`${id}.json · ${error.message}`);
    return null;
  }
}
async function loadData() {
  const [codes, fileNames] = await Promise.all([
    readJSON('de-cuong.json').catch(() => null),
    readJSON('bo-de/index.json')
  ]);
  if (Array.isArray(codes)) outline = codes;
  else issues.push('Không đọc được de-cuong.json. Các bộ đề được nhóm theo mã mục.');
  if (!Array.isArray(fileNames)) throw new Error('bo-de/index.json phải là một mảng tên tệp.');
  const ids = [...new Set(fileNames.map(clean).filter(Boolean))];
  // Giới hạn số yêu cầu đồng thời, vẫn giữ nguyên thứ tự trong mục lục.
  const loaded = [];
  let next = 0;
  async function worker() {
    while (next < ids.length) {
      const i = next++;
      loaded[i] = await readSet(ids[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(ids.length, 6) }, worker));
  for (const set of loaded) if (set) sets.set(set.id, set);
  bank = [...sets.values()].flatMap(set => set.items);
  if (issues.length) {
    $('#warnings').hidden = false;
    $('#warnings summary').textContent = `Có ${issues.length} lưu ý về dữ liệu`;
    $('#warnings ul').innerHTML = issues.map(s => `<li>${escapeHTML(s)}</li>`).join('');
  }
  if (!bank.length) throw new Error('Chưa có bộ đề nào tải được. Kiểm tra tên tệp trong data/bo-de/index.json.');
  tree = buildTree();
}

// Dựa vào cấp và thứ tự đề cương, không giả định mã chỉ chứa chữ số.
function buildTree() {
  const root = { children: [] };
  const byCode = new Map();
  const stack = [root];
  function add(parent, code, name, focus = false) {
    const node = { code, name, focus, children: [], sets: [] };
    parent.children.push(node);
    if (code) byCode.set(code, node);
    return node;
  }
  for (const row of outline) {
    const depth = Number(row?.cap);
    if (![0, 1, 2].includes(depth)) continue;
    stack.length = Math.min(stack.length, depth + 1);
    const code = clean(row.ma);
    const parent = stack.filter(Boolean).at(-1);
    stack[depth + 1] = add(parent || root, code, clean(row.ten) || code, !!row.trongTam);
  }
  for (const set of sets.values()) {
    let node = byCode.get(set.code);
    if (!node) {
      const prefix = set.code.split('.')[0];
      const group = prefix === 'BS' ? 'BS' : '_khac';
      const parent = byCode.get(prefix) || byCode.get(group) ||
        add(root, group, group === 'BS' ? 'Phần bổ sung' : 'Các bộ đề khác');
      node = set.code ? add(parent, set.code, `Mục ${set.code}`) : parent;
    }
    node.sets.push(set);
  }
  function collect(node) {
    node.items = [...node.sets.flatMap(s => s.items), ...node.children.flatMap(collect)];
    return node.items;
  }
  root.children.forEach(collect);
  return root.children;
}

function attempted(q) {
  const a = saved.answers[q.key];
  return Number.isInteger(a) && a >= 0 && a < q.pa.length;
}
const isWrong = q => attempted(q) && saved.answers[q.key] !== q.dung;
function stats(items) {
  const done = items.filter(attempted).length;
  const percent = items.length ? Math.floor(done * 100 / items.length) : 0;
  return { done, percent };
}
const linkTo = id => `#de/${encodeURIComponent(id)}`;
function meter(percent) {
  return `<div class="meter" aria-hidden="true"><i style="width:${percent}%"></i></div>`;
}
function setRow(set) {
  const { done, percent } = stats(set.items);
  const label = !done ? 'Luyện tập' : done === set.items.length ? 'Làm lại' : 'Tiếp tục';
  return `<a class="set-row" href="${escapeHTML(linkTo(set.id))}">
    <span class="doc">${icon('file')}</span>
    <span class="set-name"><strong>${escapeHTML(set.name)}</strong><small>${number(set.items.length)} câu</small></span>
    <span class="mini-progress">${meter(percent)}${percent}%</span>
    <span class="start">${icon('play')}${label}</span></a>`;
}
function groupHTML(node, path, depth) {
  if (!node.items.length) return '';
  const { percent } = stats(node.items);
  const code = node.code && !node.name.startsWith(node.code) && depth > 0
    ? `${escapeHTML(node.code)} · ` : '';
  const focus = node.focus ? '<span class="tag">Trọng tâm</span>' : '';
  const open = opened.get(path) ?? false; // Mặc định thu gọn, chỉ hiện các Phần
  return `<details class="group depth-${depth}" data-path="${path}" ${open ? 'open' : ''}>
    <summary>
      <span class="group-name">${code}${escapeHTML(node.name)} ${focus}</span>
      <small>${number(node.items.length)} câu · ${percent}%</small>${icon('down')}
    </summary>
    ${node.sets.map(setRow).join('')}
    ${node.children.map((child, i) => groupHTML(child, `${path}.${i}`, depth + 1)).join('')}
  </details>`;
}
function switchHTML(id, label, checked) {
  return `<label class="switch">${label}<input type="checkbox" id="${id}" ${checked ? 'checked' : ''}></label>`;
}
function shuffleControls() {
  return switchHTML('mixQuestions', 'Trộn câu hỏi', saved.mixQuestions) +
    switchHTML('mixOptions', 'Trộn phương án', saved.mixOptions);
}
function home() {
  const { done, percent } = stats(bank);
  const wrong = bank.filter(isWrong).length;
  const active = tree.filter(n => n.items.length);
  main.innerHTML = `<section class="hero">
    <div class="hero-text">
      <p class="eyebrow">Cùng ôn thi nào!</p>
      <h1>Ôn tập Giáo dục học</h1>
      <p>${active.length} phần · ${number(sets.size)} bộ đề · ${number(bank.length)} câu hỏi có đáp án và giải thích</p>
      <div class="hero-actions">
        <a class="button primary" href="#kiemtra">${icon('exam')}Tạo bài kiểm tra</a>
        <a class="button" href="#timkiem">${icon('search')}Tìm câu hỏi</a>
      </div>
    </div>
    <img class="hero-art" src="./assets/hero.png" alt="" onerror="this.remove()">
  </section>
  <div class="heading"><h2 class="section-title">Mục lục</h2></div>
  <div class="layout">
    <section class="catalog" aria-label="Danh sách bộ đề">
      ${active.map((n, i) => groupHTML(n, String(i), 0)).join('')}
    </section>
    <aside class="stack">
      <section class="panel">
        <h2>${icon('chart')}Tiến độ của bạn</h2>
        <div class="progress-block">
          <div class="ring" style="--value:${percent}%"><b>${percent}%</b></div>
          <div><strong>${number(done)} / ${number(bank.length)}</strong><small>câu đã làm</small></div>
        </div>
        <div class="line"><span>Trả lời đúng</span><b class="good">${number(done - wrong)}</b></div>
        <div class="line"><span>Trả lời sai</span><b class="bad">${number(wrong)}</b></div>
        <a class="button full" href="#sai">${icon('retry')}Ôn lại câu sai</a>
      </section>
      <section class="panel"><h2>${icon('gear')}Tùy chọn luyện tập</h2>${shuffleControls()}</section>
    </aside>
  </div>`;
}


// Thiết lập bài kiểm tra. Tự cập nhật giới hạn khi thay đổi các bộ được chọn.
function examSetup() {
  main.innerHTML = `<div class="heading"><div><h1>Tạo bài kiểm tra</h1>
    <p>Chọn một hoặc nhiều bộ đề để làm chung một bài.</p></div></div>
    <form id="setup" class="layout">
      <section class="panel">
        <div class="between"><h2>Bộ đề</h2><button type="button" class="link" id="all"></button></div>
        <div id="choices">${[...sets.values()].map((set, i) =>
          `<label class="choice"><input type="checkbox" name="sets" value="${escapeHTML(set.id)}" ${i === 0 ? 'checked' : ''}>
          <span>${escapeHTML(set.name)}<small>${escapeHTML(set.code)} · ${number(set.items.length)} câu</small></span></label>`
        ).join('')}</div>
      </section>
      <section class="panel">
        <h2>${icon('gear')}Thiết lập</h2>
        <label class="field">Số câu hỏi<input id="count" type="number" min="1" required value="20"></label>
        <small id="available" role="status"></small>
        ${switchHTML('timed', 'Hẹn giờ', false)}
        <label class="field" hidden id="minutes-field">Thời gian (phút)
          <input id="minutes" type="number" min="1" max="1440" required disabled value="15">
        </label>
        ${shuffleControls()}
        <button class="primary full" id="begin">${icon('play')}Bắt đầu làm bài</button>
      </section>
    </form>`;
  const boxes = [...document.querySelectorAll('#choices input')];
  const selected = () => boxes.filter(b => b.checked).map(b => sets.get(b.value));
  const count = $('#count');
  let requested = 20;
  function update() {
    const list = selected();
    const total = list.reduce((sum, s) => sum + s.items.length, 0);
    $('#available').textContent = `${list.length} bộ đề · Tối đa ${number(total)} câu`;
    $('#all').textContent = list.length === boxes.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả';
    $('#begin').disabled = !total;
    count.disabled = !total;
    count.max = total;
    count.value = total ? Math.min(total, requested) : '';
  }
  count.oninput = () => { requested = Math.max(1, Math.floor(count.valueAsNumber || 1)); };
  $('#choices').onchange = update;
  $('#all').onclick = () => {
    const check = selected().length !== boxes.length;
    boxes.forEach(b => b.checked = check);
    update();
  };
  $('#timed').onchange = event => {
    $('#minutes-field').hidden = $('#minutes').disabled = !event.target.checked;
  };
  $('#setup').onsubmit = event => {
    event.preventDefault();
    const pool = selected().flatMap(s => s.items);
    if (!pool.length || count.valueAsNumber > pool.length) return;
    const duration = $('#timed').checked ? $('#minutes').valueAsNumber : 0;
    start(pool, 'exam', 'Bài kiểm tra', count.valueAsNumber, duration);
  };
  update();
}

// Fisher–Yates trên bản sao để không đổi dữ liệu gốc.
function shuffled(array) {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function prepare(q) {
  const indices = q.pa.map((_, i) => i);
  const order = saved.mixOptions && !q.fixedOrder ? shuffled(indices) : indices;
  // Không so sánh nội dung văn bản vì có thể có hai phương án giống nhau.
  return { q, order, correct: order.indexOf(q.dung), answer: null };
}
function start(pool, mode, title, count = pool.length, minutes = 0, target = null, resume = true) {
  const exam = mode === 'exam';
  let list = [...pool];
  if (saved.mixQuestions) list = shuffled(list);
  else if (exam && count < pool.length) {
    // Lấy ngẫu nhiên đủ số câu trên toàn bộ các đề, giữ thứ tự gốc nếu tắt trộn.
    const subset = new Set(shuffled(pool).slice(0, count));
    list = pool.filter(q => subset.has(q));
  }
  list = list.slice(0, count);
  // Chỉ lấy câu chưa làm khi mở lại bộ đề từ mục lục.
  if (mode === 'practice' && resume && !target && list.some(q => !attempted(q))) {
    list = list.filter(q => !attempted(q));
  }
  const items = list.map(prepare);
  session = {
    pool, items, mode, title, minutes, exam, finished: false,
    index: Math.max(0, list.indexOf(target)), deadline: minutes ? Date.now() + minutes * 60000 : null
  };
  showQuestion();
  if (minutes && !session.finished) timer = setInterval(tick, 250);
}
function runningExam() {
  return session?.exam && !session.finished;
}
function tick() {
  if (!runningExam() || !session.deadline) return;
  const seconds = Math.ceil((session.deadline - Date.now()) / 1000);
  if (seconds <= 0) {
    finish(true);
    return;
  }
  const clock = $('#clock');
  clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  clock.classList.toggle('bad', seconds <= 60);
}
function answered(item) { return item.answer !== null; }
function correct(item) { return item.answer === item.correct; }
function remember(item) {
  if (answered(item)) saved.answers[item.q.key] = item.order[item.answer];
}

function feedback(item) {
  const q = item.q;
  const result = correct(item) ? 'Chính xác!' : `${answered(item) ? 'Chưa đúng' : 'Bỏ trống'} · Đáp án đúng là ${letters[item.correct]}`;
  return `<div role="status" class="feedback">
    <div class="meta"><strong class="${correct(item) ? 'good' : 'bad'}">${result}</strong>
      ${q.proposed ? '<span class="tag">Đáp án đề xuất</span>' : ''}</div>
    ${q.explanation ? `<div class="explain"><b>Giải thích</b><p>${escapeHTML(q.explanation)}</p></div>` : ''}
  </div>`;
}
function answerHTML(item, reveal, readonly = false) {
  return item.order.map((original, i) => {
    const picked = item.answer === i;
    const right = reveal && item.correct === i;
    const state = right ? 'right' : picked ? (reveal ? 'wrong' : 'picked') : '';
    const mark = right ? 'Đúng' : reveal && picked ? 'Sai' : '';
    return `<button type="button" class="answer ${state}" data-answer="${i}"
      aria-pressed="${picked}" ${readonly || reveal ? 'disabled' : ''}>
      <b>${letters[i]}</b><span>${escapeHTML(item.q.pa[original])}</span>
      ${mark ? `<small>${mark}${picked ? ' · Đã chọn' : ''}</small>` : ''}
    </button>`;
  }).join('');
}
function questionMap() {
  return session.items.map((item, i) => {
    const state = !answered(item) ? '' : session.exam ? 'picked' : correct(item) ? 'right' : 'wrong';
    const status = !state ? 'Chưa làm' : session.exam ? 'Đã chọn' : correct(item) ? 'Đúng' : 'Sai';
    return `<button class="cell ${state}" data-jump="${i}" aria-label="Câu ${i + 1}, ${status}"
      ${i === session.index ? 'aria-current="step"' : ''}>${i + 1}</button>`;
  }).join('');
}
// Nhân vật minh họa: đang nghĩ (chưa chọn), vui (đúng), buồn (sai). Mỗi câu cố định một ảnh trong 4 ảnh của trạng thái.
const MASCOT = { think: 'Đang suy nghĩ', ok: 'Chính xác', sai: 'Chưa đúng' };
Object.keys(MASCOT).forEach(s => { for (let i = 1; i <= 4; i++) new Image().src = `./assets/mascot/${s}-${i}.webp`; });
function mascotHTML(item, reveal) {
  const state = reveal ? (correct(item) ? 'ok' : 'sai') : 'think';
  let h = 0;
  for (const ch of item.q.key + state) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `<img class="mascot mascot-${state}" src="./assets/mascot/${state}-${h % 4 + 1}.webp"
    alt="${MASCOT[state]}" width="110" height="120" onerror="this.remove()">`;
}
function showQuestion(scroll = true) {
  const { items, index, title, exam, deadline, mode, pool } = session;
  const item = items[index];
  const { q } = item;
  const reveal = !exam && answered(item);
  const total = items.length;
  const done = items.filter(answered).length;
  const last = index === total - 1;
  const endLabel = exam ? 'Nộp bài' : done === total ? 'Xem kết quả' : 'Câu chưa làm';
  main.innerHTML = `<div class="heading"><div>
    <p class="eyebrow">${exam ? 'Kiểm tra' : 'Luyện tập'}</p><h1>${escapeHTML(title)}</h1>
    ${mode === 'practice' && total < pool.length ? `<p>Đang ôn ${total} câu còn lại trong ${pool.length} câu.</p>` : ''}
    </div>
    ${deadline ? `<div class="clock">${icon('clock')}<b id="clock" role="timer"></b></div>` : ''}
    ${!exam ? '<button data-action="restart">Làm lại từ đầu</button>' : ''}
  </div>
  <div class="layout">
    <section class="panel question">
      <div class="meta"><b>Câu ${index + 1} / ${total}</b>
        ${q.level ? `<span class="tag">${escapeHTML(q.level)}</span>` : ''}
        ${mode !== 'practice' ? `<small>${escapeHTML(sets.get(q.id).name)}</small>` : ''}
      </div>
      <h2 tabindex="-1" id="prompt">${escapeHTML(q.hoi)}</h2>
      <div class="options">${answerHTML(item, reveal)}</div>
      ${reveal ? feedback(item) : ''}
      <div class="between bottom">
        <button data-action="prev" ${!index ? 'disabled' : ''}>Câu trước</button>
        <div class="next-group">${mascotHTML(item, reveal)}
        <button class="primary" data-action="next" ${!exam && !reveal ? 'disabled' : ''}>${last ? endLabel : 'Câu tiếp'}</button></div>
      </div>
      <small class="keys">Chọn bằng 1–${q.pa.length} hoặc A–${letters[q.pa.length - 1]} · Enter để tiếp tục</small>
    </section>
    <aside class="panel">
      <div class="between"><h2>Danh sách câu</h2><small>${done}/${total}</small></div>
      ${meter(100 * done / total)}<div class="grid">${questionMap()}</div>
      ${exam ? '<button class="primary full" data-action="submit">Nộp bài</button>' :
        done === total ? '<button class="full" data-action="submit">Xem kết quả</button>' : ''}
    </aside>
  </div>`;
  // Giữ số câu hiện tại trong vùng nhìn thấy ngay cả với đề dài.
  const grid = $('.grid');
  const active = $('.cell[aria-current]');
  const offset = active.getBoundingClientRect().top - grid.getBoundingClientRect().top;
  if (offset + active.offsetHeight > grid.clientHeight) {
    grid.scrollTop = offset - (grid.clientHeight - active.offsetHeight) / 2;
  }
  if (scroll) {
    $('#prompt').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  tick();
}
function choose(i) {
  tick();
  if (!session || session.finished) return;
  const item = session.items[session.index];
  if (i < 0 || i >= item.order.length || (!session.exam && answered(item))) return;
  item.answer = i;
  if (!session.exam) {
    remember(item);
    save();
  }
  showQuestion(false);
  const selected = $(`[data-answer="${i}"]`);
  if (session.exam) selected.focus({ preventScroll: true });
  else {
    const box = $('.feedback');
    if (box.getBoundingClientRect().bottom > innerHeight) box.scrollIntoView({ block: 'nearest' });
  }
}
function goTo(i) {
  if (!session.items[i]) return;
  session.index = i;
  showQuestion();
}
function nextQuestion() {
  const { index, items, exam } = session;
  if (!exam && !answered(items[index])) return;
  if (index + 1 < items.length) goTo(index + 1);
  else if (!exam && items.some(item => !answered(item))) goTo(items.findIndex(item => !answered(item)));
  else submit();
}
function ask(title, message, label, onOK) {
  if (dialog.open) return;
  $('#dialog-title').textContent = title;
  $('#confirm p').textContent = message;
  $('#confirm .primary').textContent = label;
  dialog.returnValue = '';
  dialog.onclose = () => {
    if (dialog.returnValue === 'ok') onOK();
  };
  dialog.showModal();
}
function submit() {
  if (!session.exam) return finish();
  const missed = session.items.filter(item => !answered(item)).length;
  ask('Nộp bài kiểm tra?', missed ? `Bạn còn ${missed} câu chưa làm. Câu bỏ trống được tính 0 điểm.` :
    'Bạn đã trả lời tất cả các câu. Nộp bài để xem điểm và lời giải.', 'Nộp bài', () => finish());
}
function finish(timeout = false) {
  if (!session || session.finished) return;
  clearInterval(timer);
  if (dialog.open) dialog.close('cancel');
  session.finished = true;
  const { items, exam, title } = session;
  if (exam) {
    items.forEach(remember);
    save();
  }
  const hits = items.filter(correct).length;
  const missed = items.filter(item => !answered(item)).length;
  const score = (hits * 10 / items.length).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
  main.innerHTML = `<div class="heading"><div><h1>${timeout ? 'Hết giờ · ' : ''}Kết quả ${exam ? 'kiểm tra' : 'luyện tập'}</h1>
    <p>${escapeHTML(title)}</p></div></div>
    <section class="panel score">
      <div><strong>${score} / 10</strong><p>${hits} đúng · ${items.length - hits - missed} sai · ${missed} bỏ trống</p></div>
      <div class="actions"><a class="button" href="#home">Mục lục</a>
      ${exam ? '<button data-action="setup">Tạo bài mới</button>' : ''}
      <button class="primary" data-action="restart">Làm lại</button></div>
    </section>
    <div class="heading"><h2>Xem lại từng câu</h2></div>
    <div class="stack">${items.map((item, i) => `
      <article class="panel question">
        <div class="meta"><b>Câu ${i + 1}</b><small>${escapeHTML(sets.get(item.q.id).name)}</small></div>
        <h2>${escapeHTML(item.q.hoi)}</h2>
        <div class="options">${answerHTML(item, true, true)}</div>
        ${feedback(item)}
      </article>`).join('')}</div>`;
  window.scrollTo(0, 0);
}


// Tìm không phân biệt hoa thường và dấu tiếng Việt. Chỉ dựng tối đa 30 kết quả mỗi lượt.
function searchPage() {
  main.innerHTML = `<div class="heading"><h1>Tìm kiếm câu hỏi</h1></div>
    <label class="search">${icon('search')}<input id="query" type="search" aria-label="Tìm kiếm câu hỏi"
      placeholder="Nhập từ khóa trong câu hỏi hoặc phương án" value="${escapeHTML(query)}"></label>
    <p id="matches" role="status"></p><div id="results" class="stack"></div>`;
  const input = $('#query');
  function render(limit = 30) {
    query = input.value;
    const word = fold(query);
    const list = word ? bank.filter(q => q.search.includes(word)) : [];
    $('#matches').textContent = !word ? `Tìm trong ${number(bank.length)} câu hỏi, có thể gõ không dấu.` :
      `${number(list.length)} kết quả`;
    $('#results').innerHTML = list.slice(0, limit).map(q => `
      <a class="panel result" href="${escapeHTML(linkTo(q.id))}?cau=${q.pos + 1}">
        <small>${escapeHTML(sets.get(q.id).name)} · Câu ${q.pos + 1}</small>
        <h2>${escapeHTML(q.hoi)}</h2>
        ${q.pa.map((pa, i) => `<p>${letters[i]}. ${escapeHTML(pa)}</p>`).join('')}
      </a>`).join('') + (list.length > limit ? '<button id="more">Xem thêm</button>' : '');
    if ($('#more')) $('#more').onclick = () => render(limit + 30);
  }
  input.oninput = () => render();
  render();
  input.focus();
}
function message(title, detail, retry = false) {
  main.innerHTML = `<section class="panel empty"><h1>${escapeHTML(title)}</h1><p>${escapeHTML(detail)}</p>
    ${retry ? '<button data-action="reload">Thử lại</button>' : '<a class="button" href="#home">Về mục lục</a>'}</section>`;
}
function openSet(hash) {
  const [encoded, params] = hash.slice(4).split('?');
  let set;
  try { set = sets.get(decodeURIComponent(encoded)); } catch { /* Liên kết sai định dạng. */ }
  if (!set) return message('Không tìm thấy bộ đề', 'Kiểm tra lại liên kết hoặc chọn bộ đề khác.');
  const pos = Number(new URLSearchParams(params).get('cau')) - 1;
  const target = set.items.find(q => q.pos === pos);
  start(set.items, 'practice', set.name, set.items.length, 0, target);
}

// Giữ nguyên bài kiểm tra khi người dùng hủy thao tác rời trang.
function navigate() {
  const hash = location.hash || '#home';
  if (hash === route) return;
  if (runningExam()) {
    history.replaceState(null, '', route);
    ask('Rời bài kiểm tra?', 'Các câu trả lời chưa nộp sẽ bị mất.', 'Rời bài', () => {
      if (!runningExam()) return;
      clearInterval(timer);
      session = null;
      location.hash = hash;
    });
    return;
  }
  if (dialog.open) dialog.close('cancel');
  clearInterval(timer);
  session = null;
  route = hash;
  const section = ['#kiemtra', '#timkiem'].includes(hash) ? hash : '#home';
  document.querySelectorAll('nav a').forEach(a => {
    if (a.hash === section) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (hash === '#home') home();
  else if (hash === '#kiemtra') examSetup();
  else if (hash === '#timkiem') searchPage();
  else if (hash === '#sai') {
    const list = bank.filter(isWrong);
    if (list.length) start(list, 'wrong', 'Ôn lại câu sai');
    else message('Không có câu sai', 'Các câu bạn trả lời sai sẽ xuất hiện ở đây.');
  } else if (hash.startsWith('#de/')) openSet(hash);
  else message('Trang không tồn tại', 'Hãy kiểm tra lại đường dẫn.');
  { const t = $('main h1')?.textContent || ''; document.title = !t || t === 'Ôn tập Giáo dục học' ? 'Ôn tập Giáo dục học' : `${t} | Ôn tập Giáo dục học`; }
  window.scrollTo(0, 0);
}

main.addEventListener('toggle', event => {
  const el = event.target;
  if (el.matches('details[data-path]')) opened.set(el.dataset.path, el.open);
}, true);
main.addEventListener('change', event => {
  const { id, checked } = event.target;
  if (id === 'mixOptions' || id === 'mixQuestions') {
    saved[id] = checked;
    save();
  }
});
main.addEventListener('click', event => {
  const btn = event.target.closest('button');
  if (!btn || btn.disabled) return;
  const { action, answer, jump } = btn.dataset;
  if (action === 'reload') return location.reload();
  if (!session) return;
  if (action === 'setup') {
    session = null;
    examSetup();
    window.scrollTo(0, 0);
    return;
  }
  if (action === 'restart') {
    const { pool, items, mode, title, minutes, finished } = session;
    // Khi luyện lại cả bộ, giữ lịch sử cho tới khi có đáp án mới.
    const restart = () => start(pool, mode, title, mode === 'practice' ? pool.length : items.length,
      minutes, null, false);
    if (!finished && items.some(answered)) ask('Làm lại từ đầu?', 'Lượt làm hiện tại sẽ kết thúc. Tiến độ đã lưu vẫn được giữ.', 'Làm lại', restart);
    else restart();
    return;
  }
  if (session.finished) return;
  if (answer !== undefined) choose(Number(answer));
  if (jump !== undefined) goTo(Number(jump));
  if (action === 'prev') goTo(session.index - 1);
  if (action === 'next') nextQuestion();
  if (action === 'submit') submit();
});
document.addEventListener('keydown', event => {
  if (!session || session.finished || dialog.open || event.repeat || event.isComposing ||
      event.ctrlKey || event.metaKey || event.altKey ||
      event.target.closest('input, textarea, select, [contenteditable]')) return;
  const key = event.key.toUpperCase();
  if (key === 'ENTER') {
    // Giữ thao tác Enter mặc định khi dùng Tab để đến một nút chưa chọn.
    if (event.target.closest('a, button:not([data-answer]), [data-answer][aria-pressed="false"]')) return;
    event.preventDefault();
    nextQuestion();
  } else if (/^[1-6A-F]$/.test(key)) {
    event.preventDefault();
    choose(letters.includes(key) ? letters.indexOf(key) : Number(key) - 1);
  }
});
window.addEventListener('beforeunload', event => {
  if (runningExam()) {
    event.preventDefault();
    event.returnValue = '';
  }
});
document.addEventListener('visibilitychange', tick);
$('.skip').onclick = event => {
  event.preventDefault();
  main.focus();
};
$('nav a[href="#kiemtra"]').onclick = () => {
  if (session?.exam && session.finished) {
    session = null;
    examSetup();
    window.scrollTo(0, 0);
  }
};

async function init() {
  try {
    await loadData();
  } catch (error) {
    const detail = location.protocol === 'file:' ?
      'Hãy chạy python -m http.server 8000 và mở http://localhost:8000/.' :
      `Kiểm tra thư mục data/ và đường dẫn data/bo-de/index.json. ${error.message}`;
    message('Không thể tải dữ liệu', detail, true);
    return;
  }
  window.addEventListener('hashchange', navigate);
  navigate();
}
init();

