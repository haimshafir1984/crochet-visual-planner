/**
 * modelBuilder.js — בונה המודל הוויזואלי
 * ----------------------------------------
 * מקבל את תוצאת הניתוח (רשימת שורות עם מספרי עיניים)
 * ומחשב לכל שורה: רדיוס, גובה וצבע — נתונים מוכנים לתצוגה תלת־ממדית.
 *
 * ההיגיון:
 *   היקף השורה ≈ מספר העיניים × רוחב עין (≈ עובי החוט)
 *   רדיוס = (עיניים × עובי חוט) / (2π)
 *
 *   גובה שורה — מודל "קשת כדורית" (בד ממולא):
 *   רצף של הגדלות (או הקטנות) יוצר כיפה. על כיפה כדורית ברדיוס R,
 *   שורה שנמצאת ברדיוס r מטפסת בגובה:
 *     Δy = Δr × tan(asin(r/R))
 *   כלומר: ליד הקוטב (r קטן) השורות כמעט שטוחות וצפופות,
 *   וליד "קו המשווה" הן כמעט אנכיות — בדיוק כמו כדור אמיתי.
 *   מקדם שיטוח 0.75 מדמה את הדחיסה של מילוי אמיתי.
 *   שורות קבועות מקבלות Δy = גובה שורה רגיל.
 */

