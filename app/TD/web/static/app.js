'use strict';

// ===== 状态 =====
const State = {
  files: [],          // FileInfo 列表，附带 selected
  jobs: [],           // 后端返回的全部任务
  batchIds: [],       // 本批任务 id（重试时替换旧 id）
  inputDir: '',
  outputDir: '',
  account: 'b',
  profile: null,         // 处理配置 {mode, orient, pitch, crf, bgm}
  recursive: false,
  pollingId: 0,
  wantPolling: false,
  paused: false,
  finishHandled: false,
  lastPct: 0,
  busy: false,
  copySettings: null,   // GET /api/copy/settings 的结果
  copyBusyPath: '',     // 正在生成文案的文件
  copyBusyMode: '',     // 正在生成文案的模式（frames / video）
  copyLast: null,       // { path, mode } 供「重新生成」用
  copyResults: {},      // path -> { data, mode } 已生成的文案，按文件路径归档
  copyNotes: {},        // path -> { text, kind } 列表行内状态
  origSel: [],          // 原文案标签已选
  copySel: [],          // 推荐文案标签已选
  activeCopyPath: '',   // 文案卡片当前显示哪个文件
  batchCopy: null,      // { id, total, done, ok, failed, cancelled, mode, stopping }
  batchPollId: 0,       // 批次轮询定时器
  expired: false,       // 页面令牌失效：只保留「刷新」，不再发业务请求
  dlSettings: null,     // GET /api/download/settings
  dlItems: {},          // id -> 下载项
  dlOrder: [],          // id 顺序（列表展示）
  dlTimer: 0,           // 下载轮询定时器
  dlRefreshed: false,   // 本轮下载是否已刷新过素材列表
  autoFlow: null,       // 一键流程 { ids, running, total, outputDir, emptyPolls }
  autoPollId: 0,        // 一键流程轮询定时器
  autoAdded: [],        // 本页由一键流程加入素材列表的路径（下次一键前清掉）
  copyTransTarget: 'yue', // 推荐文案译文语言（英文块不变）
  copyTransPending: {}, // batchId|target|revision -> 正在取译文，防重复请求
};

// ===== DOM 引用 =====
// 兼容两套元素 id：新结构优先，旧版 id 兜底
function pickId() {
  for (let index = 0; index < arguments.length; index += 1) {
    const node = document.getElementById(String(arguments[index]));
    if (node) return node;
  }
  return null;
}

// 元素缺失时返回哑节点，保证任何结构下脚本都不炸
function dummyNode() {
  return {
    textContent: '', value: '', placeholder: '', disabled: false, hidden: false,
    className: '', title: '', type: '', checked: false, children: [], dataset: {},
    style: {}, files: [],
    classList: { add: function () { }, remove: function () { }, toggle: function () { },
                 contains: function () { return false; } },
    setAttribute: function () { }, getAttribute: function () { return null; },
    removeAttribute: function () { }, addEventListener: function () { },
    removeEventListener: function () { }, append: function () { }, appendChild: function () { },
    prepend: function () { }, insertBefore: function () { }, removeChild: function () { },
    remove: function () { }, focus: function () { }, click: function () { },
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    getBoundingClientRect: function () { return { top: 0, left: 0, width: 0, height: 0 }; },
  };
}

const elRaw = {
  notice: pickId('notice'),
  pickInput: pickId('btn-pick-input'),
  addFiles: pickId('btn-add-files'),
  recursive: pickId('chk-recursive'),
  dropzone: pickId('dropzone'),
  srcPath: pickId('src-path'),
  fileList: pickId('file-list'),
  listEmpty: pickId('list-empty'),
  stats: pickId('src-stats'),
  batchCopy: pickId('btn-batch-copy'),
  batchNote: pickId('batch-copy-note'),
  // 链接导入（v3.0 常显，无折叠）
  dlInput: pickId('dl-input'),
  dlRun: pickId('dl-submit', 'btn-dl-run'),
  dlList: pickId('dl-list'),
  dlStatus: pickId('dl-status'),
  dlHint: pickId('dl-key-hint', 'dl-hint'),
  dlTest: pickId('dl-test'),
  dlBtn: pickId('btn-dl'),
  dlPanel: pickId('dl-panel'),
  autoBtn: pickId('dl-auto'),
  autoNote: pickId('dl-auto-note'),
  // 输出与处理
  pickOutput: pickId('btn-pick-output'),
  outPath: pickId('out-path'),
  account: pickId('sel-account'),
  advBtn: pickId('btn-adv'),
  advPanel: pickId('adv-panel'),
  advCrf: pickId('adv-crf'),
  start: pickId('btn-start'),
  need: pickId('need'),
  progressWrap: pickId('progress', 'progress-wrap'),
  barFill: pickId('progress-bar', 'bar-fill'),
  pct: pickId('progress-pct', 'pct'),
  eta: pickId('eta'),
  curName: pickId('current-file', 'cur-name'),
  stageText: pickId('stage-text'),
  cancel: pickId('btn-cancel'),
  // 历史
  histBtn: pickId('btn-hist'),
  histWrap: pickId('history', 'hist-wrap'),
  histBody: pickId('hist-body'),
  // 模型设置
  setBtn: pickId('btn-set'),
  setSummary: pickId('set-summary'),
  saveProfile: pickId('btn-save-profile'),
  profileNote: pickId('profile-note'),
  // 文案
  copyCard: pickId('copy-card'),
  copyName: pickId('copy-name'),
  copyStatus: pickId('copy-status'),
  copyBody: pickId('copy-body'),
  copyTitle: pickId('copy-title'),
  copyCaption: pickId('copy-caption'),
  copyTags: pickId('copy-tags'),
  transBlock: pickId('copy-translation'),
  transLabel: pickId('copy-trans-label'),
  transSelect: pickId('copy-trans-select'),
  transText: pickId('copy-trans-text'),
  transStatus: pickId('copy-trans-status'),
  transRetry: pickId('btn-trans-retry'),
  copyTrans: pickId('btn-copy-trans'),
  copyArchive: pickId('copy-archive'),
  origBlock: pickId('orig-block'),
  origText: pickId('orig-text-en', 'orig-text'),
  origTags: pickId('orig-tags'),
  origZh: pickId('orig-text-zh', 'orig-zh'),
  copyOrig: pickId('btn-copy-orig'),
  selOrigBtn: pickId('btn-copy-sel-orig'),
  selCopyBtn: pickId('btn-copy-sel-copy'),
  origMeta: pickId('orig-meta'),
  copyAll: pickId('btn-copy-copy', 'btn-copy-all'),
  regen: pickId('btn-regen'),
  rewrite: pickId('btn-rewrite'),
  copyMeta: pickId('copy-meta'),
  footer: pickId('footer'),
  bgMeteor: pickId('bg-meteor'),
};

// 缺失的引用一律返回哑节点，页面结构改动时只降级、不抛错
const el = new Proxy(elRaw, {
  get: function (target, key) {
    if (typeof key === 'symbol') return target[key];
    const value = target[key];
    if (value) return value;
    if (!(key in target)) return undefined;
    const node = dummyNode();
    target[key] = node;
    return node;
  },
});

// ===== 文案模式 =====
const COPY_MODES = {
  frames: {
    label: '快速生成',
    hint: '抽帧省流模式，只传 4 张关键帧',
    title: '抽帧省流模式：只把 4 张关键帧发给网关，快、省',
  },
  video: {
    label: '高质量',
    hint: '整段视频直读，默认推荐',
    title: '整段视频直读，默认推荐；网关不支持视频时会自动改用抽帧',
  },
};

// 推荐文案译文语言：与 8891/8896 的 TRANSLATION_LANGUAGES 同序；标签不翻。
const TRANS_LANGS = [...LANGS,['zh-CN','简体中文','zh-Hans-CN'],['zh-TW','繁体中文（台湾）','zh-Hant-TW']];
const TRANS_BY_CODE = {};
TRANS_LANGS.forEach(function (row) { TRANS_BY_CODE[row[0]] = row; });

// 网关返回的 provider id → 界面通用叫法（界面上不再出现具体厂商名）
const PROVIDER_LABELS = { gemini: '视频理解', deepseek: '英文文案' };

function providerLabel(id) {
  const key = String(id || '');
  return PROVIDER_LABELS[key] || (key ? key : '—');
}

// ===== API =====
// 本机服务每次启动会注入一个随机令牌（meta 标签），所有 /api/* 请求都要带上它
const API_TOKEN = (function () {
  const meta = document.querySelector('meta[name="api-token"]');
  return meta && meta.content ? String(meta.content) : '';
})();

// 3.3：接入统一应用时页面可能挂在 /dedup 这类子路径下，接口前缀由服务端注入
const API_BASE = (function () {
  const meta = document.querySelector('meta[name="app-base"]');
  return meta && meta.content ? String(meta.content).replace(/\/+$/, '') : '';
})();

function expiredNotice() {
  notice('页面已过期，请刷新后重试', 'bad');
}

// 进入「需要刷新」状态：停轮询、停批量、之后不发任何业务请求
function markExpired() {
  State.expired = true;
  stopPolling();
  stopBatchPolling();
  stopDownloadPolling();
  stopAutoPolling();
  State.wantPolling = false;
  State.batchCopy = null;
  State.autoFlow = null;
  expiredNotice();
  refreshStart();
  updateCopyButtons();
  renderCopyButtons();
  updateDownloadUi();
  updateTagButtons();
  setAutoButton(false);
}

async function api(method, url, body) {
  if (State.expired) {
    return { ok: false, expired: true, error: '页面已过期，请刷新后重试' };
  }
  const init = {
    method: method,
    headers: { 'Accept': 'application/json' },
    cache: 'no-store',
  };
  if (API_TOKEN) init.headers['X-Api-Token'] = API_TOKEN;
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(API_BASE + url, init);
  } catch (err) {
    return { ok: false, error: '无法连接本地服务，请确认后台窗口没有关掉' };
  }
  if (response.status === 403) {
    markExpired();
    return { ok: false, expired: true, error: '页面已过期，请刷新后重试' };
  }
  let data = null;
  try {
    data = await response.json();
  } catch (err) {
    data = null;
  }
  if (!data || typeof data !== 'object') {
    return { ok: false, error: '服务返回异常（HTTP ' + response.status + '）' };
  }
  if (data.ok !== true && !data.error) {
    data.error = '请求失败（HTTP ' + response.status + '）';
  }
  return data;
}

// ===== 背景流星雨（轻量，无依赖，≤60 行） =====
function startMeteorShower() {
  const canvas = el.bgMeteor;
  if (!canvas || typeof canvas.getContext !== 'function') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const media = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  if (media && media.matches) { canvas.style.display = 'none'; return; }
  const COUNT = 32;
  const drops = [];
  let width = 0, height = 0, rafId = 0, running = false;
  function resize() {
    const ratio = window.devicePixelRatio || 1;
    width = canvas.clientWidth || window.innerWidth;
    height = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
  function spawn(initial) {
    return { x: Math.random() * (width + 200) - 100,
             y: initial ? Math.random() * height : -60 - Math.random() * 120,
             len: 40 + Math.random() * 90, speed: 1.6 + Math.random() * 2.6,
             alpha: 0.1 + Math.random() * 0.35 };
  }
  function draw() {
    if (!running) return;
    ctx.clearRect(0, 0, width, height);
    drops.forEach(function (drop, index) {
      const grad = ctx.createLinearGradient(drop.x, drop.y, drop.x - drop.len, drop.y + drop.len);
      grad.addColorStop(0, 'rgba(190,220,255,' + drop.alpha + ')');
      grad.addColorStop(1, 'rgba(190,220,255,0)');
      ctx.strokeStyle = grad; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(drop.x, drop.y);
      ctx.lineTo(drop.x - drop.len, drop.y + drop.len); ctx.stroke();
      drop.x += drop.speed; drop.y += drop.speed * 1.25;
      if (drop.y - drop.len > height || drop.x - drop.len > width + 120) {
        drops[index] = spawn(false);
      }
    });
    rafId = window.requestAnimationFrame(draw);
  }
  function play() { if (!running) { running = true; rafId = window.requestAnimationFrame(draw); } }
  function pause() { running = false; if (rafId) window.cancelAnimationFrame(rafId); rafId = 0; }
  resize();
  for (let index = 0; index < COUNT; index += 1) drops.push(spawn(true));
  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) pause(); else play();
  });
  play();
}

function notice(text, kind) {
  const value = text || '';
  // 过期状态下只显示「刷新」提示，别的失败信息不许把它盖掉
  if (State.expired && value.indexOf('页面已过期') < 0) return;
  el.notice.textContent = value;
  el.notice.className = 'notice' + (kind ? ' ' + kind : '');
}

// ===== 渲染 =====
function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function baseName(path) {
  const text = String(path || '');
  const index = Math.max(text.lastIndexOf('\\'), text.lastIndexOf('/'));
  return index >= 0 ? text.slice(index + 1) : text;
}

