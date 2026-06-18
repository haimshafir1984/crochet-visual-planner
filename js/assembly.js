/**
 * assembly.js — מנוע הרכבת חלקים
 * ---------------------------------
 * מקבל רשימת חלקים (לכל אחד תבנית, נתוני חוט והגדרות חיבור)
 * ומחשב לכל חלק את המיקום והסיבוב שלו בדמות המורכבת.
 *
 * מודל החיבור:
 *   כל חלק (חוץ מהחלק הראשי) מחובר לחלק-אב בנקודה על פני השטח שלו:
 *   - גובה   (0% = תחתית, 100% = קצה עליון של חלק האב)
 *   - זווית  (מעלות סביב ציר האב: 0 = קדימה, 90 = צד)
 *   - הטיה   (מעלות — סיבוב סביב המשיק, מטה/מעלה)
 *   החלק "צומח" החוצה מנקודת החיבור בכיוון הנורמל של פני השטח —
 *   בדיוק כמו תפירת חלק אמיגורומי על חלק אחר.
 *
 *   כמות 2 = זוג סימטרי: עותק שני בזווית הנגדית (90 ← ‎-90‎),
 *   כמו זוג אוזניים.
 */

(function (global) {
  'use strict';

  /** רדיוס הגוף בגובה y נתון (אינטרפולציה בין שורות המודל) */
  function radiusAtY(model, y) {
    var rings = model.rings;
    if (rings.length === 0) return 0;
    if (y <= 0) return rings[0].radius * Math.max(0, (rings[0].y > 0 ? y / rings[0].y : 0));

    var i = 0;
    while (i < rings.length && rings[i].y < y) i++;

    if (i === 0) {
      return rings[0].radius * (rings[0].y > 0 ? y / rings[0].y : 1);
    }
    if (i >= rings.length) {
      var last = rings[rings.length - 1];
      var closed = last.radius <= model.maxRadius * 0.45;
      if (!closed) return last.radius;
      var t1 = (y - last.y) / Math.max(model.totalHeight - last.y, 0.0001);
      return last.radius * Math.max(0, 1 - t1);
    }
    var a = rings[i - 1], b = rings[i];
    var t = (y - a.y) / Math.max(b.y - a.y, 0.0001);
    return a.radius + (b.radius - a.radius) * t;
  }

  /**
   * נקודה על פני השטח של חלק-אב:
   * @returns {{ y, r, normal2d: {r, y} }} — רדיוס ונורמל (במישור הפרופיל)
   */
  function surfaceAt(model, heightFrac) {
    var frac = Math.max(0.02, Math.min(0.98, heightFrac));
    var y = frac * model.totalHeight;
    var r = radiusAtY(model, y);

    // נורמל מתוך שיפוע הפרופיל (נגזרת נומרית)
    var eps = Math.max(model.totalHeight * 0.03, 0.01);
    var rBelow = radiusAtY(model, y - eps);
    var rAbove = radiusAtY(model, y + eps);
    var dR = rAbove - rBelow;
    var dY = 2 * eps;
    var len = Math.sqrt(dR * dR + dY * dY) || 1;
    // כמו ב-viewer: כיוון פרופיל u=(dR,dY) ← נורמל n=(dY,−dR)
    return { y: y, r: r, normal2d: { r: dY / len, y: -dR / len } };
  }

  /**
   * מטריצת חיבור של חלק-בן על חלק-אב (במערכת הצירים של האב).
   * @param parentModel - מודל האב
   * @param attach - { heightPct, angleDeg, tiltDeg }
   * @param childYarn - עובי חוט הבן (לשיקוע קל בנקודת התפירה)
   */
  function attachMatrix(parentModel, attach, childYarn, angleDeg) {
    var surf = surfaceAt(parentModel, (attach.heightPct || 50) / 100);
    var th = (angleDeg || 0) * Math.PI / 180;
    var cos = Math.cos(th), sin = Math.sin(th);

    var N = new THREE.Vector3(cos * surf.normal2d.r, surf.normal2d.y, sin * surf.normal2d.r).normalize();
    var T = new THREE.Vector3(-sin, 0, cos); // משיק — ציר ההטיה
    var P = new THREE.Vector3(cos * surf.r, surf.y, sin * surf.r);

    // שיקוע קל פנימה כדי שהחלקים "יתפרו" ולא ירחפו
    P.addScaledVector(N, -(childYarn || 3) * 0.8);

    // יישור: ציר הצמיחה של הבן (Y+) מתיישר עם הנורמל של האב
    var q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), N);

    // הטיה נוספת סביב המשיק (חיובי = כלפי מטה)
    var tilt = (attach.tiltDeg || 0) * Math.PI / 180;
    if (tilt !== 0) {
      var qTilt = new THREE.Quaternion().setFromAxisAngle(T, tilt);
      q.premultiply(qTilt);
      // ההטיה מסובבת גם את נקודת העיגון? לא — רק את הכיוון. P נשאר.
    }

    var m = new THREE.Matrix4();
    m.compose(P, q, new THREE.Vector3(1, 1, 1));
    return m;
  }

  /**
   * הפונקציה המרכזית: מחשבת את כל החלקים והמיקומים.
   *
   * @param parts - [{ id, name, pattern, yarnMm, rowHeightMm, color, count, attach }]
   *   attach: { parentId, heightPct, angleDeg, tiltDeg } או null לחלק הראשי
   * @returns {{ items: [{ partId, name, color, parse, model, matrices: [Matrix4] }], errors: [string] }}
   */
  function layout(parts) {
    var errors = [];
    var byId = {};

    // שלב א: ניתוח ובניית מודל לכל חלק
    var entries = parts.map(function (p) {
      var parse = CrochetParser.parsePattern(p.pattern);
      parse.errors.forEach(function (e) { errors.push(p.name + ': ' + e); });
      var model = CrochetModelBuilder.buildVisualModel(parse.rows, p.yarnMm, p.rowHeightMm, 1, p.shape || null);
      var entry = { part: p, parse: parse, model: model, matrices: null };
      byId[p.id] = entry;
      return entry;
    });

    // שלב ב: פתרון מיקומים — קודם שורשים, אחר כך בנים (איטרטיבי, עמיד למעגלים)
    var guard = entries.length + 2;
    while (guard-- > 0) {
      var progress = false;

      entries.forEach(function (entry) {
        if (entry.matrices) return;
        var p = entry.part;
        var a = p.attach;
        var isRoot = !a || !a.parentId || !byId[a.parentId];

        if (isRoot) {
          // חלק ראשי — במרכז. אם יש כמה עותקים, מסדרים זה לצד זה.
          var ms = [];
          var spacing = entry.model.maxRadius * 2.4;
          for (var c = 0; c < (p.count || 1); c++) {
            var m = new THREE.Matrix4();
            m.makeTranslation(c * spacing, 0, 0);
            ms.push(m);
          }
          entry.matrices = ms;
          progress = true;
          return;
        }

        var parentEntry = byId[a.parentId];
        if (!parentEntry.matrices) return; // האב עוד לא נפתר

        // זוויות העותקים: כמות 2 = זוג סימטרי (זווית ומולה)
        var angles = (p.count === 2)
          ? [a.angleDeg || 0, -(a.angleDeg || 0)]
          : [a.angleDeg || 0];

        var result = [];
        parentEntry.matrices.forEach(function (parentM) {
          angles.forEach(function (ang) {
            var local = attachMatrix(parentEntry.model, a, p.yarnMm, ang);
            var world = new THREE.Matrix4().multiplyMatrices(parentM, local);
            result.push(world);
          });
        });
        entry.matrices = result;
        progress = true;
      });

      if (!progress) break;
    }

    // חלקים שלא נפתרו (מעגל בחיבורים) — מציבים בצד ומדווחים
    entries.forEach(function (entry, i) {
      if (!entry.matrices) {
        errors.push('לא ניתן לחבר את "' + entry.part.name + '" — בדקו שאין מעגל בחיבורים');
        var m = new THREE.Matrix4().makeTranslation((i + 1) * entry.model.maxRadius * 3, 0, 0);
        entry.matrices = [m];
      }
    });

    return {
      items: entries.map(function (e) {
        return {
          partId: e.part.id,
          name: e.part.name,
          color: e.part.color,
          parse: e.parse,
          model: e.model,
          matrices: e.matrices
        };
      }),
      errors: errors
    };
  }

  global.CrochetAssembly = {
    layout: layout,
    surfaceAt: surfaceAt
  };

})(typeof window !== 'undefined' ? window : globalThis);