(function (global) {
  'use strict';

  /**
   * @param {Array} rows         - שורות מנותחות מה-parser
   * @param {number} yarnThicknessMm - עובי חוט במ"מ (= גם רוחב עין גם קשת)
   * @param {number} rowHeightMm - גובה מינימלי לשורות קבועות (מאפשר למשתמש למתוח)
   * @param {number} scale       - קנה מידה לתצוגה
   * @returns {{ rings, totalHeight, maxRadius, rowHeight, yarnThickness }}
   */
  function buildVisualModel(rows, yarnThicknessMm, rowHeightMm, scale, options) {
    var sc   = (scale > 0 ? scale : 1);
    var opts = options || {};
    var widthScale = opts.widthScale > 0 ? opts.widthScale : 1;
    var heightScale = opts.heightScale > 0 ? opts.heightScale : 1;
    var partType = opts.partType || 'round';
    var stuffing = clamp(opts.stuffing == null ? 0.65 : opts.stuffing, 0, 1);
    var tension = clamp(opts.tension == null ? 0.55 : opts.tension, 0, 1);
    var stiffness = clamp(opts.stiffness == null ? 0.45 : opts.stiffness, 0, 1);
    var rounding = clamp(opts.rounding == null ? 0.72 : opts.rounding, 0, 1);
    var typeCfg = partTypeConfig(partType);
    var yarn = (yarnThicknessMm > 0 ? yarnThicknessMm : 3) * sc;
    var rowH = (rowHeightMm > 0 ? rowHeightMm : yarn) * sc;

    // מקדם שיטוח: מילוי אמיתי דוחס מעט את הכיפות (1 = חצי כדור מושלם)
    var CAP_FLATTEN = 0.9 * typeCfg.capHeight;
    // שורת שינוי לא נמתחת ביותר מפי 2 מגובה שורה רגיל
    var MAX_ROW_STRETCH = 2.0 * (1 + (1 - tension) * 0.22);

    // --- שלב א: רדיוס לכל שורה ---
    var radii = [];
    var maxRadius = 0;
    var pressure = typeCfg.pressure * (0.65 + stuffing * 0.7);
    var stitchCompression = 1 - tension * 0.10;
    for (var i = 0; i < rows.length; i++) {
      var r = ((rows[i].stitchCount * yarn) / (2 * Math.PI)) *
        widthScale * stitchCompression * (1 + pressure * 0.08);
      radii.push(r);
      if (r > maxRadius) maxRadius = r;
    }

    /**
     * רדיוס היעד של "הכיפה" שהשורה שייכת אליה:
     * להגדלות — הרדיוס בסוף רצף ההגדלות (לאן הכיפה מתרחבת),
     * להקטנות — הרדיוס שלפני תחילת רצף ההקטנות (מאיפה הכיפה נסגרת).
     */
    function capTargetRadius(index) {
      var t = rows[index].changeType;
      var j;
      if (t === 'decrease') {
        j = index;
        while (j > 0 && rows[j].changeType === 'decrease') j--;
        return radii[j]; // השורה האחרונה לפני רצף ההקטנות
      }
      // start / increase — הולכים קדימה עד סוף רצף ההגדלות
      j = index;
      while (j < rows.length - 1 &&
             (rows[j + 1].changeType === 'increase' || rows[j + 1].changeType === 'start')) j++;
      return radii[j];
    }

    // --- שלב ב: גובה לכל שורה לפי מודל הקשת הכדורית ---
    var rings    = [];
    var currentY = 0;

    for (var k = 0; k < rows.length; k++) {
      var row        = rows[k];
      var radius     = radii[k];
      var prevRadius = k === 0 ? 0 : radii[k - 1];
      var deltaR     = Math.abs(radius - prevRadius);

      var deltaY;
      if (deltaR < rowH * 0.01) {
        // שורה קבועה — קטע גלילי בגובה שורה רגיל
        deltaY = rowH * typeCfg.constantHeight;
      } else {
        var capR = Math.max(capTargetRadius(k), radius, 0.001);
        // מיקום אמצע השורה על הכיפה
        var midR  = Math.min((radius + prevRadius) / 2 / capR, 0.999);
        var tanT  = midR / Math.sqrt(1 - midR * midR); // tan(asin(midR))
        deltaY = CAP_FLATTEN * deltaR * tanT;
        deltaY = Math.min(deltaY, rowH * MAX_ROW_STRETCH);
        deltaY = Math.max(deltaY, rowH * 0.12);
      }

      // אורך הבד בפועל לאורך הפרופיל — קובע את גודל התפר בהדמיה
      var deltaS = Math.sqrt(deltaR * deltaR + deltaY * deltaY);

      deltaY *= heightScale;
      deltaS = Math.sqrt(deltaR * deltaR + deltaY * deltaY);
      currentY += deltaY;

      rings.push({
        rowNumber:   row.rowNumber,
        y:           currentY - deltaY / 2,   // מרכז השורה
        deltaY:      deltaY,
        deltaS:      deltaS,
        radius:      radius,
        stitchCount: row.stitchCount,
        changeType:  row.changeType
      });
    }

    rings = relaxRings(rings, {
      yarn: yarn,
      rowH: rowH,
      maxRadius: maxRadius,
      partType: partType,
      pressure: pressure,
      tension: tension,
      stiffness: stiffness,
      rounding: rounding,
      typeCfg: typeCfg
    });

    currentY = rings.length ? rings[rings.length - 1].y + rings[rings.length - 1].deltaY / 2 : 0;
    maxRadius = 0;
    for (var mr = 0; mr < rings.length; mr++) {
      if (rings[mr].radius > maxRadius) maxRadius = rings[mr].radius;
    }

    return {
      rings:       rings,
      totalHeight: currentY,      // קצה עליון השורה האחרונה = מיקום הקוטב העליון
      maxRadius:   maxRadius,
      rowHeight:   rowH,
      yarnThickness: yarn,
      partType: partType,
      physical: {
        stuffing: stuffing,
        tension: tension,
        stiffness: stiffness,
        rounding: rounding,
        pressure: pressure
      }
    };
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, Number(v)));
  }

  function mix(a, b, t) {
    return a + (b - a) * t;
  }

  function partTypeConfig(type) {
    var map = {
      round:  { pressure: 1.00, smooth: 0.72, capHeight: 0.95, constantHeight: 0.95, flatten: 1.00, taper: 0.00 },
      body:   { pressure: 0.92, smooth: 0.62, capHeight: 0.86, constantHeight: 1.08, flatten: 1.00, taper: 0.05 },
      limb:   { pressure: 0.62, smooth: 0.46, capHeight: 0.70, constantHeight: 1.18, flatten: 0.74, taper: 0.12 },
      muzzle: { pressure: 0.82, smooth: 0.52, capHeight: 0.72, constantHeight: 0.82, flatten: 0.86, taper: 0.20 },
      ear:    { pressure: 0.28, smooth: 0.32, capHeight: 0.42, constantHeight: 0.50, flatten: 0.38, taper: 0.04 },
      flat:   { pressure: 0.18, smooth: 0.24, capHeight: 0.30, constantHeight: 0.42, flatten: 0.30, taper: 0.00 },
      cone:   { pressure: 0.58, smooth: 0.35, capHeight: 0.92, constantHeight: 1.05, flatten: 0.82, taper: 0.28 }
    };
    return map[type] || map.round;
  }

  function relaxRings(source, opts) {
    if (!source.length) return source;
    var rings = source.map(function (r) {
      return {
        rowNumber: r.rowNumber,
        y: r.y,
        deltaY: r.deltaY,
        deltaS: r.deltaS,
        radius: r.radius,
        naturalRadius: r.radius,
        stitchCount: r.stitchCount,
        changeType: r.changeType
      };
    });

    var smooth = clamp(opts.typeCfg.smooth * 0.55 + opts.rounding * 0.45 - opts.stiffness * 0.18, 0.08, 0.88);
    var maxR = Math.max(opts.maxRadius, opts.yarn);

    for (var i = 0; i < rings.length; i++) {
      var t = rings.length === 1 ? 0 : i / (rings.length - 1);
      var dome = Math.sin(Math.PI * t);
      var inflate = opts.pressure * dome * maxR * 0.10;
      var taper = opts.typeCfg.taper * t * maxR * 0.18;
      rings[i].radius = Math.max(opts.yarn * 0.12, rings[i].radius + inflate - taper);
      rings[i].deltaY *= mix(opts.typeCfg.flatten, 1, opts.stiffness * 0.45);
    }

    var iterations = 10 + Math.round(opts.rounding * 14);
    for (var pass = 0; pass < iterations; pass++) {
      var next = rings.map(function (r) { return r.radius; });
      for (var j = 1; j < rings.length - 1; j++) {
        var neighbor = (rings[j - 1].radius + rings[j + 1].radius) / 2;
        var naturalPull = rings[j].naturalRadius;
        var target = mix(naturalPull, neighbor, smooth);
        var changeBias = rings[j].changeType === 'constant' ? 0.14 : 0.06;
        next[j] = mix(rings[j].radius, target, smooth * (0.22 + changeBias));
      }
      for (var n = 1; n < rings.length - 1; n++) {
        rings[n].radius = Math.max(opts.yarn * 0.10, next[n]);
      }
    }

    if (opts.partType === 'ear' || opts.partType === 'flat') {
      for (var e = 0; e < rings.length; e++) {
        rings[e].deltaY *= opts.partType === 'ear' ? 0.62 : 0.42;
        rings[e].radius *= opts.partType === 'ear' ? 1.10 : 1.18;
      }
    }

    var y = 0;
    for (var rIdx = 0; rIdx < rings.length; rIdx++) {
      var prevR = rIdx === 0 ? 0 : rings[rIdx - 1].radius;
      var dR = Math.abs(rings[rIdx].radius - prevR);
      rings[rIdx].deltaS = Math.sqrt(dR * dR + rings[rIdx].deltaY * rings[rIdx].deltaY);
      y += rings[rIdx].deltaY;
      rings[rIdx].y = y - rings[rIdx].deltaY / 2;
    }

    return rings;
  }

  /**
   * בונה את פרופיל הגוף עבור LatheGeometry:
   * רשימת נקודות (radius, y) מלמטה למעלה, כולל סגירה בקצוות.
   * אם הצורה מתחילה/מסתיימת בשורה קטנה — הפרופיל נסגר לנקודה (קודקוד).
   */
  function buildLatheProfile(model) {
    var pts = [];
    var rings = model.rings;
    if (rings.length === 0) return pts;

    // סגירה תחתונה: מתחילים מרדיוס ~0 בגובה 0 (טבעת הקסם)
    pts.push({ x: 0.001, y: 0 });

    for (var i = 0; i < rings.length; i++) {
      pts.push({ x: Math.max(rings[i].radius, 0.001), y: rings[i].y });
    }

    // סגירה עליונה: אם השורה האחרונה צרה יחסית — סוגרים לנקודה.
    var last = rings[rings.length - 1];
    var closeThreshold = model.maxRadius * 0.45;
    if (last.radius <= closeThreshold) {
      pts.push({ x: 0.001, y: model.totalHeight });
    } else {
      // נשאר פתוח — מוסיפים שפה קטנה פנימה כדי שלא ייראה "חתוך"
      pts.push({ x: Math.max(last.radius * 0.99, 0.001), y: model.totalHeight });
    }

    return pts;
  }

  /**
   * פרופיל "מחורץ" לGatheGeometry: בכל שורה — גבנון קל מעל רדיוס הגוף,
   * ובין שורות — עמק קל מתחת לרדיוס. יוצר מרקם חוט-שורה ריאליסטי
   * בתוך רשת יחידה, ללא z-fighting בין גוף לטבעות.
   */
  function buildRibbedLatheProfile(model) {
    var pts = [];
    var rings = model.rings;
    if (rings.length === 0) return pts;
    var yarn = model.yarnThickness;

    pts.push({ x: 0.001, y: 0 });

    for (var i = 0; i < rings.length; i++) {
      var ring  = rings[i];
      // גובה הגבנון: 10% מגובה השורה, לא יותר מ-12% מהרדיוס (חלקים צרים נשארים חלקים)
      var tube  = Math.min(ring.deltaY * 0.10, yarn * 0.12, ring.radius * 0.04);

      // עמק לפני הגבנון: רק 1% שקיעה — גרוב עדין, לא חריץ עמוק
      if (i > 0) {
        var prev = rings[i - 1];
        pts.push({
          x: Math.max(((prev.radius + ring.radius) / 2) * 0.99, 0.001),
          y: (prev.y + ring.y) / 2
        });
      }

      // גבנון: הגבוה ביותר בשורה, בולט מעל רדיוס הגוף
      pts.push({ x: Math.max(ring.radius + tube, 0.001), y: ring.y });
    }

    // שלוחה לאחר השורה האחרונה ואז סגירה לקוטב
    var last = rings[rings.length - 1];
    pts.push({
      x: Math.max(last.radius * 0.99, 0.001),
      y: last.y + last.deltaY * 0.38
    });
    if (last.radius <= model.maxRadius * 0.45) {
      pts.push({ x: 0.001, y: model.totalHeight });
    } else {
      pts.push({ x: Math.max(last.radius * 0.99, 0.001), y: model.totalHeight });
    }

    return pts;
  }

  var CrochetModelBuilder = {
    buildVisualModel:        buildVisualModel,
    buildLatheProfile:       buildLatheProfile,
    buildRibbedLatheProfile: buildRibbedLatheProfile
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CrochetModelBuilder;
  } else {
    global.CrochetModelBuilder = CrochetModelBuilder;
  }

})(typeof window !== 'undefined' ? window : globalThis);
