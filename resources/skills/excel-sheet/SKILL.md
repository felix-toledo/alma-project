---
name: excel-sheet
description: Builds a spreadsheet from a description or data, with formulas and a summary sheet. Use when the person wants a table, a budget or a tracker in Excel.
---
# Excel sheet

1. Clarify the columns and what is calculated. If data was given, use it as it is.
2. Create the workbook with `office_create`: one sheet of data with a header row, real formulas for totals and ratios (not typed results), and a "Summary" sheet.
3. Keep one thing per column, no merged cells, dates as dates.
4. Check the result with `office_read`: formulas present, no empty header, totals match the data.
5. Say what each sheet holds. Adjust later with `office_edit`.