function dirName(path) {
  const text = String(path || '');
  const index = Math.max(text.lastIndexOf('\\'), text.lastIndexOf('/'));
  return index > 0 ? text.slice(0, index) : '';
}

function fmtDuration(seconds) {
  const value = Number(seconds) || 0;
  if (value <= 0) return '—';
  if (value < 60) return value.toFixed(1) + ' 秒';
  const minutes = Math.floor(value / 60);
  const rest = Math.round(value % 60);
  return minutes + ' 分 ' + rest + ' 秒';
}

function fmtSize(bytes) {
  const value = Number(bytes) || 0;
  if (value <= 0) return '—';
  if (value < 1024 * 1024) return (value / 1024).toFixed(0) + ' KB';
  if (value < 1024 * 1024 * 1024) return (value / 1048576).toFixed(1) + ' MB';
  return (value / 1073741824).toFixed(2) + ' GB';
}

function fmtResolution(file) {
  const width = Number(file.width) || 0;
  const height = Number(file.height) || 0;
  return width > 0 && height > 0 ? width + '×' + height : '—';
}

function fmtTime(ts) {
  const value = Number(ts);
  if (!Number.isFinite(value) || value <= 0) return '—';
  const date = new Date(value * 1000);
  const pad = function (n) { return String(n).padStart(2, '0'); };
  return pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' +
    pad(date.getHours()) + ':' + pad(date.getMinutes());
}

function fmtNumber(value, digits) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(digits) : '—';
}

function stageText(stage) {
  if (stage === 'encode') return '编码中';
  if (stage === 'remux') return '封装中';
  if (stage === 'verify') return '校验中';
  return stage ? String(stage) : '准备中';
}

function describeJob(job) {
  if (!job) return '';
  if (job.status === 'pending') return '排队中';
  if (job.status === 'running') return '处理中 ' + Math.round(Number(job.pct) || 0) + '%';
  if (job.status === 'done') {
    return job.result && job.result.verdict ? '完成 · ' + job.result.verdict : '完成';
  }
  if (job.status === 'failed') {
    const reason = String(job.error || '处理失败').replace(/\s+/g, ' ').trim();
    return '失败：' + (reason.length > 28 ? reason.slice(0, 28) + '…' : reason);
  }
  if (job.status === 'cancelled') return '已取消';
  return String(job.status || '');
}

function renderFiles() {
  el.fileList.textContent = '';
  el.listEmpty.classList.toggle('hidden', State.files.length > 0);

  State.files.forEach(function (file, index) {
    const row = document.createElement('li');
    row.className = 'file-row';
    row.dataset.path = String(file.path);

    const tick = document.createElement('input');
    tick.type = 'checkbox';
    tick.checked = !!file.selected;
    tick.title = file.selected ? '取消这条' : '选择这条';
    tick.addEventListener('change', function () {
      file.selected = tick.checked;
      renderStats();
      refreshStart();
    });

    const name = document.createElement('span');
    name.className = 'f-name';
    name.textContent = file.name || baseName(file.path);
    name.title = String(file.path);

    const meta = document.createElement('span');
    meta.className = 'f-meta';
    meta.textContent = fmtDuration(file.duration) + ' · ' + fmtResolution(file) +
      ' · ' + fmtSize(file.size);

    const state = document.createElement('span');
    state.className = 'f-state';

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'f-del';
    remove.textContent = '✕';
    remove.title = '从列表移除';
    remove.addEventListener('click', function () {
      State.files.splice(index, 1);
      renderFiles();
      renderStats();
      refreshStart();
    });

    row.append(tick, name, meta, state, remove);

    const copyBox = document.createElement('div');
    copyBox.className = 'f-copy';
    row.append(copyBox);

    el.fileList.append(row);
  });

  renderCopyButtons();
}

function renderStats() {
  const selected = State.files.filter(function (file) { return file.selected; });
  const total = selected.reduce(function (sum, file) {
    return sum + (Number(file.duration) || 0);
  }, 0);
  el.stats.textContent = '已选 ' + selected.length + ' 条，合计 ' + total.toFixed(1) + ' 秒';
  el.srcPath.textContent = State.inputDir || (State.files.length?'已导入本机工作空间':'尚未选择');
  byID('batchNext').disabled=!selected.length||State.importing===true;
  byID('procSummary').textContent=el.stats.textContent;
  byID('openOutput').disabled=!State.outputDir;
  el.outPath.textContent = State.outputDir || '尚未选择';
  updateBatchCopyButton();
}

function refreshStart() {
  const count = State.files.filter(function (file) { return file.selected; }).length;
  el.start.textContent = '开始处理 ' + count + ' 条';

  const missing = [];
  if (count === 0) missing.push('素材');
  if (!State.outputDir) missing.push('输出目录');

  el.start.disabled = State.importing===true || State.wantPolling || missing.length > 0;
  if (State.wantPolling) {
    el.need.textContent = '正在处理中，请等这一批结束';
  } else if (missing.length) {
    el.need.textContent = '还缺：' + missing.join('、');
  } else {
    el.need.textContent = '';
  }
}

function latestJob(path) {
  for (let index = State.jobs.length - 1; index >= 0; index -= 1) {
    if (State.jobs[index].src === path) return State.jobs[index];
  }
  return null;
}

function batchJobs() {
  if (!State.batchIds.length) return State.jobs.slice();
  const map = new Map();
  State.jobs.forEach(function (job) { map.set(job.id, job); });
  return State.batchIds.map(function (id) { return map.get(id); })
    .filter(function (job) { return !!job; });
}

function renderJobs(payload) {
  State.jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
  State.busy = !!payload.busy || (Number(payload.queue_len) || 0) > 0;

  const rows = el.fileList.querySelectorAll('.file-row');
  rows.forEach(function (row) {
    const state = row.querySelector('.f-state');
    if (!state) return;
    state.className = 'f-state';
    state.textContent = '';
    state.title = '';

    const job = latestJob(row.dataset.path);
    if (!job) return;

    state.textContent = describeJob(job);

    if (job.status === 'done') {
      const verdict = job.result ? job.result.verdict : '';
      state.classList.add(verdict === '通过' ? 'ok' : 'bad');
    } else if (job.status === 'failed' || job.status === 'cancelled') {
      state.classList.add('bad');
    }

    if (job.status === 'failed' && job.error) state.title = String(job.error);

    if (job.status === 'failed' || job.status === 'cancelled') {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn tiny';
      retry.textContent = '重试';
      retry.addEventListener('click', function () { retryJob(job.id); });
      state.append(retry);
    }

    if (job.audio_gap_s !== null && job.audio_gap_s !== undefined &&
        Number(job.audio_gap_s) > 0.5) {
      const tag = document.createElement('span');
      tag.textContent = ' · 音画不同步';
      state.append(tag);
    }

  });

  renderCopyButtons();
  renderProgress();
}

function renderProgress() {
  const list = batchJobs();
  const hasBatch = State.batchIds.length > 0 || list.length > 0;
  byID('seeOutput').classList.toggle('hidden',!embedded||!list.some(j=>j.status==='done'&&j.out));
  el.progressWrap.classList.toggle('hidden', !hasBatch);
  if (!hasBatch) return;

  const active = list.find(function (job) { return job.status === 'running'; });
  const pending = list.filter(function (job) { return job.status === 'pending'; });
  const hasDone = list.some(function (job) { return job.status === 'done'; });

  let pct = State.lastPct;
  if (active) {
    pct = clamp(Number(active.pct) || 0, 0, 100);
    State.lastPct = pct;
  } else if (!pending.length) {
    pct = hasDone ? 100 : State.lastPct;
  } else {
    pct = State.lastPct;
  }

  el.barFill.style.width = pct + '%';
  el.pct.textContent = Math.round(pct) + '%';

  if (active) {
    const position = list.indexOf(active) + 1;
    if (active.eta_s === null || active.eta_s === undefined) {
      el.eta.textContent = '计算中…';
    } else {
      el.eta.textContent = '约 ' + Math.round(Number(active.eta_s)) + ' 秒';
    }
    el.curName.textContent = active.name || '';
    el.stageText.textContent = '第 ' + position + ' / ' + list.length + ' 条 · ' +
      stageText(active.stage);
    el.cancel.disabled = false;
  } else if (pending.length) {
    el.eta.textContent = '';
    el.curName.textContent = pending[0].name || '';
    el.stageText.textContent = '排队中，还剩 ' + pending.length + ' 条';
    el.cancel.disabled = false;
  } else {
    el.eta.textContent = '';
    el.curName.textContent = '';
    el.stageText.textContent = '本批已结束，共 ' + list.length + ' 条';
    el.cancel.disabled = true;
  }
}

function renderHistory(items) {
  el.histBody.textContent = '';

  if (!items.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.className = 'hist-empty';
    cell.colSpan = 6;
    cell.textContent = '暂无处理记录';
    row.append(cell);
    el.histBody.append(row);
    return;
  }

  items.forEach(function (item) {
    const row = document.createElement('tr');

    const time = document.createElement('td');
    time.className = 'num';
    time.textContent = fmtTime(item.ts);
    if (Number(item.ts) > 0) {
      time.title = new Date(Number(item.ts) * 1000).toLocaleString();
    }

    const elapsed = document.createElement('td');
    elapsed.className = 'num';
    const seconds = Number(item.elapsed_s);
    elapsed.textContent = Number.isFinite(seconds) && seconds > 0
      ? seconds.toFixed(1) + ' 秒' : '—';

    const name = document.createElement('td');
    name.className = 'h-name';
    name.textContent = captionName(item.src||'');
    name.title = String(item.src || '');

    const phash = document.createElement('td');
    phash.className = 'num';
    phash.textContent = PROFILE_LABELS[item.account]||'自然均衡';

    const verdict = document.createElement('td');
    verdict.textContent = item.verdict || '—';
    if (item.verdict === '通过') verdict.className = 'verdict-ok';

    const action = document.createElement('td');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn tiny';
    button.textContent = '打开';
    const target = dirName(item.out);
    button.disabled = !target;
    button.addEventListener('click', async function () {
      const result = await api('POST', '/api/open-folder', { path: target });
      if (!result.ok) notice('打开文件夹失败：' + (result.error || '未知原因'), 'bad');
    });
    action.append(button);handoverActions(action,item.out,item.src);

    row.append(time, elapsed, name, phash, verdict, action);
    el.histBody.append(row);
  });
}

// ===== 轮询 =====
async function pollOnce() {
  if (document.hidden) return;

  const data = await api('GET', '/api/jobs');
  if (!data.ok) {
    notice('读取进度失败：' + (data.error || '未知原因'), 'bad');
    stopPolling();
    State.wantPolling = false;
    refreshStart();
    return;
  }

  renderJobs(data);
  if (!State.busy) {
    stopPolling();
    State.wantPolling = false;
    refreshStart();
    onAllFinished();
  }
}

function startPolling() {
  State.wantPolling = true;
  refreshStart();
  if (State.pollingId) return;
  State.pollingId = window.setInterval(pollOnce, 1000);
  pollOnce();
}

function stopPolling() {
  if (State.pollingId) {
    window.clearInterval(State.pollingId);
    State.pollingId = 0;
  }
}

function onAllFinished() {
  if (State.finishHandled) return;
  State.finishHandled = true;

  const list = batchJobs();
  if (!list.length) return;

  let passed = 0;
  let note = 0;
  let failed = 0;
  let cancelled = 0;

  list.forEach(function (job) {
    if (job.status === 'done') {
      if (job.result && job.result.verdict === '通过') passed += 1;
      else note += 1;
    } else if (job.status === 'failed') {
      failed += 1;
      note += 1;
    } else if (job.status === 'cancelled') {
      cancelled += 1;
      note += 1;
    }
  });

  if (cancelled === list.length) {
    notice('已取消处理，共 ' + list.length + ' 条', 'warn');
  } else {
    let text = '处理完成：通过 ' + passed + ' 条，需注意 ' + note + ' 条';
    const extra = [];
    if (failed) extra.push('失败 ' + failed);
    if (cancelled) extra.push('取消 ' + cancelled);
    if (extra.length) text += '（' + extra.join('，') + '）';
    notice(text, note === 0 ? 'ok' : 'warn');
    if(!embedded)openFolder(State.outputDir);
  }

  loadHistory();
}

// ===== 业务动作 =====
async function openFolder(dir) {
  if (!dir) return;
  await api('POST', '/api/open-folder', { path: dir });
}

async function loadHistory() {
  const data = await api('GET', '/api/history?limit=50');
  if (!data.ok) return;
  renderHistory(Array.isArray(data.items) ? data.items : []);
}

