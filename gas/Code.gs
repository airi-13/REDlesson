const SPREADSHEET_ID = "1apUqDRpkV1leEvYegYv61a22vuf2YdQYe40yzvgOb9Q";
const ABSENCE_SHEET_NAME = "欠席振替申請";
const PURCHASE_SHEET_NAME = "テキスト購入申請";
const TEST_RANGE_SHEET_NAME = "テスト範囲";
const TEST_PERIOD_CONFIG_SHEET_NAME = "テスト期間設定";
const CALENDAR_SHEET_NAME = "カレンダー予定";
const PLAN_CHANGE_SHEET_NAME = "プラン変更申請";
const FORM_EMAIL = "tennodai.red+form@gmail.com";
const ADMIN_EMAIL = FORM_EMAIL;
const TIME_ZONE = "Asia/Tokyo";
const PASSWORD = "11391";

/** 教室メールの返信先をフォーム用エイリアスに統一する。送信元エイリアスはGmail側で設定済みの場合のみ使用。 */
function sendRedEmail_(message) {
  const data = Object.assign({}, message || {});
  const to = data.to, subject = data.subject;
  let body = data.body;
  // 生徒宛ての申請完了メールには、共通の再申請案内を末尾に追加する。
  if (String(subject || "").indexOf("【自立学習RED】") === 0) {
    body = String(body || "") + "\n\n変更・訂正がある場合は、以下のURLより再申請を行いその旨を連絡事項に記載してください。\nhttps://airi-13.github.io/REDlesson/";
  }
  delete data.to; delete data.subject; delete data.body;
  data.replyTo = FORM_EMAIL;
  try {
    if (GmailApp.getAliases().indexOf(FORM_EMAIL) !== -1) data.from = FORM_EMAIL;
  } catch (error) {}
  GmailApp.sendEmail(to, subject, body, data);
}

function ensureApplicationStatusColumn_(sheet) {
  if (!sheet) return;
  const lastRow = Math.max(sheet.getLastRow(), 1);
  const header = String(sheet.getRange(1, 1).getDisplayValue() || "").trim();
  if (header !== "状態") {
    sheet.insertColumnBefore(1);
    sheet.getRange(1, 1).setValue("状態");
    if (lastRow >= 2) {
      sheet.getRange(2, 1, lastRow - 1, 1).setValues(
        Array.from({ length: lastRow - 1 }, function() { return ["未確認"]; })
      );
    }
  }
  sheet.getRange("A2:A").setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInList(["未確認", "処理済", "要確認"], true)
      .setAllowInvalid(false)
      .build()
  );
  sheet.setFrozenRows(1);
}

/**
 * 既存の申請シート5枚に状態列とプルダウンを一括設定する。
 * Apps Scriptから手動実行できる初期設定用関数。
 */
function setupApplicationStatusColumns() {
  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);

  // 旧名称の購入シートがあれば、既存データを残して名称を統一する。
  let purchaseSheet = spreadsheet.getSheetByName("テキスト購入申請");
  if (!purchaseSheet) {
    purchaseSheet = spreadsheet.getSheetByName("購入申請");
    if (purchaseSheet) purchaseSheet.setName("テキスト購入申請");
  }

  const sheetNames = [
    "テスト対策コマ",
    "テスト対策教科",
    PLAN_CHANGE_SHEET_NAME,
    PURCHASE_SHEET_NAME,
    ABSENCE_SHEET_NAME
  ];

  sheetNames.forEach(function(name) {
    const sheet = spreadsheet.getSheetByName(name);
    if (sheet) ensureApplicationStatusColumn_(sheet);
  });
}

function saveSubmissionStatus_(requestId, result) {
  const id = String(requestId || "");
  if (!/^[a-zA-Z0-9_-]{8,100}$/.test(id)) return;
  CacheService.getScriptCache().put("submission:" + id, JSON.stringify(result), 300);
}

/**
 * GitHub PagesからのGET受付。
 * callbackがあればJSONP、なければJSONを返す。
 */
function doGet(e) {
  try {
    e = e || {};
    const callback = String(e.parameter && e.parameter.callback || "").trim();
    const action = String(e.parameter && e.parameter.action || "").trim();

    let result;

    if (action === "submission_status") {
      const requestId = String(e.parameter && e.parameter.requestId || "");
      const cached = /^[a-zA-Z0-9_-]{8,100}$/.test(requestId)
        ? CacheService.getScriptCache().get("submission:" + requestId) : null;
      result = cached ? JSON.parse(cached) : { success: false, pending: true };
    } else if (action === "purchase") {
      result = handlePurchaseJsonp_(e);
    } else if (action === "meeting_slots") {
      result = getMeetingAvailability_();
    } else if (action === "announcements") {
      result = getAnnouncements_();
    } else if (action === "calendar") {
      result = getCalendarEvents_();
    } else if (action === "test_period_config") {
      result = getTestPeriodConfig_();
    } else if (action === "course_config") {
      result = getCourseConfig_();
    } else if (e.parameter && e.parameter.data) {
      result = handleAbsenceJsonp_(e);
    } else {
      result = { success: true, message: "RED天王台教室 API は正常に動作しています。" };
    }

    if (callback && /^[A-Za-z_$][0-9A-Za-z_$]*$/.test(callback)) {
      return ContentService
        .createTextOutput(callback + "(" + JSON.stringify(result) + ");")
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }

    return jsonResponse_(result);

  } catch (error) {
    const result = {
      success: false,
      message: error && error.message ? error.message : "処理中にエラーが発生しました。"
    };

    const callback = String(e && e.parameter && e.parameter.callback || "").trim();

    if (callback && /^[A-Za-z_$][0-9A-Za-z_$]*$/.test(callback)) {
      return ContentService
        .createTextOutput(callback + "(" + JSON.stringify(result) + ");")
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }

    return jsonResponse_(result);
  }
}

/**
 * 旧Cloudflare等からのPOSTにも対応。
 */
function doPost(e) {
  let requestId = "";
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ success: false, message: "データが送信されていません。" });
    }
    const data = JSON.parse(e.postData.contents);
    requestId = String(data.requestId || "");
    const action = String(data.action || "");
    let result;
    if (action === "meeting") result = submitMeetingApplication_(data);
    else if (action === "purchase") result = submitPurchaseApplication_(data);
    else if (action === "test_range") result = submitTestRangeApplication_(data);
    else if (action === "test_subject") result = submitTestSubjectApplication_(data);
    else if (action === "test_period") result = submitTestPeriodApplication_(data);
    else if (action === "external_exam") result = submitExternalExamApplication_(data);
    else if (action === "plan_change") result = submitPlanChangeApplication_(data);
    else if (action === "course") result = submitCourseApplication_(data);
    else result = submitApplication(data);
    saveSubmissionStatus_(requestId, result);
    return jsonResponse_(result);
  } catch (error) {
    const result = { success: false, message: error && error.message ? error.message : "処理中にエラーが発生しました。" };
    try { saveSubmissionStatus_(requestId, result); } catch (_) {}
    return jsonResponse_(result);
  }
}

function jsonResponse_(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

/* =====================================================
   トップページのお知らせ
   シート「お知らせ」列:
   A 対象 / B タイトル / C 内容 / D 表示開始日 / E 表示終了日 / F 状態
===================================================== */

/**
 * 年間カレンダーの予定を返す。
 * シートが未作成の場合は、既存の申請用スプレッドシート内に自動作成する。
 * シート「カレンダー予定」列: A 対象 / B 種別 / C タイトル / D 内容 / E 開始日 / F 終了日
 */
function getCalendarEvents_() {
  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = spreadsheet.getSheetByName(CALENDAR_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(CALENDAR_SHEET_NAME);
    sheet.getRange(1, 1, 1, 6).setValues([["対象", "種別", "タイトル", "内容", "開始日", "終了日"]]);
    sheet.setFrozenRows(1);
    sheet.getRange("E:F").setNumberFormat("yyyy/mm/dd");
    sheet.setColumnWidth(1, 120);
    sheet.setColumnWidth(2, 100);
    sheet.setColumnWidth(3, 220);
    sheet.setColumnWidth(4, 360);
    sheet.setColumnWidth(5, 110);
    sheet.setColumnWidth(6, 110);
  }

  sheet.getRange("A2:A").setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInList(["全体", "我孫子中", "湖北台中", "白山中", "その他"], true)
      .setAllowInvalid(false)
      .build()
  );
  sheet.getRange("B2:B").setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInList(["開校", "休校", "模試", "検定", "テスト", "〆切", "その他"], true)
      .setAllowInvalid(false)
      .build()
  );

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { success: true, events: [] };

  const values = sheet.getRange(2, 1, lastRow - 1, 6).getValues();
  const events = [];
  values.forEach(function(row) {
    const target = String(row[0] == null ? "" : row[0]).trim() || "全体";
    const type = String(row[1] == null ? "" : row[1]).trim();
    const title = String(row[2] == null ? "" : row[2]).trim();
    const description = String(row[3] == null ? "" : row[3]).trim();
    const startDate = calendarDateKey_(row[4]);
    const endDate = calendarDateKey_(row[5]) || startDate;
    if (!startDate || !endDate || startDate > endDate || (!title && !type)) return;
    events.push({
      school: target,
      type: type,
      title: title || type,
      description: description,
      startDate: startDate,
      endDate: endDate,
      date: startDate
    });
  });
  return { success: true, events: events };
}

function calendarDateKey_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, TIME_ZONE, "yyyy-MM-dd");
  }
  const text = String(value == null ? "" : value).trim();
  if (!text) return "";
  const match = text.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})$/);
  if (!match) return "";
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return "";
  return year + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
}

function getAnnouncements_() {
  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = spreadsheet.getSheetByName("お知らせ");
  if (!sheet) {
    sheet = spreadsheet.insertSheet("お知らせ");
    sheet.getRange(1, 1, 1, 6).setValues([["対象", "タイトル", "内容", "表示開始日", "表示終了日", "状態"]]);
    sheet.setFrozenRows(1);
    sheet.getRange("D:E").setNumberFormat("yyyy/mm/dd");
  }

  // 既存シートにも対象・状態のプルダウンを適用する。
  sheet.getRange("A2:A").setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInList(["小学生", "中学生", "高校生", "受験生", "QUREO", "全員"], true)
      .setAllowInvalid(false)
      .build()
  );
  sheet.getRange("F2:F").setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(["有効", "無効"], true).setAllowInvalid(false).build()
  );

  if (sheet.getLastRow() < 2) {
    return { success: true, announcements: [] };
  }
  if (sheet.getLastRow() < 2) {
    return { success: true, announcements: [] };
  }

  const today = Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd");
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.max(6, sheet.getLastColumn())).getValues();
  const announcements = [];

  values.forEach(function(row) {
    const target = String(row[0] == null ? "" : row[0]).trim();
    const title = String(row[1] == null ? "" : row[1]).trim();
    const content = String(row[2] == null ? "" : row[2]).trim();
    const startDate = announcementDateKey_(row[3]);
    const endDate = announcementDateKey_(row[4]);
    const status = String(row[5] == null ? "" : row[5]).trim();

    if (!title || !content || !startDate || !endDate) return;
    if (status === "無効") return;
    if (startDate > today || endDate < today || startDate > endDate) return;

    announcements.push({
      target: target || "全員",
      title: title,
      content: content,
      startDate: startDate,
      endDate: endDate
    });
  });

  return { success: true, announcements: announcements };
}

function announcementDateKey_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, TIME_ZONE, "yyyy-MM-dd");
  }
  const text = String(value == null ? "" : value).trim();
  if (!text) return "";
  const match = /^(\d{4})[-\/年](\d{1,2})[-\/月](\d{1,2})日?$/.exec(text);
  if (!match) return "";
  return match[1] + "-" + ("0" + match[2]).slice(-2) + "-" + ("0" + match[3]).slice(-2);
}

