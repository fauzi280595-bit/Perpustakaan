export const GOOGLE_APPS_SCRIPT_CODE = `/**
 * ============================================================
 * PustakaSekolah - Google Apps Script Web App (Database Sync)
 * ============================================================
 *
 * Cara Pasang:
 * 1. Buka Google Spreadsheet Anda.
 * 2. Klik menu: Ekstensi (Extensions) -> Apps Script.
 * 3. Hapus semua kode lama di file Code.gs, lalu tempel seluruh kode ini.
 * 4. (Opsional) Jika ingin proteksi token, isi konstanta API_TOKEN di bawah
 *    (harus sama dengan API Token di aplikasi PustakaSekolah).
 * 5. Klik Simpan (ikon disket / Ctrl+S).
 * 6. Klik "Terapkan" (Deploy) -> "Deployment baru" (New deployment).
 * 7. Pilih jenis: "Aplikasi web" (Web app).
 *    - Jalankan sebagai (Execute as): Saya (Me)
 *    - Yang memiliki akses (Who has access): Siapa saja (Anyone)
 * 8. Klik "Terapkan" (Deploy), beri izin akses jika diminta,
 *    lalu salin URL Web App yang berakhiran "/exec" ke aplikasi PustakaSekolah.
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

function getOrCreateSheet_(ss, tableName) {
  var headers = TABLE_SCHEMAS[tableName];
  if (!headers) {
    throw new Error('Tabel tidak dikenali: ' + tableName);
  }
  var sheet = ss.getSheetByName(tableName);
  if (!sheet) {
    sheet = ss.insertSheet(tableName);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  } else if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sheet;
}

function ensureAllSheets_(ss) {
  var names = Object.keys(TABLE_SCHEMAS);
  for (var i = 0; i < names.length; i++) {
    getOrCreateSheet_(ss, names[i]);
  }
}

function serializeCell_(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'UTC', 'yyyy-MM-dd HH:mm:ss');
  }
  return val;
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
      var val = serializeCell_(rowArr[c]);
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
      var val = row[key];
      if (val === null || val === undefined) {
        outRow.push('');
      } else if (typeof val === 'object') {
        outRow.push(JSON.stringify(val));
      } else {
        outRow.push(val);
      }
    }
    matrix.push(outRow);
  }

  sheet.getRange(1, 1, matrix.length, headers.length).setValues(matrix);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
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
    var val = rowData[key];
    return val === null || val === undefined ? '' : val;
  });

  if (lastRow > 1) {
    var pkRange = sheet.getRange(2, pkColIdx + 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < pkRange.length; i++) {
      if (String(pkRange[i][0]) === pkVal) {
        sheet.getRange(i + 2, 1, 1, headers.length).setValues([values]);
        return { updated: true, row: i + 2 };
      }
    }
  }

  sheet.appendRow(values);
  return { inserted: true, row: sheet.getLastRow() };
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
 * Endpoint GET (JSON)
 * - ?action=ping           -> status & ringkasan jumlah baris per sheet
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
 * - { action: 'replace_all', tables: { categories: [...], books: [...], ... }, token?: '...' }
 * - { action: 'sync_tables', tables: { books: [...] }, token?: '...' }
 * - { action: 'upsert', table: 'books', row: { ... }, token?: '...' }
 * - { action: 'delete', table: 'books', id: 1, token?: '...' }
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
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
      return jsonResponse_({
        ok: true,
        spreadsheetId: ss.getId(),
        spreadsheetTitle: ss.getName(),
        result: result
      });
    }

    if (action === 'delete') {
      var deleted = deleteRowByPk_(ss, String(body.table || ''), body.id);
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
    lock.releaseLock();
  }
}
`;