async function scan(dir) {
  notice('正在扫描：' + dir, '');
  const data = await api('POST', '/api/scan', { dir: dir, recursive: State.recursive });
  if (!data.ok) {
    notice('扫描失败：' + (data.error || '未知原因'), 'bad');
    return;
  }

  const files = Array.isArray(data.files) ? data.files : [];
  State.files = files.map(function (file) {
    return {
      path: String(file.path || ''),
      name: String(file.name || baseName(file.path)),
      size: Number(file.size) || 0,
      duration: Number(file.duration) || 0,
      width: Number(file.width) || 0,
      height: Number(file.height) || 0,
      fps: Number(file.fps) || 0,
      selected: true,
    };
  });

  renderFiles();
  renderStats();
  refreshStart();

  if (!State.files.length) {
    notice('没有找到视频文件（支持 mp4 / mov / m4v / mkv / avi / webm）', 'warn');
  } else {
    notice('已扫描到 ' + State.files.length + ' 个视频' +
      (State.recursive ? '（含子文件夹）' : ''), 'ok');
  }
}

async function pickFolder(kind) {
  const initial = kind === 'input' ? State.inputDir : State.outputDir;
  notice('请在弹窗里选择文件夹…', '');

  const data = await api('POST', '/api/pick-folder', { kind: kind, initial: initial });
  if (!data.ok) {
    notice('打开文件夹对话框失败：' + (data.error || '未知原因'), 'bad');
    return;
  }
  if (!data.path) {
    notice('已取消选择', '');
    return;
  }

  if (kind === 'input') {
    State.inputDir = data.path;
    renderStats();
    await scan(State.inputDir);
  } else {
    State.outputDir = data.path;
    renderStats();
    refreshStart();
    notice('输出目录：' + data.path, 'ok');
  }
}

function collectOverrides(){return {keep_original:false}}

async function startBatch() {
  const chosen = State.files.filter(function (file) { return file.selected; });
  if (!chosen.length || !State.outputDir || State.wantPolling || State.importing) return;
  if(!validAdvanced())return;

  el.start.disabled = true;
  notice('正在提交 ' + chosen.length + ' 条任务…', '');

  const data = await api('POST', '/api/jobs', {
    files: chosen.map(function (file) { return file.path; }),
    output_dir: State.outputDir,
    profile: collectProfile(),
    overrides: collectOverrides(),
  });

  if (!data.ok) {
    notice('提交失败：' + (data.error || '未知原因'), 'bad');
    refreshStart();
    return;
  }

  State.batchIds = Array.isArray(data.ids) ? data.ids.slice() : [];
  State.finishHandled = false;
  State.lastPct = 0;
  notice('已提交 ' + State.batchIds.length + ' 条任务', 'ok');
  el.progressWrap.classList.remove('hidden');
  startPolling();
}

async function cancelBatch() {
  const targets = batchJobs().filter(function (job) {
    return job.status === 'running' || job.status === 'pending';
  });
  if (!targets.length) return;

  el.cancel.disabled = true;
  notice('正在取消…', 'warn');

  for (const job of targets) {
    const data = await api('POST', '/api/cancel', { id: job.id });
    if (!data.ok && data.error !== '任务已结束') {
      notice('取消失败：' + (data.error || '未知原因'), 'bad');
      break;
    }
  }
}

async function retryJob(id) {
  const data = await api('POST', '/api/retry', { id: id });
  if (!data.ok) {
    notice('重试失败：' + (data.error || '未知原因'), 'bad');
    return;
  }

  const position = State.batchIds.indexOf(id);
  if (position >= 0) State.batchIds[position] = data.id;
  else State.batchIds.push(data.id);

  State.finishHandled = false;
  State.lastPct = 0;
  startPolling();
  notice('已重新排队', 'ok');
}

// ===== 文案生成 =====

function providerInfo(id) {
  const settings = State.copySettings;
  if (!settings || !settings.providers || typeof settings.providers !== 'object') return null;
  const info = settings.providers[id];
  return info && typeof info === 'object' ? info : null;
}

function copyReady() {
  const gemini = providerInfo('gemini');
  return !!(gemini && gemini.has_key);
}

function fmtSeconds(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return '—';
  return number < 10 ? number.toFixed(1) + ' 秒' : Math.round(number) + ' 秒';
}

// 一行的文案目标：处理完了就用输出文件，否则用素材原文件
function copyTargetFor(file) {
  if (!file) return '';
  const job = latestJob(String(file.path));
  return job && job.out ? String(job.out) : String(file.path);
}

function copyBusyNow(path) {
  return !!State.copyBusyPath && State.copyBusyPath === String(path);
}

// 重建每一行的文案按钮：生成文案（人人有）+ 已完成条目保留原两个按钮
function renderCopyButtons() {
  const ready = copyReady();
  const rows = el.fileList.querySelectorAll('.file-row');

  Array.prototype.forEach.call(rows, function (row) {
    const box = row.querySelector('.f-copy');
    if (!box) return;

    const path0 = String(row.dataset.path || '');
    const file = State.files.find(function (item) {
      return String(item.path) === path0;
    });
    if (!file) return;

    const target = copyTargetFor(file);
    const job = latestJob(path0);
    box.textContent = '';

    const entries = [{ mode: 'frames', label: '生成文案', kind: 'row' }];
    if (job && job.status === 'done' && job.out) {
      entries.push({ mode: 'frames', label: COPY_MODES.frames.label, kind: 'done' });
      entries.push({ mode: 'video', label: COPY_MODES.video.label, kind: 'done' });
    }

    entries.forEach(function (entry) {
      const info = COPY_MODES[entry.mode];
      const active = copyBusyNow(target) && State.copyBusyMode === entry.mode;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn tiny copy-btn' + (entry.kind === 'row' ? ' gen' : '');
      button.dataset.path = target;
      button.dataset.mode = entry.mode;
      button.dataset.label = entry.label;
      button.title = ready?(info.title || info.hint):'在偏好设置中启用视觉模型后即可生成文案';
      button.textContent = active ? '生成中…' : entry.label;
      button.disabled = active || !!State.copyBusyPath || !ready ||
        !!State.batchCopy || State.expired;
      button.addEventListener('click', function () {
        generateCopy(target, entry.mode, false);
      });
      box.append(button);
    });

    const existing=State.copyResults[target]?target:State.copyResults[path0]?path0:'';
    if(existing)box.append(manualAction('查看文案',()=>{showCopyResult(existing);moveTo('copy')}));
    if(job?.status==='done'&&job.out)handoverActions(box,job.out,path0);
    else if(State.autoAdded.includes(path0))handoverActions(box,path0);
    const note = State.copyNotes[target];
    if (note && note.text) {
      const span = document.createElement('span');
      span.className = 'f-copy-note' + (note.kind ? ' ' + note.kind : '');
      span.textContent = note.text;
      span.title = note.title || note.text;
      box.append(span);
    }
  });
}

function updateCopyButtons() {
  const ready = copyReady();
  const buttons = document.querySelectorAll('.copy-btn');
  Array.prototype.forEach.call(buttons, function (button) {
    const path = String(button.dataset.path || '');
    const mode = String(button.dataset.mode || '');
    const active = copyBusyNow(path) && State.copyBusyMode === mode;
    const label = button.dataset.label || (COPY_MODES[mode] ? COPY_MODES[mode].label : '生成');
    button.disabled = active || !!State.copyBusyPath || !ready || !!State.batchCopy ||
      State.expired;
    button.textContent = active ? '生成中…' : label;
  });
  updateBatchCopyButton();
}

function setCopyNote(path, text, kind, title) {
  const key = String(path || '');
  if (!key) return;
  if (!text) delete State.copyNotes[key];
  else State.copyNotes[key] = { text: text, kind: kind || '', title: title || '' };
}

const BATCH_POLL_MS = 1000;

function batchItemNote(status) {
  if (status === 'running') return { text: '生成中…', kind: '' };
  if (status === 'done') return { text: '文案成功', kind: 'ok' };
  if (status === 'failed') return { text: '文案失败', kind: 'bad' };
  if (status === 'cancelled') return { text: '已取消', kind: '' };
  return { text: '排队中', kind: '' };
}

function stopBatchPolling() {
  if (State.batchPollId) {
    window.clearInterval(State.batchPollId);
    State.batchPollId = 0;
  }
}

function updateBatchCopyButton() {
  const count = State.files.filter(function (file) { return file.selected; }).length;
  const batch = State.batchCopy;

  el.batchCopy.disabled = State.expired || (!batch && (count === 0 || !copyReady()));
  el.batchCopy.classList.toggle('danger', !!batch);

  if (batch) {
    el.batchCopy.textContent = '停止批量（' + batch.done + '/' + batch.total + '）';
    el.batchCopy.title = '点一下跳过还没开始的条目；已开始的那条会跑完';
  } else {
    el.batchCopy.textContent = '批量生成文案（' + count + ' 条）';
    el.batchCopy.title = copyReady()
      ? '一次提交给后端，关掉页面也会继续跑'
      : '请在「更多设置」配置个人模型服务';
  }
}

function setBatchNote(text, kind) {
  const value = String(text || '');
  el.batchNote.textContent = value;
  el.batchNote.className = 'batch-note' + (kind ? ' ' + kind : '');
}

async function runBatchCopy() {
  if (State.batchCopy) {
    notice('已有批次在跑，可以先停掉再提交', 'warn');
    return;
  }

  const targets = State.files.filter(function (file) { return file.selected; });
  if (!targets.length) {
    notice('先勾选要生成文案的视频', 'warn');
    return;
  }
  if (!copyReady()) {
    notice('请在「更多设置」配置个人模型服务', 'warn');
    toggleSettings(true);
    return;
  }

  const paths = targets.map(copyTargetFor).filter(function (path) { return !!path; });
  if (!paths.length) {
    notice('没有可提交的视频', 'warn');
    return;
  }

  const data = await api('POST', '/api/copy/batch', { paths: paths, mode: 'frames', lang: 'en' });
  if (data.expired) { markExpired(); return; }
  if (!data.ok) {
    notice('批量提交失败：' + String(data.error || '未知原因'), 'bad');
    return;
  }

  State.batchCopy = {
    id: String(data.batch_id || ''),
    total: Number(data.total) || paths.length,
    done: 0, ok: 0, failed: 0, cancelled: 0,
    mode: 'frames', stopping: false,
  };

  paths.forEach(function (path) { setCopyNote(path, '排队中', ''); });
  setBatchNote('已提交 ' + State.batchCopy.total + ' 条，切换页面仍会继续，请保持PathPony运行', '');
  notice('批量已提交：' + State.batchCopy.total + ' 条，后端排队执行', 'ok');
  updateCopyButtons();
  renderCopyButtons();
  updateBatchCopyButton();

  stopBatchPolling();
  State.batchPollId = window.setInterval(pollBatchCopy, BATCH_POLL_MS);
  pollBatchCopy();
}

function applyBatchDetail(detail) {
  const batch = State.batchCopy;
  if (!batch) return;

  const items = Array.isArray(detail.items) ? detail.items : [];
  let ok = 0;
  let failed = 0;
  let cancelled = 0;
  let terminal = 0;
  let lastDonePath = '';

  items.forEach(function (item) {
    const path = String(item.path || '');
    const status = String(item.status || 'pending');
    if (!path) return;

    if (status === 'done') {
      ok += 1;
      // A batch poll also returns earlier rows. Keep their active translation and pool.
      batch.seen ||= new Set();
      if (item.result && typeof item.result === 'object' && !batch.seen.has(path)) {
        batch.seen.add(path);
        State.copyResults[path] = {
          data: {
            ok: true,
            result: item.result,
            cached: item.cached === true,
            mode: batch.mode,
            note: null,
            original: item.original ||
              (item.result && item.result.original) || null,
          },
          mode: batch.mode,
        };
        lastDonePath = path;
      }
    } else if (status === 'failed') {
      failed += 1;
    } else if (status === 'cancelled') {
      cancelled += 1;
    }

    if (status === 'done' || status === 'failed' || status === 'cancelled') terminal += 1;

    const note = batchItemNote(status);
    const title = status === 'failed' ? String(item.error || '') : '';
    setCopyNote(path, note.text, note.kind, title);
  });

  batch.total = Number(detail.total) || batch.total;
  batch.done = Number(detail.done) || terminal;
  batch.ok = ok;
  batch.failed = failed;
  batch.cancelled = cancelled;

  if (lastDonePath && (!State.activeCopyPath||!embedded||parent.tdSection()!=='copy'||lastDonePath===State.activeCopyPath))showCopyResult(lastDonePath);
  else if(lastDonePath)renderArchive();

  setBatchNote('批次 ' + batch.done + ' / ' + batch.total + ' · 成功 ' + ok + ' / 失败 ' + failed +
    (cancelled ? ' / 取消 ' + cancelled : ''), failed ? 'warn' : 'ok');
  updateCopyButtons();
  renderCopyButtons();
  updateBatchCopyButton();

  if (terminal >= batch.total) finishBatchCopy();
}

async function pollBatchCopy() {
  const batch = State.batchCopy;
  if (!batch) { stopBatchPolling(); return; }

  const detail = await api('GET', '/api/copy/batch/' + encodeURIComponent(batch.id));
  if (detail.expired) { markExpired(); return; }

  if (!detail.ok) {
    stopBatchPolling();
    const current = State.batchCopy;
    State.batchCopy = null;
    updateCopyButtons();
    renderCopyButtons();
    updateBatchCopyButton();
    setBatchNote('批次已失效：' + String(detail.error || '请重试'), 'bad');
    notice('批次已失效：' + String(detail.error || '未知原因'), 'bad');
    if (current) notice('可重新点「批量生成文案」', 'warn');
    return;
  }

  applyBatchDetail(detail);
}

