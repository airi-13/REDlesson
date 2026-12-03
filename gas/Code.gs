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
 let app=ss.getSheetByName(COURSE_APPLICATION_SHEET);if(!app)app=ss.insertSheet(COURSE_APPLICATION_SHEET);
 const heads=["状態","受付日時","講習種別","生徒番号","生徒氏名","メールアドレス","学年区分","受講科目","セット数","必要コマ数","登録コマ詳細","合宿参加日","料金","連絡事項"];
 if(!app.getLastRow())app.getRange(1,1,1,heads.length).setValues([heads]);
 else{
  const ah=app.getRange(1,1,1,Math.max(app.getLastColumn(),1)).getDisplayValues()[0];
  if(ah[0]==="状態"&&ah[6]==="受講科目"&&ah[11]==="連絡事項"){app.insertColumnAfter(6);app.insertColumnBefore(13);app.getRange(1,1,1,heads.length).setValues([heads]);}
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
  courses.push({type,ranges,dates:ranges.flatMap(x=>x.dates),priceText:String(r[6]||""),prices,availableSetCounts,lessonsPerSet:season.lessonsPerSet,priceNote:String(r[7]||""),campDates:[r[8],r[9],r[10]].map(calendarDateKey_).filter(Boolean),campPriceText:String(r[11]||"")});
 });
 return{success:true,configured:true,courses};
}

function submitCourseApplication_(data){
 const id=String(data.studentId||"").trim(),name=String(data.studentName||"").trim(),email=String(data.email||"").trim(),type=String(data.courseType||"").trim(),grade=String(data.grade||"").trim(),subjects=Array.isArray(data.subjects)?data.subjects.map(String):[],setValue=String(data.setCount||"").trim(),unlimited=setValue===COURSE_UNLIMITED_LABEL,absence=setValue==="0",sets=unlimited?0:Number(setValue),slots=Array.isArray(data.slots)?data.slots:[],camp=Array.isArray(data.campDates)?data.campDates.map(String):[],absenceReason=String(data.absenceReason||"").trim(),normalNotes=String(data.notes||"").trim(),notes=[absence?("欠席理由："+absenceReason):"",normalNotes?("連絡事項："+normalNotes):""].filter(Boolean).join("\n");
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
 if(conf.campDates.length&&camp.some(x=>!conf.campDates.includes(x)))throw new Error("合宿参加日の選択内容を確認してください。");
 const total=absence?0:Number((conf.prices[setValue]||{})[grade]||0);if(!absence&&!total)throw new Error("選択した学年・セット回数の料金が設定されていません。");
 const sh=getCourseSpreadsheet_().getSheetByName(COURSE_APPLICATION_SHEET);if(!sh)throw new Error("講習申請一覧シートがありません。");
 const slotText=absence?"欠席登録（コマ登録なし）":norm.map(x=>x.date+" "+x.pair).join("、")||"登録なし",campText=conf.campDates.length?conf.campDates.map(x=>camp.includes(x)?x+" 参加":x+" 不参加").join("、"):"設定なし",rangeText=conf.ranges.map(x=>x.label+"："+x.startDate+"～"+x.endDate).join("／");
 const setLabel=unlimited?COURSE_UNLIMITED_LABEL:absence?"0セット（欠席）":sets+"セット",minLabel=unlimited?"指定なし（希望コマ数を登録）":absence?"欠席登録":String(min);
 sh.appendRow(["未確認",new Date(),type,id,name,email,grade,subjects.join("、"),setLabel,minLabel,slotText,campText,total,notes]);
 const body="講習登録を受け付けました。\n\n講習："+type+"\n日程："+rangeText+"\n生徒番号："+id+"\n氏名："+name+"\n学年区分："+grade+"\n受講科目："+subjects.join("、")+"\nセット数："+setLabel+"\n必要コマ数："+minLabel+"\n登録コマ："+slotText+"\n講習料金："+total.toLocaleString("ja-JP")+"円\n合宿参加："+campText+"\n合宿料金："+(conf.campPriceText||"教室で設定中")+"\n連絡事項："+(notes||"なし")+"\n\n自立学習RED 天王台教室";
 let mail=true;try{sendRedEmail_({to:email,subject:"【自立学習RED】講習登録完了_"+id,body});}catch(e){mail=false;}try{sendRedEmail_({to:ADMIN_EMAIL,subject:"【講習登録】"+name+"_"+id,body:body+"\n確認メール送付先："+email});}catch(e){mail=false;}
 return{success:true,mailSuccess:mail,message:"講習登録を受け付けました。"};
}