/* =====================================================
   欠席・振替
===================================================== */

function handleAbsenceJsonp_(e) {
  const raw = String(e.parameter.data || "");
  if (!raw) {
    throw new Error("申請データがありません。");
  }

  let data;
  try {
    data = JSON.parse(decodeURIComponent(raw));
  } catch (error) {
    throw new Error("申請データを読み込めませんでした。");
  }

  return submitApplication(data);
}

function submitApplication(data) {
  if (!data) throw new Error("申請データがありません。");

  const studentId = String(data.studentId || "").trim();
  const studentName = String(data.studentName || "").trim();
  const absenceDate = String(data.absenceDate || "").trim();
  const absencePeriods = Array.isArray(data.absencePeriods) ? data.absencePeriods.map(String) : [];
  const makeupDate = String(data.makeupDate || "").trim();
  const makeupPeriods = Array.isArray(data.makeupPeriods) ? data.makeupPeriods.map(String) : [];
  const makeupUndecided = Boolean(data.makeupUndecided);
  const absenceRegistered = Boolean(data.absenceRegistered);
  const notes = String(data.notes || "").trim();
  const email = String(data.email || "").trim();

  if (!/^\d+$/.test(studentId)) throw new Error("生徒番号は半角数字で入力してください。");
  if (!studentName) throw new Error("生徒氏名を入力してください。");
  if (!absenceDate) throw new Error("欠席希望日を選択してください。");
  if (!absencePeriods.length) throw new Error("欠席する時間を選択してください。");
  if (new Set(absencePeriods).size !== absencePeriods.length) throw new Error("欠席時間が重複しています。");
  if (!isValidEmail_(email)) throw new Error("メールアドレスの形式が正しくありません。");

  const absenceCheck = checkDateAndPeriods_(absenceDate, absencePeriods);
  if (!absenceCheck.valid) throw new Error(absenceCheck.message);

  if (!absenceRegistered && !isAbsenceDeadlineValid_(absenceDate, absencePeriods)) {
    throw new Error("授業開始5分前を過ぎたコマは欠席申請できません。");
  }

  let storedMakeupDate = "";
  let storedMakeupPeriods = "";

  if (makeupUndecided) {
    storedMakeupDate = "未定";
    storedMakeupPeriods = "未定";
  } else {
    if (!makeupDate) throw new Error("振替希望日を選択してください。");
    if (!makeupPeriods.length) throw new Error("振替希望時間を選択してください。");
    if (new Set(makeupPeriods).size !== makeupPeriods.length) throw new Error("振替時間が重複しています。");

    if (makeupPeriods.length !== absencePeriods.length) {
      throw new Error("欠席するコマ数と振替するコマ数を同じにしてください。");
    }

    const rangeCheck = checkMakeupDateWithinFourWeeks_(absenceDate, makeupDate);
    if (!rangeCheck.valid) throw new Error(rangeCheck.message);

    const makeupCheck = checkDateAndPeriods_(makeupDate, makeupPeriods);
    if (!makeupCheck.valid) throw new Error(makeupCheck.message);

    storedMakeupDate = formatJapaneseDate_(makeupDate);
    storedMakeupPeriods = getPeriodText_(makeupPeriods);
  }

  const storedAbsenceDate = formatJapaneseDate_(absenceDate);
  const storedAbsencePeriods = getPeriodText_(absencePeriods);

  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = spreadsheet.getSheetByName(ABSENCE_SHEET_NAME);

  // 欠席・振替申請シートがなければ自動作成し、見出しを設定する
  if (!sheet) {
    sheet = spreadsheet.insertSheet(ABSENCE_SHEET_NAME);
    sheet.appendRow([
      "状態",
      "受付日時",
      "生徒ID",
      "生徒名",
      "欠席希望日",
      "欠席時間",
      "振替希望日",
      "振替希望時間",
      "メールアドレス",
      "連絡事項"
    ]);
    sheet.setFrozenRows(1);
  }

  ensureApplicationStatusColumn_(sheet);

  const noteParts = [];
  if (absenceRegistered) noteParts.push("【欠席登録済み】");
  if (makeupUndecided) noteParts.push("【振替日未定】");
  if (notes) noteParts.push(notes);

  // 先に申請内容をシートへ登録し、登録後に確認メールを送信する
  const row = [
    "未確認",
    new Date(),
    studentId,
    studentName,
    storedAbsenceDate,
    storedAbsencePeriods,
    storedMakeupDate,
    storedMakeupPeriods,
    email,
    noteParts.join("\n")
  ];

  const nextRow = sheet.getLastRow() + 1;
  sheet.getRange(nextRow, 1, 1, row.length).setValues([row]);
  sheet.getRange(nextRow, 3).setNumberFormat("@");

  let mailSuccess = true;
  const body =
    "欠席・振替申請を受け付けました。\n\n" +
    "【生徒番号】\n" + studentId + "\n\n" +
    "【生徒氏名】\n" + studentName + "\n\n" +
    "【欠席希望日】\n" + storedAbsenceDate + "\n\n" +
    "【欠席希望時間】\n" + storedAbsencePeriods + "\n\n" +
    "【振替希望日】\n" + storedMakeupDate + "\n\n" +
    "【振替希望時間】\n" + storedMakeupPeriods + "\n\n" +
    "【連絡事項】\n" + (notes || "なし") + "\n\n" +
    "※このメールは申請受付の確認メールです。\n" +
    "※変更がある場合は、その内容を連絡事項に記入して再申請してください。\n\n" +
    "自立学習RED 天王台教室";

  try {
    sendRedEmail_({
      to: email,
      subject: "【自立学習RED】欠席振替登録完了_" + studentId,
      body: body
    });
  } catch (error) {
    mailSuccess = false;
    sheet.getRange(nextRow, 1).setValue("メールエラー");
  }

  try {
    sendRedEmail_({
      to: ADMIN_EMAIL,
      subject: "【欠席振替】" + studentName + "_" + studentId,
      body:
        "欠席・振替申請を受け付けました。\n\n" +
        "生徒番号：" + studentId + "\n" +
        "氏名：" + studentName + "\n" +
        "欠席希望日：" + storedAbsenceDate + "\n" +
        "欠席時間：" + storedAbsencePeriods + "\n" +
        "振替希望日：" + storedMakeupDate + "\n" +
        "振替希望時間：" + storedMakeupPeriods + "\n" +
        "連絡事項：" + (notes || "なし") + "\n" +
        "確認メール送信先：" + email
    });
  } catch (error) {
    mailSuccess = false;
    console.error("教室宛の欠席・振替通知メール送信に失敗しました: " + error);
  }

  return {
    success: true,
    mailSuccess: mailSuccess
  };
}

function isValidEmail_(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function checkDateAndPeriods_(dateString, periods) {
  const date = parseDate_(dateString);
  if (!date) return { valid: false, message: "日付が正しくありません。" };

  const day = date.getDay();
  if (day === 0) return { valid: false, message: "日曜日は休校日です。" };
  if (day === 1) return { valid: false, message: "月曜日は休校日です。" };

  const available = getAvailablePeriods_(day);

  for (const period of periods) {
    if (!available.includes(String(period))) {
      return {
        valid: false,
        message: formatJapaneseDate_(dateString) + "には、選択された時間枠はありません。"
      };
    }
  }

  return { valid: true };
}

function getAvailablePeriods_(day) {
  switch (day) {
    case 2: return ["④","⑤","⑥","⑦","⑧"];
    case 3: return ["③","④","⑤","⑥","⑦"];
    case 4: return ["④","⑤","⑥","⑦","⑧"];
    case 5: return ["③","④","⑤","⑥","⑦"];
    case 6: return ["①","②","③","④","⑤"];
    default: return [];
  }
}

function isAbsenceDeadlineValid_(dateString, periods) {
  const date = parseDate_(dateString);
  if (!date) return false;

  const today = new Date();
  const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  if (date < todayDate) return false;
  if (date > todayDate) return true;

  const startTimes = {
    "①":[15,0], "②":[15,45], "③":[16,30], "④":[17,15],
    "⑤":[18,0], "⑥":[18,45], "⑦":[19,30], "⑧":[20,15]
  };

  const limit = new Date(today.getTime() + 5 * 60 * 1000);

  return periods.every(function(period) {
    const t = startTimes[String(period)];
    if (!t) return false;

    const lessonStart = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
      t[0],
      t[1],
      0,
      0
    );

    return lessonStart.getTime() >= limit.getTime();
  });
}

function checkMakeupDateWithinFourWeeks_(absenceDateString, makeupDateString) {
  const absenceDate = parseDate_(absenceDateString);
  const makeupDate = parseDate_(makeupDateString);

  if (!absenceDate || !makeupDate) {
    return { valid: false, message: "日付が正しくありません。" };
  }

  absenceDate.setHours(0,0,0,0);
  makeupDate.setHours(0,0,0,0);

  const maxDate = new Date(absenceDate);
  maxDate.setDate(maxDate.getDate() + 28);

  if (makeupDate < absenceDate || makeupDate > maxDate) {
    return {
      valid: false,
      message: "振替日は欠席日から4週間以内の日付を選択してください。"
    };
  }

  return { valid: true };
}

function parseDate_(dateString) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateString || ""));
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);

  const date = new Date(year, month, day);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day
  ) return null;

  return date;
}

function formatJapaneseDate_(dateString) {
  const date = parseDate_(dateString);
  if (!date) return dateString;

  const weekdays = ["日","月","火","水","木","金","土"];

  return (
    date.getFullYear() + "年" +
    (date.getMonth() + 1) + "月" +
    date.getDate() + "日（" +
    weekdays[date.getDay()] + "）"
  );
}

function getPeriodText_(periods) {
  if (!periods || !periods.length) return "";

  const times = {
    "①":"15:00～15:40", "②":"15:45～16:25", "③":"16:30～17:10",
    "④":"17:15～17:55", "⑤":"18:00～18:40", "⑥":"18:45～19:25",
    "⑦":"19:30～20:10", "⑧":"20:15～20:55"
  };

  return periods.map(function(period) {
    const p = String(period);
    return p + " " + (times[p] || "");
  }).join("、");
}

/* =====================================================
   テキスト購入
===================================================== */
function handlePurchaseJsonp_(e) {
  const raw = String(e.parameter.data || "");
  if (!raw) throw new Error("購入申請データがありません。");

  let data;
  try {
    data = JSON.parse(decodeURIComponent(raw));
  } catch (error) {
    throw new Error("購入申請データを読み込めませんでした。");
  }

  return submitPurchaseApplication_(data);
}