function finishBatchCopy() {
  const batch = State.batchCopy;
  if (!batch) return;
  stopBatchPolling();
  State.batchCopy = null;
  updateCopyButtons();
  renderCopyButtons();
  updateBatchCopyButton();

  const head = batch.stopping || batch.cancelled > 0 ? '已停止：' : '批量完成：';
  const text = head + '成功 ' + batch.ok + ' 条 / 失败 ' + batch.failed + ' 条' +
    (batch.cancelled ? ' / 取消 ' + batch.cancelled + ' 条' : '');
  setBatchNote(text, batch.failed ? 'warn' : 'ok');
  notice(text, batch.failed ? 'warn' : 'ok');
}

async function stopBatchCopy() {
  const batch = State.batchCopy;
  if (!batch) return;

  setBatchNote('正在停止：还没开始的不再提交，已开始的那条会跑完…', 'warn');
  const data = await api('POST', '/api/copy/batch/cancel', { batch_id: batch.id });
  if (data.expired) { markExpired(); return; }
  if (!data.ok) {
    notice('停止失败：' + String(data.error || '未知原因'), 'bad');
    return;
  }
  batch.stopping = true;
  notice('已发出停止：未开始的条目会跳过', 'warn');
  pollBatchCopy();
}

function toggleBatchCopy() {
  if (State.batchCopy) {
    stopBatchCopy();
    return;
  }
  runBatchCopy();
}

// 重开页面时接回未完成的批次；已完成的批次直接把结果摆出来
async function resumeBatchCopy() {
  const data = await api('GET', '/api/copy/batch');
  if (data.expired) { markExpired(); return; }
  if (!data.ok) return;

  const batches = Array.isArray(data.batches) ? data.batches : [];
  if (!batches.length) return;

  const active = batches.find(function (row) {
    return Number(row.done) < Number(row.total);
  });

  if (active) {
    State.batchCopy = {
      id: String(active.batch_id || ''),
      total: Number(active.total) || 0,
      done: Number(active.done) || 0,
      ok: 0, failed: 0, cancelled: 0,
      mode: 'frames', stopping: false,
    };
    setBatchNote('接回上次的批次：' + State.batchCopy.done + ' / ' + State.batchCopy.total, 'ok');
    notice('接回上次未完成的文案批次', 'ok');
    updateCopyButtons();
    renderCopyButtons();
    updateBatchCopyButton();
    stopBatchPolling();
    State.batchPollId = window.setInterval(pollBatchCopy, BATCH_POLL_MS);
    await pollBatchCopy();
    return;
  }

  const latest = batches[0];
  if (!latest || !latest.batch_id) return;
  const detail = await api('GET', '/api/copy/batch/' + encodeURIComponent(String(latest.batch_id)));
  if (detail.expired) { markExpired(); return; }
  if (!detail.ok) return;

  const items = Array.isArray(detail.items) ? detail.items : [];
  const doneItems = items.filter(function (item) {
    return item.status === 'done' && item.result && typeof item.result === 'object';
  });
  if (!doneItems.length) return;

  doneItems.forEach(function (item) {
    const path = String(item.path || '');
    if (!path) return;
    State.copyResults[path] = {
      data: {
        ok: true,
        result: item.result,
        cached: item.cached === true,
        mode: 'frames',
        note: null,
        original: item.original || (item.result && item.result.original) || null,
      },
      mode: 'frames',
    };
    setCopyNote(path, '文案成功', 'ok');
  });
  showCopyResult(String(doneItems[doneItems.length - 1].path || ''));
  setBatchNote('上次批次已完成：成功 ' + doneItems.length + ' 条', 'ok');
  renderCopyButtons();
}

function renderArchive() {
  const keys = Object.keys(State.copyResults);
  for(const id of ['dlSeeCopy','srcSeeCopy'])byID(id).classList.toggle('hidden',!keys.length);
  el.copyArchive.textContent = '';
  el.copyArchive.classList.toggle('hidden', keys.length === 0);

  keys.forEach(function (path) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'archive-chip' + (path === State.activeCopyPath ? ' on' : '');
    chip.textContent = captionName(path);
    chip.title = path;
    chip.addEventListener('click', function () { showCopyResult(path); });
    el.copyArchive.append(chip);
  });
}

function captionName(path){
 const source=State.files.find(f=>f.path===path||latestJob(f.path)?.out===path);
 return (source?.name||baseName(path)).replace(/^\d{8}-\d{6}-[a-f\d]{8}-/i,'');
}
function showCopyResult(path) {
  const key = String(path || '');
  const item = State.copyResults[key];
  if (!item) return;

  State.activeCopyPath = key;
  if(embedded)queueMicrotask(()=>parent.refreshTDChat());
  const data = item.data;
  const mode = item.mode;
  const info = COPY_MODES[mode] || COPY_MODES.frames;
  const result = data.result && typeof data.result === 'object' ? data.result : null;
  if (!result) return;

  let nameText = captionName(key) + ' · ' + info.label;
  if (data.note) nameText += '（' + String(data.note) + '）';
  el.copyName.textContent = nameText;

  // 3.0 起只有一段正文，不再有标题
  el.copyCaption.textContent = String(result.caption || '');

  const tags = Array.isArray(result.tags) ? result.tags : [];
  renderTagChips(el.copyTags, tags, 'copy');

  const bits = [];
  const pool = data.pool && typeof data.pool === 'object' ? data.pool : null;
  // 不向用户展示「第 N / 5 条」之类序号：补货后池里可能超过 5 条，编号会误导
  if (pool && pool.replenishing) bits.push('后台补货中');
  const vision = data.vision && typeof data.vision === 'object' ? data.vision : null;
  const writer = data.writer && typeof data.writer === 'object' ? data.writer : null;
  if (vision) {
    bits.push('理解 ' + providerLabel(vision.provider) + '/' + String(vision.model || '') +
      ' ' + fmtSeconds(vision.elapsed_s));
  }
  if (writer) {
    bits.push('写作 ' + providerLabel(writer.provider) + '/' + String(writer.model || '') +
      ' ' + fmtSeconds(writer.elapsed_s));
  }
  if (Number.isFinite(Number(data.elapsed_s))) {
    bits.push('总计 ' + fmtSeconds(data.elapsed_s));
  }
  if (data.cached) bits.push('缓存命中');
  if (data.note) bits.push(String(data.note));
  if (!bits.length) bits.push(pool ? '备选文案' : '批次结果（后端队列）');
  el.copyMeta.textContent = bits.join(' · ');

  el.copyCard.classList.remove('hidden');
  el.copyBody.classList.remove('hidden');
  el.copyAll.disabled = false;
  el.regen.disabled = State.expired||!!State.copyBusyPath;
  el.rewrite.disabled = el.regen.disabled||!!State.changing;
  setCopyStatus('', '');
  renderOriginal(data.original);
  renderTranslation(item, key);
  renderArchive();
}

// 标签多选：点一下选中、再点取消；选中集合分别存 State.origSel / State.copySel
function renderTagChips(container, tags, kind) {
  const selected = kind === 'orig' ? State.origSel : State.copySel;
  selected.length = 0;
  container.textContent = '';

  const list = Array.isArray(tags) ? tags : [];
  if (!list.length) {
    const empty = document.createElement('span');
    empty.className = 'copy-meta';
    empty.textContent = kind === 'orig' ? '暂无原视频英文标签' : '没有标签';
    container.append(empty);
    updateTagButtons();
    return;
  }

  list.forEach(function (tag) {
    const value = String(tag);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'tag-chip';
    chip.textContent = value;
    chip.title = '点一下选中，可多选';
    chip.addEventListener('click', function () {
      const index = selected.indexOf(value);
      if (index >= 0) {
        selected.splice(index, 1);
        chip.classList.remove('on');
      } else {
        selected.push(value);
        chip.classList.add('on');
      }
      updateTagButtons();
    });
    container.append(chip);
  });

  updateTagButtons();
}

function updateTagButtons() {
  el.selOrigBtn.textContent = '复制选中标签（' + State.origSel.length + '）';
  el.selOrigBtn.disabled = State.origSel.length === 0 || State.expired;
  el.selCopyBtn.textContent = '复制选中标签（' + State.copySel.length + '）';
  el.selCopyBtn.disabled = State.copySel.length === 0 || State.expired;
}

function copySelectedTags(kind) {
  const selected = kind === 'orig' ? State.origSel : State.copySel;
  if (!selected.length) return;
  copyItem(selected.join(' '), '选中的标签');
}

// 原文案&标签：只有下载来的视频才有（后端 original 字段）
// v3.0 布局里这块常显，没数据时显示空态文案，不折叠
function renderOriginal(original) {
  const orig = original && typeof original === 'object' ? original : null;

  el.copyOrig.disabled = !orig||!(orig.text_en||orig.text_zh||orig.tags_en?.length);
  el.origText.textContent = '';
  el.origTags.textContent = '';
  el.origZh.textContent = '';
  el.origMeta.textContent = '';

  if (!orig) {
    el.origText.textContent =
      '通过「链接下载」下载授权视频并生成文案后，此处自动显示原视频标题与话题的英文译文。';
    renderTagChips(el.origTags, [], 'orig');
    el.origZh.textContent = '暂无原视频中文文案记录';
    return;
  }

  const textEn = String(orig.text_en || '');
  const textZh = String(orig.text_zh || '');
  el.origText.textContent = textEn || textZh || '（没有原文）';

  const tagsEn = Array.isArray(orig.tags_en) ? orig.tags_en : [];
  renderTagChips(el.origTags, tagsEn, 'orig');

  const zhBits = [];
  const tagsZh = Array.isArray(orig.tags_zh) ? orig.tags_zh : [];
  if (textZh) zhBits.push(textZh);
  if (tagsZh.length) zhBits.push(tagsZh.join(' '));
  el.origZh.textContent = zhBits.length ? '原文：' + zhBits.join(' ') : '';

  const bits = [];
  if (orig.model) bits.push('翻译 ' + String(orig.model));
  if (Number.isFinite(Number(orig.elapsed_s))) {
    bits.push(fmtSeconds(orig.elapsed_s));
  }
  if (orig.cached) bits.push('缓存命中');
  el.origMeta.textContent = bits.join(' · ');
}

// 推荐文案译文：英文块原样；第二段默认粤语，右上角切 7 种语言；只翻正文。
function translationRow(target) {
  return TRANS_BY_CODE[target] || TRANS_LANGS[0];
}

function translationItem(item, target) {
  const data = item && item.data ? item.data : null;
  const caption = String(data && data.result ? data.result.caption || '' : '');
  const state = data && data.translations ? data.translations : null;
  if (!state || state.target !== target || !caption) return null;
  if (state.state === 'loading' || state.state === 'failed') return state;
  const map = state.byCaption && typeof state.byCaption === 'object' ? state.byCaption : {};
  return Object.prototype.hasOwnProperty.call(map, caption) ? map[caption] : null;
}

function renderTranslation(item, path) {
  const data = item && item.data ? item.data : null;
  const pool = data && data.pool ? data.pool : null;
  const caption = String(data && data.result ? data.result.caption || '' : '');
  const target = State.copyTransTarget;
  const row = translationRow(target);
  const tr = translationItem(item, target);
  const hasText = !!(tr && tr.state === 'ready' && tr.caption);

  el.transSelect.value = target;
  el.transLabel.textContent = row[1];
  el.transText.setAttribute('lang', row[2]);
  el.transBlock.classList.toggle('hidden', !caption);
  el.copyTrans.disabled = !hasText;
  el.copyTrans.hidden = !hasText;
  el.transRetry.hidden = !(tr && tr.state === 'failed');
  el.transText.classList.toggle('empty-placeholder', !hasText);

  if (!caption) {
    el.transText.textContent = '生成文案后，这里显示粤语译文。标签保留英文。';
    el.transStatus.textContent = '';
    return;
  }
  if (tr && tr.state === 'loading') {
    el.transText.textContent = '正在生成' + row[1] + '译文…';
    el.transStatus.textContent = '译文生成中';
    return;
  }
  if (tr && tr.state === 'failed') {
    el.transText.textContent = '译文暂不可用，英文文案保留；可点「重试」。';
    el.transStatus.textContent = '译文失败';
    return;
  }
  if (hasText) {
    el.transText.textContent = String(tr.caption);
    el.transStatus.textContent = tr.cached ? '缓存命中' : '';
    return;
  }

  el.transText.textContent = '正在生成' + row[1] + '译文…';
  el.transStatus.textContent = '译文生成中';
  if(!providerInfo('deepseek')?.has_key){
    el.transText.textContent='在「偏好设置」启用文字模型后即可翻译。';
    el.transStatus.textContent='尚未启用 AI';el.transRetry.hidden=false;return;
  }
  if (path) void loadTranslation(path, target);
}

