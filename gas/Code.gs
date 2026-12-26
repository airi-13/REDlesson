/* GitHub Actions自動デプロイ確認: 2026-12-26-2 */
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
    const makeupTimeCheck = checkMakeupTimeValid_(makeupDate, makeupPeriods);
    if (!makeupTimeCheck.valid) throw new Error(makeupTimeCheck.message);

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

  // スプレッドシートへの登録が完了した時点で受付結果を先に保存する。
  // メール送信に時間がかかっても、画面側が受付完了を確認できるようにする。
  saveSubmissionStatus_(data.requestId, { success: true, mailSuccess: true });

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

  const today = new Date(Utilities.formatDate(new Date(), TIME_ZONE, "yyyy/MM/dd"));
  today.setHours(0,0,0,0);
  const maxDate = new Date(absenceDate);
  maxDate.setDate(maxDate.getDate() + 28);

  if (makeupDate < today) {
    return {
      valid: false,
      message: "振替日は本日以降の日付を選択してください。"
    };
  }

  if (makeupDate > maxDate) {
    return {
      valid: false,
      message: "振替日は欠席日から4週間以内の日付を選択してください。"
    };
  }

  return { valid: true };
}

function checkMakeupTimeValid_(dateString, periods) {
  const date = parseDate_(dateString);
  if (!date) return { valid: false, message: "日付が正しくありません。" };

  const todayString = Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd");
  const today = parseDate_(todayString);
  date.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);
  if (date.getTime() > today.getTime()) return { valid: true };
  if (date.getTime() < today.getTime()) {
    return { valid: false, message: "過去の日時は振替に選択できません。" };
  }

  const startTimes = {
    "①":[15,0], "②":[15,45], "③":[16,30], "④":[17,15],
    "⑤":[18,0], "⑥":[18,45], "⑦":[19,30], "⑧":[20,15]
  };
  const limit = new Date(Date.now() + 5 * 60 * 1000);
  for (const period of periods) {
    const time = startTimes[String(period)];
    if (!time) return { valid: false, message: "振替時間が正しくありません。" };
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), time[0], time[1], 0, 0);
    if (start.getTime() < limit.getTime()) {
      return { valid: false, message: "本日の振替は、授業開始5分前までのコマを選択してください。" };
    }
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
  // シート登録完了をメール送信より先に画面へ通知する。
  saveSubmissionStatus_(data.requestId, { success: true, mailSuccess: true, applicationId: applicationId });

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

  const allowedSubjects = ["英語","数学","国語","理科","社会","QUREO初級","QUREO中級"];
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
  // シート登録完了をメール送信より先に画面へ通知する。
  saveSubmissionStatus_(data.requestId, { success: true, mailSuccess: true });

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
  saveSubmissionStatus_(data.requestId, { success: true, mailSuccess: true });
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
  saveSubmissionStatus_(data.requestId, { success: true, mailSuccess: true });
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
    "メールアドレス",
    "申請区分",
    "退会理由",
    "退会理由詳細"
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
      return headerIndex[header] === undefined ? "" : row[headerIndex[header]];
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
  const withdrawalReason = String(data.withdrawalReason || "").trim();
  const withdrawalDetails = String(data.withdrawalDetails || "").trim();
  const isWithdrawal = nextPlan === "0コマ（退会）";

  const allowedPlans = ["通い放題","週4パック","週6パック","週1","週2","週3","週4","週5","週6","0コマ（退会）"];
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
  if (!isWithdrawal && (!nextSubjects.length || !nextSubjects.every(s => allowedSubjects.includes(s)))) {
    throw new Error("来月以降の受講教科を確認してください。");
  }
  if (new Set(currentSubjects).size !== currentSubjects.length || new Set(nextSubjects).size !== nextSubjects.length) {
    throw new Error("受講教科が重複しています。");
  }

  const packGradeAllowed = function(plan) { if (plan === "週4パック") return grade === "中1" || grade === "中2"; if (plan === "週6パック") return grade === "中3"; return true; };
  if (!packGradeAllowed(currentPlan) || (!isWithdrawal && !packGradeAllowed(nextPlan))) throw new Error("週4パックは中1・2、週6パックは中3のみ選択できます。");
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
  if (!isWithdrawal && nextSubjects.length > planMaxSubjects(nextPlan)) {
    throw new Error("来月以降のプランで選択できる受講教科数を超えています。");
  }

  
  const validSchedule = function(schedule, allowed) {
    const days = { "火":[4,5,6,7,8], "水":[3,4,5,6,7], "木":[4,5,6,7,8], "金":[3,4,5,6,7], "土":[1,2,3,4,5] };
    return schedule.length > 0 && schedule.every(function(item) {
      return item && Object.prototype.hasOwnProperty.call(days, String(item.day)) && days[String(item.day)].includes(Number(item.period)) && allowed.includes(String(item.subject));
    }) && new Set(schedule.map(function(item) { return String(item.day) + "-" + String(item.period); })).size === schedule.length;
  };
  if (!validSchedule(currentSchedule, currentSubjects)) throw new Error("現在の受講コマを確認してください。");
  if (!isWithdrawal && !validSchedule(nextSchedule, nextSubjects)) throw new Error("来月以降の受講コマを確認してください。");
  if (currentSchedule.length > planMaxSlots(currentPlan)) throw new Error("現在のプランで選択できる受講コマ数を超えています。");
  if (!isWithdrawal && nextSchedule.length > planMaxSlots(nextPlan)) throw new Error("来月以降のプランで選択できる受講コマ数を超えています。");
  const formatScheduleForMail = function(schedule) {
    return schedule.map(function(item) { return String(item.day) + "曜 " + ["","①","②","③","④","⑤","⑥","⑦","⑧"][Number(item.period)] + " " + String(item.subject); }).join("、");
  };
  if (isWithdrawal && !withdrawalReason) throw new Error("退会理由を選択してください。");
  if (!isWithdrawal && !["あり", "なし"].includes(needsTextbookPurchase)) throw new Error("テキスト追加購入の有無を選択してください。");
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
    "メールアドレス",
    "申請区分",
    "退会理由",
    "退会理由詳細"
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
    email,
    isWithdrawal ? "退会" : "プラン変更",
    withdrawalReason,
    withdrawalDetails
  ]);
  sh.getRange(sh.getLastRow(), 2).setNumberFormat("@");
  saveSubmissionStatus_(data.requestId, { success: true, mailSuccess: true });

  let mailSuccess = true;

  try {
    sendRedEmail_({
      to: email,
      subject: (isWithdrawal ? "【自立学習RED】退会申請受付_" : "【自立学習RED】プラン変更申請完了_") + studentId,
      body:
        (isWithdrawal ? "退会申請を受け付けました。\n\n" : "プラン変更申請を受け付けました。\n\n") +
        "【生徒番号】\n" + studentId + "\n\n" +
        "【氏名】\n" + studentName + "\n\n" +
        "【学年】\n" + grade + "\n\n" +
        "【現在のプラン】\n" + currentPlan + "\n\n" +
        "【現在の受講教科】\n" + currentSubjects.join("、") + "\n\n" +
        "【来月以降のプラン】\n" + nextPlan + "\n\n" +
        (isWithdrawal ? "" : "【来月以降の受講教科】\n" + nextSubjects.join("、") + "\n\n") +
        "【現在の受講コマ】\n" + formatScheduleForMail(currentSchedule) + "\n\n" +
        (isWithdrawal ? "【退会理由】\n" + withdrawalReason + "\n\n【退会理由詳細】\n" + (withdrawalDetails || "なし") + "\n\n" : "【来月以降の受講コマ】\n" + formatScheduleForMail(nextSchedule) + "\n\n") +
        (isWithdrawal ? "" : "【テキスト追加購入】\n" + needsTextbookPurchase + "\n\n") +
        "【連絡事項】\n" + (notes || "なし") + "\n\n" +
        "自立学習RED 天王台教室"
    });
  } catch (e) {
    mailSuccess = false;
  }

  try {
    sendRedEmail_({
      to: ADMIN_EMAIL,
      subject: (isWithdrawal ? "【退会申請】" : "【プラン変更】") + studentName + "_" + studentId,
      body:
        (isWithdrawal ? "退会申請を受け付けました。\n\n" : "プラン変更申請を受け付けました。\n\n") +
        "生徒番号：" + studentId + "\n" +
        "氏名：" + studentName + "\n" +
        "学年：" + grade + "\n" +
        "現在のプラン：" + currentPlan + "\n" +
        "現在の受講教科：" + currentSubjects.join("、") + "\n" +
        "来月以降のプラン：" + nextPlan + "\n" +
        (isWithdrawal ? "" : "来月以降の受講教科：" + nextSubjects.join("、") + "\n") +
        "現在の受講コマ：" + formatScheduleForMail(currentSchedule) + "\n" +
        (isWithdrawal ? "退会理由：" + withdrawalReason + "\n退会理由詳細：" + (withdrawalDetails || "なし") + "\n" : "来月以降の受講コマ：" + formatScheduleForMail(nextSchedule) + "\n") +
        (isWithdrawal ? "" : "テキスト追加購入：" + needsTextbookPurchase + "\n") +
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
  saveSubmissionStatus_(data.requestId, { success: true, mailSuccess: true });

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
  const m = text.match(/(\d{4})\s*[年\\/-]\s*(\d{1,2})\s*[月\\/-]\s*(\d{1,2})/);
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
  const match = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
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
  saveSubmissionStatus_(data.requestId, { success: true, mailSuccess: true });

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
const COURSE_GRADE_KEYS = ["小4以下","小5・6","中1・2","中3・高1","高2・高3","QUREO初級","QUREO中級"];
const COURSE_UNLIMITED_LABEL = "通い放題";
const COURSE_SEASON_CONFIG = [
  {type:"春期講習",title:"春期講習 設定",baseRow:1,priceStart:6,numericSets:5,lessonsPerSet:4},
  {type:"夏期講習",title:"夏期講習 設定",baseRow:18,priceStart:23,numericSets:6,lessonsPerSet:5},
  {type:"冬期講習",title:"冬期講習 設定",baseRow:36,priceStart:41,numericSets:5,lessonsPerSet:4}
];

function getCourseSpreadsheet_(){return SpreadsheetApp.openById(SPREADSHEET_ID);}

/**
 * 春・夏・冬をそれぞれ独立した設定ブロックとして作成する。
 * 既存設定は移行前にバックアップし、料金・日程・合宿料金を引き継ぐ。
 */
function setupCourseSpreadsheet(){
 const ss=getCourseSpreadsheet_();
 let sh=ss.getSheetByName(COURSE_CONFIG_SHEET);
 const saved={};
 const oldBases=COURSE_SEASON_CONFIG.map(season=>season.baseRow);
 const layoutBySeason=COURSE_SEASON_CONFIG.map(season=>{
  if(!sh)return "none";
  const b=season.baseRow;
  const h8=sh.getRange(b+1,1,1,8).getDisplayValues()[0].join("|");
  const h11=sh.getRange(b+1,1,1,11).getDisplayValues()[0].join("|");
  const h12=sh.getRange(b+1,1,1,12).getDisplayValues()[0].join("|");
  if(h11==="受付状態|前半開始日|前半終了日|後半開始日|後半終了日|合宿1日目|合宿1日目時間|合宿2日目|合宿2日目時間|合宿3日目|合宿3日目時間")return "interleaved";
  if(h12==="受付状態|前半開始日|前半終了日|後半開始日|後半終了日|合宿1日目|合宿2日目|合宿3日目|1日目開始時刻|1日目終了時刻|2日目開始時刻|2日目終了時刻")return "legacy12";
  if(h8==="受付状態|前半開始日|前半終了日|後半開始日|後半終了日|合宿1日目|合宿2日目|合宿3日目")return "legacy8";
  return "none";
 });
 const isCurrentLayout=!!sh&&layoutBySeason.every(x=>x!=="none");
 if(isCurrentLayout){
  COURSE_SEASON_CONFIG.forEach((season,i)=>{
   const b=oldBases[i],layout=layoutBySeason[i];
   const times=layout==="interleaved"?[0,2,4].map(k=>sh.getRange(b+2,7+k).getDisplayValue().trim()):layout==="legacy12"?(()=>{const t=sh.getRange(b+2,9,1,4).getDisplayValues()[0];const range=(a,z)=>!a||!z||(a==="13:30"&&z==="20:10")?"":a+"～"+z;return [range(t[0],t[1]),range(t[2],t[3]),""];})():["","",""];
   saved[season.type]={
    status:sh.getRange(b+2,1).getValue()||"受付停止",
    dates:sh.getRange(b+2,2,1,4).getValues()[0],
    campDates:layout==="interleaved"?[0,2,4].map(k=>sh.getRange(b+2,6+k).getValue()):sh.getRange(b+2,6,1,3).getValues()[0],
    campTimes:times,
    prices:sh.getRange(b+5,1,season.numericSets+1,8).getValues(),
    campPrices:sh.getRange(b+12,1,2,6).getValues()
   };
  });
 }else if(sh&&sh.getLastRow()>0){
  const backupBase="講習設定_移行前バックアップ";
  let backupName=backupBase,n=2;
  while(ss.getSheetByName(backupName))backupName=backupBase+"_"+(n++);
  sh.setName(backupName);
  sh=ss.insertSheet(COURSE_CONFIG_SHEET);
 }else if(!sh){
  sh=ss.insertSheet(COURSE_CONFIG_SHEET);
 }
 sh.getDataRange().breakApart();
 sh.getRange(1,1,sh.getMaxRows(),sh.getMaxColumns()).clearDataValidations();
 sh.clear();
 COURSE_SEASON_CONFIG.forEach(season=>{
  const b=season.baseRow,old=saved[season.type]||{};
  const priceStart=b+5,priceRows=season.numericSets+1;
  const campHeaderRow=priceStart+priceRows,campDataRow=campHeaderRow+1;
  const campDates=old.campDates||["","",""],campTimes=old.campTimes||["","",""];
  sh.getRange(b,1).setValue(season.title);
  sh.getRange(b+1,1,1,11).setValues([["受付状態","前半開始日","前半終了日","後半開始日","後半終了日","合宿1日目","合宿1日目時間","合宿2日目","合宿2日目時間","合宿3日目","合宿3日目時間"]]);
  sh.getRange(b+2,1,1,11).setValues([[old.status||"受付停止",...(old.dates||["","","",""]),campDates[0]||"",campTimes[0]||"",campDates[1]||"",campTimes[1]||"",campDates[2]||"",campTimes[2]||""]]);
  sh.getRange(b+4,1,1,8).setValues([["セット回数",...COURSE_GRADE_KEYS]]);
  const rows=[];
  for(let n=1;n<=season.numericSets;n++)rows.push([n,"","","","","","",""]);
  rows.push([COURSE_UNLIMITED_LABEL,"","","","","","",""]);
  (old.prices||[]).forEach(match=>{
   const idx=rows.findIndex(row=>String(row[0])===String(match[0]));
   if(idx>=0)rows[idx]=rows[idx].map((v,col)=>col<match.length?match[col]:v);
  });
  sh.getRange(priceStart,1,rows.length,8).setValues(rows);
  sh.getRange(campHeaderRow,1,1,6).setValues([["合宿",...COURSE_GRADE_KEYS.slice(0,5)]]);
  const campRows=[["1日参加","","","","",""],["全日参加","","","","",""]];
  (old.campPrices||[]).forEach(match=>{
   const idx=campRows.findIndex(row=>row[0]===String(match[0]));
   if(idx>=0)campRows[idx]=campRows[idx].map((v,col)=>col<match.length?match[col]:v);
  });
  sh.getRange(campDataRow,1,2,6).setValues(campRows);
  sh.getRange(b,1,1,11).merge().setFontWeight("bold").setBackground("#E60012").setFontColor("#ffffff");
  sh.getRange(b+1,1,1,11).setFontWeight("bold").setBackground("#f3f3f3");
  sh.getRange(b+2,1,1,11).setBackground("#fff8f8");
  sh.getRange(b+4,1,1,8).setFontWeight("bold").setBackground("#f3f3f3");
  sh.getRange(campHeaderRow,1,1,6).setFontWeight("bold").setBackground("#f3f3f3");
  sh.getRange(priceStart,2,rows.length,7).setNumberFormat("#,##0");
  sh.getRange(campDataRow,2,2,5).setNumberFormat("#,##0");
  sh.getRange(b+2,2,1,4).setNumberFormat("yyyy/mm/dd");
  sh.getRange(b+2,1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(["受付中","受付停止"],true).setAllowInvalid(false).build());
 });
 sh.setFrozenRows(1);
 sh.setColumnWidths(1,11,145);
 sh.setColumnWidth(1,150);
 if(sh.getMaxRows()<52)sh.insertRowsAfter(sh.getMaxRows(),52-sh.getMaxRows());
 let app=ss.getSheetByName(COURSE_APPLICATION_SHEET);
 if(!app)app=ss.insertSheet(COURSE_APPLICATION_SHEET);
 const heads=["状態","受付日時","講習種別","生徒番号","生徒氏名","メールアドレス","学年区分","受講科目","セット数","必要コマ数","登録コマ詳細","合宿参加区分・日","講習料金","合宿料金","合計料金","連絡事項","追加テキスト購入"];
 if(!app.getLastRow())app.getRange(1,1,1,heads.length).setValues([heads]);
 else{
  const ah=app.getRange(1,1,1,Math.max(app.getLastColumn(),1)).getDisplayValues()[0];
  if(ah.length===14&&ah[0]==="状態"&&ah[12]==="料金"&&ah[13]==="連絡事項"){app.insertColumnAfter(13);app.insertColumnAfter(13);app.getRange(1,1,1,heads.length).setValues([heads]);}
  else if(ah.length===16&&ah.join("|")==="状態|受付日時|講習種別|生徒番号|生徒氏名|メールアドレス|学年区分|受講科目|セット数|必要コマ数|登録コマ詳細|合宿参加区分・日|講習料金|合宿料金|合計料金|連絡事項"){app.insertColumnAfter(16);app.getRange(1,1,1,heads.length).setValues([heads]);}
  else if(ah.slice(0,heads.length).join("|")!==heads.join("|"))throw new Error("講習申請一覧シートの見出しが想定と異なります。データ保護のため初期設定を中止しました。");
 }
 app.setFrozenRows(1);
 app.getRange("A2:A").setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(["未確認","処理済","要確認"],true).setAllowInvalid(false).build());
 app.setColumnWidths(1,heads.length,140);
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
 if(!sh||sh.getLastRow()<1)return{success:true,configured:!!sh,courses:[]};
 const courses=[];
 COURSE_SEASON_CONFIG.forEach(season=>{
  const b=season.baseRow;
  const status=String(sh.getRange(b+2,1).getDisplayValue()||"").trim();
  if(status!=="受付中")return;

  const values=sh.getRange(season.priceStart,1,season.numericSets+1,8).getValues(),prices={};
  values.forEach(row=>{
   const key=String(row[0]||"").trim();
   if(!key)return;
   const gradePrices={};
   COURSE_GRADE_KEYS.forEach((grade,i)=>gradePrices[grade]=Number(row[i+1])||0);
   prices[key]=gradePrices;
  });

  const dateValues=[
   sh.getRange(b+2,2).getValue(),
   sh.getRange(b+2,3).getValue(),
   sh.getRange(b+2,4).getValue(),
   sh.getRange(b+2,5).getValue()
  ];
  const a=calendarDateKey_(dateValues[0]),bb=calendarDateKey_(dateValues[1]);
  const c=calendarDateKey_(dateValues[2]),d=calendarDateKey_(dateValues[3]);
  const ranges=[];
  if(a&&bb&&a<=bb)ranges.push({label:"前半",startDate:a,endDate:bb,dates:courseDates_(a,bb)});
  if(c&&d&&c<=d)ranges.push({label:"後半",startDate:c,endDate:d,dates:courseDates_(c,d)});
  if(!ranges.length)return;

  const campDateCells=sh.getRange(b+2,6,1,6).getValues()[0];
  const campTimeCells=sh.getRange(b+2,7,1,5).getDisplayValues()[0];
  const campSchedule=[0,1,2].map(i=>({day:i+1,date:calendarDateKey_(campDateCells[i*2]),time:String(campTimeCells[i*2]||"").trim()}));
  const campDates=campSchedule.map(x=>x.date).filter(Boolean);
  const campPrices={};
  sh.getRange(b+7+season.numericSets,1,2,6).getValues().forEach(row=>{
   const key=String(row[0]||"").trim();
   if(!key)return;
   campPrices[key]={};
   COURSE_GRADE_KEYS.slice(0,5).forEach((grade,i)=>campPrices[key][grade]=Number(row[i+1])||0);
  });
  const availableSetCounts=Object.keys(prices).filter(key=>Object.values(prices[key]).some(price=>price>0)).sort((x,y)=>{
   if(x===COURSE_UNLIMITED_LABEL)return 1;
   if(y===COURSE_UNLIMITED_LABEL)return -1;
   return Number(x)-Number(y);
  });
  courses.push({
   type:season.type,
   ranges,
   dates:ranges.flatMap(x=>x.dates),
   priceText:"",
   prices,
   availableSetCounts,
   lessonsPerSet:season.lessonsPerSet,
   priceNote:"",
   campDates,
   campSchedule,
   campPrices
  });
 });
 return{success:true,configured:true,courses};
}

function submitCourseApplication_(data){
 const id=String(data.studentId||"").trim(),name=String(data.studentName||"").trim(),email=String(data.email||"").trim(),type=String(data.courseType||"").trim(),grade=String(data.grade||"").trim(),subjects=Array.isArray(data.subjects)?data.subjects.map(String):[],absence=String(data.setCount||"").trim()==="0",normalSet=String(data.normalSetCount||"").trim(),qureoSet=String(data.qureoSetCount||"").trim(),slots=Array.isArray(data.slots)?data.slots:[],camp=Array.isArray(data.campDates)?data.campDates.map(String):[],campParticipation=String(data.campParticipation||"none"),absenceReason=String(data.absenceReason||"").trim(),additionalTextPurchase=String(data.additionalTextPurchase||"").trim(),normalNotes=String(data.notes||"").trim(),notes=[absence?("欠席理由："+absenceReason):"",normalNotes?("連絡事項："+normalNotes):""].filter(Boolean).join("\n");
 if(!/^1139\d{5}$/.test(id))throw new Error("生徒番号は1139で始まる9桁の半角数字で入力してください。");
 if(!name)throw new Error("生徒氏名を入力してください。");if(!isValidEmail_(email))throw new Error("メールアドレスの形式が正しくありません。");
 if(!["春期講習","夏期講習","冬期講習"].includes(type))throw new Error("講習種別を選択してください。");if(!COURSE_GRADE_KEYS.includes(grade))throw new Error("学年区分を選択してください。");if(!["購入する","購入しない"].includes(additionalTextPurchase))throw new Error("追加テキストの購入有無を選択してください。");
 if(!subjects.every(s=>["英語","国語","数学","理科","社会","QUREO初級","QUREO中級"].includes(s))||new Set(subjects).size!==subjects.length||subjects.includes("QUREO初級")&&subjects.includes("QUREO中級"))throw new Error("受講科目を正しく選択してください。");
 const normalSubjects=subjects.filter(s=>!s.startsWith("QUREO")),qureoSubject=subjects.find(s=>s==="QUREO初級"||s==="QUREO中級")||"";
 const season=COURSE_SEASON_CONFIG.find(x=>x.type===type);if(!season)throw new Error("講習種別を確認してください。");
 const conf=getCourseConfig_().courses.find(x=>x.type===type);if(!conf)throw new Error("この講習は現在受付していません。");
 if(absence){if(subjects.length||normalSet||qureoSet)throw new Error("欠席登録では科目・セット数を選択できません。");if(!absenceReason)throw new Error("欠席理由を入力してください。");if(slots.length)throw new Error("0セットの欠席登録ではコマを選択できません。");}
 else{
  if(!subjects.length)throw new Error("受講科目を1つ以上選択してください。");
  const validSet=(value)=>value==="通い放題"||/^\d+$/.test(value)&&Number(value)>=1&&Number(value)<=season.numericSets;
  if(normalSubjects.length&&!validSet(normalSet))throw new Error("通常教科のセット数を選択してください。");
  if(!normalSubjects.length&&normalSet)throw new Error("通常教科を選択していない場合、通常教科のセット数は不要です。");
  if(qureoSubject&&!validSet(qureoSet))throw new Error("QUREOのセット数を選択してください。");
  if(!qureoSubject&&qureoSet)throw new Error("QUREOを選択していない場合、QUREOのセット数は不要です。");
  if(normalSubjects.length&&normalSet!=="通い放題"&&Number(normalSet)<normalSubjects.length)throw new Error("通常教科のセット数は選択科目数以上にしてください。");
  if(qureoSubject&&qureoSet!=="通い放題"&&Number(qureoSet)<1)throw new Error("QUREOは1セット以上を選択してください。");
 }
 const normalFee=absence||!normalSubjects.length?0:Number((conf.prices[normalSet]||{})[grade]||0);
 const qureoFee=absence||!qureoSubject?0:Number((conf.prices[qureoSet]||{})[qureoSubject]||0);
 if(!absence&&normalSubjects.length&&!normalFee)throw new Error("通常教科のセット料金が設定されていません。");
 if(!absence&&qureoSubject&&!qureoFee)throw new Error("QUREOのセット料金が設定されていません。");
 const normalUnlimited=normalSet==="通い放題",qureoUnlimited=qureoSet==="通い放題",unlimited=normalUnlimited||qureoUnlimited;
 const min=(absence?0:(normalUnlimited?0:Number(normalSet||0)*season.lessonsPerSet)+(qureoUnlimited?0:Number(qureoSet||0)*season.lessonsPerSet));
 const pairs=["①②","②③","③④","④⑤"],seen=new Set(),norm=[];
 slots.forEach(x=>{const date=String(x.date||""),pair=String(x.pair||"");if(!conf.dates.includes(date)||!pairs.includes(pair))throw new Error("選択した講習日程・コマを確認してください。");if(seen.has(date+"|"+pair))throw new Error("同じコマが重複しています。");seen.add(date+"|"+pair);const occupied=pair.split("").map(n=>date+"|"+n);if(occupied.some(k=>norm.some(y=>y.occupied.includes(k))))throw new Error("同じ時間帯を重複して選択できません。");norm.push({date,pair,occupied});});
 if(!absence&&(norm.length<min||!unlimited&&norm.length!==min))throw new Error(unlimited?"必要コマ数が不足しています。":"セット数に応じた必要コマ数と登録コマ数が一致していません。");
 const isQureo=!!qureoSubject;
 if(!["none","one_day","all_days"].includes(campParticipation))throw new Error("合宿参加区分を確認してください。");
 if(isQureo&&(campParticipation!=="none"||camp.length))throw new Error("QUREOを選択した場合、合宿には参加できません。");
 if(!conf.campDates.length&&(campParticipation!=="none"||camp.length))throw new Error("合宿日程が設定されていません。");
 if(camp.some(x=>!conf.campDates.includes(x)))throw new Error("合宿参加日の選択内容を確認してください。");
 if(campParticipation==="none"&&camp.length)throw new Error("合宿不参加の場合、参加日は選択できません。");
 if(campParticipation==="one_day"&&camp.length!==1)throw new Error("1日参加は参加日を1日だけ選択してください。");
 if(campParticipation==="all_days"&&(camp.length!==conf.campDates.length||conf.campDates.some(x=>!camp.includes(x))))throw new Error("全日参加は設定された全日程を選択してください。");
 const total=normalFee+qureoFee,campFee=isQureo||campParticipation==="none"?0:Number((conf.campPrices[campParticipation==="one_day"?"1日参加":"全日参加"]||{})[grade]||0);
 if(campParticipation!=="none"&&!campFee)throw new Error("選択した学年・合宿参加区分の料金が設定されていません。");
 const grandTotal=total+campFee,sh=getCourseSpreadsheet_().getSheetByName(COURSE_APPLICATION_SHEET);if(!sh)throw new Error("講習申請一覧シートがありません。");
 const slotText=absence?"欠席登録（コマ登録なし）":norm.map(x=>x.date+" "+x.pair).join("、")||"登録なし",campText=!conf.campDates.length?"設定なし":campParticipation==="none"?"不参加":(campParticipation==="one_day"?"1日参加":"全日参加")+"："+camp.join("、"),rangeText=conf.ranges.map(x=>x.label+"："+x.startDate+"～"+x.endDate).join("／");
 const setLabel=absence?"0セット（欠席）":["通常教科："+(normalSubjects.length?(normalSet==="通い放題"?normalSet:normalSet+"セット"):"対象なし"),"QUREO："+(qureoSubject?(qureoSet==="通い放題"?qureoSet:qureoSet+"セット"):"対象なし")].join("／"),minLabel=absence?"欠席登録":unlimited?"通い放題を含むため指定なし":String(min);
 const detail="通常教科料金："+normalFee.toLocaleString("ja-JP")+"円\nQUREO料金："+qureoFee.toLocaleString("ja-JP")+"円";
 sh.appendRow(["未確認",new Date(),type,id,name,email,grade,subjects.join("、"),setLabel,minLabel,slotText,campText,total,campFee,grandTotal,notes,additionalTextPurchase]);
 saveSubmissionStatus_(data.requestId, { success: true, mailSuccess: true });
 const body="講習登録を受け付けました。\n\n講習："+type+"\n日程："+rangeText+"\n生徒番号："+id+"\n氏名："+name+"\n学年区分："+grade+"\n受講科目："+(subjects.join("、")||"欠席登録")+"\nセット数："+setLabel+"\n必要コマ数："+minLabel+"\n登録コマ："+slotText+"\n"+detail+"\n講習料金合計："+total.toLocaleString("ja-JP")+"円\n合宿参加："+campText+"\n合宿料金："+campFee.toLocaleString("ja-JP")+"円\n合計料金："+grandTotal.toLocaleString("ja-JP")+"円\n追加テキスト購入："+additionalTextPurchase+"\n連絡事項："+(notes||"なし")+"\n\n自立学習RED 天王台教室";
 let mail=true;try{sendRedEmail_({to:email,subject:"【自立学習RED】講習登録完了_"+id,body});}catch(e){mail=false;}try{sendRedEmail_({to:ADMIN_EMAIL,subject:"【講習登録】"+name+"_"+id,body:body+"\n確認メール送付先："+email});}catch(e){mail=false;}
 return{success:true,mailSuccess:mail,message:"講習登録を受け付けました。"};
}