function submitPurchaseApplication_(data) {
  if (!data) throw new Error("申請内容がありません。");

  const studentId = String(data.studentId || "").trim();
  const studentName = String(data.studentName || "").trim();
  const email = String(data.email || "").trim();
  const notes = String(data.notes || "").trim();

  if (!/^\d+$/.test(studentId)) {
    throw new Error("生徒番号は半角数字で入力してください。");
  }

  if (!studentName) {
    throw new Error("生徒氏名を入力してください。");
  }

  if (!isValidEmail_(email)) {
    throw new Error("メールアドレスの形式が正しくありません。");
  }

  if (!Array.isArray(data.items) || !data.items.length) {
    throw new Error("購入するテキストを1つ以上追加してください。");
  }

  const items = data.items.map(function(item) {
    const level = String(item.level || "").trim();
    const subject = String(item.subject || "").trim();
    const title = String(item.title || "").trim();
    const quantity = Number(item.quantity);

    if (!level || !subject || !title) {
      throw new Error("購入するテキストの入力内容を確認してください。");
    }

    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new Error("数量は1以上で入力してください。");
    }

    return {
      level: level,
      subject: subject,
      title: title,
      quantity: quantity
    };
  });

  const now = new Date();
  const timestamp = Utilities.formatDate(now, TIME_ZONE, "yyyy/MM/dd HH:mm:ss");
  const applicationId =
    "TXT-" + Utilities.formatDate(now, TIME_ZONE, "yyyyMMdd-HHmmss");

  savePurchaseApplication_({
    applicationId: applicationId,
    timestamp: timestamp,
    studentId: studentId,
    studentName: studentName,
    email: email,
    items: items,
    notes: notes
  });

  const itemLines = items.map(function(item) {
    return "・" + item.title + " × " + item.quantity;
  }).join("\n");

  const body =
    "テキスト購入申請を受け付けました。\n\n" +
    "【申請内容】\n" +
    "生徒番号：" + studentId + "\n" +
    "生徒氏名：" + studentName + "\n\n" +
    "購入テキスト：\n" + itemLines + "\n\n" +
    "連絡事項：\n" + (notes || "なし") + "\n\n" +
    "テキスト代は通常授業料と合わせて口座引き落としとなり、お支払い確認後に教室で直接お渡しいたします。\n" +
    "お急ぎの場合は、教室まで直接ご連絡ください。";

  let mailSuccess = true;

  try {
    sendRedEmail_({
      to: email,
      subject: "【自立学習RED】テキスト購入申請完了_" + studentId,
      body: body
    });
  } catch (error) {
    mailSuccess = false;
  }

  try {
    sendRedEmail_({
      to: ADMIN_EMAIL,
      subject: "【テキスト購入】" + studentName + "_" + studentId,
      body:
        "新しいテキスト購入申請があります。\n\n" +
        "受付番号：" + applicationId + "\n" +
        "受付日時：" + timestamp + "\n\n" +
        "生徒番号：" + studentId + "\n" +
        "生徒氏名：" + studentName + "\n\n" +
        "購入テキスト：\n" + itemLines + "\n\n" +
        "連絡事項：\n" + (notes || "なし") + "\n\n" +
        "確認メール送信先：" + email
    });
  } catch (error) {
    mailSuccess = false;
    console.error("教室宛のテキスト購入通知メール送信に失敗しました: " + error);
  }

  return {
    success: true,
    mailSuccess: mailSuccess,
    applicationId: applicationId
  };
}

function savePurchaseApplication_(data) {
  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);

  let sheet = spreadsheet.getSheetByName(PURCHASE_SHEET_NAME);
  // 旧シート名「購入申請」があれば、履歴を保持したまま新しい名前に変更する。
  if (!sheet) {
    const legacySheet = spreadsheet.getSheetByName("購入申請");
    if (legacySheet) sheet = legacySheet.setName(PURCHASE_SHEET_NAME);
  }

  if (!sheet) {
    sheet = spreadsheet.insertSheet(PURCHASE_SHEET_NAME);

    sheet.appendRow([
      "受付番号",
      "受付日時",
      "生徒番号",
      "生徒氏名",
      "購入テキスト",
      "数量",
      "区分",
      "科目",
      "連絡事項",
      "メールアドレス"
    ]);
  }

  ensureApplicationStatusColumn_(sheet);

  data.items.forEach(function(item) {
    const row = sheet.getLastRow() + 1;

    sheet.getRange(row, 1, 1, 11).setValues([[
      "未確認",
      data.applicationId,
      data.timestamp,
      data.studentId,
      data.studentName,
      item.title,
      item.quantity,
      item.level,
      item.subject,
      data.notes,
      data.email
    ]]);

    sheet.getRange(row, 3).setNumberFormat("@");
  });
}

/* =====================================================
   テスト範囲登録
===================================================== */

function submitTestRangeApplication_(data) {
  if (!data) throw new Error("登録内容がありません。");

  const studentId = String(data.studentId || "").trim();
  const studentName = String(data.studentName || "").trim();
  const school = String(data.school || "").trim();
  const grade = String(data.grade || "").trim();
  const notes = String(data.notes || "").trim();
  const subjects = Array.isArray(data.subjects) ? data.subjects : [];

  if (!/^\d+$/.test(studentId)) {
    throw new Error("生徒番号は半角数字で入力してください。");
  }
  if (!studentName) throw new Error("氏名を入力してください。");
  const allowedSchools = ["我孫子中","我孫子第二中","我孫子第三中","白山中","湖北台中","湖北中","その他"];
  const allowedGrades = ["中学1年","中学2年","中学3年"];
  if (!allowedSchools.includes(school)) throw new Error("学校名を選択してください。");
  if (!allowedGrades.includes(grade)) throw new Error("学年を選択してください。");

  if (!subjects.length) {
    throw new Error("少なくとも1教科のテスト範囲を登録してください。");
  }

  const allowedSubjects = ["英語","数学","国語","理科","社会"];
  const allowedPublishers = ["東京書籍","開隆堂","三省堂","教育出版","光村図書","啓林館","大日本図書","学校図書","数研出版","帝国書院","日本文教出版","山川出版社","その他"];
  const subjectNames = subjects.map(item => String(item.subject || "").trim());
  if (new Set(subjectNames).size !== subjectNames.length) throw new Error("同じ教科を重複して登録できません。");
  const rows = [];

  subjects.forEach(function(item) {
    const subject = String(item.subject || "").trim();
    const testDate = String(item.testDate || "").trim();
    const publisher = String(item.publisher || "").trim();
    const ranges = Array.isArray(item.ranges) ? item.ranges : [];

    if (!allowedSubjects.includes(subject)) {
      throw new Error("教科が正しくありません。");
    }
    const parsedDate = parseDate_(testDate);
    if (!parsedDate) throw new Error(subject + "のテスト日が正しくありません。");
    if (!allowedPublishers.includes(publisher)) {
      throw new Error(subject + "の教科書出版社を選択してください。");
    }
    if (!ranges.length) {
      throw new Error(subject + "のページ範囲を入力してください。");
    }

    ranges.forEach(function(range) {
      const from = String(range.from || "").trim();
      const to = String(range.to || "").trim();

      if (!/^\d+$/.test(from) || !/^\d+$/.test(to)) {
        throw new Error(subject + "のページ番号は半角数字で入力してください。");
      }
      if (Number(from) > Number(to)) {
        throw new Error(subject + "のページ範囲が正しくありません。");
      }

      rows.push([
        new Date(),
        studentId,
        studentName,
        school,
        grade,
        formatJapaneseDate_(testDate),
        subject,
        "P" + from + "～P" + to,
        publisher,
        notes
      ]);
    });
  });

  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = spreadsheet.getSheetByName(TEST_RANGE_SHEET_NAME);

  if (!sheet) {
    sheet = spreadsheet.insertSheet(TEST_RANGE_SHEET_NAME);
    sheet.appendRow([
      "受付日時","生徒番号","氏名","学校名","学年","テスト日",
      "教科","教科書ページ数","教科書出版社","連絡事項"
    ]);
  }

  const startRow = sheet.getLastRow() + 1;
  sheet.getRange(startRow, 1, rows.length, 10).setValues(rows);
  sheet.getRange(startRow, 2, rows.length, 1).setNumberFormat("@");

  let mailSuccess = true;
  try {
    const itemLines = subjects.map(function(item) {
      return item.subject + "（" + formatJapaneseDate_(item.testDate) + "）：" +
        item.ranges.map(function(range) {
          return "P" + range.from + "～P" + range.to;
        }).join("、") +
        "（" + item.publisher + "）";
    }).join("\n");

    sendRedEmail_({
      to: ADMIN_EMAIL,
      subject: "【テスト範囲登録】" + studentName + "_" + studentId,
      body:
        "テスト範囲登録を受け付けました。\n\n" +
        "生徒番号：" + studentId + "\n" +
        "氏名：" + studentName + "\n" +
        "学校名：" + school + "\n" +
        "学年：" + grade + "\n\n" +
        itemLines + "\n\n" +
        "連絡事項：" + (notes || "なし")
    });
  } catch (error) {
    mailSuccess = false;
    console.error("教室宛のテスト範囲通知メール送信に失敗しました: " + error);
  }

  return { success: true, mailSuccess: mailSuccess };
}

/* =====================================================
   テスト対策コマの期間設定
   シート「テスト期間設定」
   A列: 学校名 / B列: 学年 / C列: テスト開始日
   D列: テスト最終日 / E列: 対策期間開始日（最終日の13日前）
===================================================== */

const TEST_PERIOD_SCHOOLS_ = ["我孫子中","我孫子第二中","我孫子第三中","白山中","湖北台中","湖北中","その他"];
const TEST_PERIOD_GRADES_ = ["中学1年","中学2年","中学3年"];

function setupTestPeriodConfigSheet_(sh) {
  sh.getRange(1, 1, 1, 6).setValues([[
    "学校名", "学年", "テスト開始日", "テスト最終日", "対策期間開始日（自動計算）", "状態（有効／無効）"
  ]]);
  sh.setFrozenRows(1);
  sh.getRange("C:D").setNumberFormat("yyyy/mm/dd");
  sh.getRange("E:E").setNumberFormat("yyyy/mm/dd");

  const schoolRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(TEST_PERIOD_SCHOOLS_, true)
    .setAllowInvalid(false)
    .build();
  const gradeRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(TEST_PERIOD_GRADES_, true)
    .setAllowInvalid(false)
    .build();
  const statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(["有効", "無効"], true)
    .setAllowInvalid(false)
    .build();

  sh.getRange("A2:A500").setDataValidation(schoolRule);
  sh.getRange("B2:B500").setDataValidation(gradeRule);
  sh.getRange("F2:F500").setDataValidation(statusRule);

  // 既存行の状態が空欄なら有効として扱い、過去データを消さずに移行する。
  const lastRow = sh.getLastRow();
  if (lastRow >= 2) {
    const statuses = sh.getRange(2, 6, lastRow - 1, 1).getValues();
    let changed = false;
    statuses.forEach(function(row) {
      if (!String(row[0] || "").trim()) {
        row[0] = "有効";
        changed = true;
      }
    });
    if (changed) sh.getRange(2, 6, statuses.length, 1).setValues(statuses);
  }
}

/**
 * スプレッドシートの「テスト期間設定」に学校名・学年・状態のプルダウンを設定する。
 * 初回設定やプルダウンが消えた場合は、Apps Scriptエディタからこの関数を手動実行する。
 */
function setupTestPeriodConfigSheet() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sh = ss.getSheetByName(TEST_PERIOD_CONFIG_SHEET_NAME);
  if (!sh) sh = ss.insertSheet(TEST_PERIOD_CONFIG_SHEET_NAME);
  setupTestPeriodConfigSheet_(sh);

  // テスト最終日（D列）を入力・変更したら、対策期間開始日（E列）を13日前に自動設定するトリガー。
  const triggers = ScriptApp.getProjectTriggers();
  const alreadyExists = triggers.some(function(trigger) {
    return trigger.getHandlerFunction() === "handleTestPeriodConfigEdit_";
  });
  if (!alreadyExists) {
    ScriptApp.newTrigger("handleTestPeriodConfigEdit_")
      .forSpreadsheet(ss)
      .onEdit()
      .create();
  }

  // 既存行も一度計算し直す。
  const lastRow = sh.getLastRow();
  if (lastRow >= 2) {
    const endDates = sh.getRange(2, 4, lastRow - 1, 1).getValues();
    const startDates = endDates.map(function(row) {
      const endDate = row[0];
      if (endDate instanceof Date && !isNaN(endDate.getTime())) {
        const startDate = new Date(endDate);
        startDate.setDate(startDate.getDate() - 13);
        return [startDate];
      }
      return [""];
    });
    sh.getRange(2, 5, startDates.length, 1).setValues(startDates).setNumberFormat("yyyy/mm/dd");
  }

  SpreadsheetApp.flush();
  Logger.log("「テスト期間設定」のプルダウンと対策期間開始日の自動計算を設定しました。");
}

