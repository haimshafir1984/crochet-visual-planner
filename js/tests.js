/**
 * tests.js — בדיקות למנתח התבנית
 * --------------------------------
 * הרצה בדפדפן: לחיצה על "הרץ בדיקות" בתחתית הדף, או בקונסול: CrochetTests.runParserTests()
 * הרצה ב-Node:  node js/tests.js
 */

(function (global) {
  'use strict';

  // ב-Node טוענים את ה-parser כמודול; בדפדפן הוא כבר גלובלי
  var Parser = (typeof module !== 'undefined' && module.exports)
    ? require('./parser.js')
    : global.CrochetParser;

  function runParserTests() {
    var results = [];

    function check(name, actual, expected) {
      var ok = JSON.stringify(actual) === JSON.stringify(expected);
      results.push({ name: name, ok: ok, actual: actual, expected: expected });
      var msg = (ok ? '✓ עבר: ' : '✗ נכשל: ') + name;
      if (!ok) {
        msg += '\n  צפוי:  ' + JSON.stringify(expected) +
               '\n  התקבל: ' + JSON.stringify(actual);
      }
      console.log(msg);
    }

    // --- הבדיקה המרכזית: התבנית לדוגמה ---
    var example = [
      'R1: MR 6sc',
      'R2: 6inc',
      'R3: (sc, inc)x6',
      'R4: (2sc, inc)x6',
      'R5-R10: 24sc',
      'R11: (2sc, dec)x6',
      'R12: (sc, dec)x6',
      'R13: 6dec'
    ].join('\n');

    var parsed = Parser.parsePattern(example);
    check(
      'תבנית הדוגמה — מספרי עיניים',
      parsed.rows.map(function (r) { return r.stitchCount; }),
      [6, 12, 18, 24, 24, 24, 24, 24, 24, 24, 18, 12, 6]
    );
    check(
      'תבנית הדוגמה — מספרי שורות',
      parsed.rows.map(function (r) { return r.rowNumber; }),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]
    );
    check(
      'תבנית הדוגמה — סוגי שינוי',
      parsed.rows.map(function (r) { return r.changeType; }),
      ['start', 'increase', 'increase', 'increase',
       'constant', 'constant', 'constant', 'constant', 'constant', 'constant',
       'decrease', 'decrease', 'decrease']
    );
    check('תבנית הדוגמה — אין שגיאות', parsed.errors.length, 0);

    // --- בדיקות יחידה לאסימונים ---
    check('MR 6sc', Parser.parseInstruction('MR 6sc'), { stitchCount: 6, isStart: true });
    check('6inc', Parser.parseInstruction('6inc'), { stitchCount: 12, isStart: false });
    check('(sc, inc)x6', Parser.parseInstruction('(sc, inc)x6'), { stitchCount: 18, isStart: false });
    check('(2sc, inc)x6', Parser.parseInstruction('(2sc, inc)x6'), { stitchCount: 24, isStart: false });
    check('24sc', Parser.parseInstruction('24sc'), { stitchCount: 24, isStart: false });
    check('(2sc, dec)x6', Parser.parseInstruction('(2sc, dec)x6'), { stitchCount: 18, isStart: false });
    check('(sc, dec)x6', Parser.parseInstruction('(sc, dec)x6'), { stitchCount: 12, isStart: false });
    check('6dec', Parser.parseInstruction('6dec'), { stitchCount: 6, isStart: false });

    // שילוב קבוצה + אסימון נוסף
    check('(2sc, inc)x6, 3sc', Parser.parseInstruction('(2sc, inc)x6, 3sc'),
          { stitchCount: 27, isStart: false });

    // אותיות גדולות/קטנות ורווחים
    check('r2: 6INC (אותיות גדולות)',
          Parser.parsePattern('r1: mr 6sc\nr2: 6INC').rows.map(function (r) { return r.stitchCount; }),
          [6, 12]);

    // --- שורה לא מזוהה לא מפילה את המערכת ---
    var withBad = Parser.parsePattern('R1: MR 6sc\nR2: foobar\nR3: 6inc');
    check('שורה לא מזוהה — ממשיכים לנתח', withBad.rows.length, 3);
    check('שורה לא מזוהה — מסומנת unknown', withBad.rows[1].changeType, 'unknown');
    check('שורה לא מזוהה — נרשמת שגיאה', withBad.errors.length, 1);
    check('שורה אחרי שגיאה — ממשיכה נכון', withBad.rows[2].stitchCount, 12);

    // --- טווח שורות ---
    var range = Parser.parsePattern('R1: MR 6sc\nR2-R4: 6sc');
    check('טווח R2-R4 מתפרק ל-3 שורות',
          range.rows.map(function (r) { return r.rowNumber; }), [1, 2, 3, 4]);

    var total = results.length;
    var passed = results.filter(function (r) { return r.ok; }).length;
    var failed = total - passed;

    console.log('---');
    console.log('סה"כ: ' + passed + '/' + total + ' בדיקות עברו' + (failed ? ' — ' + failed + ' נכשלו!' : ''));

    return { total: total, passed: passed, failed: failed, results: results };
  }

  var CrochetTests = { runParserTests: runParserTests };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CrochetTests;
    // הרצה ישירה: node js/tests.js
    if (require.main === module) {
      var r = runParserTests();
      process.exit(r.failed > 0 ? 1 : 0);
    }
  } else {
    global.CrochetTests = CrochetTests;
  }

})(typeof window !== 'undefined' ? window : globalThis);
