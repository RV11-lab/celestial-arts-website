/**
 * Celestial Arts — website orders in your own Google Sheet.
 * Paste this whole file into Extensions > Apps Script of a new Google Sheet.
 * Run "setup" once, then Deploy > New deployment > Web app
 * (Execute as: Me, Who has access: Anyone). Send the Web app URL to Claude.
 */
var SHEET = 'Orders';
var STATUSES = ['Order received', 'Payment confirmed', 'Being made by hand',
                'Finishing and gift boxing', 'Dispatched', 'Delivered'];
var HEAD = ['Order no.', 'Date', 'Type', 'Items', 'Total (Rs)', 'Name', 'WhatsApp',
            'Email', 'Address', 'City', 'Pincode', 'Note', 'Payment', 'UPI ref',
            'Status', 'Courier', 'Tracking no.', 'Status dates'];
var COL = {};
HEAD.forEach(function (h, i) { COL[h] = i + 1; });

/** Run once: creates the Orders tab with headings and a Status dropdown. */
function setup() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(SHEET) || ss.insertSheet(SHEET);
  sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD])
    .setFontWeight('bold').setBackground('#4a1832').setFontColor('#ffffff');
  sh.setFrozenRows(1);
  var rule = SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).build();
  sh.getRange(2, COL['Status'], 1000, 1).setDataValidation(rule);
  sh.hideColumns(COL['Status dates']);
  sh.setColumnWidth(COL['Items'], 260);
  sh.setColumnWidth(COL['Address'], 240);
}

/** The website sends new orders here. */
var ENQ = 'Enquiries';
var ENQ_HEAD = ['Date', 'Name', 'Phone or email', 'Interested in', 'Message', 'Status'];

/** Enquiries tab, created on first use. */
function enqSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(ENQ);
  if (!sh) {
    sh = ss.insertSheet(ENQ);
    sh.getRange(1, 1, 1, ENQ_HEAD.length).setValues([ENQ_HEAD])
      .setFontWeight('bold').setBackground('#4a1832').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.getRange(2, 6, 1000, 1).setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList(['New', 'Replied', 'Converted to order', 'Closed'], true).build());
    sh.setColumnWidth(5, 380);
  }
  return sh;
}

function sheet_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET);
  if (!sh) { setup(); sh = SpreadsheetApp.getActive().getSheetByName(SHEET); }
  return sh;
}

/** One more than the highest order number so far, so deleting a row never repeats a number. */
function nextId_(sh) {
  var props = PropertiesService.getScriptProperties();
  var max = Number(props.getProperty('lastOrder')) || 1024;
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(function (r) {
    max = Math.max(max, Number(String(r[0]).replace(/\D/g, '')) || 0);
  });
  props.setProperty('lastOrder', String(max + 1));
  return 'CA-' + (max + 1);
}

/** An email problem must not make a saved order look failed to the customer. */
function mail_(subject, text) {
  try { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), subject, text); }
  catch (err) { console.error(err); }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var d = JSON.parse(e.postData.contents);
    if (d.kind === 'enquiry') {
      var when = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm');
      var erow = [when, clip(d.name, 80), clip(d.contact, 120), clip(d.topic, 80), clip(d.message, 2000), 'New'];
      enqSheet_().appendRow(erow);
      mail_('New website enquiry from ' + erow[1] + ' (' + erow[3] + ')',
        'Name: ' + erow[1] + '\nPhone or email: ' + erow[2] + '\nInterested in: ' + erow[3] +
        '\n\n' + erow[4] + '\n\nOpen your sheet: ' + SpreadsheetApp.getActive().getUrl());
      return json({ ok: true });
    }
    var sh = sheet_();
    var id = nextId_(sh);
    var today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
    var items = (d.items || []).slice(0, 30).map(function (i) {
      return clip(i.n, 120) + ' x ' + (parseInt(i.q, 10) || 1);
    }).join(', ');
    var row = [id, today, d.kind === 'custom' ? 'Custom request' : 'Shop order', items,
      Number(d.total) || 0, clip(d.name, 80), "'" + digits(d.phone), clip(d.email, 120),
      clip(d.addr, 400), clip(d.city, 60), "'" + clip(d.pin, 10), clip(d.note, 800),
      d.pay === 'upi' ? 'UPI' : d.pay === 'quote' ? 'Send quote' : 'Contact to pay',
      "'" + clip(d.ref, 30), STATUSES[0], '', '', JSON.stringify({ 0: today })];
    sh.appendRow(row);
    mail_('New website order ' + id + ' (Rs ' + row[4] + ')',
      'Order ' + id + '\n' + row[2] + '\n\n' + items + '\nTotal: Rs ' + row[4] +
      '\nPayment: ' + row[12] + (d.ref ? ' (ref ' + d.ref + ')' : '') +
      '\n\nName: ' + row[5] + '\nWhatsApp: ' + digits(d.phone) + '\nEmail: ' + row[7] +
      '\nAddress: ' + row[8] + ', ' + row[9] + ' ' + clip(d.pin, 10) + '\nNote: ' + row[11] +
      '\n\nOpen your sheet: ' + SpreadsheetApp.getActive().getUrl());
    return json({ ok: true, id: id });
  } catch (err) {
    return json({ ok: false });
  } finally {
    lock.releaseLock();
  }
}

/** The tracking page asks here: ?id=CA-1025&phone=9840012345 */
function doGet(e) {
  var p = e.parameter || {};
  var sh = sheet_();
  var rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.length).getValues() : [];
  var id = String(p.id || '').trim().toUpperCase();
  for (var r = 0; r < rows.length; r++) {
    var v = rows[r];
    if (String(v[0]).toUpperCase() === id && digits(v[COL['WhatsApp'] - 1]) === digits(p.phone) && digits(p.phone).length === 10) {
      var log = {};
      try { log = JSON.parse(v[COL['Status dates'] - 1] || '{}'); } catch (x) {}
      return json({ ok: true, order: {
        id: v[0], date: fmt(v[1]), kind: v[2] === 'Custom request' ? 'custom' : 'shop',
        items: String(v[3]), status: Math.max(0, STATUSES.indexOf(v[COL['Status'] - 1])),
        courier: v[COL['Courier'] - 1], awb: String(v[COL['Tracking no.'] - 1]), log: log } });
    }
  }
  return json({ ok: false });
}

/** When you change a Status in the sheet, today's date is recorded for the tracking page. */
function onEdit(e) {
  var sh = e.range.getSheet();
  if (sh.getName() !== SHEET || e.range.getColumn() !== COL['Status'] || e.range.getRow() < 2) return;
  var i = STATUSES.indexOf(e.value);
  if (i < 0) return;
  var cell = sh.getRange(e.range.getRow(), COL['Status dates']);
  var log = {};
  try { log = JSON.parse(cell.getValue() || '{}'); } catch (x) {}
  var today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  for (var k = 0; k <= i; k++) if (!log[k]) log[k] = today;
  for (var k2 = i + 1; k2 < STATUSES.length; k2++) delete log[k2];
  cell.setValue(JSON.stringify(log));
}

function digits(s) { return String(s || '').replace(/\D/g, '').slice(-10); }
function clip(s, n) { return String(s || '').replace(/^[=+\-@]/, "'$&").slice(0, n); }
function fmt(d) { return d instanceof Date ? Utilities.formatDate(d, 'Asia/Kolkata', 'yyyy-MM-dd') : String(d); }
function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