/**
 * 「テスト期間設定」のD列（テスト最終日）が編集されたら、
 * E列（対策期間開始日）に13日前の日付を自動入力する。
 */
function handleTestPeriodConfigEdit_(e) {
  if (!e || !e.range) return;
  const sh = e.range.getSheet();
  if (sh.getName() !== TEST_PERIOD_CONFIG_SHEET_NAME) return;

  const firstRow = Math.max(2, e.range.getRow());
  const lastRow = e.range.getLastRow();
  const firstCol = e.range.getColumn();
  const lastCol = e.range.getLastColumn();

  // 編集範囲がD列（テスト最終日）に重ならない場合は何もしない。
  if (firstCol > 4 || lastCol < 4 || lastRow < 2) return;

  for (let row = firstRow; row <= lastRow; row++) {
    const endDate = sh.getRange(row, 4).getValue();
    const target = sh.getRange(row, 5);
    if (endDate instanceof Date && !isNaN(endDate.getTime())) {
      const startDate = new Date(endDate);
      startDate.setDate(startDate.getDate() - 13);
      target.setValue(startDate).setNumberFormat("yyyy/mm/dd");
    } else {
      target.clearContent();
    }
  }
}

function getTestPeriodConfig_() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sh = ss.getSheetByName(TEST_PERIOD_CONFIG_SHEET_NAME);

  if (!sh) {
    sh = ss.insertSheet(TEST_PERIOD_CONFIG_SHEET_NAME);
    setupTestPeriodConfigSheet_(sh);
  } else {
    const header = String(sh.getRange(1, 3).getDisplayValue() || "").trim();
    if (header === "テスト日") {
      // 旧形式のテスト日を、移行時の暫定値としてテスト最終日に移す。
      // 開始日は未設定にして、教室側で実際の日付を入力できるようにする。
      const last = sh.getLastRow();
      if (last >= 2) {
        const oldDates = sh.getRange(2, 3, last - 1, 1).getValues();
        sh.getRange(2, 4, last - 1, 1).setValues(oldDates);
        sh.getRange(2, 3, last - 1, 1).clearContent();
      }
    }
    setupTestPeriodConfigSheet_(sh);
  }

  const lastRow = sh.getLastRow();
  if (lastRow < 2) return { success: true, configs: [] };

  // F列が「有効」の行だけ対象。同じ学校・学年に複数の有効行があれば、最新行を残して古い行を無効化する。
  // 履歴行自体は削除しない。誤設定時はシートで最新行を無効、戻したい行を有効に変更できる。
  const values = sh.getRange(2, 1, lastRow - 1, 6).getValues();
  const configsByKey = {};
  const activeRowsByKey = {};

  values.forEach(function(row, index) {
    const school = String(row[0] || "").trim();
    const grade = String(row[1] || "").trim();
    const testStartDate = normalizeSheetDate_(row[2]);
    const testEndDate = normalizeSheetDate_(row[3]);
    const status = String(row[5] || "").trim();
    if (status !== "有効" || !school || !grade || !testStartDate || !testEndDate) return;
    if (parseDate_(testStartDate) > parseDate_(testEndDate)) return;

    const startDate = shiftIsoDate_(testEndDate, -13);
    const sheetRow = index + 2;
    sh.getRange(sheetRow, 5).setValue(parseDate_(startDate)).setNumberFormat("yyyy/mm/dd");

    const key = school + "｜" + grade;
    if (!activeRowsByKey[key]) activeRowsByKey[key] = [];
    activeRowsByKey[key].push(sheetRow);
    configsByKey[key] = {
      school: school,
      grade: grade,
      testStartDate: testStartDate,
      testEndDate: testEndDate,
      startDate: startDate
    };
  });

  // 同一学校・学年の有効行が複数ある場合、下にある最新の行以外は状態を「無効」にする。
  Object.keys(activeRowsByKey).forEach(function(key) {
    const rows = activeRowsByKey[key];
    if (rows.length <= 1) return;
    rows.slice(0, -1).forEach(function(rowNumber) {
      sh.getRange(rowNumber, 6).setValue("無効");
    });
  });

  return { success: true, configs: Object.keys(configsByKey).map(function(key) {
    return configsByKey[key];
  }) };
}
function normalizeSheetDate_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, TIME_ZONE, "yyyy-MM-dd");
  }

  const text = String(value || "").trim();
  if (/^(\d{4})-(\d{2})-(\d{2})$/.test(text) && parseDate_(text)) return text;

  const match = /^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})$/.exec(text);
  if (!match) return "";
  const iso = match[1] + "-" + String(Number(match[2])).padStart(2, "0") + "-" +
    String(Number(match[3])).padStart(2, "0");
  return parseDate_(iso) ? iso : "";
}

function shiftIsoDate_(dateString, amount) {
  const date = parseDate_(dateString);
  if (!date) return "";
  date.setDate(date.getDate() + amount);
  return Utilities.formatDate(date, TIME_ZONE, "yyyy-MM-dd");
}

/* =====================================================
   テスト対策教科・コマ
===================================================== */

function submitTestSubjectApplication_(data) {
  const studentId=String(data.studentId||"").trim();
  const studentName=String(data.studentName||"").trim();
  const count=Number(data.normalSubjectCount);
  const subjects=Array.isArray(data.subjects)?data.subjects:[];
  const purchase=String(data.textbookPurchase||"").trim();
  const notes=String(data.notes||"").trim();
  const email=String(data.email||"").trim();
  if(!/^\d+$/.test(studentId)||!studentName) throw new Error("生徒情報を確認してください。");
  if(!Number.isInteger(count)||count<1||count>5) throw new Error("通常授業受講教科数を確認してください。");
  if(!subjects.length) throw new Error("テスト対策受講希望科目を1つ以上選択してください。");
  const allowedTestSubjects = ["英語","数学","国語","理科","社会"];
  if(!subjects.every(subject => allowedTestSubjects.includes(String(subject))) || new Set(subjects.map(String)).size !== subjects.length) throw new Error("テスト対策教科に不正な値または重複があります。");
  if(!["あり","なし"].includes(purchase)) throw new Error("テキスト追加購入の選択を確認してください。");
  if(!isValidEmail_(email)) throw new Error("メールアドレスの形式が正しくありません。");
  const ss=SpreadsheetApp.openById(SPREADSHEET_ID);
  const name="テスト対策教科";
  let sh=ss.getSheetByName(name);
  if(!sh){sh=ss.insertSheet(name);sh.appendRow(["受付日時","生徒番号","氏名","通常授業受講教科数","テスト対策受講希望科目","テキスト追加購入","連絡事項","メールアドレス"]); }
  ensureApplicationStatusColumn_(sh);
  sh.appendRow(["未確認",new Date(),studentId,studentName,count,subjects.join("、"),purchase,notes,email]);
  sh.getRange(sh.getLastRow(),3).setNumberFormat("@");
  let mailSuccess = true;
  try{sendRedEmail_({to:email,subject:"【自立学習RED】テスト対策教科登録完了_"+studentId,body:"テスト対策教科登録を受け付けました。\n\n生徒番号："+studentId+"\n氏名："+studentName+"\n通常授業受講教科数："+count+"教科\nテスト対策受講希望科目："+subjects.join("、")+"\nテキスト追加購入："+purchase+"\n\n自立学習RED 天王台教室"});}catch(e){mailSuccess=false;console.error("生徒宛のテスト対策教科メール送信に失敗しました: "+e);}
  try{sendRedEmail_({to:ADMIN_EMAIL,subject:"【テスト対策教科登録】"+studentName+"_"+studentId,body:"生徒番号："+studentId+"\n氏名："+studentName+"\n通常授業受講教科数："+count+"教科\nテスト対策："+subjects.join("、")+"\nテキスト追加購入："+purchase+"\n連絡事項："+(notes||"なし")});}catch(e){mailSuccess=false;console.error("教室宛のテスト対策教科メール送信に失敗しました: "+e);}
  return {success:true,mailSuccess:mailSuccess};
}

function submitTestPeriodApplication_(data) {
  const studentId=String(data.studentId||"").trim();
  const studentName=String(data.studentName||"").trim();
  const school=String(data.school||"").trim();
  const grade=String(data.grade||"").trim();
  const startDate=String(data.startDate||"").trim();
  const periods=Array.isArray(data.periods)?data.periods:[];
  const notes=String(data.notes||"").trim();
  const email=String(data.email||"").trim();
  if(!/^\d+$/.test(studentId)||!studentName||!TEST_PERIOD_SCHOOLS_.includes(school)||!TEST_PERIOD_GRADES_.includes(grade)||!parseDate_(startDate)) throw new Error("入力内容を確認してください。");
  if(!periods.length) throw new Error("受講コマを1つ以上選択してください。");
  const periodKeys = periods.map(p => String(p.date || "") + "-" + String(p.period || ""));
  if(new Set(periodKeys).size !== periodKeys.length) throw new Error("受講コマが重複しています。");
  const configResult = getTestPeriodConfig_();
  const activeConfig = (configResult.configs || []).find(config => config.school === school && config.grade === grade);
  if(!activeConfig) throw new Error("該当する学校・学年のテスト期間が設定されていません。教室へ確認してください。");
  periods.forEach(p => {
    const d = parseDate_(p.date);
    if (!d || p.date < activeConfig.startDate || p.date > activeConfig.testEndDate) throw new Error("テスト対策期間外のコマが含まれています。");
    if (!getAvailablePeriods_(d.getDay()).includes(String(p.period))) throw new Error("選択できないコマが含まれています。");
  });
  if(!isValidEmail_(email)) throw new Error("メールアドレスの形式が正しくありません。");
  const ss=SpreadsheetApp.openById(SPREADSHEET_ID);
  const name="テスト対策コマ";
  let sh=ss.getSheetByName(name);
  if(!sh){sh=ss.insertSheet(name);sh.appendRow(["受付日時","生徒番号","氏名","学校名","学年","日付","コマ","時間","連絡事項","メールアドレス"]); }
  ensureApplicationStatusColumn_(sh);
  periods.forEach(p=>{
    if(!parseDate_(p.date)||!p.period) throw new Error("受講コマの入力内容が正しくありません。");
    const d=parseDate_(p.date);
    if(!getAvailablePeriods_(d.getDay()).includes(String(p.period))) throw new Error("選択できないコマが含まれています。");
    sh.appendRow(["未確認",new Date(),studentId,studentName,school,grade,formatJapaneseDate_(p.date),String(p.period),getPeriodText_([String(p.period)]),notes,email]);
    sh.getRange(sh.getLastRow(),3).setNumberFormat("@");
  });
  let mailSuccess = true;
  try{sendRedEmail_({to:email,subject:"【自立学習RED】テスト対策コマ登録完了_"+studentId,body:"テスト対策コマ登録を受け付けました。\n\n生徒番号："+studentId+"\n氏名："+studentName+"\n選択コマ数："+periods.length+"\n\n自立学習RED 天王台教室"});}catch(e){mailSuccess=false;console.error("生徒宛のテスト対策コマメール送信に失敗しました: "+e);}
  try{sendRedEmail_({to:ADMIN_EMAIL,subject:"【テスト対策コマ登録】"+studentName+"_"+studentId,body:"生徒番号："+studentId+"\n氏名："+studentName+"\n学校名："+school+"\n学年："+grade+"\n選択コマ数："+periods.length+"\n\n"+periods.map(p=>formatJapaneseDate_(p.date)+" "+p.period+" "+getPeriodText_([p.period])).join("\n")+"\n\n連絡事項："+(notes||"なし")});}catch(e){mailSuccess=false;console.error("教室宛のテスト対策コマメール送信に失敗しました: "+e);}
  return {success:true,mailSuccess:mailSuccess};
}

/* =====================================================
   プラン変更申請
===================================================== */

