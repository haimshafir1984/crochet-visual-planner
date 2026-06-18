/**
 * app.js — ממשק המשתמש
 * ----------------------
 * ניהול רשימת חלקים, עריכת חלק נבחר, חיבורים בין חלקים,
 * ושני מצבי תצוגה: חלק בודד / דמות מלאה.
 */

(function () {
  'use strict';

  // ----- צבעי חוט לבחירה -----
  var YARN_PALETTE = [
    { name: 'אפור פיל',  hex: 0x9aa1a9 },
    { name: 'כתום',      hex: 0xe0883e },
    { name: 'ורוד',      hex: 0xe8a0b4 },
    { name: 'חום',       hex: 0xa9745a },
    { name: 'תכלת',      hex: 0x86b8d4 },
    { name: 'ירוק',      hex: 0x9ab86e },
    { name: 'שמנת',      hex: 0xeadfc8 }
  ];

  // ----- דוגמת הפיל -----
  function elephantParts() {
    return [
      {
        id: 'p1',
        name: 'ראש',
        pattern: [
          'R1: MR 6sc', 'R2: 6inc', 'R3: (sc, inc)x6', 'R4: (2sc, inc)x6',
          'R5: (3sc, inc)x6', 'R6: (4sc, inc)x6', 'R7-R9: 36sc',
          'R10: (4sc, dec)x6', 'R11: (3sc, dec)x6', 'R12: (2sc, dec)x6',
          'R13: (sc, dec)x6', 'R14: 6dec'
        ].join('\n'),
        yarnMm: 3, rowHeightMm: 3,
        shape: { partType: 'round', widthScale: 1, heightScale: 1, stuffing: 0.72, tension: 0.55, stiffness: 0.42, rounding: 0.82 },
        color: 0xa9745a, count: 1,
        attach: null
      },
      {
        id: 'p2',
        name: 'אוזן',
        pattern: [
          'R1: MR 6sc', 'R2: 6inc', 'R3: (sc, inc)x6', 'R4: (2sc, inc)x6',
          'R5: 24sc', 'R6: (2sc, dec)x6', 'R7: (sc, dec)x6', 'R8: 6dec'
        ].join('\n'),
        yarnMm: 3, rowHeightMm: 3,
        shape: { partType: 'ear', widthScale: 1.05, heightScale: 1, stuffing: 0.28, tension: 0.58, stiffness: 0.52, rounding: 0.55 },
        color: 0xa9745a, count: 2,
        attach: { parentId: 'p1', heightPct: 78, angleDeg: 48, tiltDeg: -32 }
      },
      {
        id: 'p3',
        name: 'אף',
        pattern: ['R1: MR 6sc', 'R2: 6inc', 'R3: 12sc', 'R4: 6dec'].join('\n'),
        yarnMm: 2.5, rowHeightMm: 2.5,
        shape: { partType: 'muzzle', widthScale: 0.88, heightScale: 0.78, stuffing: 0.58, tension: 0.55, stiffness: 0.48, rounding: 0.62 },
        color: 0x3a3a3a, count: 1,
        attach: { parentId: 'p1', heightPct: 42, angleDeg: 0, tiltDeg: 0 }
      }
    ];
  }

  // ----- מצב האפליקציה -----
  var parts = [];
  var selectedPartId = null;
  var displayMode = 'single'; // 'single' | 'assembly'
  var viewer = null;
  var nextId = 100;
  var historyStack = [];
  var renderTimer = null;
  var lastSnapshot = '';
  var isLoadingForm = false;

  function $(id) { return document.getElementById(id); }

  function selectedPart() {
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].id === selectedPartId) return parts[i];
    }
    return null;
  }

  // ===== אתחול =====
  function init() {
    viewer = new Viewer3D($('viewer-container'));

    // מילוי בחירת צבעים
    var colorSel = $('part-color');
    YARN_PALETTE.forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c.hex;
      opt.textContent = c.name;
      colorSel.appendChild(opt);
    });

    $('analyze-btn').addEventListener('click', function () {
      rememberState();
      saveFormToPart();
      renderAll();
    });
    $('undo-btn').addEventListener('click', undoLastChange);
    $('add-part-btn').addEventListener('click', addPart);
    $('delete-part-btn').addEventListener('click', deletePart);
    $('load-elephant-btn').addEventListener('click', loadElephant);
    $('new-project-btn').addEventListener('click', newProject);
    $('duplicate-part-btn').addEventListener('click', duplicatePart);
    $('set-base-btn').addEventListener('click', setAsBase);

    var quickBtns = document.querySelectorAll('.quick-pos-row button[data-pos]');
    for (var qi = 0; qi < quickBtns.length; qi++) {
      (function (btn) {
        btn.addEventListener('click', function () { applyQuickPos(btn.getAttribute('data-pos')); });
      })(quickBtns[qi]);
    }

    $('display-single-btn').addEventListener('click', function () { setDisplayMode('single'); });
    $('display-assembly-btn').addEventListener('click', function () { setDisplayMode('assembly'); });
    $('view-real-btn').addEventListener('click', function () { setViewMode('real'); });
    $('view-stitch-btn').addEventListener('click', function () { setViewMode('stitch'); });

    $('show-change-colors').addEventListener('change', function () {
      viewer.setShowChangeColors(this.checked);
    });

    $('run-tests-link').addEventListener('click', function (e) {
      e.preventDefault();
      runTestsAndShow();
    });

    // עדכון חי ושמירה אוטומטית גם בעריכת שדות (לא רק בלחיצה על "עדכן")
    var inputCard = document.querySelector('.input-card');
    if (inputCard) {
      inputCard.addEventListener('input', function () {
        if (isLoadingForm) return;
        scheduleLiveRender();
      });
      inputCard.addEventListener('change', function () {
        if (isLoadingForm) return;
        rememberState();
        saveFormToPart();
        renderAll();
      });
    }

    // טעינת פרויקט שמור — ואם אין, דוגמת הפיל
    if (loadState()) {
      updateDisplayButtons();
      loadPartToForm();
      renderAll();
    } else {
      loadElephant();
    }
  }

  function loadElephant() {
    parts = elephantParts();
    selectedPartId = parts[0].id;
    displayMode = 'assembly';
    updateDisplayButtons();
    loadPartToForm();
    renderAll();
  }

  // פרויקט חדש — מתחילים מחלק ריק אחד (השורש), ומשם מוסיפים חלקים ומחברים
  function newProject() {
    parts = [{
      id: 'p' + (nextId++),
      name: 'חלק 1',
      pattern: [
        'R1: MR 6sc', 'R2: 6inc', 'R3: (sc, inc)x6',
        'R4-R6: 18sc', 'R7: (sc, dec)x6', 'R8: 6dec'
      ].join('\n'),
      yarnMm: 3, rowHeightMm: 3,
      shape: { partType: 'round', widthScale: 1, heightScale: 1, stuffing: 0.65, tension: 0.55, stiffness: 0.45, rounding: 0.72 },
      color: YARN_PALETTE[0].hex, count: 1,
      attach: null
    }];
    selectedPartId = parts[0].id;
    displayMode = 'single';
    updateDisplayButtons();
    loadPartToForm();
    renderAll();
  }

  // שכפול החלק הנבחר — חוסך הקלדה חוזרת של תבנית/נתונים
  function duplicatePart() {
    saveFormToPart();
    var src = selectedPart();
    if (!src) return;
    var copy = {
      id: 'p' + (nextId++),
      name: (src.name || 'חלק') + ' (עותק)',
      pattern: src.pattern,
      yarnMm: src.yarnMm,
      rowHeightMm: src.rowHeightMm,
      shape: src.shape
        ? cloneShape(src.shape)
        : defaultShape(),
      color: src.color,
      count: src.count || 1,
      // עותק לעולם אינו השורש — אם המקור היה שורש, מחברים את העותק לשורש
      attach: src.attach
        ? { parentId: src.attach.parentId, heightPct: src.attach.heightPct,
            angleDeg: src.attach.angleDeg, tiltDeg: src.attach.tiltDeg }
        : { parentId: parts[0].id, heightPct: 50, angleDeg: 0, tiltDeg: 0 }
    };
    parts.push(copy);
    selectedPartId = copy.id;
    loadPartToForm();
    renderAll();
  }

  // ===== שמירה אוטומטית (localStorage) =====
  var STORAGE_KEY = 'crochet-planner-v2';

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        parts: parts, selectedPartId: selectedPartId,
        displayMode: displayMode, nextId: nextId
      }));
    } catch (e) { /* localStorage חסום (למשל file:// בחלק מהדפדפנים) — ממשיכים בלי שמירה */ }
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      var data = JSON.parse(raw);
      if (!data || !data.parts || !data.parts.length) return false;
      parts = data.parts;
      normalizeParts();
      selectedPartId = data.selectedPartId || parts[0].id;
      displayMode = data.displayMode || 'assembly';
      if (typeof data.nextId === 'number') nextId = data.nextId;
      return true;
    } catch (e) { return false; }
  }

  function normalizeParts() {
    parts.forEach(function (p) {
      p.shape = cloneShape(p.shape || defaultShape());
    });
  }

  function defaultShape() {
    return { partType: 'round', widthScale: 1, heightScale: 1, stuffing: 0.65, tension: 0.55, stiffness: 0.45, rounding: 0.72 };
  }

  function cloneShape(shape) {
    return {
      partType: shape.partType || 'round',
      widthScale: shape.widthScale || 1,
      heightScale: shape.heightScale || 1,
      stuffing: shape.stuffing == null ? 0.65 : shape.stuffing,
      tension: shape.tension == null ? 0.55 : shape.tension,
      stiffness: shape.stiffness == null ? 0.45 : shape.stiffness,
      rounding: shape.rounding == null ? 0.72 : shape.rounding
    };
  }

  function currentSnapshot() {
    return JSON.stringify({
      parts: parts,
      selectedPartId: selectedPartId,
      displayMode: displayMode,
      nextId: nextId
    });
  }

  function rememberState() {
    var snap = currentSnapshot();
    if (historyStack.length && historyStack[historyStack.length - 1] === snap) return;
    historyStack.push(snap);
    if (historyStack.length > 40) historyStack.shift();
    lastSnapshot = snap;
    updateUndoButton();
  }

  function restoreSnapshot(snap) {
    var data = JSON.parse(snap);
    parts = data.parts || [];
    selectedPartId = data.selectedPartId || (parts[0] && parts[0].id);
    displayMode = data.displayMode || 'assembly';
    nextId = data.nextId || nextId;
  }

  function undoLastChange() {
    if (historyStack.length === 0) return;
    var snap = historyStack.pop();
    restoreSnapshot(snap);
    lastSnapshot = currentSnapshot();
    updateDisplayButtons();
    loadPartToForm();
    renderAll();
    updateUndoButton();
    setAutosaveStatus('השינוי האחרון בוטל');
  }

  function updateUndoButton() {
    var btn = $('undo-btn');
    if (btn) btn.disabled = historyStack.length === 0;
  }

  function setAutosaveStatus(text) {
    var el = $('autosave-status');
    if (el) el.textContent = text || 'עדכון חי פעיל';
  }

  function scheduleLiveRender() {
    setAutosaveStatus('מעדכן...');
    clearTimeout(renderTimer);
    renderTimer = setTimeout(function () {
      rememberState();
      saveFormToPart();
      renderAll();
      setAutosaveStatus('עודכן אוטומטית');
    }, 450);
  }

  function addPart() {
    saveFormToPart();
    var rootId = parts.length > 0 ? parts[0].id : null;
    var p = {
      id: 'p' + (nextId++),
      name: 'חלק חדש',
      pattern: 'R1: MR 6sc\nR2: 6inc\nR3-R5: 12sc',
      yarnMm: 3, rowHeightMm: 2.5,
      shape: defaultShape(),
      color: YARN_PALETTE[(parts.length) % YARN_PALETTE.length].hex,
      count: 1,
      attach: rootId ? { parentId: rootId, heightPct: 50, angleDeg: 0, tiltDeg: 0 } : null
    };
    parts.push(p);
    selectedPartId = p.id;
    loadPartToForm();
    renderAll();
  }

  function deletePart() {
    if (parts.length <= 1) {
      showMessage('חייב להישאר לפחות חלק אחד', 'error');
      return;
    }
    var deletedId = selectedPartId;
    parts = parts.filter(function (p) { return p.id !== deletedId; });
    // חלקים שהיו מחוברים לחלק שנמחק הופכים לחלקים חופשיים ליד השורש
    parts.forEach(function (p) {
      if (p.attach && p.attach.parentId === deletedId) {
        p.attach = parts[0].id !== p.id
          ? { parentId: parts[0].id, heightPct: 50, angleDeg: 0, tiltDeg: 0 }
          : null;
      }
    });
    selectedPartId = parts[0].id;
    loadPartToForm();
    renderAll();
  }

  // ===== טפסים =====
  function loadPartToForm() {
    var p = selectedPart();
    if (!p) return;
    isLoadingForm = true;
    $('pattern-input').value = p.pattern;
    $('part-name').value = p.name;
    $('part-color').value = String(p.color);
    $('yarn-thickness').value = p.yarnMm;
    $('row-height').value = p.rowHeightMm;
    $('part-count').value = String(p.count || 1);
    $('part-type').value = (p.shape && p.shape.partType) || 'round';
    $('shape-width').value = Math.round(((p.shape && p.shape.widthScale) || 1) * 100);
    $('shape-height').value = Math.round(((p.shape && p.shape.heightScale) || 1) * 100);
    $('shape-stuffing').value = Math.round(((p.shape && p.shape.stuffing) == null ? 0.65 : p.shape.stuffing) * 100);
    $('shape-tension').value = Math.round(((p.shape && p.shape.tension) == null ? 0.55 : p.shape.tension) * 100);
    $('shape-stiffness').value = Math.round(((p.shape && p.shape.stiffness) == null ? 0.45 : p.shape.stiffness) * 100);
    $('shape-rounding').value = Math.round(((p.shape && p.shape.rounding) == null ? 0.72 : p.shape.rounding) * 100);

    // חיבור: החלק הראשון (השורש) לא מציג את אזור החיבור
    var isRoot = parts.length > 0 && parts[0].id === p.id;
    $('attach-section').style.display = isRoot ? 'none' : '';
    var baseNote = $('base-note');
    if (baseNote) baseNote.style.display = isRoot ? '' : 'none';
    if (!isRoot) {
      var parentSel = $('attach-parent');
      parentSel.innerHTML = '';
      parts.forEach(function (other) {
        if (other.id === p.id) return;
        var opt = document.createElement('option');
        opt.value = other.id;
        opt.textContent = other.name;
        parentSel.appendChild(opt);
      });
      var a = p.attach || { parentId: parts[0].id, heightPct: 50, angleDeg: 0, tiltDeg: 0 };
      parentSel.value = a.parentId;
      $('attach-height').value = a.heightPct;
      $('attach-angle').value = a.angleDeg;
      $('attach-tilt').value = a.tiltDeg;
    }
    renderPartsList();
    isLoadingForm = false;
  }

  // מיקום מהיר — קובע גובה/זווית לפי בחירה ברורה (למעלה/אמצע/למטה/צד)
  function applyQuickPos(pos) {
    if ($('attach-section').style.display === 'none') return; // חלק בסיס — אין מיקום
    var map = {
      top:    { h: 100, a: 0,  t: 0 },
      mid:    { h: 50,  a: 0,  t: 0 },
      bottom: { h: 2,   a: 0,  t: 0 },
      side:   { h: 50,  a: 90, t: 0 }
    };
    var m = map[pos];
    if (!m) return;
    $('attach-height').value = m.h;
    $('attach-angle').value = m.a;
    $('attach-tilt').value = m.t;
    saveFormToPart();
    renderAll();
  }

  // הופך את החלק הנבחר לחלק הבסיס (השורש), ומסדר את שאר החיבורים
  function setAsBase() {
    saveFormToPart();
    var id = selectedPartId;
    if (parts.length === 0 || parts[0].id === id) return;
    var idx = -1;
    for (var i = 0; i < parts.length; i++) { if (parts[i].id === id) { idx = i; break; } }
    if (idx < 0) return;
    var part = parts.splice(idx, 1)[0];
    var oldBase = parts[0];
    parts.unshift(part);
    part.attach = null; // הבסיס החדש — בלי חיבור
    if (oldBase && !oldBase.attach) {
      oldBase.attach = { parentId: part.id, heightPct: 100, angleDeg: 0, tiltDeg: 0 };
    }
    loadPartToForm();
    renderAll();
  }

  function saveFormToPart() {
    var p = selectedPart();
    if (!p) return;
    p.pattern = $('pattern-input').value;
    p.name = $('part-name').value.trim() || 'חלק ללא שם';
    p.color = parseInt($('part-color').value, 10);
    p.yarnMm = parseFloat($('yarn-thickness').value) || 3;
    p.rowHeightMm = parseFloat($('row-height').value) || 2.5;
    p.count = parseInt($('part-count').value, 10) || 1;
    p.shape = {
      partType: $('part-type').value || 'round',
      widthScale: Math.max(0.4, Math.min(2.2, (parseFloat($('shape-width').value) || 100) / 100)),
      heightScale: Math.max(0.4, Math.min(2.2, (parseFloat($('shape-height').value) || 100) / 100)),
      stuffing: Math.max(0, Math.min(1, (parseFloat($('shape-stuffing').value) || 0) / 100)),
      tension: Math.max(0, Math.min(1, (parseFloat($('shape-tension').value) || 0) / 100)),
      stiffness: Math.max(0, Math.min(1, (parseFloat($('shape-stiffness').value) || 0) / 100)),
      rounding: Math.max(0, Math.min(1, (parseFloat($('shape-rounding').value) || 0) / 100))
    };

    var isRoot = parts.length > 0 && parts[0].id === p.id;
    if (!isRoot) {
      p.attach = {
        parentId: $('attach-parent').value,
        heightPct: parseFloat($('attach-height').value) || 50,
        angleDeg: parseFloat($('attach-angle').value) || 0,
        tiltDeg: parseFloat($('attach-tilt').value) || 0
      };
    } else {
      p.attach = null;
    }
  }

  // ===== רשימת החלקים =====
  function renderPartsList() {
    var wrap = $('parts-list');
    wrap.innerHTML = '';
    parts.forEach(function (p) {
      var chip = document.createElement('button');
      chip.className = 'part-chip' + (p.id === selectedPartId ? ' selected' : '');
      var colorHex = '#' + ('000000' + p.color.toString(16)).slice(-6);
      chip.innerHTML = '<span class="part-chip-dot" style="background:' + colorHex + '"></span>' +
        escapeHtml(p.name) + (p.count === 2 ? ' ×2' : '');
      chip.addEventListener('click', function () {
        saveFormToPart();
        selectedPartId = p.id;
        loadPartToForm();
        renderAll();
      });
      wrap.appendChild(chip);
    });
  }

  // ===== מצבי תצוגה =====
  function setDisplayMode(mode) {
    saveFormToPart();
    displayMode = mode;
    updateDisplayButtons();
    renderAll();
  }

  function updateDisplayButtons() {
    $('display-single-btn').classList.toggle('active', displayMode === 'single');
    $('display-assembly-btn').classList.toggle('active', displayMode === 'assembly');
  }

  function setViewMode(mode) {
    viewer.setViewMode(mode);
    $('view-real-btn').classList.toggle('active', mode === 'real');
    $('view-stitch-btn').classList.toggle('active', mode === 'stitch');
  }

  // ===== רינדור =====
  function renderAll() {
    clearMessages();
    var p = selectedPart();
    if (!p) return;

    var layout;
    if (displayMode === 'assembly') {
      layout = CrochetAssembly.layout(parts);
    } else {
      layout = CrochetAssembly.layout([
        // חלק בודד — בלי חיבורים, במרכז
        { id: p.id, name: p.name, pattern: p.pattern, yarnMm: p.yarnMm,
          rowHeightMm: p.rowHeightMm, shape: p.shape, color: p.color, count: 1, attach: null }
      ]);
    }

    layout.errors.forEach(function (e) { showMessage(e, 'warning'); });

    var items = layout.items.map(function (it) {
      return {
        partId: it.partId,
        model: it.model,
        matrices: it.matrices,
        color: it.color,
        active: it.partId === p.id
      };
    });

    viewer.showScene(items);
    viewer.setShowChangeColors($('show-change-colors').checked);

    // טבלה — של החלק הנבחר
    var selectedItem = null;
    for (var i = 0; i < layout.items.length; i++) {
      if (layout.items[i].partId === p.id) { selectedItem = layout.items[i]; break; }
    }
    if (selectedItem && selectedItem.parse.rows.length > 0) {
      renderEditableTable(p, selectedItem.parse.rows);
      renderProfilePreview(selectedItem.model);
    } else if (selectedItem) {
      showMessage('לא ניתן היה להבין את התבנית של "' + p.name + '" — נא לבדוק את הפורמט', 'error');
      $('results-section').classList.add('hidden');
    }

    $('viewer-part-name').textContent =
      displayMode === 'assembly' ? 'דמות מלאה (נבחר: ' + p.name + ')' : p.name;

    renderPartsList();
    saveState();
    lastSnapshot = currentSnapshot();
    updateUndoButton();
  }

  function renderProfilePreview(model) {
    var canvas = $('profile-canvas');
    if (!canvas || !model || !model.rings || !model.rings.length) return;
    var ctx = canvas.getContext('2d');
    var w = canvas.width;
    var h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#fffdf9';
    ctx.fillRect(0, 0, w, h);

    var pad = 14;
    var maxR = Math.max(model.maxRadius, 1);
    var totalH = Math.max(model.totalHeight, 1);
    var scale = Math.min((w / 2 - pad) / maxR, (h - pad * 2) / totalH);
    var cx = w / 2;
    var bottom = h - pad;

    function pxR(r) { return r * scale; }
    function py(y) { return bottom - y * scale; }

    var left = [];
    var right = [];
    model.rings.forEach(function (ring) {
      left.push({ x: cx - pxR(ring.radius), y: py(ring.y) });
      right.unshift({ x: cx + pxR(ring.radius), y: py(ring.y) });
    });

    ctx.beginPath();
    ctx.moveTo(cx, bottom);
    left.forEach(function (p) { ctx.lineTo(p.x, p.y); });
    ctx.lineTo(cx, py(model.totalHeight));
    right.forEach(function (p) { ctx.lineTo(p.x, p.y); });
    ctx.closePath();
    ctx.fillStyle = 'rgba(122,79,143,0.14)';
    ctx.fill();
    ctx.strokeStyle = '#7a4f8f';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(122,79,143,0.18)';
    ctx.lineWidth = 1;
    model.rings.forEach(function (ring) {
      ctx.beginPath();
      ctx.moveTo(cx - pxR(ring.radius), py(ring.y));
      ctx.lineTo(cx + pxR(ring.radius), py(ring.y));
      ctx.stroke();
    });
  }

  function renderTable(part, rows) {
    var wrap = $('results-table-wrap');
    wrap.innerHTML = '';

    var table = document.createElement('table');
    table.className = 'results-table';

    var thead = document.createElement('thead');
    thead.innerHTML =
      '<tr><th>שורה</th><th>הוראה מקורית</th><th>מספר עיניים</th>' +
      '<th>סוג שינוי</th><th>הערה ויזואלית</th></tr>';
    table.appendChild(thead);

    var tbody = document.createElement('tbody');

    rows.forEach(function (row) {
      var tr = document.createElement('tr');
      tr.className = 'change-' + row.changeType;

      tr.innerHTML =
        '<td>R' + row.rowNumber + '</td>' +
        '<td class="instruction-cell">' + escapeHtml(row.originalInstruction) + '</td>' +
        '<td class="count-cell">' + (row.changeType === 'unknown' ? '?' : row.stitchCount) + '</td>' +
        '<td><span class="badge badge-' + row.changeType + '">' +
          CrochetParser.changeTypeLabel(row.changeType) + '</span></td>' +
        '<td>' + escapeHtml(row.visualNote) + '</td>';

      tr.addEventListener('click', function () {
        var highlighted = viewer.highlightRow(row.rowNumber);
        tbody.querySelectorAll('tr').forEach(function (r) { r.classList.remove('selected'); });
        if (highlighted !== null) tr.classList.add('selected');
      });

      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    wrap.appendChild(table);
    $('results-section').classList.remove('hidden');

    var counts = rows.map(function (r) { return r.stitchCount; });
    $('results-summary').textContent =
      'החלק "' + part.name + '"' + (part.count === 2 ? ' (×2)' : '') + ': ' +
      rows.length + ' שורות, מקסימום ' + Math.max.apply(null, counts) +
      ' עיניים בשורה. לחיצה על שורה תדגיש אותה במודל.';
  }

  // ===== הודעות =====
  function renderEditableTable(part, rows) {
    var wrap = $('results-table-wrap');
    wrap.innerHTML = '';

    var table = document.createElement('table');
    table.className = 'results-table';

    var thead = document.createElement('thead');
    thead.innerHTML =
      '<tr><th>שורה</th><th>הוראה לעריכה</th><th>מספר עיניים</th>' +
      '<th>סוג שינוי</th><th>הערה ויזואלית</th></tr>';
    table.appendChild(thead);

    var tbody = document.createElement('tbody');

    rows.forEach(function (row) {
      var tr = document.createElement('tr');
      tr.className = 'change-' + row.changeType;

      var rowCell = document.createElement('td');
      rowCell.textContent = 'R' + row.rowNumber;

      var instructionCell = document.createElement('td');
      instructionCell.className = 'instruction-cell';
      var input = document.createElement('input');
      input.className = 'row-edit-input';
      input.value = row.originalInstruction;
      input.setAttribute('aria-label', 'עריכת הוראה לשורה R' + row.rowNumber);
      input.addEventListener('click', function (e) { e.stopPropagation(); });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          input.blur();
        }
        if (e.key === 'Escape') {
          input.value = row.originalInstruction;
          input.blur();
        }
      });
      input.addEventListener('change', function () {
        var nextInstruction = input.value.trim();
        if (!nextInstruction || nextInstruction === row.originalInstruction) return;
        rememberState();
        part.pattern = replacePatternRow(part.pattern, row.rowNumber, nextInstruction);
        if (part.id === selectedPartId) $('pattern-input').value = part.pattern;
        renderAll();
        setAutosaveStatus('שורה R' + row.rowNumber + ' עודכנה');
      });
      instructionCell.appendChild(input);

      var countCell = document.createElement('td');
      countCell.className = 'count-cell';
      countCell.textContent = row.changeType === 'unknown' ? '?' : row.stitchCount;

      var typeCell = document.createElement('td');
      typeCell.innerHTML = '<span class="badge badge-' + row.changeType + '">' +
        CrochetParser.changeTypeLabel(row.changeType) + '</span>';

      var noteCell = document.createElement('td');
      noteCell.textContent = row.visualNote;

      tr.appendChild(rowCell);
      tr.appendChild(instructionCell);
      tr.appendChild(countCell);
      tr.appendChild(typeCell);
      tr.appendChild(noteCell);

      tr.addEventListener('click', function () {
        var highlighted = viewer.highlightRow(row.rowNumber);
        tbody.querySelectorAll('tr').forEach(function (r) { r.classList.remove('selected'); });
        if (highlighted !== null) tr.classList.add('selected');
      });

      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    wrap.appendChild(table);
    $('results-section').classList.remove('hidden');

    var counts = rows.map(function (r) { return r.stitchCount; });
    $('results-summary').textContent =
      'החלק "' + part.name + '"' + (part.count === 2 ? ' (×2)' : '') + ': ' +
      rows.length + ' שורות, מקסימום ' + Math.max.apply(null, counts) +
      ' עיניים בשורה. אפשר לערוך הוראות בתוך הטבלה; לחיצה על שורה מדגישה אותה במודל.';
  }

  function replacePatternRow(pattern, rowNumber, nextInstruction) {
    var lines = String(pattern || '').split(/\r?\n/);
    var output = [];
    var replaced = false;

    lines.forEach(function (line) {
      var m = line.trim().match(/^R?(\d+)(?:\s*[-–]\s*R?(\d+))?\s*[:.]\s*(.+)$/i);
      if (!m || replaced) {
        output.push(line);
        return;
      }

      var from = parseInt(m[1], 10);
      var to = m[2] ? parseInt(m[2], 10) : from;
      if (to < from) { var tmp = from; from = to; to = tmp; }

      if (rowNumber < from || rowNumber > to) {
        output.push(line);
        return;
      }

      if (from === to) {
        output.push('R' + rowNumber + ': ' + nextInstruction);
      } else {
        for (var r = from; r <= to; r++) {
          output.push('R' + r + ': ' + (r === rowNumber ? nextInstruction : m[3].trim()));
        }
      }
      replaced = true;
    });

    if (!replaced) output.push('R' + rowNumber + ': ' + nextInstruction);
    return output.join('\n');
  }

  function clearMessages() {
    var box = $('messages');
    box.innerHTML = '';
    box.classList.add('hidden');
  }

  function showMessage(text, type) {
    var box = $('messages');
    var div = document.createElement('div');
    div.className = 'message ' + (type || 'error');
    div.textContent = text;
    box.appendChild(div);
    box.classList.remove('hidden');
  }

  function runTestsAndShow() {
    var res = CrochetTests.runParserTests();
    var el = $('tests-result');
    el.textContent = res.passed + ' / ' + res.total + ' בדיקות עברו' +
      (res.failed > 0 ? ' — יש כשלים! פתחו את ה-Console לפרטים' : ' ✓');
    el.className = res.failed > 0 ? 'tests-fail' : 'tests-pass';
  }

  function escapeHtml(s) {
    var div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }

  document.addEventListener('DOMContentLoaded', init);

})();