async function loadTranslation(path, target) {
  const item = State.copyResults[path], data = item?.data, pool = data?.pool;
  if (!data?.result?.caption || State.expired || !TRANS_BY_CODE[target]) return;
  const token = {target,state:'loading'};
  data.translations = token;
  renderTranslation(item,path);
  const caption=data.result.caption;
  const match=data.variants?.find(entry=>entry.result?.caption===caption);
  const entry={caption, batch:pool?.batchId, revision:pool?.revision, index:match?.index ?? ((pool?.rangeStart||1)-1)};
  let result;
  try {
    const tr = await translatedAt(async (url,payload)=>{
       const r = await api('POST',url,payload);
       if(r.expired)markExpired();
       return r;
    },entry,target);
    result = {state:'ready',target,byCaption:{[caption]:tr}};
  } catch {
    result = {state:'failed',target};
  }
  if (State.copyResults[path] !== item || data.translations !== token || data.result.caption!==caption) return;
  data.translations=result;
  if(State.activeCopyPath===path && State.copyTransTarget===target) renderTranslation(item,path);
}

function copyTranslation() {
  const path = State.activeCopyPath;
  const item = State.copyResults[path];
  const tr = translationItem(item, State.copyTransTarget);
  if (!tr || tr.state !== 'ready' || !tr.caption) {
    notice('还没有可复制的译文', 'warn');
    return;
  }
  copyItem(String(tr.caption), '译文');
}

function copyOriginal() {
  const textEn = String(el.origText.textContent || '').trim();
  const chips = el.origTags.querySelectorAll('.tag-chip');
  const tags = Array.prototype.map.call(chips, function (chip) {
    return chip.textContent.trim();
  }).filter(Boolean);

  if (!textEn && !tags.length) {
    notice('还没有可复制的原文案', 'warn');
    return;
  }
  const parts = [];
  if (textEn) parts.push(textEn);
  if (tags.length) parts.push(tags.join(' '));
  copyItem(parts.join('\n\n'), '原文案');
}

function setCopyStatus(text, kind) {
  const value = String(text || '');
  el.copyStatus.textContent = value;
  el.copyStatus.className = 'copy-status' + (kind ? ' ' + kind : '');
  el.copyStatus.classList.toggle('hidden', !value);
}

// PathPony与分步处理共用当前成员的个人设置。
function openSettings() {
  if(embedded){parent.applyAction('settings');return}
  location.href='./#td';
}
function toggleSettings(){openSettings()}
function renderCopySettings(data) {
  const models=data?.providers;
  byID('setupForCopy').classList.toggle('hidden',!!models?.gemini?.has_key);
  el.setSummary.textContent = models?.gemini?.has_key ?
    '视频理解 '+models.gemini.model+' · 文案 '+models.deepseek.model:'请先到偏好设置启用视觉模型';
  updateCopyButtons();renderCopyButtons();
}
async function loadCopySettings() {
  const data = await api('GET', '/api/copy/settings');
  if (!data.ok) {
    State.copySettings = null;
    renderCopySettings(null);
    el.setSummary.textContent = '读不到模型设置（' + String(data.error || '未知原因') + '）';
    return;
  }
  State.copySettings = data;
  renderCopySettings(data);
}

// ===== 处理配置（画面设置，替代账号 A/B/C） =====

const PROFILE_LABELS={balanced:'自然均衡',light:'轻微提亮',clean:'轻度降噪',color:'自然增色',custom:'仅调整编码质量',none:'保留原视频'};
const PROFILE_MODES=Object.keys(PROFILE_LABELS);
function currentProfileMode(){return PROFILE_MODES.includes(el.account.value)?el.account.value:'balanced'}
function validAdvanced(){return currentProfileMode()!=='custom'||el.advCrf.reportValidity()}
function collectProfile(){return {mode:currentProfileMode(),crf:Math.round(Number(el.advCrf.value)||18)}}
function fillAdvancedFromProfile(){el.advCrf.value=String(State.profile?.crf||18)}
function profileSummary(p){return (PROFILE_LABELS[p?.mode]||'自然均衡')+(p?.mode==='custom'?' · CRF '+p.crf:'')}
function renderProfileNote(){el.profileNote.textContent='当前默认：'+profileSummary(State.profile)}
function applyProfileToUi(profile){el.account.value=profile?.mode||'balanced';el.advCrf.value=String(profile?.crf||18);renderProfileNote()}
async function loadProcessSettings() {
  const data = await api('GET', '/api/process/settings');
  if (data.expired) return;
  if (!data.ok || !data.profile) {
    State.profile = { mode: 'balanced', bgm: true };
    applyProfileToUi(State.profile);
    return;
  }
  State.profile = data.profile;
  applyProfileToUi(State.profile);
}

async function saveProcessProfile() {
  if(!validAdvanced())return;
  el.profileNote.textContent = '保存中…';
  const profile = collectProfile();
  // 后端取 profile 或扁平字段都可，两种都带上
  const data = await api('POST', '/api/process/settings',
    Object.assign({ profile: profile }, profile));
  if (data.expired) return;
  if (!data.ok) {
    el.profileNote.textContent = '保存失败：' + String(data.error || '未知原因');
    notice('处理配置保存失败：' + String(data.error || '未知原因'), 'bad');
    return;
  }
  State.profile = data.profile && typeof data.profile === 'object' ? data.profile : profile;
  renderProfileNote();
  notice('处理配置已保存为默认', 'ok');
}

async function requestCopy(path, mode, force) {
  return api('POST', '/api/copy', {
    path: path,
    mode: mode,
    provider: null,
    lang: 'en',
    force: !!force,
  });
}

// ===== 3.2 文案池（5 条/批，一次只展示 1 条，换一条秒切） =====

// 用户定稿：④ 卡一次只显示 1 条；不显示「第 N / 5 条」这类序号（补货后池可能变大）。
// 后端池是 5 条/批，index/total 仅内部用。
const VARIANT_VIEW = 1;

// 连续取 count 条：不触发模型，纯本地池读取；遇到 waiting 最多重试 3 次
async function fetchVariantItems(batchId, count) {
  const items = [];
  let id = String(batchId || '');
  let replenishing = false;
  let waiting = false;
  let revision = '';
  let last = null;

  for (let i = 0; i < count; i += 1) {
    let data = await api('POST', '/api/copy/variants/next', { batch_id: id });
    let tries = 0;
    while (data && !data.ok && data.waiting && tries < 3) {
      tries += 1;
      await delay(1000);
      data = await api('POST', '/api/copy/variants/next', { batch_id: id });
    }
    if (data.expired) return { expired: true, items: items };
    if (!data.ok || !data.result) {
      waiting = !!(data && data.waiting);
      break;
    }
    id = String(data.batch_id || id);
    replenishing = !!data.replenishing;
    revision = String(data.revision || revision);
    last = data;
    items.push({ index: Number(data.index) || 0, result: data.result });
  }

  return { items: items, batchId: id, replenishing: replenishing, waiting: waiting,
           revision: revision, last: last };
}

function poolFromItems(items, batchId, replenishing, revision) {
  const first = items[0];
  const last = items[items.length - 1];
  return {
    batchId: String(batchId || ''),
    total: last && last.total ? Number(last.total) : 10,
    rangeStart: (Number(first.index) || 0) + 1,
    rangeEnd: (Number(last.index) || 0) + 1,
    replenishing: !!replenishing,
    revision: String(revision || ''),
    translationLanguages: TRANS_LANGS.map(function (row) { return row[0]; }),
  };
}

function delay(ms) {
  return new Promise(function (resolve) { window.setTimeout(resolve, ms); });
}

async function requestVariants(path, mode) {
  return api('POST', '/api/copy/variants', {
    path: path, mode: mode, lang: 'en', provider: null,
  });
}

// 每条素材独立保留文案池，旧池由服务端限量回收。
function storePoolResult(path, mode, items, pool) {

  const previous = State.copyResults[path];
  const prevOriginal = previous && previous.data ? previous.data.original : null;
  const first = items.length ? items[0].result : null;

  State.copyResults[path] = {
    data: {
      ok: true,
      result: first,
      variants: items.map(function (item) {
        return { index: item.index, result: item.result };
      }),
      original: pool.original || prevOriginal || null,
      cached: false,
      mode: mode,
      note: null,
      pool: pool,
    },
    mode: mode,
  };
  return pool;
}

// 优先用文案池生成 5 条；老后端没有池接口时回退单条 /api/copy
async function generateCopy(path, mode, force) {
  if (!path) return;
  if (State.copyBusyPath || State.batchCopy) {
    notice('正在生成文案，等这一条结束再点', 'warn');
    return;
  }
  if (!copyReady()) {
    notice('请在「更多设置」配置个人模型服务', 'warn');
    toggleSettings(true);
    return;
  }

  const info = COPY_MODES[mode] || COPY_MODES.video;
  State.copyBusyPath = path;
  State.copyBusyMode = mode;
  State.copyLast = { path: path, mode: mode };
  updateCopyButtons();
  renderCopyButtons();

  el.copyCard.classList.remove('hidden');
  resetCopyCard();
  if(embedded)moveTo('copy');
  el.copyName.textContent = captionName(path) + ' · ' + info.label;
  el.copyAll.disabled = true;
  el.regen.disabled = true;
  el.copyMeta.textContent = '';
  el.copyCaption.textContent = '';
  renderTagChips(el.copyTags, [], 'copy');
  setCopyStatus('正在生成 5 条备选文案…（' + info.hint + '）', '');

  const pool = await requestVariants(path, mode);

  let data = null;
  let usedPool = false;
  if (pool.expired) {
    State.copyBusyPath = '';
    State.copyBusyMode = '';
    updateCopyButtons();
    renderCopyButtons();
    return;
  }
  if (pool.ok && pool.batch_id && pool.result) {
    let items = [{ index: Number(pool.index) || 0, result: pool.result }];
    let batchId = String(pool.batch_id);
    let replenishing = !!pool.replenishing;

    if (items.length < VARIANT_VIEW) {
      const more = await fetchVariantItems(batchId, VARIANT_VIEW - items.length);
      if (more.expired) {
        State.copyBusyPath = '';
        State.copyBusyMode = '';
        updateCopyButtons();
        renderCopyButtons();
        return;
      }
      items = items.concat(more.items);
      batchId = more.batchId || batchId;
      replenishing = replenishing || more.replenishing;
    }

    const poolState = poolFromItems(items, batchId, replenishing,
      pool.revision || '');
    poolState.total = Number(pool.total) || 5;
    poolState.original = pool.original || null;
    storePoolResult(path, mode, items, poolState);
    usedPool = true;
  } else {
    data = await requestCopy(path, mode, force);
  }

  State.copyBusyPath = '';
  State.copyBusyMode = '';
  updateCopyButtons();
  renderCopyButtons();

  if(State.activeCopyPath && State.activeCopyPath!==path){
    if(!usedPool&&data?.ok)State.copyResults[path]={data,mode:String(data.mode||mode)};
    const ok=usedPool||data?.ok;
    setCopyNote(path,ok?'文案成功':'文案失败',ok?'ok':'bad',data?.error||'');
    el.regen.disabled=el.rewrite.disabled=State.expired;renderArchive();renderCopyButtons();return;
  }
  if (usedPool) {
    setCopyNote(path, '文案成功', 'ok');
    showCopyResult(path);renderCopyButtons();
    notice('文案已生成，点「换一条」切换。', 'ok');
    return;
  }

  if (!data.ok) {
    setCopyNote(path, '文案失败', 'bad', String(data.error || '生成失败'));
    if(State.copyResults[path])showCopyResult(path);
    else el.regen.disabled=State.expired;
    const message = String(data.error || '生成失败');
    setCopyStatus(message, 'bad');
    if (message.indexOf('未配置模型') >= 0) {
      notice('请在「更多设置」配置个人模型服务', 'warn');
      toggleSettings(true);
    } else {
      notice('文案生成失败：' + message, 'bad');
    }
    renderCopyButtons();
    return;
  }

  State.copyResults[path] = { data: data, mode: String(data.mode || mode) };
  setCopyNote(path, '文案成功', 'ok');
  showCopyResult(path);
  renderCopyButtons();
  notice('文案生成完成：' + info.label, 'ok');
}

// ===== 链接导入（抖音 → TikHub） =====

function dlReady() {
  return !!(State.dlSettings && State.dlSettings.has_key);
}

function dlKeyHint() {
  const settings = State.dlSettings;
  if (settings && settings.has_key) return '';
  return '在「更多设置」展开授权链接设置，配置 TikHub';
}