/**
 * 既存の「プラン変更申請」シートを、フォームの入力順に一度だけ移行する。
 * Apps Scriptの関数一覧から migratePlanChangeSheetColumns を実行してください。
 */
function migratePlanChangeSheetColumns() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sh = ss.getSheetByName(PLAN_CHANGE_SHEET_NAME);
  if (!sh) throw new Error("「プラン変更申請」シートが見つかりません。");

  const headers = [
    "状態",
    "受付日時",
    "生徒番号",
    "氏名",
    "学年",
    "現在のプラン",
    "現在の受講教科",
    "現在の受講コマ",
    "来月以降のプラン",
    "来月以降の受講教科",
    "来月以降の受講コマ",
    "テキスト追加購入",
    "連絡事項",
    "メールアドレス"
  ];

  const migrated = migratePlanChangeSheetColumns_(sh, headers);
  Logger.log(migrated
    ? "移行完了：既存データを保持してフォームの入力順に列を整理しました。"
    : "移行不要：すでにフォームの入力順に整理されています。");
}

/**
 * 「プラン変更申請」シートの列をフォームの入力順に整理する。
 * 見出し名でデータを対応付けるため、既存の申請履歴を保持したまま並べ替えられる。
 * 必要な場合のみプルダウン設定も再適用する。
 */
function migratePlanChangeSheetColumns_(sh, targetHeaders) {
  const lastColumn = sh.getLastColumn();
  if (lastColumn < 1) {
    sh.getRange(1, 1, 1, targetHeaders.length).setValues([targetHeaders]);
    sh.setFrozenRows(1);
    return true;
  }

  const oldHeaders = sh.getRange(1, 1, 1, lastColumn).getDisplayValues()[0]
    .map(function(value) { return String(value || "").trim(); });

  if (targetHeaders.every(function(header, index) { return oldHeaders[index] === header; })) {
    return false;
  }

  const headerIndex = {};
  oldHeaders.forEach(function(header, index) {
    if (header && headerIndex[header] === undefined) headerIndex[header] = index;
  });

  const missingHeaders = targetHeaders.filter(function(header) {
    return headerIndex[header] === undefined;
  });
  if (missingHeaders.length) {    throw new Error(
      "プラン変更申請シートの見出しを自動整理できません。見つからない見出し：" +
      missingHeaders.join("、") +
      "。既存データ保護のため登録を中止しました。"
    );
  }

  // 想定外の見出しにデータがある場合は、勝手に捨てずに処理を止める。
  const unknownHeaders = oldHeaders.filter(function(header) {
    return header && targetHeaders.indexOf(header) === -1;
  });
  if (unknownHeaders.length) {
    throw new Error(
      "プラン変更申請シートに想定外の列があります：" +
      unknownHeaders.join("、") +
      "。データ保護のため自動整理を中止しました。"
    );
  }

  const lastRow = sh.getLastRow();
  const oldRows = lastRow >= 2
    ? sh.getRange(2, 1, lastRow - 1, lastColumn).getValues()
    : [];
  const reorderedRows = oldRows.map(function(row) {
    return targetHeaders.map(function(header) {
      return row[headerIndex[header]];
    });
  });

  // 見出しと全履歴を同じ順番で更新する。N列以降など、対象外の列は触らない。
  sh.getRange(1, 1, 1, targetHeaders.length).setValues([targetHeaders]);
  if (reorderedRows.length) {
    sh.getRange(2, 1, reorderedRows.length, targetHeaders.length).setValues(reorderedRows);
    sh.getRange(2, 2, reorderedRows.length, 1).setNumberFormat("@");
  }
  sh.setFrozenRows(1);

  // プルダウンは列位置に設定されているため、移行後に見出し基準で再設定する。
  if (typeof setupDropdowns === "function") setupDropdowns();
  Logger.log("「プラン変更申請」の列順をフォームの入力順に整理しました。");
  return true;
}

function submitPlanChangeApplication_(data) {
  const studentId = String(data.studentId || "").trim();
  const studentName = String(data.studentName || "").trim();
  const grade = String(data.grade || "").trim();
  const currentPlan = String(data.currentPlan || "").trim();
  const nextPlan = String(data.nextPlan || "").trim();
  const currentSubjects = Array.isArray(data.currentSubjects) ? data.currentSubjects.map(String) : [];
  const nextSubjects = Array.isArray(data.nextSubjects) ? data.nextSubjects.map(String) : [];
  const currentSchedule = Array.isArray(data.currentSchedule) ? data.currentSchedule : [];
  const nextSchedule = Array.isArray(data.nextSchedule) ? data.nextSchedule : [];
  const needsTextbookPurchase = String(data.needsTextbookPurchase || "").trim();
  const notes = String(data.notes || "").trim();
  const email = String(data.email || "").trim();

  const allowedPlans = ["通い放題","週4パック","週6パック","週1","週2","週3","週4","週5","週6"];
  const allowedSubjects = ["英語","数学","国語","理科","社会"];

  if (!/^\d+$/.test(studentId)) throw new Error("生徒番号は半角数字で入力してください。");
  if (!studentName) throw new Error("氏名を入力してください。");
  if (!["小4以下","小5・6","中1","中2","中3","高1","高2","高3"].includes(grade)) throw new Error("学年を選択してください。");
  if (!allowedPlans.includes(currentPlan) || !allowedPlans.includes(nextPlan)) {
    throw new Error("プランの選択内容を確認してください。");
  }
  if (!currentSubjects.length || !currentSubjects.every(s => allowedSubjects.includes(s))) {
    throw new Error("現在の受講教科を確認してください。");
  }
  if (!nextSubjects.length || !nextSubjects.every(s => allowedSubjects.includes(s))) {
    throw new Error("来月以降の受講教科を確認してください。");
  }
  if (new Set(currentSubjects).size !== currentSubjects.length || new Set(nextSubjects).size !== nextSubjects.length) {
    throw new Error("受講教科が重複しています。");
  }

  const packGradeAllowed = function(plan) { if (plan === "週4パック") return grade === "中1" || grade === "中2"; if (plan === "週6パック") return grade === "中3"; return true; };
  if (!packGradeAllowed(currentPlan) || !packGradeAllowed(nextPlan)) throw new Error("週4パックは中1・2、週6パックは中3のみ選択できます。");
  const planMaxSlots = function(plan) { if (plan === "通い放題") return Infinity; if (plan === "週4パック") return 8; if (plan === "週6パック") return 12; const match=String(plan||"").match(/^週([1-6])$/); return match ? Number(match[1])*2 : 0; };
  const planMaxSubjects = function(plan) {
    if (plan === "通い放題") return 5;
    if (plan === "週4パック" || plan === "週6パック") return 3;
    const match = plan.match(/^週([1-6])$/);
    return match ? Number(match[1]) : 0;
  };

  if (currentSubjects.length > planMaxSubjects(currentPlan)) {
    throw new Error("現在のプランで選択できる受講教科数を超えています。");
  }
  if (nextSubjects.length > planMaxSubjects(nextPlan)) {
    throw new Error("来月以降のプランで選択できる受講教科数を超えています。");
  }

  
  const validSchedule = function(schedule, allowed) {
    const days = { "火":[4,5,6,7,8], "水":[3,4,5,6,7], "木":[4,5,6,7,8], "金":[3,4,5,6,7], "土":[1,2,3,4,5] };
    return schedule.length > 0 && schedule.every(function(item) {
      return item && Object.prototype.hasOwnProperty.call(days, String(item.day)) && days[String(item.day)].includes(Number(item.period)) && allowed.includes(String(item.subject));
    }) && new Set(schedule.map(function(item) { return String(item.day) + "-" + String(item.period); })).size === schedule.length;
  };
  if (!validSchedule(currentSchedule, currentSubjects)) throw new Error("現在の受講コマを確認してください。");
  if (!validSchedule(nextSchedule, nextSubjects)) throw new Error("来月以降の受講コマを確認してください。");
  if (currentSchedule.length > planMaxSlots(currentPlan)) throw new Error("現在のプランで選択できる受講コマ数を超えています。");
  if (nextSchedule.length > planMaxSlots(nextPlan)) throw new Error("来月以降のプランで選択できる受講コマ数を超えています。");
  const formatScheduleForMail = function(schedule) {
    return schedule.map(function(item) { return String(item.day) + "曜 " + ["","①","②","③","④","⑤","⑥","⑦","⑧"][Number(item.period)] + " " + String(item.subject); }).join("、");
  };
  if (!["あり", "なし"].includes(needsTextbookPurchase)) throw new Error("テキスト追加購入の有無を選択してください。");
  if (!isValidEmail_(email)) throw new Error("メールアドレスの形式が正しくありません。");

  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sh = ss.getSheetByName(PLAN_CHANGE_SHEET_NAME);

  const planChangeHeaders = [
    "状態",
    "受付日時",
    "生徒番号",
    "氏名",
    "学年",
    "現在のプラン",
    "現在の受講教科",
    "現在の受講コマ",
    "来月以降のプラン",
    "来月以降の受講教科",
    "来月以降の受講コマ",
    "テキスト追加購入",
    "連絡事項",
    "メールアドレス"
  ];

  if (!sh) {
    sh = ss.insertSheet(PLAN_CHANGE_SHEET_NAME);
    sh.getRange(1, 1, 1, planChangeHeaders.length).setValues([planChangeHeaders]);
    sh.setFrozenRows(1);
  } else {
    // 状態列を先頭に追加してから、既存データを保持したまま列順を整理する。
    ensureApplicationStatusColumn_(sh);
    migratePlanChangeSheetColumns_(sh, planChangeHeaders);
  }
  if (sh.getRange(1, 1).getDisplayValue() !== "状態") ensureApplicationStatusColumn_(sh);

  sh.appendRow([
    "未確認",
    new Date(),
    studentId,
    studentName,
    grade,
    currentPlan,
    currentSubjects.join("、"),
    formatScheduleForMail(currentSchedule),
    nextPlan,
    nextSubjects.join("、"),
    formatScheduleForMail(nextSchedule),
    needsTextbookPurchase,
    notes,
    email
  ]);
  sh.getRange(sh.getLastRow(), 2).setNumberFormat("@");

  let mailSuccess = true;

  try {
    sendRedEmail_({
      to: email,
      subject: "【自立学習RED】プラン変更申請完了_" + studentId,
      body:
        "プラン変更申請を受け付けました。\n\n" +
        "【生徒番号】\n" + studentId + "\n\n" +
        "【氏名】\n" + studentName + "\n\n" +
        "【学年】\n" + grade + "\n\n" +
        "【現在のプラン】\n" + currentPlan + "\n\n" +
        "【現在の受講教科】\n" + currentSubjects.join("、") + "\n\n" +
        "【来月以降のプラン】\n" + nextPlan + "\n\n" +
        "【来月以降の受講教科】\n" + nextSubjects.join("、") + "\n\n" +
        "【現在の受講コマ】\n" + formatScheduleForMail(currentSchedule) + "\n\n" +
        "【来月以降の受講コマ】\n" + formatScheduleForMail(nextSchedule) + "\n\n" +
        "【テキスト追加購入】\n" + needsTextbookPurchase + "\n\n" +
        "【連絡事項】\n" + (notes || "なし") + "\n\n" +
        "自立学習RED 天王台教室"
    });
  } catch (e) {
    mailSuccess = false;
  }

  try {
    sendRedEmail_({
      to: ADMIN_EMAIL,
      subject: "【プラン変更】" + studentName + "_" + studentId,
      body:
        "プラン変更申請を受け付けました。\n\n" +
        "生徒番号：" + studentId + "\n" +
        "氏名：" + studentName + "\n" +
        "学年：" + grade + "\n" +
        "現在のプラン：" + currentPlan + "\n" +
        "現在の受講教科：" + currentSubjects.join("、") + "\n" +
        "来月以降のプラン：" + nextPlan + "\n" +
        "来月以降の受講教科：" + nextSubjects.join("、") + "\n" +
        "現在の受講コマ：" + formatScheduleForMail(currentSchedule) + "\n" +
        "来月以降の受講コマ：" + formatScheduleForMail(nextSchedule) + "\n" +
        "テキスト追加購入：" + needsTextbookPurchase + "\n" +
        "連絡事項：" + (notes || "なし") + "\n" +
        "確認メール送付先：" + email    });
  } catch (e) {
    mailSuccess = false;
    console.error("教室宛のプラン変更通知メール送信に失敗しました: " + e);
  }

  return { success: true, mailSuccess: mailSuccess };
}

