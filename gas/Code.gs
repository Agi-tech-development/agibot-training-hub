/**
 * AGIBOT Training Hub: web page for this spreadsheet.
 * Only people the sheet is shared with can open it (it runs as the visitor).
 * @OnlyCurrentDoc
 */

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('AGIBOT Training Hub')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Returns every tab of the sheet as rows of text. Called by the page. */
function getData() {
  var ss;
  try {
    ss = SpreadsheetApp.getActiveSpreadsheet();
    ss.getName();
  } catch (e) {
    throw new Error('You do not have access to the training hub sheet. Ask its owner to share it with your Google account.');
  }
  var tabs = {};
  ss.getSheets().forEach(function (sheet) {
    tabs[sheet.getName()] = sheet.getDataRange().getDisplayValues();
  });
  return { url: ss.getUrl(), tabs: tabs };
}

/**
 * Saves one entry from the page into the given tab. row = 0 adds a new row.
 * values = { "column header in lower case": "text", ... }. Unknown columns are ignored.
 */
function saveEntry(tabName, row, values, expectTitle) {
  var lock = LockService.getDocumentLock();
  lock.waitLock(20000);
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tabName);
    if (!sheet) throw new Error('Tab not found: ' + tabName);
    var head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(function (h) {
      return String(h).trim().toLowerCase();
    });
    row = Number(row) || 0;
    if (row && expectTitle != null) {
      var titleCol = head.indexOf('question / title') + 1;
      if (titleCol && sheet.getRange(row, titleCol).getDisplayValue().trim() !== String(expectTitle).trim()) {
        throw new Error('The sheet changed in the meantime. Press Refresh and try again.');
      }
    }
    if (!row) row = sheet.getLastRow() + 1;
    Object.keys(values).forEach(function (key) {
      var c = head.indexOf(String(key).toLowerCase());
      if (c >= 0) sheet.getRange(row, c + 1).setNumberFormat('@').setValue(String(values[key]));
    });
    return row;
  } finally {
    lock.releaseLock();
  }
}