async function checkDownloadChannel(){
  if(!dlReady()){
    if(embedded)parent.openDownloadSettings();
    else openSettings();
    return;
  }
  el.dlTest.disabled=true;el.dlHint.textContent='正在测试 TikHub…';
  try{
    const value=await api('POST','/api/download/settings/test',{});
    el.dlHint.textContent=value.ok?'TikHub 已连接'+(value.latency_ms?' · '+value.latency_ms+' ms':''):value.error||'未能连接 TikHub，请稍后重试。';
    el.dlHint.className='dl-key-hint '+(value.ok?'ok':'warn');
  }catch{
    el.dlHint.textContent='无法连接 TikHub，请检查本机网络和个人设置。';el.dlHint.className='dl-key-hint warn';
  }finally{el.dlTest.disabled=State.expired}
}
function updateDownloadUi() {
  const ready = dlReady();
  const source = State.dlSettings ? String(State.dlSettings.source || '') : '';
  el.dlRun.disabled = !ready || State.expired;
  el.dlTest.textContent=ready?'测试连接':'配置 TikHub';

  const labels = { local: '（本地）', config: '（config）', env: '（环境变量）' };
  const text = ready
    ? 'TikHub 已配置' + (labels[source] || '')
    : dlKeyHint();
  el.dlHint.textContent = text;
  el.dlHint.className = 'dl-key-hint' + (ready ? ' ok' : ' warn');
}

function toggleDownloadPanel(forceOpen) {
  const opened = typeof forceOpen === 'boolean'
    ? forceOpen
    : el.dlPanel.classList.contains('hidden');
  el.dlPanel.classList.toggle('hidden', !opened);
  el.dlBtn.textContent = opened ? '链接导入 ▾' : '链接导入 ▸';
  el.dlBtn.setAttribute('aria-expanded', opened ? 'true' : 'false');
  if (opened) loadDownloads();
}

function setDlStatus(text, kind) {
  const value = String(text || '');
  el.dlStatus.textContent = value;
  el.dlStatus.className = 'batch-note' + (kind ? ' ' + kind : '');
}

function dlStateText(item) {
  const status = String(item.status || '');
  if (status === 'pending') return '排队中';
  if (status === 'resolving') return '解析中';
  if (status === 'downloading') return '下载中 ' + Math.round(Number(item.pct) || 0) + '%';
  if (status === 'done') return '完成';
  if (status === 'cancelled') return '已取消';
  if (status === 'failed') return '失败';
  return status || '';
}

function dlStateKind(item) {
  const status = String(item.status || '');
  if (status === 'done') return 'ok';
  if (status === 'failed') return 'bad';
  return '';
}

function renderDownloadList() {
  el.dlList.textContent = '';

  State.dlOrder.forEach(function (id) {
    const item = State.dlItems[id];
    if (!item) return;

    const row = document.createElement('li');
    row.className = 'dl-item';
    row.dataset.id = id;

    const name = document.createElement('span');
    name.className = 'dl-name';
    name.textContent = String(item.title || baseName(item.path) || '（待解析）');
    if (item.path) name.title = String(item.path);

    const state = document.createElement('span');
    state.className = 'dl-state ' + dlStateKind(item);
    state.textContent = dlStateText(item);

    row.append(name, state);

    const status = String(item.status || '');
    if (status === 'pending' || status === 'resolving' || status === 'downloading') {
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'btn tiny';
      cancel.textContent = '取消';
      cancel.addEventListener('click', function () { cancelDownload(id); });
      row.append(cancel);
    }

    if (item.error) {
      const err = document.createElement('span');
      err.className = 'dl-err';
      err.textContent = String(item.error);
      row.append(err);
    }

    el.dlList.append(row);
  });
}

function applyDownloadItems(items) {
  items.forEach(function (item) {
    const id = String(item.id || '');
    if (!id) return;
    const known = State.dlItems[id] || {};
    State.dlItems[id] = Object.assign({}, known, item);
    if (State.dlOrder.indexOf(id) < 0) State.dlOrder.push(id);
  });
  renderDownloadList();
}

function hasActiveDownloads() {
  return State.dlOrder.some(function (id) {
    const item = State.dlItems[id];
    if (!item) return false;
    const status = String(item.status || '');
    return status !== 'done' && status !== 'failed' && status !== 'cancelled';
  });
}

function stopDownloadPolling() {
  if (State.dlTimer) {
    window.clearInterval(State.dlTimer);
    State.dlTimer = 0;
  }
}

function startDownloadPolling() {
  if (State.dlTimer) return;
  State.dlTimer = window.setInterval(pollDownloads, 1000);
  pollDownloads();
}

function downloadItemsOf(data) {
  if (!data || typeof data !== 'object') return [];
  if (Array.isArray(data.items)) return data.items;
  if (Array.isArray(data.jobs)) return data.jobs;      // 后端实际字段
  if (Array.isArray(data.downloads)) return data.downloads;
  return [];
}

async function loadDownloads() {
  const data = await api('GET', '/api/download');
  if (data.expired) return;
  if (!data.ok) return;
  applyDownloadItems(downloadItemsOf(data));
  finishDownloadsIfIdle();
}

async function pollDownloads() {
  const data = await api('GET', '/api/download');
  if (data.expired) { stopDownloadPolling(); return; }
  if (!data.ok) { stopDownloadPolling(); return; }

  applyDownloadItems(downloadItemsOf(data));
  finishDownloadsIfIdle();

  if (!hasActiveDownloads()) stopDownloadPolling();
}

function finishDownloadsIfIdle() {
  if (!State.dlOrder.length) return;

  if (hasActiveDownloads()) {
    const active = State.dlOrder.filter(function (id) {
      const item = State.dlItems[id];
      return item && ['pending', 'resolving', 'downloading'].indexOf(String(item.status)) >= 0;
    }).length;
    setDlStatus('进行中：' + active + ' 条，后台下载中…', '');
    return;
  }

  if (State.dlRefreshed) return;
  State.dlRefreshed = true;

  const done = [];
  const failed = [];
  State.dlOrder.forEach(function (id) {
    const item = State.dlItems[id];
    if (!item) return;
    if (item.status === 'done') done.push(item);
    else if (item.status === 'failed') failed.push(item);
  });

  setDlStatus('完成 ' + done.length + ' 条' +
    (failed.length ? ' / 失败 ' + failed.length + ' 条' : ''),
    failed.length ? 'warn' : 'ok');

  if (done.length) mergeDownloadedFiles();
}

async function mergeDownloadedFiles() {
  const dirs = [];
  if (State.outputDir) dirs.push(State.outputDir);
  State.dlOrder.forEach(function (id) {
    const item = State.dlItems[id];
    if (!item || item.status !== 'done' || !item.path) return;
    const dir = dirName(String(item.path));
    if (dir && dirs.indexOf(dir) < 0) dirs.push(dir);
  });

  let added = 0;
  for (let index = 0; index < dirs.length; index += 1) {
    const data = await api('POST', '/api/scan', { dir: dirs[index], recursive: false });
    if (data.expired) return;
    if (!data.ok) continue;
    const files = Array.isArray(data.files) ? data.files : [];
    files.forEach(function (file) {
      const path = String(file.path || '');
      if (!path) return;
      if (State.files.some(function (row) { return String(row.path) === path; })) return;
      State.files.push({
        path: path,
        name: String(file.name || baseName(path)),
        size: Number(file.size) || 0,
        duration: Number(file.duration) || 0,
        width: Number(file.width) || 0,
        height: Number(file.height) || 0,
        fps: Number(file.fps) || 0,
        selected: true,
      });
      added += 1;
    });
  }

  if (added) {
    renderFiles();
    renderStats();
    refreshStart();
    notice('素材列表已加入 ' + added + ' 条下载的视频', 'ok');
  }
}

async function submitDownloads() {
  if (!dlReady()) {
    notice('请在「更多设置」配置 TikHub', 'warn');
    toggleSettings(true);
    return;
  }

  const raw = String(el.dlInput.value || '');
  const lines = raw.split(/\r?\n/).map(function (line) {
    return line.trim();
  }).filter(function (line) { return line.length > 0; });

  if (!lines.length) {
    notice('先粘贴授权作品链接', 'warn');
    return;
  }
  if (!State.outputDir) {
    notice('先选输出目录，下载的视频会放到那里', 'warn');
    return;
  }

  el.dlRun.disabled = true;
  setDlStatus('正在提交…', '');

  const data = await api('POST', '/api/download', {
    share_urls: lines,
    output_dir: State.outputDir,
  });

  updateDownloadUi();
  if (data.expired) return;

  if (!data.ok) {
    const reason = String(data.error || '未知原因');
    setDlStatus('提交失败：' + reason, 'bad');
    notice('链接导入失败：' + reason, 'bad');
    return;
  }

  const ids = Array.isArray(data.ids) ? data.ids : [];
  ids.forEach(function (item) {
    const id = String(item || '');
    if (!id) return;
    if (!State.dlItems[id]) State.dlItems[id] = { id: id, status: 'pending' };
    if (State.dlOrder.indexOf(id) < 0) State.dlOrder.push(id);
  });

  State.dlRefreshed = false;
  el.dlInput.value = '';
  setDlStatus('已提交 ' + ids.length + ' 条，后台解析下载中…', 'ok');
  renderDownloadList();
  startDownloadPolling();
}

async function cancelDownload(id) {
  const data = await api('POST', '/api/download/cancel', { id: String(id || '') });
  if (data.expired) return;
  if (!data.ok) {
    notice('取消失败：' + String(data.error || '未知原因'), 'bad');
    return;
  }
  pollDownloads();
}

async function loadDownloadSettings() {
  const data=await api('GET','/api/download/settings');
  if(data.expired)return;
  State.dlSettings=data.ok?data:null;
  updateDownloadUi();
}
// ===== 一键全流程：导入授权素材 → 优化 → 抽帧文案 =====

let autoListEl = null;

function ensureAutoList() {
  if (autoListEl && autoListEl.parentNode) return autoListEl;
  const list = document.createElement('ul');
  list.id = 'dl-auto-list';
  list.className = 'dl-list dl-auto-list';
  const anchor = el.autoNote && el.autoNote.parentNode ? el.autoNote : el.autoBtn;
  if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(list, anchor.nextSibling);
  autoListEl = list;
  return list;
}

function stopAutoPolling() {
  if (State.autoPollId) {
    window.clearInterval(State.autoPollId);
    State.autoPollId = 0;
  }
}

function autoStageText(flow) {
  const status = String(flow.status || '');
  if (status === 'done') return '完成';
  if (status === 'failed') return '失败';
  if (status === 'cancelled') return '已取消';
  if (status === 'pending') return '排队中';
  const stage = String(flow.stage || '');
  const pct = Math.round(Number(flow.pct) || 0);
  const message = String(flow.message || '');
  if (stage === 'download') return message || ('下载中 ' + pct + '%');
  if (stage === 'dedup') return message || ('画面优化中 ' + pct + '%');
  if (stage === 'copy') return message || '生成文案中';
  return message || (pct ? pct + '%' : '排队中');
}

function renderAutoFlows(flows) {
  const list = ensureAutoList();
  if (!list) return;
  list.textContent = '';
  flows.forEach(function (flow) {
    const row = document.createElement('li');
    row.className = 'dl-item';

    const name = document.createElement('span');
    name.className = 'dl-name';
    const share = String(flow.share || flow.id || '');
    name.textContent = share.length > 60 ? share.slice(0, 60) + '…' : share;
    if (flow.out || flow.path) name.title = String(flow.out || flow.path);

    const state = document.createElement('span');
    const status = String(flow.status || '');
    state.className = 'dl-state' +
      (status === 'done' ? ' ok' : (status === 'failed' ? ' bad' : ''));
    state.textContent = autoStageText(flow);

    row.append(name, state);

    if (status === 'failed' && flow.error) {
      const err = document.createElement('span');
      err.className = 'dl-err';
      err.textContent = String(flow.error).slice(0, 200);
      row.append(err);
    }

    list.append(row);
  });
}

function setAutoButton(running) {
  if (running) {
    el.autoBtn.textContent = '一键全流程中…';
    el.autoBtn.disabled = true;
  } else {
    el.autoBtn.textContent = '一键全流程';
    el.autoBtn.disabled = State.expired;
  }
}

// 把当前文案卡恢复成空态（撤掉上一次自动产出时用）
function resetCopyCard() {
  State.activeCopyPath = '';
  el.copyName.textContent = '尚未选择文案条目';
  el.copyAll.disabled=el.regen.disabled=el.rewrite.disabled=el.copyOrig.disabled=el.copyTrans.disabled=true;
  el.transText.textContent='生成文案后显示对应译文。';
  el.transRetry.hidden=true;
  el.transStatus.textContent='';
  if(embedded)queueMicrotask(()=>parent.refreshTDChat());
  el.copyCaption.textContent = '';
  el.copyMeta.textContent = '';
  setCopyStatus('', '');
  renderTagChips(el.copyTags, [], 'copy');
  renderOriginal(null);
  renderArchive();
}

// 撤掉本页由「一键全流程」加进素材列表的路径（手动扫描/添加的不动）
function clearAutoAdded() {
  const paths = State.autoAdded.slice();
  State.autoAdded.length = 0;
  State.copyLast = null;
  if (!paths.length) {
    resetCopyCard();
    return;
  }

  State.files = State.files.filter(function (file) {
    return paths.indexOf(String(file.path)) < 0;
  });
  paths.forEach(function (path) { delete State.copyResults[path]; });

  if (paths.indexOf(String(State.activeCopyPath)) >= 0) resetCopyCard();

  renderFiles();
  renderStats();
  refreshStart();
  renderCopyButtons();
  renderArchive();
}