/* =====================================================
   メール送信テスト
===================================================== */

function testMail() {
  const email = Session.getEffectiveUser().getEmail();

  if (!email) {
    throw new Error("現在のアカウントのメールアドレスを取得できませんでした。");
  }

  sendRedEmail_({
    to: email,
    subject: "RED天王台教室 GASメール送信テスト",
    body: "MailAppの送信権限テストです。"
  });

  return "送信しました。";
}


/* =====================================================
   外部試験受験登録（Vもぎ・プロ検・TOFAS共通フォーム）
===================================================== */
function submitExternalExamApplication_(data) {
  const allowedTypes = ["Vもぎ", "プロ検", "TOFAS"];
  const examType = String(data.examType || "").trim();
  const examDate = String(data.examDate || "").trim();
  const studentId = String(data.studentId || "").trim();
  const studentName = String(data.studentName || "").trim();
  const notes = String(data.notes || "").trim();
  const email = String(data.email || "").trim();

  if (allowedTypes.indexOf(examType) === -1) throw new Error("外部試験を選択してください。");
  if (!/^1139\d{5}$/.test(studentId)) throw new Error("生徒番号は1139で始まる9桁の半角数字で入力してください。");
  if (!studentName) throw new Error("生徒氏名を入力してください。");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(examDate) || isNaN(new Date(examDate + "T00:00:00").getTime())) {
    throw new Error("受験日を正しく選択してください。");
  }
  if (!isValidEmail_(email)) throw new Error("メールアドレスの形式が正しくありません。");

  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheetName = "外部試験登録";
  let sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(sheetName);
    sheet.appendRow(["状態", "受付日時", "生徒ID", "生徒名", "外部試験", "受験日", "メールアドレス", "連絡事項"]);
    sheet.setFrozenRows(1);
  }
  ensureApplicationStatusColumn_(sheet);

  const date = new Date(examDate + "T00:00:00");
  const formattedDate = Utilities.formatDate(date, TIME_ZONE, "yyyy/MM/dd");
  sheet.appendRow(["未確認", new Date(), studentId, studentName, examType, formattedDate, email, notes]);

  const studentSubject = "【自立学習RED】外部試験登録完了_" + studentId;
  const adminSubject = "【外部試験】" + studentName + "_" + studentId;
  const body = "外部試験の受験登録を受け付けました。\n\n" +
    "生徒番号：" + studentId + "\n" +
    "生徒氏名：" + studentName + "\n" +
    "外部試験：" + examType + "\n" +
    "受験日：" + formattedDate + "\n" +
    "連絡事項：" + (notes || "なし");
  let emailWarning = "";
  try {
    sendRedEmail_({to: email, subject: studentSubject, body: body});
  } catch (mailError) {
    emailWarning = "確認メールを送信できませんでした。";
  }
  try {
    sendRedEmail_({to: ADMIN_EMAIL, subject: adminSubject, body: body});
  } catch (mailError) {
    emailWarning = "教室への通知メールを送信できませんでした。";
  }
  return {success: true, message: "外部試験の受験登録を受け付けました。", emailWarning: emailWarning};
}


/* =====================================================
   面談枠管理
   シート「面談枠」: A 日付 / B 曜日 / C 時間帯 / D 予約者
   D列に名前を入力すると、その枠はフォームで選択不可になる。
===================================================== */
const MEETING_SLOT_SHEET_NAME = "面談枠";
const MEETING_DATE_MIN = "2026-12-01";
const MEETING_DATE_MAX = "2026-12-18";

function getMeetingSlotTimes_(weekday) {
  const times = {
    "火": ["17:25", "18:10", "18:55", "19:40", "20:25"],
    "水": ["16:40", "17:25", "18:10", "18:55", "19:40"],
    "木": ["17:25", "18:10", "18:55", "19:40", "20:25"],
    "金": ["16:40", "17:25", "18:10", "18:55", "19:40"],
    "土": ["15:10", "15:55", "16:40", "17:25", "18:10"]
  };
  return times[weekday] || [];
}

function meetingDateKey_(value, displayValue) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, TIME_ZONE, "yyyy-MM-dd");
  }
  const text = String(displayValue || value || "").trim();
  const m = text.match(/(\\d{4})\\s*[年\\/-]\\s*(\\d{1,2})\\s*[月\\/-]\\s*(\\d{1,2})/);
  if (!m) return "";
  return m[1] + "-" + String(m[2]).padStart(2, "0") + "-" + String(m[3]).padStart(2, "0");
}

function getMeetingSlotSheet_() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = ss.getSheetByName(MEETING_SLOT_SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(MEETING_SLOT_SHEET_NAME);

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, 4).setValues([["日付", "曜日", "時間帯", "予約者"]]);
    sheet.setFrozenRows(1);
  }

  // 既存データを日付・時間帯で読み取り、予約者名を保持したまま重複を整理する。
  const bookedByKey = new Map();
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const values = sheet.getRange(2, 1, lastRow - 1, 4).getValues();
    const displays = sheet.getRange(2, 1, lastRow - 1, 4).getDisplayValues();
    values.forEach((row, i) => {
      const dateKey = meetingDateKey_(row[0], displays[i][0]);
      const time = String(displays[i][2] || row[2] || "").trim().replace(/：/g, ":");
      if (!dateKey || !time) return;
      const key = dateKey + "|" + time;
      const name = String(displays[i][3] || row[3] || "").trim();
      if (!bookedByKey.has(key) || (!bookedByKey.get(key) && name)) {
        bookedByKey.set(key, name);
      }
    });
  }

  const rows = [];
  for (let day = 1; day <= 18; day++) {
    const date = new Date(2026, 11, day, 12, 0, 0);
    const weekday = ["日", "月", "火", "水", "木", "金", "土"][date.getDay()];
    const dateKey = Utilities.formatDate(date, TIME_ZONE, "yyyy-MM-dd");
    if (dateKey < MEETING_DATE_MIN || dateKey > MEETING_DATE_MAX) continue;
    getMeetingSlotTimes_(weekday).forEach(time => {
      rows.push([date, weekday, time, bookedByKey.get(dateKey + "|" + time) || ""]);
    });
  }

  // 既存の重複行や末尾に追加された古い行を除き、12/1～12/18を正しい順番で再構成。
  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).clearContent();
  }
  if (rows.length) {
    sheet.getRange(2, 1, rows.length, 4).setValues(rows);
    sheet.getRange(2, 1, rows.length, 1).setNumberFormat("yyyy/mm/dd");
  }
  sheet.getRange("A:A").setNumberFormat("yyyy/mm/dd");
  sheet.setFrozenRows(1);
  sheet.setColumnWidth(1, 110);
  sheet.setColumnWidth(2, 65);
  sheet.setColumnWidth(3, 90);
  sheet.setColumnWidth(4, 160);
  return sheet;
}

function meetingTimeKey_(value, displayValue) {
  let text = String(displayValue || "").trim();
  if (!text && value instanceof Date && !isNaN(value.getTime())) {
    text = Utilities.formatDate(value, TIME_ZONE, "HH:mm");
  }
  if (!text) text = String(value == null ? "" : value).trim();
  const match = text.match(/^(\\d{1,2}):(\\d{2})(?::\\d{2})?$/);
  if (!match) return text.replace(/：/g, ":");
  return String(match[1]).padStart(2, "0") + ":" + match[2];
}

function getMeetingAvailability_() {
  const sheet = getMeetingSlotSheet_();
  const lastRow = sheet.getLastRow();
  const slots = [];
  if (lastRow >= 2) {
    const values = sheet.getRange(2, 1, lastRow - 1, 4).getValues();
    const displays = sheet.getRange(2, 1, lastRow - 1, 4).getDisplayValues();
    values.forEach((row, i) => {
      const date = meetingDateKey_(row[0], displays[i][0]);
      const weekday = String(displays[i][1] || row[1] || "").trim();
      const time = meetingTimeKey_(row[2], displays[i][2]);
      const bookedName = String(displays[i][3] || row[3] || "").trim();
      if (!date || !time) return;
      slots.push({date: date, weekday: weekday, time: time, booked: bookedName !== ""});
    });
  }  return {success: true, slots: slots};
}

/* =====================================================
   面談希望フォーム
===================================================== */
function submitMeetingApplication_(data) {
  const studentId = String(data.studentId || "").trim();
  const studentName = String(data.studentName || "").trim();
  const email = String(data.email || "").trim();
  const notes = String(data.notes || "").trim();
  const preferences = Array.isArray(data.preferences) ? data.preferences : [];

  if (!/^1139\d{5}$/.test(studentId)) throw new Error("生徒番号は1139で始まる9桁の半角数字で入力してください。");
  if (!studentName) throw new Error("生徒氏名を入力してください。");
  if (!isValidEmail_(email)) throw new Error("メールアドレスの形式が正しくありません。");
  if (preferences.length < 2 || preferences.length > 3) throw new Error("第1希望と第2希望は必須です。第3希望は任意です。");

  const seenDates = new Set();
  const validTimes = {
    "火": ["17:25", "18:10", "18:55", "19:40", "20:25"],
    "水": ["16:40", "17:25", "18:10", "18:55", "19:40"],
    "木": ["17:25", "18:10", "18:55", "19:40", "20:25"],
    "金": ["16:40", "17:25", "18:10", "18:55", "19:40"],
    "土": ["15:10", "15:55", "16:40", "17:25", "18:10"]
  };
  const normalized = preferences.map(function(item, index) {
    const date = String(item.date || "").trim();
    const times = Array.isArray(item.times) ? item.times.map(String) : [];
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (!match) throw new Error("第" + (index + 1) + "希望の日付を選択してください。");
    const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (parsed.getFullYear() !== Number(match[1]) || parsed.getMonth() !== Number(match[2]) - 1 || parsed.getDate() !== Number(match[3])) {
      throw new Error("希望日の日付が正しくありません。");
    }
    const weekday = ["日", "月", "火", "水", "木", "金", "土"][parsed.getDay()];
    if (!validTimes[weekday]) throw new Error("希望日は火曜日から土曜日を選択してください。");
    if (date < MEETING_DATE_MIN || date > MEETING_DATE_MAX) throw new Error("面談希望日は2026年12月1日から12月18日まで選択してください。");
    if (seenDates.has(date)) throw new Error("希望日が重複しています。");
    seenDates.add(date);
    if (!times.length || !times.every(function(time) { return validTimes[weekday].includes(time); })) {
      throw new Error("第" + (index + 1) + "希望の時間帯を1つ以上選択してください。");
    }
    return { date: date, weekday: weekday, times: times };
  });

  const availability = getMeetingAvailability_().slots;
  const bookedKeys = new Set(availability.filter(slot => slot.booked).map(slot => slot.date + "|" + slot.time));
  normalized.forEach(function(item, index) {
    item.times.forEach(function(time) {
      if (bookedKeys.has(item.date + "|" + time)) {
        throw new Error("第" + (index + 1) + "希望の" + time + "は予約済みになりました。空いている時間帯を選び直してください。");
      }
    });
  });

  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheetName = "面談希望";
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.getRange(1, 1, 1, 8).setValues([["状態", "受付日時", "生徒番号", "生徒氏名", "第1希望", "第2希望", "第3希望", "連絡事項"]]);
    sheet.setFrozenRows(1);
  }
  ensureApplicationStatusColumn_(sheet);

  const formatPreference = function(item) {
    return item ? item.date.replace(/-/g, "/") + "（" + item.weekday + "） " + item.times.join("、") : "";
  };
  const rows = [
    "未確認", new Date(), studentId, studentName,
    formatPreference(normalized[0]), formatPreference(normalized[1]), formatPreference(normalized[2]), notes
  ];
  sheet.appendRow(rows);

  const detail = normalized.map(function(item, index) {
    return "第" + (index + 1) + "希望：" + formatPreference(item);
  }).join("\n");
  const body = "面談希望フォームの登録がありました。\n\n生徒番号：" + studentId +
    "\n生徒氏名：" + studentName + "\nメールアドレス：" + email +
    "\n\n" + detail + "\n\n連絡事項：" + (notes || "なし");
  sendRedEmail_({to: ADMIN_EMAIL, subject: "【面談希望】" + studentName + "_" + studentId, body: body});
  try {
    sendRedEmail_({
      to: email,
      subject: "【自立学習RED】面談希望登録完了_" + studentId,
      body: "面談希望を受け付けました。\n\n教室で日程を調整し、決まり次第LINEにてご連絡します。\n\n自立学習RED 天王台教室"
    });
  } catch (mailError) {
    console.error("面談希望の確認メール送信に失敗しました: " + mailError);
  }
  return {success: true, message: "面談希望を受け付けました。"};
}


