/**
 * parser.js — מנתח תבניות קרושה
 * ---------------------------------
 * הופך טקסט של תבנית קרושה (אמיגורומי) למבנה נתונים של שורות,
 * כאשר לכל שורה: מספר שורה, ההוראה המקורית, מספר עיניים, סוג שינוי והערה ויזואלית.
 *
 * נקודת הכניסה המרכזית: parsePattern(text)
 */

(function (global) {
  'use strict';

  // ----- טבלת אסימונים (tokens) -----
  // כל אסימון מוגדר עם ביטוי רגולרי ופונקציה שמחזירה כמה עיניים הוא מייצר.
  // כדי להוסיף סוג עין חדש בעתיד — מוסיפים שורה לטבלה הזאת.
  var TOKEN_RULES = [
    {
      // "6sc" או "sc" — עיניים רגילות (single crochet)
      name: 'sc',
      regex: /^(\d*)\s*sc$/i,
      stitches: function (m) { return m[1] ? parseInt(m[1], 10) : 1; }
    },
    {
      // "6inc" או "inc" — הגדלה: כל הגדלה הופכת עין אחת לשתיים
      name: 'inc',
      regex: /^(\d*)\s*inc$/i,
      stitches: function (m) { return (m[1] ? parseInt(m[1], 10) : 1) * 2; }
    },
    {
      // "6dec" או "dec" — הקטנה: כל הקטנה מאחדת שתי עיניים לאחת
      name: 'dec',
      regex: /^(\d*)\s*dec$/i,
      stitches: function (m) { return m[1] ? parseInt(m[1], 10) : 1; }
    },
    {
      // "6hdc" / "6dc" — עיניים אחרות שנספרות כעין אחת כל אחת (הרחבה עתידית קלה)
      name: 'hdc-dc',
      regex: /^(\d*)\s*(hdc|dc|tr|sl\s*st|slst)$/i,
      stitches: function (m) { return m[1] ? parseInt(m[1], 10) : 1; }
    }
  ];

  /**
   * מנתח אסימון בודד, למשל "sc", "2sc", "inc", "6dec".
   * מחזיר מספר עיניים, או null אם האסימון לא מוכר.
   */
  function parseToken(token) {
    var t = token.trim();
    if (!t) return null;
    for (var i = 0; i < TOKEN_RULES.length; i++) {
      var m = t.match(TOKEN_RULES[i].regex);
      if (m) return TOKEN_RULES[i].stitches(m);
    }
    return null;
  }

  /**
   * מפצל רשימת אסימונים מופרדת בפסיקים ומסכם את העיניים.
   * מחזיר מספר, או null אם אחד האסימונים לא מוכר.
   */
  function sumTokenList(text) {
    var parts = text.split(',');
    var total = 0;
    for (var i = 0; i < parts.length; i++) {
      var n = parseToken(parts[i]);
      if (n === null) return null;
      total += n;
    }
    return total;
  }

  /**
   * מנתח הוראת שורה שלמה (החלק שאחרי "R1:").
   * מחזיר אובייקט { stitchCount, isStart } או null אם ההוראה לא מובנת.
   *
   * תומך ב:
   *   "MR 6sc" / "MR 6"          — טבעת קסם
   *   "(sc, inc)x6"              — חזרה על קבוצה
   *   "6inc" / "24sc" / "6dec"   — אסימון בודד
   *   "sc, inc, sc"              — רשימת אסימונים
   *   שילוב: "(2sc, inc)x6, 3sc" — קבוצה ועוד אסימונים
   */
  function parseInstruction(instruction) {
    var instr = instruction.trim();
    if (!instr) return null;

    // --- טבעת קסם: "MR 6sc", "MR 6", "6sc in MR" ---
    var mr = instr.match(/^MR\s+(\d+)\s*(sc)?$/i) ||
             instr.match(/^(\d+)\s*sc\s+in\s+MR$/i) ||
             instr.match(/^MR\s*\(?\s*(\d+)\s*(sc)?\s*\)?$/i);
    if (mr) {
      return { stitchCount: parseInt(mr[1], 10), isStart: true };
    }

    // --- פירוק כללי: רצף של "קבוצות" מופרדות בפסיקים ברמה העליונה.
    // קבוצה יכולה להיות "(....)xN" או אסימון רגיל.
    // כדי לא להסתבך עם פסיקים בתוך סוגריים, סורקים ידנית.
    var total = 0;
    var i = 0;
    var s = instr;

    while (i < s.length) {
      // דילוג על רווחים ופסיקים
      while (i < s.length && (s[i] === ' ' || s[i] === ',' || s[i] === '\t')) i++;
      if (i >= s.length) break;

      if (s[i] === '(' || s[i] === '[') {
        // קבוצה בסוגריים
        var close = (s[i] === '(') ? ')' : ']';
        var end = s.indexOf(close, i + 1);
        if (end === -1) return null; // סוגריים לא סגורים
        var inner = s.substring(i + 1, end);
        // אחרי הסוגריים מצפים ל-xN או *N
        var rest = s.substring(end + 1);
        var rep = rest.match(/^\s*[x×*]\s*(\d+)/i);
        if (!rep) return null;
        var innerSum = sumTokenList(inner);
        if (innerSum === null) return null;
        total += innerSum * parseInt(rep[1], 10);
        i = end + 1 + rep[0].length;
      } else {
        // אסימון בודד — עד הפסיק הבא (או סוף המחרוזת)
        var nextComma = s.indexOf(',', i);
        var tokenEnd = (nextComma === -1) ? s.length : nextComma;
        var tok = s.substring(i, tokenEnd);
        var n = parseToken(tok);
        if (n === null) return null;
        total += n;
        i = tokenEnd;
      }
    }

    if (total === 0) return null;
    return { stitchCount: total, isStart: false };
  }

  /** הערה ויזואלית בעברית לפי סוג השינוי */
  function visualNoteFor(changeType) {
    switch (changeType) {
      case 'start':    return 'טבעת התחלה קטנה';
      case 'increase': return 'התרחבות';
      case 'constant': return 'אזור קבוע (גלילי)';
      case 'decrease': return 'סגירה / היצרות';
      default:         return 'לא זוהה';
    }
  }

  /** שם סוג השינוי בעברית — לתצוגה בטבלה */
  function changeTypeLabel(changeType) {
    switch (changeType) {
      case 'start':    return 'התחלה';
      case 'increase': return 'הרחבה';
      case 'constant': return 'קבוע';
      case 'decrease': return 'הקטנה';
      default:         return 'לא זוהה';
    }
  }

  /**
   * הפונקציה המרכזית: מנתחת טקסט תבנית שלם.
   *
   * @param {string} text - טקסט התבנית, שורה לכל הוראה.
   * @returns {{ rows: Array, errors: Array<string> }}
   *
   * כל שורה במערך rows:
   * { rowNumber, originalInstruction, stitchCount, changeType, visualNote }
   *
   * שורות שלא זוהו מקבלות changeType: "unknown" ו-stitchCount של השורה הקודמת
   * (כדי שההדמיה לא תקרוס) — והן נרשמות גם ב-errors.
   */
  function parsePattern(text) {
    var rows = [];
    var errors = [];
    var prevCount = 0;

    var lines = String(text || '').split(/\r?\n/);

    for (var li = 0; li < lines.length; li++) {
      var line = lines[li].trim();
      if (!line) continue;

      // תומך ב: "R1: ...", "R5-R10: ...", "1: ...", "5-10: ..."
      var m = line.match(/^R?(\d+)(?:\s*[-–]\s*R?(\d+))?\s*[:.]\s*(.+)$/i);

      var fromRow, toRow, instruction;
      if (m) {
        fromRow = parseInt(m[1], 10);
        toRow = m[2] ? parseInt(m[2], 10) : fromRow;
        instruction = m[3].trim();
      } else {
        // שורה בלי מספור — מנסים לנתח אותה כהוראה לשורה הבאה ברצף
        fromRow = rows.length > 0 ? rows[rows.length - 1].rowNumber + 1 : 1;
        toRow = fromRow;
        instruction = line;
      }

      if (toRow < fromRow) { var tmp = fromRow; fromRow = toRow; toRow = tmp; }

      var parsed = parseInstruction(instruction);

      for (var r = fromRow; r <= toRow; r++) {
        var rowEntry;
        if (parsed === null) {
          // שורה לא מזוהה — לא מפילים את המערכת
          errors.push('לא ניתן היה להבין את השורה: "' + line + '"');
          rowEntry = {
            rowNumber: r,
            originalInstruction: instruction,
            stitchCount: prevCount, // ממשיכים עם הערך הקודם כדי שההדמיה תמשיך
            changeType: 'unknown',
            visualNote: visualNoteFor('unknown')
          };
        } else {
          var count = parsed.stitchCount;
          var changeType;
          if (parsed.isStart || rows.length === 0) {
            changeType = 'start';
          } else if (count > prevCount) {
            changeType = 'increase';
          } else if (count < prevCount) {
            changeType = 'decrease';
          } else {
            changeType = 'constant';
          }
          rowEntry = {
            rowNumber: r,
            originalInstruction: instruction,
            stitchCount: count,
            changeType: changeType,
            visualNote: visualNoteFor(changeType)
          };
          prevCount = count;
        }
        rows.push(rowEntry);
      }
    }

    return { rows: rows, errors: errors };
  }

  // ----- ייצוא -----
  var CrochetParser = {
    parsePattern: parsePattern,
    parseInstruction: parseInstruction,
    parseToken: parseToken,
    changeTypeLabel: changeTypeLabel
  };

  // עובד גם בדפדפן וגם ב-Node (לבדיקות)
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CrochetParser;
  } else {
    global.CrochetParser = CrochetParser;
  }

})(typeof window !== 'undefined' ? window : globalThis);
