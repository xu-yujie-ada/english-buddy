(function () {
  'use strict';
  var LIB = window.LIBRARY;
  var BASE = LIB.cards;
  var customCards = [], CARDS = [], IMGCARDS = [], BYID = {}, newHint = 0;
  var THEMES = {};
  LIB.themes.forEach(function (t) { THEMES[t.id] = t; });
  function rebuildCards() {
    CARDS = BASE.concat(customCards);
    IMGCARDS = CARDS.filter(function (c) { return !!c.image; });
    BYID = {};
    CARDS.forEach(function (c) { BYID[c.id] = c; });
  }
  rebuildCards();

  var KEY = 'eb_progress_v1', PKEY = 'eb_parent_v1';
  function d2s(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  var TODAY = d2s(new Date());
  function addDays(n) { var d = new Date(); d.setDate(d.getDate() + n); return d2s(d); }
  function dayKey(n) { return d2s(new Date(Date.now() + n * 86400000)); }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function load(k, def) { try { return JSON.parse(localStorage.getItem(k)) || def(); } catch (e) { return def(); } }
  function defaults() { return { demo: '演示账号', cards: {}, days: {}, settings: { size: 8, gaps: [1, 3, 7] } }; }
  function pdefaults() { return { papers: [], materials: [], remindDismissed: '' }; }
  var S = load(KEY, defaults), P = load(PKEY, pdefaults);
  if (!S.cards) S.cards = {}; if (!S.days) S.days = {};
  if (!S.settings) S.settings = { size: 8, gaps: [1, 3, 7] };
  if (!S.settings.gaps) S.settings.gaps = [1, 3, 7];
  if (!P.papers) P.papers = []; if (!P.materials) P.materials = [];
  function saveS() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} if (window.EBSync) EBSync.mark({ progress: S }); }
  function saveP() { try { localStorage.setItem(PKEY, JSON.stringify(P)); } catch (e) {} if (window.EBSync) EBSync.mark({ parent: P }); }
  function cs(id) { return S.cards[id] || { due: TODAY, streak: 0, ok: 0, fail: 0, last: '' }; }

  function say(text, lang, rate) {
    if (!window.speechSynthesis) return;
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = lang || 'en-US'; u.rate = rate || 0.85; u.pitch = 1.05;
      speechSynthesis.speak(u);
    } catch (e) {}
  }
  function guide(text) { say(text, 'zh-CN', 0.9); }
  var $ = function (id) { return document.getElementById(id); };
  function show(id) {
    ['viewHome', 'viewPlay', 'viewFinish', 'viewParentApp'].forEach(function (v) { $(v).classList.toggle('active', v === id); });
  }

  /* ================= child side ================= */
  function priority(c) {
    var st = cs(c.id);
    if (st.fail > 0 && st.due <= TODAY) return 3;
    if (st.streak < 2 && st.due <= TODAY) return 2;
    return 1;
  }
  function pickSession() {
    var size = S.settings.size;
    var buckets = { 3: [], 2: [], 1: [] };
    CARDS.forEach(function (c) { buckets[priority(c)].push(c); });
    Object.keys(buckets).forEach(function (k) { shuffle(buckets[k]); });
    var list = buckets[3].concat(buckets[2], buckets[1]).slice(0, size);
    var needListen = Math.min(3, Math.floor(list.length / 3));
    var imgIn = list.filter(function (c) { return !!c.image; }).length;
    if (imgIn < needListen) {
      var extras = shuffle(IMGCARDS.filter(function (c) { return list.indexOf(c) < 0; }));
      for (var i = 0; i < extras.length && imgIn < needListen; i++) {
        var at = -1;
        for (var j = list.length - 1; j >= 0; j--) { if (!list[j].image) { at = j; break; } }
        if (at < 0) break;
        list[at] = extras[i]; imgIn++;
      }
    }
    return shuffle(list).map(function (c, i) {
      return { card: c, mode: c.type === 'sentence' ? 'speak-sentence' : (c.image && i % 3 === 0 ? 'listen' : 'speak-word') };
    });
  }
  function activePaper() {
    for (var i = 0; i < P.papers.length; i++) { if (P.papers[i].next && !P.papers[i].done) return P.papers[i]; }
    return null;
  }
  var session = [], idx = 0, todayStart = 0, activePaperId = null;
  function startSession() {
    var p = activePaper();
    if (p && p.cardIds && p.cardIds.length) {
      session = p.cardIds.map(function (id, i) { return { card: BYID[id], mode: (p.modes || [])[i] || 'speak-word' }; })
        .filter(function (x) { return !!x.card; });
      activePaperId = session.length ? p.id : null;
    } else { session = pickSession(); activePaperId = null; }
    idx = 0;
    todayStart = S.days[TODAY] ? S.days[TODAY].ok : 0;
    if (!session.length) { guide('今天的内容都练过啦'); return; }
    show('viewPlay'); render();
  }
  function dotsHtml() {
    return session.map(function (_, i) { return '<i class="' + (i < idx ? 'on' : i === idx ? 'now' : '') + '"></i>'; }).join('');
  }
  function placeholder(c) {
    var col = (THEMES[c.theme] || {}).color || 'teal';
    return '<div class="placeholder" style="background:var(--' + col + ')"><b>' +
      (c.en.trim()[0] || 'A').toUpperCase() + '</b><span>' + c.en + '</span></div>';
  }
  function cardVisual(c) { return c.image ? '<img src="' + c.image + '" alt="">' : placeholder(c); }
  function render() {
    if (idx >= session.length) { finish(); return; }
    var q = session[idx];
    $('dots').innerHTML = dotsHtml();
    stopRec(true);
    if (q.mode === 'listen') renderListen(q.card); else renderSpeak(q.card, q.mode);
  }
  function footReplay(en) {
    $('playFoot').innerHTML = '<button class="icon-btn" id="btnReplay"><span class="spk"></span></button>';
    $('btnReplay').onclick = function () { say(en, 'en-US'); };
  }
  function renderListen(c) {
    var opts = [{ image: c.image, right: true }];
    shuffle(IMGCARDS.filter(function (x) { return x.image !== c.image; })).slice(0, 3)
      .forEach(function (x) { opts.push({ image: x.image, right: false }); });
    shuffle(opts);
    $('playBody').innerHTML =
      '<div class="q-tag">听一听 · 点一点</div><div class="q-prompt">' + (c.zh || '点出你听到的') + '</div>' +
      '<div class="q-grid">' + opts.map(function (o, i) {
        return '<button class="opt" data-i="' + i + '"><img src="' + o.image + '" alt=""></button>';
      }).join('') + '</div><div class="feedback" id="fb"></div>';
    footReplay(c.en);
    say(c.en, 'en-US');
    var tries = 0, done = false;
    Array.prototype.forEach.call(document.querySelectorAll('.opt'), function (btn) {
      btn.onclick = function () {
        if (done) return;
        var o = opts[+btn.dataset.i];
        if (o.right) {
          done = true; btn.classList.add('right');
          $('fb').textContent = tries ? '这次对啦' : '对啦';
          record(c, true); setTimeout(next, 800);
        } else {
          tries++; btn.classList.add('wrong'); $('fb').textContent = '再听一次';
          say(c.en, 'en-US', 0.75);
          if (tries >= 2) { done = true; record(c, false); setTimeout(next, 900); }
        }
      };
    });
  }
  function renderSpeak(c, mode) {
    var isSentence = mode === 'speak-sentence';
    $('playBody').innerHTML =
      '<div class="q-tag">' + (isSentence ? '跟着读一句' : '看图说一说') + '</div>' +
      '<div class="hero-card">' + cardVisual(c) + '</div>' +
      '<div class="sentence-hint">' + (c.zh || (isSentence ? c.en : '')) + '</div>' +
      '<button class="rec-btn" id="btnRec"><span class="mic"></span></button>' +
      '<div class="rec-cap" id="recCap">点一下，说给它听</div><div id="audioBox"></div>' +
      '<div class="feedback" id="fb"></div>';
    $('playFoot').innerHTML =
      '<button class="icon-btn" id="btnReplay"><span class="spk"></span></button>' +
      '<button class="act-btn ghost" id="btnAgainOne">再听一遍</button>' +
      '<button class="act-btn" id="btnGot">我会说啦</button>';
    say(c.en, 'en-US');
    var replays = 0;
    $('btnReplay').onclick = function () { replays++; say(c.en, 'en-US', 0.8); };
    $('btnAgainOne').onclick = function () {
      replays++; say(c.en, 'en-US', 0.75);
      $('fb').textContent = '慢慢来，再听一次';
      if (replays >= 2) { record(c, false); $('fb').textContent = '没关系，明天再练'; setTimeout(next, 900); }
    };
    $('btnGot').onclick = function () { record(c, true); $('fb').textContent = '真棒'; setTimeout(next, 650); };
    $('btnRec').onclick = toggleRec;
  }
  var rec = null, recStream = null, chunks = [], recUrl = null;
  function stopRec(silent) {
    try { if (rec && rec.state === 'recording') rec.stop(); } catch (e) {}
    if (recStream) { recStream.getTracks().forEach(function (t) { t.stop(); }); recStream = null; }
    if (!silent && $('btnRec')) $('btnRec').classList.remove('recording');
  }
  function toggleRec() {
    if (rec && rec.state === 'recording') { rec.stop(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      $('recCap').textContent = '这里不能录音，跟着读一遍就好'; return;
    }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      recStream = stream; chunks = []; rec = new MediaRecorder(stream);
      rec.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        $('btnRec').classList.remove('recording');
        if (recStream) { recStream.getTracks().forEach(function (t) { t.stop(); }); recStream = null; }
        if (!chunks.length) return;
        if (recUrl) URL.revokeObjectURL(recUrl);
        recUrl = URL.createObjectURL(new Blob(chunks, { type: chunks[0].type || 'audio/webm' }));
        $('audioBox').innerHTML = '<audio controls src="' + recUrl + '"></audio>';
        $('recCap').textContent = '听听自己说的'; $('fb').textContent = '说完啦，听听看';
      };
      rec.start(); $('btnRec').classList.add('recording'); $('recCap').textContent = '在说啦 · 再点一下结束';
    }).catch(function () { $('recCap').textContent = '这里不能录音，跟着读一遍就好'; });
  }
  function record(c, ok) {
    var st = cs(c.id), g = S.settings.gaps || [1, 3, 7];
    if (!S.days[TODAY]) S.days[TODAY] = { done: 0, ok: 0 };
    S.days[TODAY].done++;
    if (ok) {
      st.ok++; st.streak++;
      st.due = addDays(st.streak === 1 ? (g[1] || 3) : st.streak === 2 ? (g[2] || 7) : 14);
      S.days[TODAY].ok++;
    } else { st.fail++; st.streak = 0; st.due = addDays(g[0] || 1); }
    st.last = TODAY; S.cards[c.id] = st; saveS();
    if (activePaperId) {
      var p = P.papers.filter(function (x) { return x.id === activePaperId; })[0];
      if (p) { if (!p.results) p.results = {}; p.results[c.id] = { ok: ok, at: TODAY }; saveP(); }
    }
  }
  function next() { idx++; render(); }
  function finish() {
    var gained = (S.days[TODAY] ? S.days[TODAY].ok : 0) - todayStart;
    $('finishStat').innerHTML = '今天练了 ' + session.length + ' 张 · 能说出 ' + Math.max(gained, 0) + ' 个<br>' +
      (activePaperId ? '这套卷子完成啦' : '说不上来的，明天会再来找你');
    if (activePaperId) {
      P.papers.forEach(function (p) { if (p.id === activePaperId) { p.done = true; p.next = false; p.doneAt = TODAY; } });
      saveP();
    }
    var v = LIB.videos[Math.floor(Math.random() * LIB.videos.length)];
    if (v) $('rewardVideo').src = v.path;
    show('viewFinish'); guide('练完啦，听一小段吧');
  }
  function speakable() { return Object.keys(S.cards).filter(function (k) { return S.cards[k].streak >= 1; }).length; }
  function refreshHome() {
    $('heroNum').textContent = speakable();
    $('homeSub').textContent = '今天约 6 分钟 · ' + S.settings.size + ' 张卡';
    var p = activePaper();
    $('homeFoot').textContent = p ? '下一组：' + p.name + '（' + p.cardIds.length + ' 张）' :
      (newHint ? '共享空间已同步 · 新内容 ' + newHint + ' 张' : '打开就能练，随时可以停');
  }

  /* ================= parent: input ================= */
  function guessTheme(name) {
    var n = (name || '').toLowerCase();
    if (/water/.test(n)) return 'water';
    if (/earth/.test(n)) return 'earth';
    if (/covering|animal.*skin|scale/.test(n)) return 'coverings';
    if (/ear/.test(n)) return 'ears';
    if (/forest|path/.test(n)) return 'forest';
    if (/family|mom|dad/.test(n)) return 'family';
    if (/room|house/.test(n)) return 'rooms';
    if (/letter|\bii\b|kindergarten/.test(n)) return 'letter-i';
    return '';
  }
  function kindOf(name) {
    var e = (name.split('.').pop() || '').toLowerCase();
    return e === 'pdf' ? 'PDF' : e === 'pptx' ? 'PPT' : e === 'mp4' ? '视频' : e.toUpperCase();
  }
  function previewCards(theme) {
    var pool = theme ? CARDS.filter(function (c) { return c.theme === theme; }) : CARDS;
    if (!pool.length) pool = CARDS;
    return shuffle(pool.slice()).slice(0, 5).map(function (c) { return { en: c.en, zh: c.zh, type: c.type }; });
  }
  function renderMaterials() {
    $('materialList').innerHTML = P.materials.length ? P.materials.slice().reverse().map(function (m) {
      var t = m.theme ? (THEMES[m.theme] || {}).name : '待归类';
      return '<div class="mat"><div class="r1"><b>' + m.name + '</b><span class="tag ' + (m.theme ? '' : 'gray') + '">' + t + '</span></div>' +
        '<div class="r2">' + m.kind + ' · ' + (m.size / 1024 / 1024).toFixed(1) + ' MB · ' + m.at + '</div></div>';
    }).join('') : '<p class="note">还没有上传素材。</p>';
    $('srcLine').innerHTML = '现有词库 ' + CARDS.length + ' 张卡（' +
      CARDS.filter(function (c) { return c.type === 'word'; }).length + ' 词 / ' +
      CARDS.filter(function (c) { return c.type === 'sentence'; }).length + ' 句） · ' +
      IMGCARDS.length + ' 张绘本图 · ' + LIB.videos.length + ' 段视频 · ' + LIB.themes.length + ' 个主题' +
      '<br>共享新增 ' + customCards.length + ' 张 · ' + (window.EBSync && EBSync.isOnline() ? '已连上共享空间，两端同步' : '本机模式');
  }
  function renderPreview() {
    var m = P.materials[P.materials.length - 1];
    if (!m) { $('previewBox').innerHTML = '<p class="note">还没有上传素材。</p>'; return; }
    var t = m.theme ? (THEMES[m.theme] || {}).name : '通用';
    $('previewBox').innerHTML = '<div class="pv-title">' + m.name + ' · 主题「' + t + '」· 预计可提取：</div>' +
      '<div class="pv-items">' + (m.preview || []).map(function (x) {
        return '<div class="pv-item">' + x.en + '<span>' + (x.zh || (x.type === 'sentence' ? '句子' : '词')) + '</span></div>';
      }).join('') + '</div>' +
      '<p class="note" style="margin:10px 0 0">这些词句已写进共享词库，孩子端几秒内自动看到；深度解析仍可重跑 tools/parse_materials.py。</p>';
  }
  /* 共享词库：父母端录入的内容会推到服务端，孩子端轮询后立即可练 */
  function addCustomCard(x, source, theme) {
    var en = (x.en || '').trim(); if (!en) return null;
    var remote = (window.EBSync && EBSync.snapshot().customCards) || [];
    var dup = customCards.concat(remote).some(function (c) { return c.en.toLowerCase() === en.toLowerCase(); }) ||
      BASE.some(function (c) { return c.en.toLowerCase() === en.toLowerCase(); });
    if (dup) return null;
    var isSentence = /\s/.test(en) || /[?.!]$/.test(en);
    var c = {
      id: 'u' + Date.now().toString(36) + Math.floor(Math.random() * 100000).toString(36),
      en: en, zh: x.zh || '', type: isSentence ? 'sentence' : 'word',
      theme: theme || 'custom', image: null, custom: true, source: source || '手动录入'
    };
    customCards.push(c);
    return c;
  }
  function pushCustom(text) {
    rebuildCards();
    if (window.EBSync) EBSync.mark({ customCards: customCards, event: { type: 'content', by: 'parent', text: text || '父母端更新了共享词库' } });
    renderPaperForm();
  }
  $('btnUpload').onclick = function () { $('fileUpload').click(); };
  $('fileUpload').onchange = function (e) {
    var fs = Array.prototype.slice.call(e.target.files || []);
    if (!fs.length) return;
    var added = 0;
    fs.forEach(function (f) {
      var th = guessTheme(f.name), pv = previewCards(th);
      P.materials.push({ name: f.name, kind: kindOf(f.name), size: f.size, at: TODAY, theme: th, preview: pv });
      pv.forEach(function (x) { if (addCustomCard(x, f.name, th)) added++; });
    });
    saveP(); pushCustom('父母上传了 ' + fs.length + ' 份素材，新增 ' + added + ' 张卡');
    renderMaterials(); renderPreview();
    $('uploadState').textContent = '已登记 ' + fs.length + ' 个文件、' + added + ' 张卡已同步，孩子端几秒内可见';
    e.target.value = '';
  };
  $('btnAddCustom').onclick = function () {
    var raw = ($('customInput').value || '').trim();
    if (!raw) { $('customState').textContent = '先写点词句吧'; return; }
    var n = 0;
    raw.split(/\r?\n/).forEach(function (line) {
      var parts = line.split('|');
      if (addCustomCard({ en: (parts[0] || '').trim(), zh: (parts[1] || '').trim() }, '手动录入', 'custom')) n++;
    });
    $('customInput').value = '';
    if (n) pushCustom('父母录入了 ' + n + ' 条词句');
    renderMaterials();
    $('customState').textContent = n ? '已添加 ' + n + ' 张并同步，孩子端几秒内可见' : '这些词句已经在词库里了';
  };

  /* ================= parent: papers ================= */
  var sel = { themes: [], size: 8, mix: 'balance' };
  var MIXES = [{ k: 'balance', name: '均衡' }, { k: 'listen', name: '多听音' }, { k: 'speak', name: '多开口' }];
  function segHtml(items, cur, key) {
    return items.map(function (it) {
      var v = it.v !== undefined ? it.v : it, n = it.n !== undefined ? it.n : it;
      return '<button class="' + (String(cur) === String(v) ? 'on' : '') + '" data-' + key + '="' + v + '">' + n + '</button>';
    }).join('');
  }
  function renderPaperForm() {
    var themes = LIB.themes.slice();
    if (customCards.length) themes.push({ id: '__custom', name: '新录入 ' + customCards.length });
    $('themeChips').innerHTML = themes.map(function (t) {
      return '<button class="chip ' + (sel.themes.indexOf(t.id) >= 0 ? 'on' : '') + '" data-theme="' + t.id + '">' + t.name + '</button>';
    }).join('');
    $('sizeSeg').innerHTML = segHtml([6, 8, 10, 12], sel.size, 'size');
    $('mixSeg').innerHTML = segHtml(MIXES.map(function (m) { return { v: m.k, n: m.name }; }), sel.mix, 'mix');
  }
  function mixCounts(k, n) {
    var r = k === 'listen' ? [0.5, 0.2, 0.3] : k === 'speak' ? [0.2, 0.35, 0.45] : [0.34, 0.33, 0.33];
    var a = Math.round(n * r[0]), b = Math.round(n * r[1]);
    return { listen: a, 'speak-word': b, 'speak-sentence': n - a - b };
  }
  function rankCards(pool) {
    return pool.slice().sort(function (x, y) {
      var a = cs(x.id), b = cs(y.id);
      return (b.fail - a.fail) || ((a.due <= TODAY ? 0 : 1) - (b.due <= TODAY ? 0 : 1)) || (Math.random() - 0.5);
    });
  }
  function makePaper(o) {
    var size = o.size || S.settings.size;
    var need = mixCounts(o.mix || sel.mix, size);
    var pool = o.weakOnly ? CARDS.filter(function (c) { return cs(c.id).fail > 0 && cs(c.id).streak === 0; }) :
      (sel.themes.length ? CARDS.filter(function (c) {
        return sel.themes.indexOf(c.theme) >= 0 || (sel.themes.indexOf('__custom') >= 0 && c.custom);
      }) : CARDS.slice());
    if (!pool.length) pool = CARDS.slice();
    var picked = [], used = {};
    ['listen', 'speak-word', 'speak-sentence'].forEach(function (mode) {
      var candidates = rankCards(pool.filter(function (c) {
        if (used[c.id]) return false;
        return mode === 'listen' ? !!c.image : mode === 'speak-word' ? c.type === 'word' : c.type === 'sentence';
      }));
      candidates.slice(0, need[mode]).forEach(function (c) { picked.push({ card: c, mode: mode }); used[c.id] = true; });
    });
    if (picked.length < size) {
      rankCards(pool.filter(function (c) { return !used[c.id]; })).slice(0, size - picked.length).forEach(function (c) {
        picked.push({ card: c, mode: c.type === 'sentence' ? 'speak-sentence' : (c.image ? 'listen' : 'speak-word') });
        used[c.id] = true;
      });
    }
    shuffle(picked);
    var p = {
      id: 'p' + Date.now(), name: o.name || ('练习卷 · ' + TODAY),
      themes: o.weakOnly ? [] : sel.themes.slice(), size: picked.length,
      mix: o.mix || sel.mix, cardIds: picked.map(function (x) { return x.card.id; }),
      modes: picked.map(function (x) { return x.mode; }),
      createdAt: TODAY, next: true, done: false, results: {}
    };
    P.papers.forEach(function (x) { x.next = false; });
    P.papers.unshift(p); saveP();
    renderPaperList(); refreshHome();
    return p;
  }
  function renderPaperList() {
    $('paperList').innerHTML = P.papers.length ? P.papers.map(function (p) {
      var st = p.done ? '已完成' : p.next ? '下一组' : '未启用';
      var cls = p.done ? 'gray' : '';
      return '<div class="paper"><div class="r1"><b>' + p.name + '</b><span class="tag ' + cls + '">' + st + '</span></div>' +
        '<div class="r2">' + p.size + ' 张 · ' + (p.themes.length ? p.themes.map(function (t) { return (THEMES[t] || {}).name || t; }).join('、') : '不会的内容') +
        ' · ' + (MIXES.filter(function (m) { return m.k === p.mix; })[0] || {}).name + ' · ' + p.createdAt + '</div>' +
        '<div class="paper-cards" id="pc_' + p.id + '" hidden>' + p.cardIds.map(function (id) {
          return '<i>' + ((BYID[id] || {}).en || id) + '</i>';
        }).join('') + '</div>' +
        '<div class="acts">' +
        (p.done ? '' : '<button class="mini ' + (p.next ? '' : 'go') + '" data-act="next" data-id="' + p.id + '">' + (p.next ? '已是下一组' : '设为下一组') + '</button>') +
        '<button class="mini" data-act="cards" data-id="' + p.id + '">看卡片</button>' +
        '<button class="mini del" data-act="del" data-id="' + p.id + '">删除</button></div></div>';
    }).join('') : '<p class="note">还没有卷子，选好主题和题量点上面的按钮生成。</p>';
  }
  $('themeChips').onclick = function (e) {
    var b = e.target.closest('[data-theme]'); if (!b) return;
    var t = b.dataset.theme, i = sel.themes.indexOf(t);
    if (i >= 0) sel.themes.splice(i, 1); else sel.themes.push(t);
    renderPaperForm();
  };
  $('sizeSeg').onclick = function (e) {
    var b = e.target.closest('[data-size]'); if (!b) return;
    sel.size = +b.dataset.size; renderPaperForm();
  };
  $('mixSeg').onclick = function (e) {
    var b = e.target.closest('[data-mix]'); if (!b) return;
    sel.mix = b.dataset.mix; renderPaperForm();
  };
  $('btnMakePaper').onclick = function () {
    var p = makePaper({});
    $('paperState').textContent = '已生成「' + p.name + '」' + p.size + ' 张，孩子端下一组就练它';
  };
  $('paperList').onclick = function (e) {
    var b = e.target.closest('[data-act]'); if (!b) return;
    var id = b.dataset.id, p = P.papers.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    if (b.dataset.act === 'cards') { var box = $('pc_' + id); if (box) box.hidden = !box.hidden; return; }
    if (b.dataset.act === 'next') {
      P.papers.forEach(function (x) { x.next = false; }); p.next = true; p.done = false;
      saveP(); renderPaperList(); refreshHome();
    }
    if (b.dataset.act === 'del') {
      P.papers = P.papers.filter(function (x) { return x.id !== id; });
      saveP(); renderPaperList(); refreshHome();
    }
  };

  /* ================= parent: board ================= */
  function weakCards() {
    return Object.keys(S.cards).map(function (k) { return { id: k, st: S.cards[k] }; })
      .filter(function (x) { return x.st.fail > 0 && x.st.streak === 0; })
      .sort(function (a, b) { return b.st.fail - a.st.fail; });
  }
  function refreshBoard() {
    var days = [], total = 0, week = 0;
    for (var i = 6; i >= 0; i--) {
      var k = dayKey(-i), d = S.days[k] || { done: 0, ok: 0 };
      days.push({ k: k, done: d.done }); total += d.done; if (d.done > 0) week++;
    }
    $('stToday').textContent = S.days[TODAY] ? S.days[TODAY].done : 0;
    $('stDays').textContent = week; $('stSpeak').textContent = speakable();
    var max = Math.max.apply(null, days.map(function (d) { return d.done; }).concat([1]));
    $('bars').innerHTML = days.map(function (d) {
      return '<div class="bar"><i class="' + (d.done ? 'has' : '') + '" style="height:' +
        Math.round(d.done / max * 66 + 4) + 'px"></i><span>' + d.k.slice(5) + '</span></div>';
    }).join('');
    var weak = weakCards().slice(0, 8);
    $('weakList').innerHTML = weak.length ? weak.map(function (x) {
      var c = BYID[x.id] || { en: x.id };
      return '<div class="weak"><span>' + c.en + (c.zh ? ' · ' + c.zh : '') + '</span>' +
        '<div class="acts"><button class="mini" data-mark="mastered" data-id="' + x.id + '">已掌握</button>' +
        '<button class="mini" data-mark="again" data-id="' + x.id + '">再练</button></div></div>';
    }).join('') : '<p class="note">暂时没有说不上来的内容，继续保持。</p>';
    $('paperDone').innerHTML = P.papers.filter(function (p) { return p.done; }).length ?
      P.papers.filter(function (p) { return p.done; }).map(function (p) {
        var n = Object.keys(p.results || {}).length;
        var ok = Object.keys(p.results || {}).filter(function (k) { return p.results[k].ok; }).length;
        return '<div class="pd"><b>' + p.name + '</b><span>' + ok + '/' + n + ' 说得出 · ' + (p.doneAt || '') + '</span></div>';
      }).join('') : '<p class="note">还没有完成的卷子。</p>';
    var rb = $('remindBar');
    if (!(S.days[TODAY] && S.days[TODAY].done) && P.remindDismissed !== TODAY) {
      rb.hidden = false;
      rb.innerHTML = '<span>今天还没练 · 可以去组卷页下发一组</span><button id="btnDismiss">今天先不提醒</button>';
      $('btnDismiss').onclick = function () { P.remindDismissed = TODAY; saveP(); refreshBoard(); };
    } else { rb.hidden = true; }
    $('setSize').innerHTML = segHtml([6, 8, 10, 12], S.settings.size, 'setsize');
    $('setGaps').innerHTML = segHtml([{ v: '1,3,7', n: '次日·3日·7日' }, { v: '1,2,5', n: '次日·2日·5日' }],
      (S.settings.gaps || []).join(','), 'setgaps');
    $('syncState').textContent = window.EBSync && EBSync.isOnline() ?
      '已连上共享空间 · 父母端与孩子端数据实时同步' : '本机模式 · 共享服务未连接';
  }
  $('weakList').onclick = function (e) {
    var b = e.target.closest('[data-mark]'); if (!b) return;
    var st = cs(b.dataset.id);
    if (b.dataset.mark === 'mastered') { st.streak = 3; st.ok++; st.due = addDays(14); }
    else { st.fail++; st.streak = 0; st.due = addDays((S.settings.gaps || [1])[0] || 1); }
    S.cards[b.dataset.id] = st; saveS(); refreshBoard(); refreshHome();
  };
  $('btnReview').onclick = function () {
    if (!weakCards().length) { $('reviewState').textContent = '没有需要复习的内容'; return; }
    var p = makePaper({ weakOnly: true, name: '复习卷 · ' + TODAY, mix: 'speak', size: Math.min(S.settings.size, weakCards().length) });
    $('reviewState').textContent = '已生成「' + p.name + '」' + p.size + ' 张并设为下一组';
  };
  $('setSize').onclick = function (e) {
    var b = e.target.closest('[data-setsize]'); if (!b) return;
    S.settings.size = +b.dataset.setsize; saveS(); refreshBoard(); refreshHome();
  };
  $('setGaps').onclick = function (e) {
    var b = e.target.closest('[data-setgaps]'); if (!b) return;
    S.settings.gaps = b.dataset.setgaps.split(',').map(Number); saveS(); refreshBoard();
  };

  /* ================= role switch & tabs ================= */
  function enterParent() {
    show('viewParentApp');
    $('topbarLabel').textContent = '父母端 · 共享空间';
    Array.prototype.forEach.call($('roleSwitch').children, function (b) { b.classList.toggle('on', b.dataset.role === 'parent'); });
    renderMaterials(); renderPreview(); renderPaperForm(); renderPaperList(); refreshBoard();
  }
  function enterChild() {
    show('viewHome');
    $('topbarLabel').textContent = '孩子端 · 共享空间';
    Array.prototype.forEach.call($('roleSwitch').children, function (b) { b.classList.toggle('on', b.dataset.role === 'child'); });
    refreshHome();
  }
  $('roleSwitch').onclick = function (e) {
    var b = e.target.closest('[data-role]'); if (!b) return;
    if (b.dataset.role === 'parent') enterParent(); else enterChild();
  };
  $('paTabs').onclick = function (e) {
    var b = e.target.closest('[data-page]'); if (!b) return;
    Array.prototype.forEach.call($('paTabs').children, function (x) { x.classList.toggle('on', x === b); });
    ['pageInput', 'pagePaper', 'pageBoard'].forEach(function (p) { $(p).classList.toggle('active', p === b.dataset.page); });
    if (b.dataset.page === 'pageBoard') refreshBoard();
    if (b.dataset.page === 'pagePaper') renderPaperList();
  };

  /* ================= export / import ================= */
  $('btnExport').onclick = function () {
    var blob = new Blob([JSON.stringify({ v: 2, progress: S, parent: P }, null, 1)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = '英语陪练-进度-' + TODAY + '.json'; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    $('syncState').textContent = '已导出进度与卷子，在另一台设备导入即可接着用';
  };
  $('btnImport').onclick = function () { $('fileImport').click(); };
  $('fileImport').onchange = function (e) {
    var f = e.target.files[0]; if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var d = JSON.parse(r.result);
        var ns = d.progress || d, np = d.parent;
        if (!ns.cards || !ns.days) throw new Error('bad');
        S = ns; if (!S.settings.gaps) S.settings.gaps = [1, 3, 7];
        if (np) P = np;
        saveS(); saveP(); refreshBoard(); refreshHome(); renderMaterials(); renderPreview(); renderPaperForm(); renderPaperList();
        $('syncState').textContent = '已导入进度，接着上次继续';
      } catch (err) { $('syncState').textContent = '这个文件不是进度文件'; }
    };
    r.readAsText(f); e.target.value = '';
  };

  /* ================= child events ================= */
  $('btnStart').onclick = function () { startSession(); };
  $('btnGuide').onclick = function () { guide('点一下绿色的圆按钮，我们开始练习'); };
  $('btnQuit').onclick = function () { stopRec(true); show('viewHome'); refreshHome(); };
  $('btnAgain').onclick = function () { startSession(); };
  $('btnHome').onclick = function () { $('rewardVideo').pause(); show('viewHome'); refreshHome(); };

  /* ================= online app: PC / mobile entries ================= */
  if (/[?&]view=pc/.test(location.search)) document.body.classList.add('pc-view');
  function entryUrl(pc) {
    var q = new URLSearchParams(location.search);
    if (pc) q.set('view', 'pc'); else q.delete('view');
    var s = q.toString();
    return location.pathname + (s ? '?' + s : '');
  }
  $('pcLinkPc').href = entryUrl(true);
  $('pcLinkMobile').href = entryUrl(false);
  $('pcChild').onclick = function () { enterChild(); };
  $('pcParent').onclick = function () { enterParent(); };

  /* ================= 共享空间：把服务端状态应用到两端 ================= */
  function applyRemote(st) {
    if (st.progress) {
      S = st.progress;
      if (!S.cards) S.cards = {}; if (!S.days) S.days = {};
      if (!S.settings) S.settings = { size: 8, gaps: [1, 3, 7] };
      if (!S.settings.gaps) S.settings.gaps = [1, 3, 7];
      try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
    }
    if (st.parent) {
      P = st.parent;
      if (!P.papers) P.papers = []; if (!P.materials) P.materials = [];
      try { localStorage.setItem(PKEY, JSON.stringify(P)); } catch (e) {}
    }
    var before = customCards.length;
    customCards = st.customCards || [];
    rebuildCards();
    if (customCards.length > before) {
      newHint = customCards.length - before;
      var bar = $('newBar');
      bar.hidden = false;
      bar.textContent = '新内容到了 · 父母端加了 ' + newHint + ' 张卡，点开始就能练（点这里关闭）';
      if ($('viewHome').classList.contains('active')) guide('有新内容到啦');
    }
    $('syncDot').style.background = window.EBSync && EBSync.isOnline() ? 'var(--green)' : 'var(--amber)';
    $('topbarLabel').textContent = $('viewParentApp').classList.contains('active') ? '父母端 · 共享空间' : '孩子端 · 共享空间';
    refreshHome();
    if ($('viewParentApp').classList.contains('active')) {
      renderMaterials(); renderPreview(); renderPaperList(); refreshBoard();
    }
    renderPaperForm();
  }
  $('newBar').onclick = function () { this.hidden = true; newHint = 0; refreshHome(); };
  window.EBSync.onReady(function (st) {
    if (st.progress && st.parent) applyRemote(st);
    else {
      if (st.customCards && st.customCards.length) applyRemote(st);
      window.EBSync.mark({ progress: S, parent: P, customCards: customCards });
    }
    $('syncDot').style.background = window.EBSync.isOnline() ? 'var(--green)' : 'var(--amber)';
  });
  window.EBSync.onUpdate(applyRemote);

  refreshHome(); renderPaperForm();
  if (/[?&]parent=1/.test(location.search)) enterParent();
})();