/* =====================================================
   講習登録（既存の申請スプレッドシート内で管理）
===================================================== */
const COURSE_CONFIG_SHEET = "講習設定";
const COURSE_APPLICATION_SHEET = "講習申請一覧";
const COURSE_GRADE_KEYS = ["小4以下","小5・6","中1・2","中3・高1","高2・3","QUREO初級","QUREO中級"];
const COURSE_SEASON_CONFIG = [
  {type:"春期講習", title:"春期講習 料金設定", titleRow:1, headerRow:2, priceStart:3, numericSets:5, lessonsPerSet:4},
  {type:"夏期講習", title:"夏期講習 料金設定", titleRow:10, headerRow:11, priceStart:12, numericSets:6, lessonsPerSet:5},
  {type:"冬期講習", title:"冬期講習 料金設定", titleRow:20, headerRow:21, priceStart:22, numericSets:5, lessonsPerSet:4}
];
const COURSE_SET_COUNT = 6;
const COURSE_SCHEDULE_TITLE_ROW = 29;
const COURSE_SCHEDULE_HEADER_ROW = 30;
const COURSE_SCHEDULE_START_ROW = 31;
const COURSE_UNLIMITED_LABEL = "通い放題";
const COURSE_SCHEDULE_HEADERS = ["講習種別","前半開始日","前半終了日","後半開始日","後半終了日","受付状態","料金案内","料金補足","合宿1日目","合宿2日目","合宿3日目","合宿料金"];

function getCourseSpreadsheet_(){return SpreadsheetApp.openById(SPREADSHEET_ID);}

/**
 * 講習設定シートに合宿料金の入力欄（L列）だけを追加する。
 * 既存の日程・料金・申請データには触れない。
 */
function setupCourseCampFeeColumn(){
 const sh=getCourseSpreadsheet_().getSheetByName(COURSE_CONFIG_SHEET);
 if(!sh)throw new Error("講習設定シートがありません。");
 sh.getRange(COURSE_SCHEDULE_HEADER_ROW,12).setValue("合宿料金").setFontWeight("bold").setBackground("#f3f3f3");
 sh.setColumnWidth(12,180);
 return "講習設定シートのL列に「合宿料金」を追加しました。";
}

/**
 * 春・夏・冬それぞれに「セット回数×学年」の料金表を作成する。
 * 既存形式の場合はシートをバックアップし、日程情報のみ引き継ぐ。
 * 旧料金はセット数別料金ではないため、新表へ推測転記しない。
 */
function setupCourseSpreadsheet(){
 const ss=getCourseSpreadsheet_();
 let sh=ss.getSheetByName(COURSE_CONFIG_SHEET);
 if(!sh)sh=ss.insertSheet(COURSE_CONFIG_SHEET);
 const isCurrentCompact=sh.getRange(1,1).getDisplayValue()==="春期講習 料金設定" && sh.getRange(COURSE_SCHEDULE_HEADER_ROW,1).getDisplayValue()==="講習種別";
 const currentPriceHeaders=sh.getRange(2,1,1,8).getDisplayValues()[0];
 const hasQureoColumns=currentPriceHeaders[6]==="QUREO初級"&&currentPriceHeaders[7]==="QUREO中級";
 const isNewCompact=sh.getRange(1,1).getDisplayValue()==="春期講習 料金設定" && sh.getRange(COURSE_SCHEDULE_HEADER_ROW,1).getDisplayValue()==="講習種別" && hasQureoColumns;
 if(isCurrentCompact && !hasQureoColumns){
  // 既存の料金表にQUREO列だけを追加する。既存料金・日程・合宿設定には触れない。
  COURSE_SEASON_CONFIG.forEach(season=>{
   sh.getRange(season.headerRow,7,1,2).setValues([["QUREO初級","QUREO中級"]]);
   sh.getRange(season.headerRow,7,1,2).setFontWeight("bold").setBackground("#f3f3f3");
   sh.getRange(season.priceStart,7,season.numericSets+1,2).setNumberFormat("#,##0");
  });
 }else if(!isNewCompact){
  const hasData=sh.getLastRow()>0;
  let schedule=[],savedPrices={};
  if(hasData){
   const backupBase="講習設定_移行前バックアップ";let backupName=backupBase,n=2;
   while(ss.getSheetByName(backupName))backupName=backupBase+"_"+(n++);
   sh.copyTo(ss).setName(backupName);
   if(isCurrentCompact){
    [3,12,21].forEach((start,index)=>{savedPrices[COURSE_SEASON_CONFIG[index].type]=sh.getRange(start,1,COURSE_SEASON_CONFIG[index].numericSets+1,6).getValues();});
    schedule=sh.getRange(30,1,3,COURSE_SCHEDULE_HEADERS.length).getValues();
   }else if(sh.getRange(1,1).getDisplayValue()==="春期講習 料金設定" && sh.getRange(71,1).getDisplayValue()==="講習種別"){
    [3,26,49].forEach((start,index)=>{savedPrices[COURSE_SEASON_CONFIG[index].type]=sh.getRange(start,1,6,6).getValues();});
    schedule=sh.getRange(72,1,3,COURSE_SCHEDULE_HEADERS.length).getValues();
   }else{
    const oldHeader=sh.getRange(1,1,1,Math.max(sh.getLastColumn(),1)).getDisplayValues()[0];
    if(oldHeader[0]==="講習種別" && oldHeader[1]==="前半開始日"){
     const old=sh.getLastRow()>=2?sh.getRange(2,1,sh.getLastRow()-1,Math.max(sh.getLastColumn(),17)).getValues():[];
     old.forEach(r=>{if(r[0])schedule.push([r[0],r[1],r[2],r[3],r[4],r[5]||"受付停止",r[6]||"",r[13]||"",r[14]||"",r[15]||"",r[16]||"",r[17]||""]);});
    }else if(oldHeader[0]==="講習種別" && oldHeader[1]==="期間開始日"){
     const old=sh.getLastRow()>=2?sh.getRange(2,1,sh.getLastRow()-1,10).getValues():[];
     old.forEach(r=>{if(r[0])schedule.push([r[0],r[1],r[2],"","",r[3]||"受付停止",r[4]||"",r[6]||"",r[7]||"",r[8]||"",r[9]||"",""]);});
    }else throw new Error("講習設定シートの旧形式を判別できません。バックアップ「"+backupName+"」を作成しました。元シートは変更していません。");
   }
  }
  sh.getDataRange().breakApart();sh.clear();
  COURSE_SEASON_CONFIG.forEach(season=>{
   sh.getRange(season.titleRow,1).setValue(season.title);
   sh.getRange(season.headerRow,1,1,8).setValues([["セット回数","小4以下","小5・6","中1・2","中3・高1","高2・3","QUREO初級","QUREO中級"]]);
   const rows=[];for(let n=1;n<=season.numericSets;n++)rows.push([n,"","","","","","",""]);
   rows.push([COURSE_UNLIMITED_LABEL,"","","","","","",""]);
   const old=savedPrices[season.type]||[];
   rows.forEach((row,i)=>{const oldRow=old.find(x=>String(x[0])===String(row[0]));if(oldRow)rows[i]=row.map((value,col)=>col<oldRow.length?oldRow[col]:value);});
   sh.getRange(season.priceStart,1,rows.length,8).setValues(rows);
  });
  sh.getRange(COURSE_SCHEDULE_TITLE_ROW,1).setValue("講習日程・受付設定");
  sh.getRange(COURSE_SCHEDULE_HEADER_ROW,1,1,COURSE_SCHEDULE_HEADERS.length).setValues([COURSE_SCHEDULE_HEADERS]);
  const types=["春期講習","夏期講習","冬期講習"];
  sh.getRange(COURSE_SCHEDULE_START_ROW,1,3,COURSE_SCHEDULE_HEADERS.length).setValues(types.map(type=>schedule.find(r=>r[0]===type)||[type,"","","","", "受付停止","","","","","",""]));
  const maxRows=sh.getMaxRows();if(maxRows>33)sh.deleteRows(34,maxRows-33);
 }
 sh.getRange(1,1,sh.getMaxRows(),sh.getMaxColumns()).clearDataValidations();sh.setFrozenRows(2);
 COURSE_SEASON_CONFIG.forEach(season=>{
  const rowCount=season.numericSets+1;
  sh.getRange(season.priceStart,2,rowCount,7).setNumberFormat("#,##0");
  sh.getRange(season.titleRow,1,1,8).merge().setFontWeight("bold").setBackground("#E60012").setFontColor("#ffffff");
  sh.getRange(season.headerRow,1,1,8).setFontWeight("bold").setBackground("#f3f3f3");
 });
 const scheduleEnd=COURSE_SCHEDULE_START_ROW+2;
 sh.getRange(COURSE_SCHEDULE_START_ROW,2,3,4).setNumberFormat("yyyy/mm/dd");
 sh.getRange(COURSE_SCHEDULE_START_ROW,9,3,3).setNumberFormat("yyyy/mm/dd");
 sh.getRange("F"+COURSE_SCHEDULE_START_ROW+":F"+scheduleEnd).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(["受付中","受付停止"],true).setAllowInvalid(false).build());
 sh.getRange("A"+COURSE_SCHEDULE_START_ROW+":A"+scheduleEnd).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(["春期講習","夏期講習","冬期講習"],true).setAllowInvalid(false).build());
 sh.getRange(COURSE_SCHEDULE_TITLE_ROW,1,1,COURSE_SCHEDULE_HEADERS.length).merge().setFontWeight("bold").setBackground("#E60012").setFontColor("#ffffff");
 sh.getRange(COURSE_SCHEDULE_HEADER_ROW,1,1,COURSE_SCHEDULE_HEADERS.length).setFontWeight("bold").setBackground("#f3f3f3");
 sh.setColumnWidths(1,COURSE_SCHEDULE_HEADERS.length,130);sh.setColumnWidth(1,150);
 if(sh.getMaxRows()<37)sh.insertRowsAfter(sh.getMaxRows(),37-sh.getMaxRows());
 // A34 is reused from the previous schedule table; remove its old course-type validation before writing the camp title.
 sh.getRange("A34").clearDataValidations();
 if(sh.getRange(34,1).getDisplayValue()!=="合宿料金設定"){
  sh.getRange(34,1).setValue("合宿料金設定");
  sh.getRange(35,1,1,6).setValues([["参加区分","小4以下","小5・6","中1・2","中3・高1","高2・高3"]]);
  sh.getRange(36,1,2,6).setValues([["1日参加","","","","",""],["全日参加","","","","",""]]);
 }
 if(!sh.getRange(34,1,1,6).isPartOfMerge())sh.getRange(34,1,1,6).merge();
 sh.getRange(34,1,1,6).setFontWeight("bold").setBackground("#E60012").setFontColor("#ffffff");
 sh.getRange(35,1,1,6).setFontWeight("bold").setBackground("#f3f3f3");
 sh.getRange(36,2,2,5).setNumberFormat("#,##0");
 let app=ss.getSheetByName(COURSE_APPLICATION_SHEET);if(!app)app=ss.insertSheet(COURSE_APPLICATION_SHEET);
 const heads=["状態","受付日時","講習種別","生徒番号","生徒氏名","メールアドレス","学年区分","受講科目","セット数","必要コマ数","登録コマ詳細","合宿参加区分・日","講習料金","合宿料金","合計料金","連絡事項"];
 if(!app.getLastRow())app.getRange(1,1,1,heads.length).setValues([heads]);
 else{
  const ah=app.getRange(1,1,1,Math.max(app.getLastColumn(),1)).getDisplayValues()[0];
  if(ah.length===14&&ah[0]==="状態"&&ah[12]==="料金"&&ah[13]==="連絡事項"){app.insertColumnAfter(13);app.insertColumnAfter(13);app.getRange(1,1,1,heads.length).setValues([heads]);}
  else if(ah.slice(0,heads.length).join("|")!==heads.join("|"))throw new Error("講習申請一覧シートの見出しが想定と異なります。データ保護のため初期設定を中止しました。");
 }
 app.setFrozenRows(1);app.getRange("A2:A").setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(["未確認","処理済","要確認"],true).setAllowInvalid(false).build());app.setColumnWidths(1,heads.length,140);
 return ss.getUrl();
}

