/* AGIBOT Training Hub \u2014 page code only. All content lives in a private Google Sheet.
   This file is loaded by the Apps Script web app attached to that sheet (see README.md).
   Data arrives through google.script.run.getData(); nothing is stored in this repository. */
(function () {
  'use strict';

  var RESERVED = ['entries', 'groups', 'settings', 'how-to-use'];
  var state = { site: {}, groups: [], filter: 'all', query: '', route: '', anchor: '', sheetUrl: '', notice: '', open: {}, cols: [] };
  var inGas = typeof google !== 'undefined' && google.script && google.script.run;
  var $ = function (id) { return document.getElementById(id); };

  var SHELL =
    '<header class="site-header"><div class="wrap header-row">' +
    '<a class="brand" href="#/"><span class="brand-mark">AGITECH</span><span class="brand-sub">Training hub</span></a>' +
    '<div class="header-tools"><input id="search" type="search" placeholder="Search questions, links, notes\u2026" aria-label="Search">' +
    '<button id="menu-btn" class="btn btn-ghost" aria-label="Show groups">Groups</button></div></div></header>' +
    '<section class="hero"><div class="wrap"><p class="eyebrow" id="hero-eyebrow"></p><h1 id="hero-title">AGIBOT Training Hub</h1>' +
    '<p class="hero-lead" id="hero-lead"></p><div class="hero-actions">' +
    '<a class="btn btn-primary" href="#/open">All open questions</a>' +
    '<a class="btn btn-ghost" id="sheet-btn" target="_blank" rel="noopener" style="display:none">Open the sheet to edit</a>' +
    '<button class="btn btn-ghost" id="refresh-btn">Refresh</button>' +
    '<button class="btn btn-ghost" id="print-btn">Print this view</button></div>' +
    '<dl class="stats" id="stats"></dl></div></section>' +
    '<div class="wrap layout"><nav class="sidebar" id="sidebar" aria-label="Groups"></nav>' +
    '<main id="main" class="main"><p class="loading">Loading\u2026</p></main></div>' +
    '<footer class="site-footer"><div class="wrap footer-row"><span>Internal working page of Agitech. Not an official AGIBOT document.</span>' +
    '<span id="updated"></span></div></footer>';

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function slug(s) {
    return String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').slice(0, 70);
  }

  /* ---------- Data ---------- */

  function getData() {
    return new Promise(function (resolve, reject) {
      if (inGas) {
        google.script.run.withSuccessHandler(resolve).withFailureHandler(function (e) {
          reject(new Error(e && e.message ? e.message : String(e)));
        }).getData();
      } else if (window.HUB_TEST_DATA) {
        resolve(window.HUB_TEST_DATA);
      } else {
        reject(new Error('This page only works when opened through the training hub link (Google sign-in).'));
      }
    });
  }

  /* A tab is a list of rows (first row = headers). Returns objects keyed by lower-case header. */
  function tabRows(rows) {
    rows = rows || [];
    var head = (rows[0] || []).map(function (h) { return String(h).trim().toLowerCase(); });
    return rows.slice(1).map(function (r, i) { r._row = i + 2; return r; }).filter(function (r) {
      return r.some(function (c) { return String(c).trim() !== ''; });
    }).map(function (r) {
      var o = { _row: r._row };
      head.forEach(function (h, i) { if (h) o[h] = String(r[i] == null ? '' : r[i]).trim(); });
      return o;
    });
  }

  function col(o) {
    for (var i = 1; i < arguments.length; i++) if (o[arguments[i]]) return o[arguments[i]];
    return '';
  }

  function tableMarkdown(rows) {
    rows = (rows || []).filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
    if (rows.length < 1) return '';
    var n = rows[0].length;
    var cellMd = function (c) { return String(c == null ? '' : c).trim().replace(/\|/g, '\\|').replace(/\n+/g, '<br>'); };
    var line = function (r) {
      var cells = [];
      for (var i = 0; i < n; i++) cells.push(cellMd(r[i]));
      return '| ' + cells.join(' | ') + ' |';
    };
    return [line(rows[0]), '|' + new Array(n + 1).join('---|')].concat(rows.slice(1).map(line)).join('\n');
  }

  /* Checklist cell: one item per line, "[ ] to do" or "[x] done". */
  function parseChecklist(text) {
    return String(text || '').split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) {
      var m = /^(?:[-*]\s*)?\[\s*([xX]?)\s*\]\s*(.*)$/.exec(l);
      return m ? { done: !!m[1], text: m[2] } : { done: false, text: l.replace(/^[-*]\s+/, '') };
    });
  }

  function checklistText(list) {
    return list.map(function (c) { return (c.done ? '[x] ' : '[ ] ') + c.text; }).join('\n');
  }

  /* Details cell: free text plus sub-questions. A line starting with "- " is a sub-question;
     "A: ..." lines right under it are its answer. Everything else is plain text. */
  function parseDetails(text) {
    var segs = [], cur = null;
    String(text || '').split('\n').forEach(function (line) {
      var q = /^\s*(?:[-*\u2022]|\d+[.)])\s+(.*)$/.exec(line);
      var a = /^\s*A\s*:\s?(.*)$/.exec(line);
      if (q) { cur = { type: 'q', text: q[1].trim(), answer: '' }; segs.push(cur); return; }
      if (a && cur && cur.type === 'q') { cur.answer += (cur.answer ? '\n' : '') + a[1]; return; }
      if (cur && cur.type === 'q' && /^\s{2,}\S/.test(line) && !cur.answer) { cur.text += ' ' + line.trim(); return; }
      if (!cur || cur.type !== 'text') { cur = { type: 'text', lines: [] }; segs.push(cur); }
      cur.lines.push(line);
    });
    segs.forEach(function (g) { if (g.type === 'text') g.text = g.lines.join('\n'); });
    return segs;
  }

  function serializeDetails(segs) {
    return segs.map(function (g) {
      if (g.type === 'text') return g.text;
      return '- ' + g.text + (g.answer ? '\n' + g.answer.split('\n').map(function (l) { return '  A: ' + l; }).join('\n') : '');
    }).join('\n');
  }

  function subsOf(it) { return it.segs.filter(function (g) { return g.type === 'q'; }); }

  function buildGroups(data) {
    var tabs = {};
    Object.keys(data.tabs || {}).forEach(function (name) { tabs[slug(name)] = data.tabs[name]; });

    state.site = {};
    tabRows(tabs.settings).forEach(function (r) {
      var k = col(r, 'key', 'setting');
      if (k) state.site[k.toLowerCase()] = col(r, 'value');
    });
    state.sheetUrl = data.url || '';
    state.cols = ((tabs.entries || [])[0] || []).map(function (h) { return String(h).trim().toLowerCase(); });

    var groups = tabRows(tabs.groups).map(function (g) {
      var title = col(g, 'title', 'group', 'name');
      return { id: slug(col(g, 'id') || title), title: title, section: col(g, 'section') || 'Groups', intro: col(g, 'intro', 'description'), items: [] };
    }).filter(function (g) { return g.id; });
    var find = function (name) {
      var k = slug(name);
      return groups.filter(function (g) { return g.id === k || slug(g.title) === k; })[0];
    };

    /* Any extra tab named after a group is shown as a table at the top of that group. */
    Object.keys(tabs).forEach(function (k) {
      if (RESERVED.indexOf(k) !== -1) return;
      var g = find(k);
      var md = g && tableMarkdown(tabs[k]);
      if (md) g.intro = (g.intro ? g.intro + '\n\n' : '') + md;
    });

    tabRows(tabs.entries).forEach(function (r) {
      var title = col(r, 'question / title', 'title', 'question');
      if (!title) return;
      var gname = col(r, 'group') || 'General';
      var g = find(gname);
      if (!g) { g = { id: slug(gname), title: gname, section: 'Other', intro: '', items: [] }; groups.push(g); }
      var it = { title: title, meta: {}, row: r._row, raw: r };
      it.details = col(r, 'details', 'description');
      it.answer = col(r, 'answer');
      it.segs = (r.status || '').toLowerCase() === 'info' ? [{ type: 'text', text: it.details }] : parseDetails(it.details);
      it.links = col(r, 'links / videos', 'links', 'materials');
      it.notes = col(r, 'notes');
      it.checklist = parseChecklist(col(r, 'checklist'));
      ['priority', 'model', 'from', 'tags', 'updated'].forEach(function (k) { if (r[k]) it.meta[k] = r[k]; });
      it.status = (r.status || '').toLowerCase();
      var subs = subsOf(it);
      var allSubs = subs.length > 0 && subs.every(function (q) { return q.answer; });
      if (['open', 'answered', 'info'].indexOf(it.status) === -1) it.status = (it.answer || allSubs) ? 'answered' : 'open';
      it.id = slug(title);
      it.text = [title, it.details, it.answer, it.links, it.notes, col(r, 'checklist'), Object.keys(it.meta).map(function (k) { return it.meta[k]; }).join(' ')].join(' ').toLowerCase();
      g.items.push(it);
    });
    return groups;
  }

  /* ---------- Rendering ---------- */

  function renderMarkdown(md) {
    var box = document.createElement('div');
    box.innerHTML = window.marked.parse(md, { gfm: true, breaks: true });
    box.querySelectorAll('script, iframe, object, embed, style, form').forEach(function (n) { n.remove(); });
    box.querySelectorAll('*').forEach(function (n) {
      Array.prototype.slice.call(n.attributes).forEach(function (a) {
        if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*(javascript|data):/i.test(a.value))) n.removeAttribute(a.name);
      });
    });
    box.querySelectorAll('a[href]').forEach(function (a) {
      var href = a.getAttribute('href');
      a.target = '_blank'; a.rel = 'noopener noreferrer';
      /* A link alone on its own line becomes an embedded player. */
      var alone = a.parentElement && a.parentElement.tagName === 'P' && a.parentElement.textContent.trim() === a.textContent.trim();
      if (!alone) return;
      var yt = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/.exec(href);
      var wrap;
      if (yt) {
        wrap = document.createElement('div');
        wrap.className = 'video';
        wrap.innerHTML = '<iframe loading="lazy" allowfullscreen src="https://www.youtube-nocookie.com/embed/' + yt[1] + '"></iframe>';
      } else if (/\.(mp4|webm|mov)(\?.*)?$/i.test(href)) {
        wrap = document.createElement('div');
        wrap.className = 'video';
        var v = document.createElement('video');
        v.controls = true; v.preload = 'metadata'; v.src = href;
        wrap.appendChild(v);
      }
      if (wrap) a.parentElement.insertAdjacentElement('afterend', wrap);
    });
    return box.innerHTML;
  }

  function linksMarkdown(text) {
    return text.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) {
      var m = /^(.*?)\s*[|:\u2013-]\s*(https?:\/\/\S+)$/.exec(l);
      return m && m[1] ? '[' + m[1].replace(/[\[\]]/g, '') + '](' + m[2] + ')' : l;
    }).join('\n\n');
  }

  function itemBodyHtml(it) {
    var html = '';
    var inList = false;
    it.segs.forEach(function (g) {
      if (g.type === 'q') {
        if (!inList) { html += '<ul class="subs">'; inList = true; }
        html += '<li class="' + (g.answer ? 'has-a' : '') + '"><div class="sq">' + renderMarkdown(g.text) + '</div>' +
          (g.answer ? '<div class="sa">' + renderMarkdown(g.answer) + '</div>' : '') + '</li>';
      } else {
        if (inList) { html += '</ul>'; inList = false; }
        if (g.text.trim()) html += renderMarkdown(g.text);
      }
    });
    if (inList) html += '</ul>';
    if (it.checklist.length) {
      html += '<div class="checklist"><h4>Checklist</h4><ul>' + it.checklist.map(function (c, i) {
        return '<li class="' + (c.done ? 'done' : '') + '"><label><input type="checkbox" data-check="' + it.row + ':' + i + '"' +
          (c.done ? ' checked' : '') + (canEdit() ? '' : ' disabled') + '><span>' + esc(c.text) + '</span></label></li>';
      }).join('') + '</ul></div>';
    }
    if (it.answer) html += '<div class="answer"><h4>' + (subsOf(it).length ? 'Overall answer' : 'Answer') + '</h4>' + renderMarkdown(it.answer) + '</div>';
    if (it.links) html += '<div class="links"><h4>Links, videos, materials</h4>' + renderMarkdown(linksMarkdown(it.links)) + '</div>';
    if (it.notes) html += '<div class="notes"><h4>Notes</h4>' + renderMarkdown(it.notes) + '</div>';
    return html || '<p><em>No notes yet.</em></p>';
  }

  function matches(it) {
    if (state.filter !== 'all' && it.status !== state.filter) return false;
    if (!state.query) return true;
    return state.query.split(/\s+/).every(function (w) { return it.text.indexOf(w) !== -1; });
  }

  function cardHtml(g, it, showGroup) {
    var meta = '';
    ['model', 'from', 'tags', 'updated'].forEach(function (k) {
      if (!it.meta[k]) return;
      var vals = k === 'tags' ? it.meta[k].split(',') : [it.meta[k]];
      vals.forEach(function (v) {
        if (v.trim()) meta += '<span class="tag">' + (k === 'tags' ? '' : '<b>' + k + ':</b> ') + esc(v.trim()) + '</span>';
      });
    });
    var prio = /^(high|top|1|yes|x)$/i.test(it.meta.priority || '') ? '<span class="pill prio">Priority</span> ' : '';
    var done = it.checklist.filter(function (c) { return c.done; }).length;
    var progress = it.checklist.length ? '<span class="pill check' + (done === it.checklist.length ? ' all' : '') + '" data-progress="' + it.row + '">' + done + '/' + it.checklist.length + '</span> ' : '';
    var subs = subsOf(it);
    if (subs.length) {
      var ans = subs.filter(function (q) { return q.answer; }).length;
      progress += '<span class="pill check' + (ans === subs.length ? ' all' : '') + '">' + ans + '/' + subs.length + ' answered</span> ';
    }
    var isOpen = !!state.open[it.row] || !!state.query;
    return '<article class="card s-' + it.status + (isOpen ? '' : ' collapsed') + '" data-row="' + it.row + '" id="' + esc(g.id + '--' + it.id) + '">' +
      (showGroup ? '<div class="group-label"><a href="#/' + esc(g.id) + '">' + esc(g.title) + '</a></div>' : '') +
      '<div class="card-head" data-toggle="' + it.row + '" role="button" tabindex="0" aria-expanded="' + isOpen + '"><h3>' + esc(it.title) + '</h3>' +
      '<span class="head-right">' + progress + prio + '<span class="pill ' + it.status + '">' + it.status + '</span><span class="chev" aria-hidden="true"></span></span></div>' +
      '<div class="card-main">' + (meta ? '<div class="meta">' + meta + '</div>' : '') +
      '<div class="body">' + itemBodyHtml(it) + '</div>' +
      (canEdit() ? '<div class="card-actions"><button class="btn btn-light btn-sm" data-edit="' + it.row + '">Edit</button>' +
        '<button class="btn btn-primary btn-sm" data-answer="' + it.row + '">Answer</button></div>' : '') +
      '</div></article>';
  }

  function filtersHtml() {
    return '<div class="filters">' + [['all', 'All'], ['open', 'Open'], ['answered', 'Answered'], ['info', 'Info']].map(function (f) {
      return '<button class="chip-btn' + (state.filter === f[0] ? ' on' : '') + '" data-filter="' + f[0] + '">' + f[1] + '</button>';
    }).join('') + '<span class="spacer"></span><button class="chip-btn" data-expand="1">Expand all</button><button class="chip-btn" data-expand="0">Collapse all</button></div>';
  }

  function countOpen(g) { return g.items.filter(function (i) { return i.status === 'open'; }).length; }

  function renderSidebar(active) {
    var total = 0;
    state.groups.forEach(function (g) { total += countOpen(g); });
    var html = '<h4>Views</h4><a href="#/open" class="' + (active === 'open' ? 'active' : '') + '">All open questions<span class="count has-open">' + total + '</span></a>';
    var section = null;
    state.groups.forEach(function (g) {
      if (g.section !== section) { section = g.section; html += '<h4>' + esc(section) + '</h4>'; }
      var open = countOpen(g);
      html += '<a href="#/' + esc(g.id) + '" class="' + (active === g.id ? 'active' : '') + '">' + esc(g.title) +
        '<span class="count' + (open ? ' has-open' : '') + '">' + (open ? open + ' open' : g.items.length) + '</span></a>';
    });
    $('sidebar').innerHTML = html;
  }

  function renderChrome() {
    var s = state.site;
    $('hero-title').textContent = s.title || 'AGIBOT Training Hub';
    document.title = (s.title || 'AGIBOT Training Hub') + ' \u00b7 Agitech';
    $('hero-eyebrow').textContent = s.eyebrow || '';
    $('hero-lead').textContent = s.lead || '';
    if (state.sheetUrl) { $('sheet-btn').href = state.sheetUrl; $('sheet-btn').style.display = ''; }
    var open = 0, answered = 0, total = 0;
    state.groups.forEach(function (g) {
      g.items.forEach(function (i) { total++; if (i.status === 'open') open++; if (i.status === 'answered') answered++; });
    });
    $('stats').innerHTML = [['Open questions', open], ['Answered', answered], ['Entries', total], ['Groups', state.groups.length]]
      .map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + x[1] + '</dd></div>'; }).join('');
    $('updated').textContent = 'Loaded ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function render() {
    var route = state.route || (state.groups[0] && state.groups[0].id) || '';
    var main = $('main');
    var html = state.notice ? '<div class="notice">' + esc(state.notice) + '</div>' : '';

    if (state.query || route === 'open') {
      var searching = !!state.query;
      var saved = state.filter;
      if (!searching) state.filter = 'open';
      var count = 0, cards = '';
      state.groups.forEach(function (g) {
        g.items.forEach(function (it) { if (matches(it)) { count++; cards += cardHtml(g, it, true); } });
      });
      html += '<div class="group-head"><h2>' + (searching ? 'Search: \u201c' + esc(state.query) + '\u201d' : 'All open questions') + '</h2></div>';
      html += '<div class="intro"><p>' + count + (searching ? ' matching entries across all groups.' : ' open questions across all groups. Write the answer into the sheet and the question moves to Answered.') + '</p></div>';
      html += searching ? filtersHtml() : '<div class="filters"><span class="spacer"></span><button class="chip-btn" data-expand="1">Expand all</button><button class="chip-btn" data-expand="0">Collapse all</button></div>';
      html += cards || '<div class="empty">Nothing here.</div>';
      state.filter = saved;
      renderSidebar(searching ? '' : 'open');
    } else {
      var g = state.groups.filter(function (x) { return x.id === route; })[0];
      if (!g) { main.innerHTML = html + '<div class="empty">Group not found.</div>'; renderSidebar(''); return; }
      html += '<div class="group-head"><h2>' + esc(g.title) + '</h2><div class="group-actions">' +
        (canEdit() ? '<button class="btn btn-primary" data-new="' + esc(g.title) + '">+ Add entry</button>' : '') + '</div></div>' +
        '<div id="new-entry"></div>';
      if (g.intro) html += '<div class="intro body">' + renderMarkdown(g.intro) + '</div>';
      html += filtersHtml();
      html += g.items.filter(matches).map(function (it) { return cardHtml(g, it, false); }).join('') || '<div class="empty">No entries match this filter.</div>';
      renderSidebar(g.id);
    }
    if (state.anchor) {
      state.groups.forEach(function (g) {
        if (g.id === route) g.items.forEach(function (it) { if (it.id === state.anchor) state.open[it.row] = true; });
      });
    }
    main.innerHTML = html;
    if (state.anchor) {
      var el = document.getElementById(route + '--' + state.anchor);
      if (el) { el.classList.remove('collapsed'); el.scrollIntoView(); }
    }
  }

  /* ---------- Editing (saved straight into the sheet) ---------- */

  function canEdit() {
    return (inGas && typeof google.script.run.saveEntry === 'function') || !!window.HUB_TEST_SAVE;
  }

  function saveEntry(row, values, expectTitle) {
    return new Promise(function (resolve, reject) {
      if (window.HUB_TEST_SAVE) return resolve(window.HUB_TEST_SAVE(row, values, expectTitle));
      google.script.run.withSuccessHandler(resolve).withFailureHandler(function (e) {
        reject(new Error(e && e.message ? e.message : String(e)));
      }).saveEntry('Entries', row, values, expectTitle);
    });
  }

  function findItem(row) {
    var found = null;
    state.groups.forEach(function (g) {
      g.items.forEach(function (it) { if (String(it.row) === String(row)) found = { g: g, it: it }; });
    });
    return found;
  }

  function field(label, name, value, kind, hint) {
    var input;
    if (kind === 'area') input = '<textarea name="' + name + '" rows="' + (hint && hint.rows || 4) + '">' + esc(value || '') + '</textarea>';
    else if (kind === 'select') input = '<select name="' + name + '">' + hint.options.map(function (o) {
      return '<option value="' + esc(o[0]) + '"' + (String(value || '') === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('') + '</select>';
    else input = '<input type="text" name="' + name + '" value="' + esc(value || '') + '">';
    return '<label class="f' + (kind === 'area' ? ' wide' : '') + '"><span>' + label + '</span>' + input +
      (hint && hint.text ? '<small>' + hint.text + '</small>' : '') + '</label>';
  }

  function formHtml(it, groupTitle) {
    var r = it ? it.raw : {};
    var statuses = [['', 'Automatic (answered when an answer is written)'], ['open', 'Open'], ['answered', 'Answered'], ['info', 'Info']];
    var groups = state.groups.map(function (g) { return [g.title, g.title]; });
    return '<form class="edit-form" data-row="' + (it ? it.row : 0) + '">' +
      '<div class="form-grid">' +
      field('Question / title', 'question / title', it ? it.title : '', 'text') +
      field('Group', 'group', r.group || groupTitle, 'select', { options: groups }) +
      field('Links, videos, materials', 'links / videos', col(r, 'links / videos', 'links', 'materials'), 'area', { rows: 3, text: 'One per line. "Name: https://..." gives it a name. YouTube and .mp4 links become players. For files, paste a Google Drive share link.' }) +
      (state.cols.indexOf('checklist') !== -1
        ? field('Checklist', 'checklist', it ? checklistText(it.checklist) : '', 'area', { rows: 3, text: 'One item per line. Tick items off on the card. "[x]" in front marks an item as done.' })
        : '') +
      field('Question details and sub-questions', 'details', r.details, 'area', { rows: 7, text: 'Start a line with "- " to make it a sub-question with its own answer line. "A:" lines under a sub-question are its answer.' }) +
      field('Notes', 'notes', r.notes, 'area', { rows: 2 }) +
      field('Status', 'status', (r.status || '').toLowerCase(), 'select', { options: statuses }) +
      field('Priority', 'priority', /^(high|top|1|yes|x)$/i.test(r.priority || '') ? 'high' : '', 'select', { options: [['', 'Normal'], ['high', 'High']] }) +
      field('Model', 'model', r.model, 'text') +
      field('From', 'from', r.from, 'text') +
      field('Tags', 'tags', r.tags, 'text', { text: 'Comma-separated' }) +
      '</div><p class="form-warn">No passwords, SSH keys or tokens.</p>' +
      '<div class="form-actions"><button type="submit" class="btn btn-primary">Save</button>' +
      '<button type="button" class="btn btn-light" data-cancel="1">Cancel</button><span class="form-msg"></span></div></form>';
  }

  function answerFormHtml(it) {
    var subs = subsOf(it), n = 0, html = '<form class="answer-form" data-row="' + it.row + '">';
    it.segs.forEach(function (g) {
      if (g.type === 'text') { if (g.text.trim()) html += '<div class="ctx">' + renderMarkdown(g.text) + '</div>'; return; }
      html += '<label class="aq"><span class="sq">' + renderMarkdown(g.text) + '</span>' +
        '<textarea name="sub:' + (n++) + '" rows="1" placeholder="Answer\u2026">' + esc(g.answer) + '</textarea></label>';
    });
    html += '<label class="aq main"><span class="sq"><p>' + (subs.length ? 'Overall answer or summary (optional)' : 'Answer') + '</p></span>' +
      '<textarea name="answer" rows="' + (subs.length ? 2 : 4) + '" placeholder="Answer\u2026">' + esc(it.answer) + '</textarea></label>' +
      '<label class="aq main"><span class="sq"><p>Links, videos, materials</p></span>' +
      '<textarea name="links / videos" rows="2" placeholder="One link per line. Name: https://...">' + esc(it.links) + '</textarea></label>' +
      '<p class="form-warn">No passwords, SSH keys or tokens.</p>' +
      '<div class="form-actions"><button type="submit" class="btn btn-primary">Save answers</button>' +
      '<button type="button" class="btn btn-light" data-cancel="1">Cancel</button><span class="form-msg"></span></div></form>';
    return html;
  }

  function autoGrow(t) { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; }

  function openAnswer(row) {
    var f = findItem(row);
    var card = f && document.querySelector('.card[data-row="' + row + '"]');
    if (!card) return;
    state.editing = true;
    state.open[row] = true;
    card.classList.remove('collapsed');
    card.querySelector('.body').innerHTML = answerFormHtml(f.it);
    var actions = card.querySelector('.card-actions');
    if (actions) actions.remove();
    var areas = card.querySelectorAll('textarea');
    Array.prototype.forEach.call(areas, autoGrow);
    var first = Array.prototype.filter.call(areas, function (t) { return !t.value; })[0] || areas[0];
    if (first) first.focus();
  }

  function submitAnswers(form) {
    var row = Number(form.getAttribute('data-row'));
    var f = findItem(row);
    if (!f) return;
    var it = f.it, subs = subsOf(it);
    var segs = it.segs.map(function (g) { return g.type === 'q' ? { type: 'q', text: g.text, answer: g.answer } : g; });
    var qs = segs.filter(function (g) { return g.type === 'q'; });
    var values = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name) return;
      var m = /^sub:(\d+)$/.exec(el.name);
      if (m) qs[Number(m[1])].answer = el.value.trim();
      else values[el.name] = el.value.trim();
    });
    if (subs.length) values.details = serializeDetails(segs);
    var complete = qs.length ? qs.every(function (q) { return q.answer; }) : !!values.answer;
    var explicit = (it.raw.status || '').toLowerCase();
    if (explicit === 'open' && complete) values.status = 'answered';
    if (explicit === 'answered' && !complete && !values.answer) values.status = 'open';
    var d = new Date();
    values.updated = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    var msg = form.querySelector('.form-msg');
    var btn = form.querySelector('button[type="submit"]');
    btn.disabled = true; msg.textContent = 'Saving\u2026';
    saveEntry(row, values, it.title).then(function () {
      state.editing = false;
      return load();
    }).catch(function (e) {
      btn.disabled = false;
      msg.textContent = 'Not saved: ' + e.message;
    });
  }

  function openEdit(row) {
    var f = findItem(row);
    var card = f && document.querySelector('.card[data-row="' + row + '"]');
    if (!card) return;
    state.editing = true;
    state.open[row] = true;
    card.classList.remove('collapsed');
    card.querySelector('.body').innerHTML = formHtml(f.it, f.g.title);
    var actions = card.querySelector('.card-actions');
    if (actions) actions.remove();
    var a = card.querySelector('input[name="question / title"]');
    if (a) a.focus();
  }

  function openNew(groupTitle) {
    state.editing = true;
    var box = $('new-entry');
    box.innerHTML = '<article class="card s-open"><h3>New entry</h3><div class="body">' + formHtml(null, groupTitle) + '</div></article>';
    box.querySelector('input[name="question / title"]').focus();
  }

  function submitForm(form) {
    var row = Number(form.getAttribute('data-row')) || 0;
    var values = {};
    Array.prototype.forEach.call(form.elements, function (el) { if (el.name) values[el.name] = el.value.trim(); });
    var msg = form.querySelector('.form-msg');
    if (!values['question / title']) { msg.textContent = 'Please write a title.'; return; }
    if (values.checklist !== undefined) values.checklist = checklistText(parseChecklist(values.checklist));
    var d = new Date();
    values.updated = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    var f = row ? findItem(row) : null;
    var btn = form.querySelector('button[type="submit"]');
    btn.disabled = true; msg.textContent = 'Saving\u2026';
    saveEntry(row, values, f ? f.it.title : null).then(function (savedRow) {
      state.editing = false;
      if (savedRow) state.open[savedRow] = true;
      return load();
    }).catch(function (e) {
      btn.disabled = false;
      msg.textContent = 'Not saved: ' + e.message;
    });
  }

  function toggleCard(row) {
    var card = document.querySelector('.card[data-row="' + row + '"]');
    if (!card || card.querySelector('.edit-form')) return;
    var nowOpen = card.classList.contains('collapsed');
    card.classList.toggle('collapsed', !nowOpen);
    state.open[row] = nowOpen;
    var head = card.querySelector('.card-head');
    if (head) head.setAttribute('aria-expanded', String(nowOpen));
  }

  function expandAll(on) {
    document.querySelectorAll('.card[data-row]').forEach(function (card) {
      if (card.querySelector('.edit-form')) return;
      state.open[card.getAttribute('data-row')] = on;
      card.classList.toggle('collapsed', !on);
    });
  }

  function toggleCheck(box) {
    var parts = box.getAttribute('data-check').split(':');
    var f = findItem(parts[0]);
    var c = f && f.it.checklist[Number(parts[1])];
    if (!c) return;
    c.done = box.checked;
    box.closest('li').classList.toggle('done', c.done);
    var text = checklistText(f.it.checklist);
    f.it.raw.checklist = text;
    var done = f.it.checklist.filter(function (x) { return x.done; }).length;
    document.querySelectorAll('[data-progress="' + f.it.row + '"]').forEach(function (p) {
      p.textContent = done + '/' + f.it.checklist.length;
      p.classList.toggle('all', done === f.it.checklist.length);
    });
    box.disabled = true;
    saveEntry(f.it.row, { checklist: text }, f.it.title).then(function () { box.disabled = false; }).catch(function (e) {
      c.done = !c.done; box.checked = c.done; box.disabled = false;
      box.closest('li').classList.toggle('done', c.done);
      state.notice = 'Checklist not saved: ' + e.message;
      render();
    });
  }

  /* ---------- Navigation (works inside the Apps Script frame, where URL hashes are unreliable) ---------- */

  function go(hash, scrollTop) {
    var parts = String(hash || '').replace(/^#\/?/, '').split('/');
    state.route = parts[0] || '';
    state.anchor = parts[1] || '';
    if (state.query) { state.query = ''; $('search').value = ''; }
    $('sidebar').classList.remove('show');
    if (!inGas) { try { history.replaceState(null, '', '#/' + parts.join('/')); } catch (e) {} }
    render();
    if (scrollTop && !state.anchor) window.scrollTo(0, 0);
  }

  function load() {
    return getData().then(function (data) {
      state.notice = '';
      state.groups = buildGroups(data);
      renderChrome();
      render();
    }).catch(function (e) {
      $('main').innerHTML = '<div class="empty">Could not load the content: ' + esc(e.message) + '</div>';
    });
  }

  function init() {
    var app = $('app') || document.body.appendChild(document.createElement('div'));
    app.innerHTML = SHELL;

    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href^="#"]');
      if (a) { e.preventDefault(); state.editing = false; go(a.getAttribute('href'), true); return; }
      var t = e.target.closest ? e.target : null;
      if (!t) return;
      var b = t.closest('[data-filter]');
      if (b) { state.editing = false; state.filter = b.getAttribute('data-filter'); render(); return; }
      b = t.closest('[data-expand]');
      if (b) { expandAll(b.getAttribute('data-expand') === '1'); return; }
      b = t.closest('[data-toggle]');
      if (b) { toggleCard(b.getAttribute('data-toggle')); return; }
      b = t.closest('[data-answer]');
      if (b) { openAnswer(b.getAttribute('data-answer')); return; }
      b = t.closest('[data-edit]');
      if (b) { openEdit(b.getAttribute('data-edit')); return; }
      b = t.closest('[data-new]');
      if (b) { openNew(b.getAttribute('data-new')); return; }
      b = t.closest('[data-cancel]');
      if (b) { state.editing = false; render(); }
    });
    document.addEventListener('change', function (e) {
      if (e.target.getAttribute && e.target.getAttribute('data-check')) toggleCheck(e.target);
    });
    document.addEventListener('input', function (e) {
      if (e.target.tagName === 'TEXTAREA' && e.target.closest('.answer-form')) autoGrow(e.target);
    });
    document.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute && e.target.getAttribute('data-toggle')) {
        e.preventDefault(); toggleCard(e.target.getAttribute('data-toggle'));
      }
    });
    document.addEventListener('submit', function (e) {
      if (e.target.classList && e.target.classList.contains('edit-form')) { e.preventDefault(); submitForm(e.target); }
      if (e.target.classList && e.target.classList.contains('answer-form')) { e.preventDefault(); submitAnswers(e.target); }
    });
    $('search').addEventListener('input', function (e) { state.editing = false; state.query = e.target.value.trim().toLowerCase(); render(); });
    $('menu-btn').addEventListener('click', function () { $('sidebar').classList.toggle('show'); });
    $('print-btn').addEventListener('click', function () { window.print(); });
    $('refresh-btn').addEventListener('click', function () {
      var btn = $('refresh-btn');
      btn.textContent = 'Refreshing\u2026';
      load().then(function () { btn.textContent = 'Refresh'; });
    });
    var last = Date.now();
    document.addEventListener('visibilitychange', function () {
      if (document.hidden || state.editing || Date.now() - last < 20000) return;
      last = Date.now();
      load();
    });

    var parts = (inGas ? '' : location.hash).replace(/^#\/?/, '').split('/');
    state.route = parts[0] || '';
    state.anchor = parts[1] || '';
    load();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
