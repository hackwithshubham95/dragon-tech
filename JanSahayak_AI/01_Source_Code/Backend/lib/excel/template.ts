// JanSahayak AI - Blank Master Excel Template Generator
// Matches verified JanSahayak_AI_Master_Template.xlsx structure & styling
// and adds the approved status dropdown on L2:L5000 ("Submitted,In Progress,Resolved,Closed").

import ExcelJS from 'exceljs-hardened';
import {
  DATA_TYPES_ROWS,
  DATA_TYPES_SHEET_NAME,
  DATA_TYPES_WIDTHS,
  EXCEL_COLUMNS,
  MASTER_SHEET_NAME,
} from './schema';

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1F4E78' },
};

const HEADER_FONT: Partial<ExcelJS.Font> = {
  name: 'Arial',
  bold: true,
  color: { argb: 'FFFFFFFF' },
};

const REVIEW_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFFF2CC' },
};

export async function generateBlankMasterTemplateBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'JanSahayak AI';
  wb.created = new Date();
  wb.modified = new Date();

  // Sheet 1: Master_Complaints (33 headers, 0 data rows, frozen row 1, autoFilter A1:AG1)
  const ws = wb.addWorksheet(MASTER_SHEET_NAME, {
    views: [{ state: 'frozen', xSplit: 0, ySplit: 1, topLeftCell: 'A2', activeCell: 'A1' }],
  });

  ws.columns = EXCEL_COLUMNS.map((col) => ({
    header: col.key,
    key: col.key,
    width: col.width,
    ...(col.numFmt ? { style: { numFmt: col.numFmt } } : {}),
  }));

  const headerRow = ws.getRow(1);
  EXCEL_COLUMNS.forEach((col) => {
    const cell = headerRow.getCell(col.index);
    cell.value = col.key;
    cell.font = HEADER_FONT;
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  headerRow.height = 24;
  headerRow.commit();

  ws.autoFilter = 'A1:AG1';

  // Compact range-level dataValidations (single XML rule per column, keeps file ~10 KB)
  const dv = (ws as any).dataValidations;
  const dateRule = {
    type: 'date',
    allowBlank: true,
    operator: 'greaterThan',
    formulae: [new Date(Date.UTC(2000, 0, 1))],
    showInputMessage: false,
    showErrorMessage: true,
    error: 'Enter a valid date: DD-MM-YYYY',
  };
  const statusListRule = {
    type: 'list',
    allowBlank: true,
    formulae: ['"Submitted,In Progress,Resolved,Closed"'],
    showInputMessage: false,
    showErrorMessage: true,
    error: 'Select one of: Submitted, In Progress, Resolved, Closed',
  };
  const priorityListRule = {
    type: 'list',
    allowBlank: true,
    formulae: ['"LOW,MEDIUM,HIGH,CRITICAL"'],
    showInputMessage: false,
    showErrorMessage: true,
    error: 'Select one of: LOW, MEDIUM, HIGH, CRITICAL',
  };
  const wholeNonNegRule = {
    type: 'whole',
    allowBlank: true,
    operator: 'greaterThanOrEqual',
    formulae: [0],
    showInputMessage: false,
    showErrorMessage: true,
    error: 'Enter a whole number 0 or greater',
  };
  const boolListRule = {
    type: 'list',
    allowBlank: true,
    formulae: ['"TRUE,FALSE"'],
    showInputMessage: false,
    showErrorMessage: true,
    error: 'Select TRUE or FALSE',
  };

  dv.add('B2:B5000', dateRule);
  dv.add('L2:L5000', statusListRule);
  dv.add('M2:M5000', priorityListRule);
  dv.add('N2:N5000', priorityListRule);
  dv.add('O2:O5000', wholeNonNegRule);
  dv.add('P2:P5000', boolListRule);
  dv.add('Q2:Q5000', boolListRule);
  dv.add('R2:R5000', boolListRule);
  dv.add('T2:T5000', dateRule);
  dv.add('W2:W5000', boolListRule);
  dv.add('AE2:AE5000', boolListRule);

  // Sheet 2: Data_Types (8 cols A1:H34 + blank row 35 + usage note row 36)
  const dt = wb.addWorksheet(DATA_TYPES_SHEET_NAME, {
    views: [{ state: 'frozen', xSplit: 0, ySplit: 1, topLeftCell: 'A2', activeCell: 'A1' }],
  });

  DATA_TYPES_WIDTHS.forEach((w, idx) => {
    dt.getColumn(idx + 1).width = w;
  });

  DATA_TYPES_ROWS.forEach((vals, rIdx) => {
    const row = dt.getRow(rIdx + 1);
    vals.forEach((val, cIdx) => {
      const cell = row.getCell(cIdx + 1);
      cell.value = val;
      if (rIdx === 0) {
        cell.font = HEADER_FONT;
        cell.fill = HEADER_FILL;
        cell.alignment = { vertical: 'middle', wrapText: true };
      } else {
        cell.alignment = { vertical: 'top', wrapText: true };
        if (cIdx === 6 && val === 'REVIEW') {
          cell.fill = REVIEW_FILL;
          cell.alignment = { vertical: 'top', horizontal: 'center', wrapText: true };
        }
      }
    });
    if (rIdx === 0) row.height = 24;
    row.commit();
  });

  // Footer note on row 36 matching original template layout
  const noteRow = dt.getRow(36);
  noteRow.getCell(1).value =
    'How to use: enter one complaint per row in Master_Complaints, from row 2. Required/optional rules are validated server-side on upload.';
  noteRow.getCell(1).font = { name: 'Arial', italic: true, color: { argb: 'FF475569' } };
  noteRow.commit();

  dt.autoFilter = 'A1:H34';

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}