function courseDates_(start,end){
 if(!start||!end||start>end)return[];
 const out=[],d=new Date(start+"T12:00:00"),last=new Date(end+"T12:00:00");
 while(d<=last&&out.length<100){out.push(Utilities.formatDate(d,TIME_ZONE,"yyyy-MM-dd"));d.setDate(d.getDate()+1);}
 return out;
}

function getCourseConfig_(){
 const sh=getCourseSpreadsheet_().getSheetByName(COURSE_CONFIG_SHEET);
 if(!sh||sh.getLastRow()<COURSE_SCHEDULE_START_ROW+2)return{success:true,configured:!!sh,courses:[]};
 const pricesByType={};
 COURSE_SEASON_CONFIG.forEach(season=>{
  const values=sh.getRange(season.priceStart,1,season.numericSets+1,8).getValues(),bySet={};
  values.forEach(row=>{const key=String(row[0]||"").trim();if(!key)return;const gradePrices={};COURSE_GRADE_KEYS.forEach((grade,i)=>gradePrices[grade]=Number(row[i+1])||0);bySet[key]=gradePrices;});
  pricesByType[season.type]=bySet;
 });
 const campPrices={};sh.getRange(36,1,2,6).getValues().forEach(row=>{const k=String(row[0]||"").trim();if(k){campPrices[k]={};COURSE_GRADE_KEYS.slice(0,5).forEach((grade,i)=>campPrices[k][grade]=Number(row[i+1])||0);}});
 const rows=sh.getRange(COURSE_SCHEDULE_START_ROW,1,3,COURSE_SCHEDULE_HEADERS.length).getValues(),courses=[];
 rows.forEach(r=>{
  const type=String(r[0]||"").trim();if(!type||String(r[5]||"").trim()!=="受付中")return;
  const a=calendarDateKey_(r[1]),b=calendarDateKey_(r[2]),c=calendarDateKey_(r[3]),d=calendarDateKey_(r[4]),ranges=[];
  if(a&&b&&a<=b)ranges.push({label:"前半",startDate:a,endDate:b,dates:courseDates_(a,b)});
  if(c&&d&&c<=d)ranges.push({label:"後半",startDate:c,endDate:d,dates:courseDates_(c,d)});
  if(!ranges.length)return;
  const prices=pricesByType[type]||{};
  const availableSetCounts=Object.keys(prices).filter(key=>Object.values(prices[key]).some(price=>price>0)).sort((x,y)=>{if(x==="通い放題")return 1;if(y==="通い放題")return -1;return Number(x)-Number(y);});
  const season=COURSE_SEASON_CONFIG.find(x=>x.type===type);
  courses.push({type,ranges,dates:ranges.flatMap(x=>x.dates),priceText:String(r[6]||""),prices,availableSetCounts,lessonsPerSet:season.lessonsPerSet,priceNote:String(r[7]||""),campDates:[r[8],r[9],r[10]].map(calendarDateKey_).filter(Boolean),campPrices});
 });
 return{success:true,configured:true,courses};
}

function submitCourseApplication_(data){
 const id=String(data.studentId||"").trim(),name=String(data.studentName||"").trim(),email=String(data.email||"").trim(),type=String(data.courseType||"").trim(),grade=String(data.grade||"").trim(),subjects=Array.isArray(data.subjects)?data.subjects.map(String):[],setValue=String(data.setCount||"").trim(),unlimited=setValue===COURSE_UNLIMITED_LABEL,absence=setValue==="0",sets=unlimited?0:Number(setValue),slots=Array.isArray(data.slots)?data.slots:[],camp=Array.isArray(data.campDates)?data.campDates.map(String):[],campParticipation=String(data.campParticipation||"none"),absenceReason=String(data.absenceReason||"").trim(),normalNotes=String(data.notes||"").trim(),notes=[absence?("欠席理由："+absenceReason):"",normalNotes?("連絡事項："+normalNotes):""].filter(Boolean).join("\n");
 if(!/^1139\d{5}$/.test(id))throw new Error("生徒番号は1139で始まる9桁の半角数字で入力してください。");
 if(!name)throw new Error("生徒氏名を入力してください。");if(!isValidEmail_(email))throw new Error("メールアドレスの形式が正しくありません。");
 if(!["春期講習","夏期講習","冬期講習"].includes(type))throw new Error("講習種別を選択してください。");if(!COURSE_GRADE_KEYS.includes(grade))throw new Error("学年区分を選択してください。");
 if(!subjects.length||!subjects.every(s=>["英語","国語","数学","理科","社会"].includes(s))||new Set(subjects).size!==subjects.length)throw new Error("受講科目を正しく選択してください。");
 const season=COURSE_SEASON_CONFIG.find(x=>x.type===type);if(!season)throw new Error("講習種別を確認してください。");
 if(!unlimited&&(!Number.isInteger(sets)||sets<0||sets>season.numericSets))throw new Error("セット数を選択してください。");
 if(absence&&!absenceReason)throw new Error("欠席理由を入力してください。");
 if(absence&&slots.length)throw new Error("0セットの欠席登録ではコマを選択できません。");
 const conf=getCourseConfig_().courses.find(x=>x.type===type);if(!conf)throw new Error("この講習は現在受付していません。");
 if(!unlimited&&!absence&&sets<subjects.length)throw new Error("選択科目数（"+subjects.length+"科目）以上のセット数を選択してください。");
 const min=unlimited||absence?0:sets*season.lessonsPerSet,pairs=["①②","②③","③④","④⑤"],seen=new Set(),norm=[];
 slots.forEach(x=>{const date=String(x.date||""),pair=String(x.pair||"");if(!conf.dates.includes(date)||!pairs.includes(pair))throw new Error("選択した講習日程・コマを確認してください。");if(seen.has(date+"|"+pair))throw new Error("同じコマが重複しています。");seen.add(date+"|"+pair);const occupied=pair.split("").map(n=>date+"|"+n);if(occupied.some(k=>norm.some(y=>y.occupied.includes(k))))throw new Error("同じ時間帯を重複して選択できません。");norm.push({date,pair,occupied});});
 if(!absence&&norm.length<min)throw new Error("必要コマ数が不足しています。セット数×1セットの授業回数（"+season.lessonsPerSet+"回）の"+min+"コマ以上を登録してください。");
 const isQureo=grade==="QUREO初級"||grade==="QUREO中級";
 if(!["none","one_day","all_days"].includes(campParticipation))throw new Error("合宿参加区分を確認してください。");
 if(isQureo&&(campParticipation!=="none"||camp.length))throw new Error("QUREOは合宿対象外です。");
 if(!conf.campDates.length&&(campParticipation!=="none"||camp.length))throw new Error("合宿日程が設定されていません。");
 if(camp.some(x=>!conf.campDates.includes(x)))throw new Error("合宿参加日の選択内容を確認してください。");
 if(campParticipation==="none"&&camp.length)throw new Error("合宿不参加の場合、参加日は選択できません。");
 if(campParticipation==="one_day"&&camp.length!==1)throw new Error("1日参加は参加日を1日だけ選択してください。");
 if(campParticipation==="all_days"&&(camp.length!==conf.campDates.length||conf.campDates.some(x=>!camp.includes(x))))throw new Error("全日参加は設定された全日程を選択してください。");
 const total=absence?0:Number((conf.prices[setValue]||{})[grade]||0);if(!absence&&!total)throw new Error("選択した学年・セット回数の料金が設定されていません。");
 const campFee=isQureo||campParticipation==="none"?0:Number((conf.campPrices[campParticipation==="one_day"?"1日参加":"全日参加"]||{})[grade]||0);
 if(campParticipation!=="none"&&!campFee)throw new Error("選択した学年・合宿参加区分の料金が設定されていません。");
 const grandTotal=total+campFee;
 const sh=getCourseSpreadsheet_().getSheetByName(COURSE_APPLICATION_SHEET);if(!sh)throw new Error("講習申請一覧シートがありません。");
 const slotText=absence?"欠席登録（コマ登録なし）":norm.map(x=>x.date+" "+x.pair).join("、")||"登録なし",campText=!conf.campDates.length?"設定なし":campParticipation==="none"?"不参加":(campParticipation==="one_day"?"1日参加":"全日参加")+"："+camp.join("、"),rangeText=conf.ranges.map(x=>x.label+"："+x.startDate+"～"+x.endDate).join("／");
 const setLabel=unlimited?COURSE_UNLIMITED_LABEL:absence?"0セット（欠席）":sets+"セット",minLabel=unlimited?"指定なし（希望コマ数を登録）":absence?"欠席登録":String(min);
 sh.appendRow(["未確認",new Date(),type,id,name,email,grade,subjects.join("、"),setLabel,minLabel,slotText,campText,total,campFee,grandTotal,notes]);
 const body="講習登録を受け付けました。\n\n講習："+type+"\n日程："+rangeText+"\n生徒番号："+id+"\n氏名："+name+"\n学年区分："+grade+"\n受講科目："+subjects.join("、")+"\nセット数："+setLabel+"\n必要コマ数："+minLabel+"\n登録コマ："+slotText+"\n講習料金："+total.toLocaleString("ja-JP")+"円\n合宿参加："+campText+"\n合宿料金："+campFee.toLocaleString("ja-JP")+"円\n合計料金："+grandTotal.toLocaleString("ja-JP")+"円\n連絡事項："+(notes||"なし")+"\n\n自立学習RED 天王台教室";
 let mail=true;try{sendRedEmail_({to:email,subject:"【自立学習RED】講習登録完了_"+id,body});}catch(e){mail=false;}try{sendRedEmail_({to:ADMIN_EMAIL,subject:"【講習登録】"+name+"_"+id,body:body+"\n確認メール送付先："+email});}catch(e){mail=false;}
 return{success:true,mailSuccess:mail,message:"講習登録を受け付けました。"};
}