async function submitAutoFlow() {
  if (State.autoFlow) {
    notice('一键流程正在跑，等它结束', 'warn');
    return;
  }
  if (!dlReady()) {
    notice('请在「更多设置」配置 TikHub', 'warn');
    toggleSettings(true);
    return;
  }
  if (!copyReady()) {
    notice('请在「更多设置」验证个人模型', 'warn');
    toggleSettings(true);
    return;
  }

  const raw = String(el.dlInput.value || '');
  const lines = raw.split(/\r?\n/).map(function (line) {
    return line.trim();
  }).filter(function (line) { return line.length > 0; });

  if (!lines.length) {
    notice('先粘贴授权作品链接', 'warn');
    return;
  }

  if(lines.length>20){notice('单次最多 20 条链接，请拆分后提交。','warn');return;}
  State.autoFlow = { ids: [], running: true, total: 0, emptyPolls: 0,
    outputDir: State.outputDir || '' };

  // 连续一键只保留本次产出：先撤掉上一次一键加进来的，手动扫描/添加的不动
  clearAutoAdded();

  // 新链接等待本批文案，之前手动导入的素材仍可切回
  resetCopyCard();

  setAutoButton(true);
  el.autoNote.textContent = '正在提交…';
  renderAutoFlows([]);

  const data = await api('POST', '/api/autoflow', {
    share_urls: lines.slice(0, 20),
    output_dir: State.outputDir || '',
  });

  if (data.expired) { State.autoFlow = null; return; }

  if (!data.ok) {
    State.autoFlow = null;
    setAutoButton(false);
    const reason = String(data.error || '未知原因');
    el.autoNote.textContent = '提交失败：' + reason;
    notice('一键全流程提交失败：' + reason, 'bad');
    if (reason.indexOf('TikHub') >= 0 || reason.indexOf('API Key') >= 0) toggleSettings(true);
    return;
  }

  const ids = Array.isArray(data.ids) ? data.ids.map(String) : [];
  State.autoFlow.ids = ids;
  State.autoFlow.total = ids.length;

  const dir = String(data.output_dir || '');
  if (dir) {
    State.autoFlow.outputDir = dir;
    if (!State.outputDir) {
      State.outputDir = dir;
      renderStats();
      refreshStart();
    }
  }

  el.autoNote.textContent = '已提交 ' + ids.length + ' 条，自动跑：下载 → 优化 → 文案';
  notice('一键全流程已提交：' + ids.length + ' 条，后台自动执行', 'ok');

  stopAutoPolling();
  State.autoPollId = window.setInterval(pollAutoFlow, 1000);
  pollAutoFlow();
}

async function pollAutoFlow() {
  const current = State.autoFlow;
  if (!current) { stopAutoPolling(); return; }

  const data = await api('GET', '/api/autoflow');
  if (data.expired) { stopAutoPolling(); return; }

  if (!data.ok) {
    stopAutoPolling();
    const reason = String(data.error || '未知原因');
    el.autoNote.textContent = '读取进度失败：' + reason;
    notice('一键全流程读取进度失败：' + reason, 'bad');
    State.autoFlow = null;
    setAutoButton(false);
    return;
  }

  const all = Array.isArray(data.flows) ? data.flows : [];
  const flows = all.filter(function (flow) {
    return current.ids.indexOf(String(flow.id)) >= 0;
  });

  if (!flows.length) {
    current.emptyPolls += 1;
    if (current.emptyPolls >= 10) {
      stopAutoPolling();
      State.autoFlow = null;
      setAutoButton(false);
      el.autoNote.textContent = '没读到这批任务的进度，请稍后到「最近处理」核对';
      notice('一键全流程没有返回进度，请稍后核对输出目录', 'warn');
    }
    return;
  }

  current.emptyPolls = 0;
  renderAutoFlows(flows);

  const terminal = flows.filter(function (flow) {
    return ['done', 'failed', 'cancelled'].indexOf(String(flow.status)) >= 0;
  });
  const active = flows.find(function (flow) {
    return ['pending', 'running'].indexOf(String(flow.status)) >= 0;
  });

  el.autoNote.textContent = '进行中 ' + terminal.length + ' / ' + current.total +
    (active ? ' · ' + autoStageText(active) : '');

  if (terminal.length >= current.total) {
    await finishAutoFlow(flows);
  }
}

async function finishAutoFlow(flows) {
  stopAutoPolling();

  const current = State.autoFlow || {};
  let ok = 0;
  let failed = 0;
  let lastOut = '';
  let lastHadVariants = '';
  let lastMode = 'frames';
  const added = [];

  flows.forEach(function (flow) {
    if (flow.status !== 'done') {
      if (flow.status === 'failed' || flow.status === 'cancelled') failed += 1;
      return;
    }
    ok += 1;
    const target = String(flow.out || flow.path || '');
    if (!target) return;
    lastOut = target;

    // 一条链接只把这一条产出加进素材列表，不扫目录
    if (addAutoFile(target, flow)) added.push(target);

    const variants = flow.variants && typeof flow.variants === 'object' ? flow.variants : null;
    const copy = flow.copy && typeof flow.copy === 'object' ? flow.copy : null;

    if (variants && variants.batch_id && variants.result) {
      // 后端口已经带池：直接复用，不再二次调模型
      const mode = String(variants.mode || (copy && copy.mode) || 'frames');
      const items = [{ index: Number(variants.index) || 0, result: variants.result }];
      const poolState = poolFromItems(items, String(variants.batch_id),
        !!variants.replenishing, variants.revision);
      poolState.total = Number(variants.total) || 5;
      poolState.original = variants.original ||
        (copy && copy.original) || null;
      storePoolResult(target, mode, items, poolState);
      lastHadVariants = target;
      lastMode = mode;
    } else if (copy && copy.result) {
      const mode = String(copy.mode || 'frames');
      State.copyResults[target] = {
        data: {
          ok: true,
          result: copy.result,
          original: copy.original || null,
          cached: copy.cached === true,
          mode: mode,
          note: null,
        },
        mode: mode,
      };
    }
  });

  const dir = String(current.outputDir || State.outputDir || '');
  const text = '全部完成：成功 ' + ok + ' 条 / 失败 ' + failed + ' 条，产出在 ' +
    (dir || '输出目录') + '，请在「文案与标签」查看';

  State.autoFlow = null;
  setAutoButton(false);
  el.autoNote.textContent = text;
  notice(text, failed ? 'warn' : 'ok');

  if (added.length) {
    renderFiles();
    renderStats();
    refreshStart();
  }
  if (lastOut) {
    showCopyResult(lastOut);
    // flow 自带池就直接用；没有才回退去建池
    if (!lastHadVariants || lastHadVariants !== lastOut) {
      buildVariantPool(lastOut, lastMode || 'frames');
    }
  }
}

// 一键完成后给这条产出建 5 条文案池；池接口不可用时保留一键自带的那一条
async function buildVariantPool(path, mode) {
  if (!path) return;
  const payload = await requestVariants(path, mode);
  if (payload.expired) return;
  if (!payload.ok || !payload.batch_id || !payload.result) return;

  const items = [{ index: Number(payload.index) || 0, result: payload.result }];
  const poolState = poolFromItems(items, String(payload.batch_id),
    !!payload.replenishing, payload.revision);
  poolState.total = Number(payload.total) || 5;
  poolState.original = payload.original || null;
  storePoolResult(path, mode, items, poolState);
  showCopyResult(path);
  notice('已生成 5 条备选文案', 'ok');
}

// 只加入指定的一条产出（不扫描目录）；媒体信息取 flow 里后端探测的字段
function addAutoFile(path, flow) {
  const target = String(path || '');
  if (!target) return false;
  if (State.files.some(function (file) { return String(file.path) === target; })) {
    return false;
  }
  const source = flow && typeof flow === 'object' ? flow : {};
  State.files.push({
    path: target,
    name: baseName(target),
    size: 0,
    duration: Number(source.duration) || 0,
    width: Number(source.width) || 0,
    height: Number(source.height) || 0,
    fps: Number(source.fps) || 0,
    selected: true,
  });
  State.autoAdded.push(target);
  return true;
}

function fallbackCopy(text) {
  let ok = false;
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, area.value.length);
    ok = document.execCommand('copy');
    document.body.removeChild(area);
  } catch (err) {
    ok = false;
  }
  return ok;
}

function copyItem(text, label) {
  const value = String(text || '');
  if (!value) return;

  const done = function (ok) {
    notice(ok ? '已复制' + (label ? '：' + label : '') : '复制失败，请手动选中后按 Ctrl+C',
      ok ? 'ok' : 'bad');
  };

  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(value).then(function () { done(true); },
      function () { done(fallbackCopy(value)); });
    return;
  }
  done(fallbackCopy(value));
}

function copyAll() {
  const parts = [];
  // 3.0 起只有正文，不再拼标题
  const caption = el.copyCaption.textContent.trim();
  const chips = el.copyTags.querySelectorAll('.tag-chip');
  const tags = Array.prototype.map.call(chips, function (chip) {
    return chip.textContent.trim();
  }).filter(Boolean);

  if (caption) parts.push(caption);
  if (tags.length) parts.push(tags.join(' '));
  if (!parts.length) {
    notice('还没有可复制的文案', 'warn');
    return;
  }
  copyItem(parts.join('\n\n'), '整条文案');
}

async function regenerateCopy() {
  const path = State.activeCopyPath || (State.copyLast ? State.copyLast.path : '');
  if (!path) {
    notice('还没有生成过文案', 'warn');
    return;
  }
  const archived = State.copyResults[path];
  const mode = archived?.mode||State.copyLast?.mode||'frames';
  await generateCopy(path, mode, true);
}

// 换一条：复用视觉缓存，只让写作模型重写一段
async function rewriteCopy() {
  if(!copyReady())return openSettings();
  const path = State.activeCopyPath || (State.copyLast ? State.copyLast.path : '');
  if (!path) {
    notice('先生成一条文案再换', 'warn');
    return;
  }
  const archived = State.copyResults[path];
  const mode = archived && archived.mode ? archived.mode : 'frames';

  if(State.copyBusyPath||State.changing)return;
  State.changing=true;
  el.regen.disabled=el.rewrite.disabled = true;
  const originalLabel = el.rewrite.textContent;
  el.rewrite.textContent = '换一条中…';

  try {
    const pool = archived?.data?.pool;
    if (pool && pool.batchId) {
      const got = await fetchVariantItems(pool.batchId, VARIANT_VIEW);
      if (got.expired || State.copyResults[path]!==archived || State.activeCopyPath!==path) return;

      if (got.items.length) {
        const poolState = poolFromItems(got.items, got.batchId || pool.batchId,
          got.replenishing, got.revision || pool.revision);
        poolState.total = Number(pool.total) || 5;
        const prev = State.copyResults[path];
        poolState.original = prev && prev.data ? prev.data.original : null;
        storePoolResult(path, mode, got.items, poolState);
        setCopyStatus('', '');
        showCopyResult(path);
        notice(got.replenishing ? '已换一条（后台补货中）' : '已换一条', 'ok');
        return;
      }

      if (got.waiting) {
        setCopyStatus('下一批还在生成，稍等一下再点「换一条」', 'warn');
        notice('下一批还在生成，稍后再点', 'warn');
        return;
      }

      // 当前素材的池失效时，回退到单条 rewrite。
      setCopyStatus('', '');
    }

    const data = await api('POST', '/api/copy/rewrite', {
      path: path, mode: mode, lang: 'en',
    });
    if (data.expired||State.copyResults[path]!==archived||State.activeCopyPath!==path) return;
    if (!data.ok) {
      notice('换一条失败：' + String(data.error || '未知原因'), 'bad');
      return;
    }
    if (!data.result || typeof data.result !== 'object') {
      notice('换一条失败：模型返回格式不符', 'bad');
      return;
    }

    const usedMode = String(data.mode || mode);
    const prev = State.copyResults[path];
    State.copyResults[path] = {
      data: {
        ok: true,
        result: data.result,
        original: data.original || (prev && prev.data ? prev.data.original : null) || null,
        cached: data.cached === true,
        mode: usedMode,
        note: null,
      },
      mode: usedMode,
    };
    showCopyResult(path);
    notice('已换一条文案', 'ok');
  } finally {
    el.rewrite.textContent = originalLabel || '换一条';
    State.changing=false;
    el.regen.disabled=el.rewrite.disabled=State.expired||!State.activeCopyPath||!!State.copyBusyPath;
  }
}

// ===== 事件绑定 =====
function toggleAdvanced() {
  const opened = el.advPanel.classList.contains('hidden');
  el.advPanel.classList.toggle('hidden', !opened);
  el.advBtn.textContent = opened ? '高级设置 ▾' : '高级设置 ▸';
  el.advBtn.setAttribute('aria-expanded', opened ? 'true' : 'false');
}

