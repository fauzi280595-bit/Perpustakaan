export const GOOGLE_APPS_SCRIPT_CODE = `/**
 * ============================================================
 * PustakaSekolah - Google Apps Script Web App (Database Sync)
 * Versi Terbaru (Sinkronisasi Permanen & Tab users Lengkap)
 * ============================================================
 *
 * Cara Pasang / Update:
 * 1. Buka Google Spreadsheet Anda (mis. "perpusnew").
 * 2. Klik menu: Ekstensi (Extensions) -> Apps Script.
 * 3. Hapus semua kode lama di file Code.gs, lalu tempel seluruh kode ini.
 * 4. (Opsional) Jika ingin proteksi token, isi konstanta API_TOKEN di bawah
 *    (harus sama dengan API Token di aplikasi PustakaSekolah).
 * 5. Klik Simpan (ikon disket / Ctrl+S).
 * 6. Untuk pertama kali: Klik "Terapkan" (Deploy) -> "Deployment baru" (New deployment).
 *    Untuk update: Klik "Terapkan" -> "Kelola deployment" -> ikon Pensil (Edit)
 *    -> Versi: "Versi baru" (New version) -> "Terapkan" (Deploy).
 *    - Jenis: "Aplikasi web" (Web app)
 *    - Jalankan sebagai (Execute as): Saya (Me)
 *    - Yang memiliki akses (Who has access): Siapa saja (Anyone)
 * 7. Salin URL Web App yang berakhiran "/exec" ke aplikasi PustakaSekolah.
 */

// Kosongkan string ini jika tidak memakai API Token rahasia
var API_TOKEN = '';

var TABLE_SCHEMAS = {
  users: [
    'id', 'uuid', 'name', 'email', 'password_hash',
    'role', 'is_active', 'created_at', 'updated_at'
  ],
  settings: ['key', 'value', 'updated_at'],
  categories: ['id', 'uuid', 'name', 'description', 'created_at', 'updated_at'],
  racks: ['id', 'uuid', 'code', 'name', 'location', 'created_at', 'updated_at'],
  books: [
    'id', 'uuid', 'title', 'author', 'publisher', 'isbn',
    'publish_year', 'cover_url', 'category_id', 'rack_id',
    'stock_total', 'stock_available', 'created_at', 'updated_at'
  ],
  // Catatan: kolom "email" pada tabel members menyimpan data "Kelas"
  members: [
    'id', 'uuid', 'member_code', 'name', 'email', 'phone',
    'address', 'birth_date', 'gender', 'created_at', 'updated_at'
  ],
  loans: [
    'id', 'uuid', 'loan_code', 'member_id', 'staff_id',
    'loan_date', 'notes', 'created_at', 'updated_at'
  ],
  loan_items: [
    'id', 'uuid', 'loan_id', 'book_id', 'duration_days',
    'due_date', 'returned_at', 'status', 'fine_amount',
    'fine_status', 'fine_paid_at', 'created_at', 'updated_at'
  ],
  library_visits: [
    'id', 'uuid', 'visit_code', 'member_id', 'visitor_name',
    'visitor_identifier', 'visitor_type', 'purpose', 'notes',
    'visit_date', 'check_in_at', 'check_out_at', 'staff_id',
    'created_at', 'updated_at'
  ],
  email_logs: [
    'id', 'uuid', 'member_id', 'loan_item_id', 'recipient_email',
    'recipient_name', 'trigger_type', 'category', 'subject',
    'body', 'status', 'error_message', 'sent_by_user_id',
    'sent_at', 'created_at', 'updated_at'
  ]
};

var PRIMARY_KEYS = {
  settings: 'key'
};

// Kolom yang harus selalu diformat teks biasa ('@') agar angka nol di depan
// (mis. nomor HP) dan format tanggal ISO tidak diubah otomatis oleh Google Sheets.
var TEXT_COLUMNS = {
  uuid: true,
  key: true,
  value: true,
  isbn: true,
  member_code: true,
  email: true,
  phone: true,
  loan_code: true,
  visit_code: true,
  visitor_identifier: true,
  birth_date: true,
  loan_date: true,
  due_date: true,
  visit_date: true,
  returned_at: true,
  fine_paid_at: true,
  check_in_at: true,
  check_out_at: true,
  sent_at: true,
  created_at: true,
  updated_at: true,
  password_hash: true
};

var DATE_ONLY_COLUMNS = {
  birth_date: true,
  loan_date: true,
  due_date: true,
  visit_date: true
};

function getPrimaryKey_(tableName) {
  return PRIMARY_KEYS[tableName] || 'id';
}

function getExpectedToken_() {
  var propToken = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
  return (propToken || API_TOKEN || '').trim();
}

function isAuthorized_(tokenFromRequest) {
  var expected = getExpectedToken_();
  if (!expected) return true;
  return String(tokenFromRequest || '').trim() === expected;
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function styleHeaderRow_(sheet, colCount) {
  var headerRange = sheet.getRange(1, 1, 1, colCount);
  headerRange.setFontWeight('bold');
  sheet.setFrozenRows(1);
}

function getOrCreateSheet_(ss, tableName) {
  var headers = TABLE_SCHEMAS[tableName];
  if (!headers) {
    throw new Error('Tabel tidak dikenali: ' + tableName);
  }
  var sheet = ss.getSheetByName(tableName);
  if (!sheet) {
    sheet = ss.insertSheet(tableName);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    styleHeaderRow_(sheet, headers.length);
  } else if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    styleHeaderRow_(sheet, headers.length);
  }
  return sheet;
}

function ensureAllSheets_(ss) {
  var names = Object.keys(TABLE_SCHEMAS);
  for (var i = 0; i < names.length; i++) {
    getOrCreateSheet_(ss, names[i]);
  }
}

function serializeCell_(val, colName, tz) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    if (DATE_ONLY_COLUMNS[colName]) {
      return Utilities.formatDate(val, tz || 'UTC', 'yyyy-MM-dd');
    }
    return Utilities.formatDate(val, 'UTC', 'yyyy-MM-dd HH:mm:ss');
  }
  return val;
}

function normalizeWriteValue_(val, colName) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') return JSON.stringify(val);
  if (TEXT_COLUMNS[colName]) {
    var str = String(val);
    // Hindari Google Sheets mengubah formula atau menghilangkan angka 0 di depan
    return str === '' ? '' : str;
  }
  return val;
}

function applyTextColumnFormats_(sheet, headers, rowCount) {
  if (rowCount <= 1) return;
  for (var c = 0; c < headers.length; c++) {
    if (TEXT_COLUMNS[headers[c]]) {
      sheet.getRange(2, c + 1, rowCount - 1, 1).setNumberFormat('@');
    }
  }
}

function readTable_(ss, tableName) {
  var headers = TABLE_SCHEMAS[tableName];
  if (!headers) {
    throw new Error('Tabel tidak dikenali: ' + tableName);
  }
  var sheet = getOrCreateSheet_(ss, tableName);
  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), headers.length);
  if (lastRow <= 1) return [];

  var tz = ss.getSpreadsheetTimeZone() || 'UTC';
  var raw = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var sheetHeaders = raw[0].map(function(h) { return String(h || '').trim(); });
  var rows = [];

  for (var r = 1; r < raw.length; r++) {
    var rowArr = raw[r];
    var obj = {};
    var hasData = false;
    for (var c = 0; c < sheetHeaders.length; c++) {
      var colName = sheetHeaders[c];
      if (!colName) continue;
      var val = serializeCell_(rowArr[c], colName, tz);
      if (val !== '') hasData = true;
      obj[colName] = val;
    }
    if (hasData) rows.push(obj);
  }
  return rows;
}

function replaceTable_(ss, tableName, rows) {
  var headers = TABLE_SCHEMAS[tableName];
  if (!headers) return 0;

  var sheet = getOrCreateSheet_(ss, tableName);
  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), headers.length);

  if (lastRow > 0) {
    sheet.getRange(1, 1, lastRow, lastCol).clearContent();
  }

  var matrix = [headers];
  var list = Array.isArray(rows) ? rows : [];
  for (var i = 0; i < list.length; i++) {
    var row = list[i] || {};
    var outRow = [];
    for (var c = 0; c < headers.length; c++) {
      var key = headers[c];
      outRow.push(normalizeWriteValue_(row[key], key));
    }
    matrix.push(outRow);
  }

  applyTextColumnFormats_(sheet, headers, matrix.length);
  sheet.getRange(1, 1, matrix.length, headers.length).setValues(matrix);
  styleHeaderRow_(sheet, headers.length);
  return list.length;
}

function upsertRow_(ss, tableName, rowData) {
  var headers = TABLE_SCHEMAS[tableName];
  if (!headers) throw new Error('Tabel tidak dikenali: ' + tableName);
  var pk = getPrimaryKey_(tableName);
  var pkVal = String(rowData[pk] === undefined || rowData[pk] === null ? '' : rowData[pk]);
  if (!pkVal) throw new Error('Nilai primary key "' + pk + '" wajib diisi.');

  var sheet = getOrCreateSheet_(ss, tableName);
  var lastRow = sheet.getLastRow();
  var pkColIdx = headers.indexOf(pk);
  if (pkColIdx < 0) pkColIdx = 0;

  var values = headers.map(function(key) {
    return normalizeWriteValue_(rowData[key], key);
  });

  if (lastRow > 1) {
    var pkRange = sheet.getRange(2, pkColIdx + 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < pkRange.length; i++) {
      if (String(pkRange[i][0]) === pkVal) {
        var targetRow = i + 2;
        applyTextColumnFormats_(sheet, headers, targetRow);
        sheet.getRange(targetRow, 1, 1, headers.length).setValues([values]);
        return { updated: true, row: targetRow };
      }
    }
  }

  var nextRow = sheet.getLastRow() + 1;
  sheet.getRange(nextRow, 1, 1, headers.length).setNumberFormats([
    headers.map(function(key) { return TEXT_COLUMNS[key] ? '@' : 'General'; })
  ]);
  sheet.getRange(nextRow, 1, 1, headers.length).setValues([values]);
  return { inserted: true, row: nextRow };
}

function deleteRowByPk_(ss, tableName, pkValue) {
  var headers = TABLE_SCHEMAS[tableName];
  if (!headers) throw new Error('Tabel tidak dikenali: ' + tableName);
  var pk = getPrimaryKey_(tableName);
  var pkColIdx = headers.indexOf(pk);
  if (pkColIdx < 0) pkColIdx = 0;

  var sheet = getOrCreateSheet_(ss, tableName);
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return false;

  var target = String(pkValue);
  var pkRange = sheet.getRange(2, pkColIdx + 1, lastRow - 1, 1).getValues();
  for (var i = pkRange.length - 1; i >= 0; i--) {
    if (String(pkRange[i][0]) === target) {
      sheet.deleteRow(i + 2);
      return true;
    }
  }
  return false;
}

/**
 * Jalankan fungsi ini secara manual di editor Apps Script sekali saja (opsional)
 * untuk langsung membuat seluruh 10 tab database termasuk tab "users".
 */
function setupDatabaseSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureAllSheets_(ss);
  SpreadsheetApp.flush();
}

/**
 * Endpoint GET (JSON)
 * - ?action=ping           -> status & ringkasan jumlah baris per sheet (termasuk users)
 * - ?action=all            -> seluruh tabel dalam satu JSON
 * - ?action=get&table=nama -> satu tabel tertentu
 */
function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    if (!isAuthorized_(params.token)) {
      return jsonResponse_({ ok: false, error: 'Token API tidak valid.' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureAllSheets_(ss);
    var action = String(params.action || 'ping').toLowerCase();

    if (action === 'all') {
      var data = {};
      var counts = {};
      var names = Object.keys(TABLE_SCHEMAS);
      for (var i = 0; i < names.length; i++) {
        var name = names[i];
        var rows = readTable_(ss, name);
        data[name] = rows;
        counts[name] = rows.length;
      }
      return jsonResponse_({
        ok: true,
        spreadsheetId: ss.getId(),
        spreadsheetTitle: ss.getName(),
        syncedAt: new Date().toISOString(),
        counts: counts,
        data: data
      });
    }

    if (action === 'get') {
      var tableName = String(params.table || '').trim();
      if (!TABLE_SCHEMAS[tableName]) {
        return jsonResponse_({ ok: false, error: 'Nama tabel tidak valid: ' + tableName });
      }
      var tableRows = readTable_(ss, tableName);
      return jsonResponse_({
        ok: true,
        spreadsheetId: ss.getId(),
        spreadsheetTitle: ss.getName(),
        table: tableName,
        count: tableRows.length,
        rows: tableRows
      });
    }

    // Default: action=ping
    var summary = {};
    var schemaKeys = Object.keys(TABLE_SCHEMAS);
    for (var j = 0; j < schemaKeys.length; j++) {
      var t = schemaKeys[j];
      var sh = getOrCreateSheet_(ss, t);
      summary[t] = Math.max(0, sh.getLastRow() - 1);
    }

    return jsonResponse_({
      ok: true,
      spreadsheetId: ss.getId(),
      spreadsheetTitle: ss.getName(),
      syncedAt: new Date().toISOString(),
      counts: summary
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: String(err && err.message ? err.message : err)
    });
  }
}

/**
 * Endpoint POST (JSON) untuk sinkronisasi tulis dari aplikasi PustakaSekolah
 * Body JSON:
 * - { action: 'replace_all', tables: { users: [...], books: [...], ... }, token?: '...' }
 * - { action: 'sync_tables', tables: { users: [...] }, token?: '...' }
 * - { action: 'upsert', table: 'books', row: { ... }, token?: '...' }
 * - { action: 'delete', table: 'books', id: 1, token?: '...' }
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    lock.waitLock(25000);
    locked = true;

    var bodyText = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var body = JSON.parse(bodyText);

    if (!isAuthorized_(body.token)) {
      return jsonResponse_({ ok: false, error: 'Token API tidak valid.' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureAllSheets_(ss);
    var action = String(body.action || '').toLowerCase();

    if (action === 'replace_all' || action === 'sync_tables') {
      var tables = body.tables || {};
      var updatedCounts = {};
      var tableNames = Object.keys(TABLE_SCHEMAS);
      for (var i = 0; i < tableNames.length; i++) {
        var name = tableNames[i];
        if (action === 'sync_tables' && !Object.prototype.hasOwnProperty.call(tables, name)) {
          continue;
        }
        updatedCounts[name] = replaceTable_(ss, name, tables[name] || []);
      }
      SpreadsheetApp.flush();
      return jsonResponse_({
        ok: true,
        spreadsheetId: ss.getId(),
        spreadsheetTitle: ss.getName(),
        syncedAt: new Date().toISOString(),
        counts: updatedCounts
      });
    }

    if (action === 'upsert') {
      var result = upsertRow_(ss, String(body.table || ''), body.row || {});
      SpreadsheetApp.flush();
      return jsonResponse_({
        ok: true,
        spreadsheetId: ss.getId(),
        spreadsheetTitle: ss.getName(),
        result: result
      });
    }

    if (action === 'delete') {
      var deleted = deleteRowByPk_(ss, String(body.table || ''), body.id);
      SpreadsheetApp.flush();
      return jsonResponse_({
        ok: true,
        spreadsheetId: ss.getId(),
        spreadsheetTitle: ss.getName(),
        deleted: deleted
      });
    }

    return jsonResponse_({ ok: false, error: 'Aksi tidak dikenali: ' + action });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: String(err && err.message ? err.message : err)
    });
  } finally {
    if (locked) {
      lock.releaseLock();
    }
  }
}
`;