async function toggleHistory() {
  const opened = el.histWrap.classList.contains('hidden');
  el.histWrap.classList.toggle('hidden', !opened);
  el.histBtn.textContent = opened ? '最近处理 ▾' : '最近处理 ▸';
  el.histBtn.setAttribute('aria-expanded', opened ? 'true' : 'false');
  if (opened) await loadHistory();
}

function bindEvents() {
  el.pickInput.addEventListener('click', function () { pickFolder('input'); });
  el.pickOutput.addEventListener('click', function () { pickFolder('output'); });

  el.addFiles.addEventListener('click', function () {
    byID('manualFiles').click();
  });

  el.recursive.addEventListener('change', async function () {
    State.recursive = el.recursive.checked;
    if (State.inputDir) await scan(State.inputDir);
  });

  el.account.addEventListener('change', function () {
    if (currentProfileMode() === 'custom'){
      fillAdvancedFromProfile();
      if(el.advPanel.classList.contains('hidden'))toggleAdvanced();
    }else{
      for(const field of [el.advCrf])field.value='';
    }
  });

  el.advBtn.addEventListener('click', toggleAdvanced);
  el.start.addEventListener('click', startBatch);
  el.cancel.addEventListener('click', cancelBatch);
  el.histBtn.addEventListener('click', toggleHistory);

  el.setBtn.addEventListener('click', function () { toggleSettings(); });
  el.copyAll.addEventListener('click', copyAll);
  el.regen.addEventListener('click', regenerateCopy);
  el.copyOrig.addEventListener('click', copyOriginal);
  el.selOrigBtn.addEventListener('click', function () { copySelectedTags('orig'); });
  el.selCopyBtn.addEventListener('click', function () { copySelectedTags('copy'); });
  el.transSelect.addEventListener('change', function () {
    const target = String(el.transSelect.value || '');
    if (!TRANS_BY_CODE[target]) return;
    State.copyTransTarget = target;
    const path = State.activeCopyPath;
    const item = State.copyResults[path];
    if (item && item.data) {
      item.data.translations = null;
      renderTranslation(item, path);
    }
  });
  el.copyTrans.addEventListener('click', copyTranslation);
  el.transRetry.addEventListener('click', function () {
    if(!providerInfo('deepseek')?.has_key)return openSettings();
    const path = State.activeCopyPath;
    const item = State.copyResults[path];
    if (item && item.data) {
      item.data.translations = null;
      renderTranslation(item, path);
    }
  });
  el.batchCopy.addEventListener('click', toggleBatchCopy);
  byID('setupForCopy').addEventListener('click',openSettings);

  el.dlBtn.addEventListener('click', function () { toggleDownloadPanel(); });
  el.dlRun.addEventListener('click', submitDownloads);
  el.dlTest.addEventListener('click',checkDownloadChannel);
  el.autoBtn.addEventListener('click', submitAutoFlow);
  el.saveProfile.addEventListener('click', saveProcessProfile);
  el.rewrite.addEventListener('click', rewriteCopy);
  ['dragenter', 'dragover'].forEach(function (name) {
    el.dropzone.addEventListener(name, function (event) {
      event.preventDefault();
      el.dropzone.classList.add('over');
    });
  });

  ['dragleave', 'dragend'].forEach(function (name) {
    el.dropzone.addEventListener(name, function () {
      el.dropzone.classList.remove('over');
    });
  });

  el.dropzone.addEventListener('drop', function (event) {
    event.preventDefault();
    el.dropzone.classList.remove('over');
    void appendFiles(event.dataTransfer.files);
  });

  window.addEventListener('dragover', function (event) {
    event.preventDefault();
  });
  window.addEventListener('drop', function (event) {
    event.preventDefault();
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (State.pollingId) {
        stopPolling();
        State.paused = true;
      }
    } else if (State.paused) {
      State.paused = false;
      if (State.wantPolling) startPolling();
    }
  });
}

// ===== 初始化 =====
async function adoptRunning() {
  const data = await api('GET', '/api/jobs');
  if (!data.ok) return;

  State.jobs = Array.isArray(data.jobs) ? data.jobs : [];
  renderJobs({
    jobs: State.jobs,
    busy: !!data.busy,
    queue_len: Number(data.queue_len) || 0,
  });

  if (!State.busy) return;

  State.batchIds = State.jobs.map(function (job) { return job.id; });
  State.finishHandled = false;
  startPolling();
  notice('检测到正在处理的任务，已接上进度', 'ok');
}

async function init() {
  bindEvents();
  setupEmbedded();
  if(!embedded)startMeteorShower();
  renderFiles();
  renderStats();
  refreshStart();
  updateTagButtons();

  // 读不到令牌 = 页面已过期：不初始化业务，只留「刷新」
  if (!API_TOKEN) {
    markExpired();
    return;
  }

  const data = await api('GET', '/api/state');
  if (data.expired) {
    markExpired();
    return;
  }
  if (!data.ok) {
    notice('连接本地服务失败：' + (data.error || '未知原因'), 'bad');
    return;
  }

  const defaults = data.defaults && typeof data.defaults === 'object' ? data.defaults : {};

  // 3.0 起不再有账号概念：处理方式由 /api/process/settings 回填，
  // 这里不再写 #sel-account，避免把旧 a/b/c 值塞进新下拉
  State.recursive = !!defaults.recursive;
  el.recursive.checked = State.recursive;

  // 启动时不恢复上次素材目录、也不扫描：否则昨天的视频会被整目录扫进列表，
  // 跨天越积越多。素材列表每次从 0 开始，只有本次手动选目录或一键产出才加入。
  State.inputDir = '';
  State.outputDir = String(data.last_output || '');

  renderStats();
  refreshStart();

  el.footer.textContent = '本机服务 ' + data.host + ':' + data.port +
    ' · Python ' + data.python + ' · 工作线程 ' + data.workers +
    ' · 优化全程在本机；生成文案时会把关键帧发到模型网关';

  await adoptRunning();
  loadHistory();
  await loadCopySettings();
  await loadDownloadSettings();
  await loadProcessSettings();
  loadDownloads();
  await resumeBatchCopy();
}


const embedded=window.parent!==window && location.search==='?inside=1';
const byID=k=>document.getElementById(k);
function moveTo(section){
 if(embedded)parent.routeTD(section);
 else byID(section+'-card')?.scrollIntoView({block:'start'});
}
function setPanelName(section){
 if(!embedded)return;
 const allowed=['dl','src','proc','copy','hist'];
 if(!allowed.includes(section))return;
 if(el.notice.classList.contains('ok')&&!State.wantPolling)notice('','');
 for(const k of allowed)byID(k+'-card').classList.toggle('inactiveTab',k!==section);
 if(section==='hist'){
    if(el.histWrap.classList.contains('hidden'))void toggleHistory();else void loadHistory();
 }
 if(section==='proc')renderStats();
 if(section==='copy')renderArchive();
 if(section==='src'&&State.batchIds.length)void pollOnce();
 document.scrollingElement.scrollTop=0;
}
function manualContext(){
 const path=State.activeCopyPath,item=State.copyResults[path],data=item?.data;
 return {english:data?.result?.caption||'',translated:translationItem(item,State.copyTransTarget)?.caption||'',language:State.copyTransTarget,mode:item?.mode||'',progress:State.wantPolling?'处理中':'',status:State.busy?'running':''};
}
function manualAction(text,action,primary=false){
 const b=document.createElement('button');b.type='button';b.className=primary?'btn primary':'btn tiny secondary';
 b.textContent=text;
 b.addEventListener('click',async()=>{
   if(b.disabled)return;b.disabled=true;
   try{await action()}catch(e){notice(e.message,'bad')}finally{b.disabled=false}
 });
 return b
}
function handoverActions(box,out,original=''){
 if(!out||!embedded)return;
 const transfer=async purpose=>{
   const result=await api('POST','/api/work/manual/film',{output:out});
   if(!result.ok)throw Error(result.error||'请检查成品路径。');
   const source=State.copyResults[out]||State.copyResults[original],caption=source?.data?.result?.caption||'';
   const translated=translationItem(source,State.copyTransTarget)?.caption||'';
   await parent.acceptManualFilm(purpose,result.value.path,baseName(out),caption,translated);
 };
 box.append(manualAction('下载成品',()=>transfer('download')));
  if(parent.canTD())box.append(manualAction('转入制作',()=>transfer('studio')));
}
async function appendFiles(list){
 const files=Array.from(list||[]);
 if(State.importing||!files.length)return;
 State.importing=true;
 const errors=[];let added=0;
 el.pickInput.disabled=el.addFiles.disabled=true;refreshStart();
 try{
  for(const [i,file] of files.entries()){
   if(!/\.(?:mp4|m4v|mkv|avi|webm|mov)$/i.test(file.name)||!file.size||file.size>4294967296){errors.push(file.name+' 格式或大小不符');continue}
   notice(`正在导入 ${i+1} / ${files.length}　${file.name}`,'');
   try{
    const res=await fetch(API_BASE+'/api/upload?inspect=1&name='+encodeURIComponent(file.name),{
     method:'PUT',headers:{'X-Api-Token':API_TOKEN,'Content-Type':'application/octet-stream'},body:file});
    const item=await res.json();
    if(!res.ok||!item.ok||!item.path)throw Error(item.error||'文件导入失败');
    if(!(item.width&&item.height))throw Error('无法识别视频画面');
    State.files.push({...item,name:file.name,selected:true});added++;
   }catch(e){errors.push(file.name+' '+e.message)}
  }
 }finally{
  State.importing=false;el.addFiles.disabled=el.pickInput.disabled=false;
  renderFiles();renderStats();refreshStart();renderJobs({jobs:State.jobs,busy:State.busy});
 }
 const fail=errors.length?`，${errors.length} 条失败。${errors.slice(0,3).join('、')}`:'';
 notice('已添加 '+added+' 条视频'+fail,errors.length?'warn':'ok');
}
function setupEmbedded(){
 const input=byID('manualFiles');
 input.onchange=()=>{void appendFiles(input.files);input.value=''};
 for(const id of ['dlSeeCopy','srcSeeCopy'])byID(id).onclick=()=>moveTo('copy');
 el.copyOrig.disabled=el.copyAll.disabled=el.regen.disabled=el.rewrite.disabled=true;
 byID('batchNext').onclick=()=>moveTo('proc');
 byID('seeOutput').onclick=()=>moveTo('hist');
 for(const field of [el.advCrf])field.addEventListener('input',()=>{el.account.value='custom'});
 byID('toMaterials').onclick=()=>moveTo('src');
 byID('toFiles').onclick=()=>moveTo('src');
 byID('openOutput').onclick=()=>openFolder(State.outputDir);
 byID('returnSource').onclick=()=>moveTo('src');
 byID('chinese').onclick=()=>{
   const button=byID('chinese'),select=el.transSelect;
   const extra=select.querySelector('optgroup');
   if(extra){
    if(['zh-TW','zh-CN'].includes(State.copyTransTarget)){
      select.value='yue';select.dispatchEvent(new Event('change'));
    }
    extra.remove();button.textContent='更多中文';button.setAttribute('aria-expanded','false');
   }else{
     const group=document.createElement('optgroup');group.label='原版中文译文';
     for(const [value,label] of TRANS_LANGS.slice(LANGS.length))group.append(new Option(label,value));
     select.append(group);button.textContent='收起中文';button.setAttribute('aria-expanded','true');select.focus();
   }
 };
 if(!embedded)return;
 document.body.classList.add('inside');
  if(!parent.boss()){
    for(const n of [el.pickInput,byID('chk-recursive').closest('label')])n.style.display='none';
    byID('sec-src-title').nextElementSibling.textContent='添加本地视频后可批量写文案或优化。成品保存到个人目录。';
  }
 byID('manualSet').onclick=()=>openSettings();
 setPanelName(parent.tdSection());
}
window.classicTD={
 output(path){State.outputDir=path;renderStats();refreshStart()},
 jump:setPanelName,
 onlyDownload:async value=>{
   await initPromise;
   if(el.dlInput.value!==value||byID('dl-card').classList.contains('inactiveTab'))return;
   if(!dlReady()){notice('请到「更多设置」配置 TikHub，链接已保留。','warn');return}
   if(!State.outputDir){notice('请先选择输出目录，再点击下载。','warn');return}
   if(!el.dlRun.disabled)return submitDownloads()
 },
 busy:()=>!!(State.importing||State.copyBusyPath||State.batchCopy||State.autoFlow||State.wantPolling||State.dlTimer),
 context:manualContext,
 current:()=>State.activeCopyPath,
 reload:async()=>{await loadCopySettings();await loadDownloadSettings()},
 settings:openSettings
};

const initPromise=init().catch(function (err) {
  const message = err && err.message ? err.message : String(err);
  const where = err && err.stack ? String(err.stack).split('\n')[1] : '';
  try { document.title = 'JS-ERR: ' + message + ' ' + where; } catch (ignore) { }
  try { notice('页面脚本出错：' + message + ' ' + where, 'bad'); } catch (ignore) { }
});






