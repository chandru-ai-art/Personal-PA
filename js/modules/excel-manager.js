/**
 * Excel Manager Module:
 * - Complete .xlsx / .xls / .csv import workflow (select, sheet select, column mapping, validate,
 *   duplicate & conflict detection, user confirmation, IndexedDB write, sync trigger, summary)
 * - Flexible schedule export (.xlsx / .csv) by Daily, Weekly, Monthly, Yearly, Date Range, or All
 * - Sample template downloads (.xlsx & .csv)
 */
import { COLLECTIONS } from '../utils/constants.js';
import { storage } from '../database/storage-service.js';
import { backupManager } from '../cloud/backup-manager.js';
import { el } from '../utils/helpers.js';
import { todayDateStr } from '../utils/dates.js';
import {
  EXCEL_FIELD_DEFS,
  autoMapHeaders,
  buildExportRows,
  downloadSampleTemplate,
  evaluateImportRows,
  exportSchedulesToFile,
  parseWorkbookFile,
  readSheetMatrix,
} from '../services/excel-service.js';
import { createIcon } from '../ui/icons.js';
import { buildSelect, emptyState } from '../ui/components.js';
import { confirmDialog } from '../ui/dialogs.js';
import { showToast } from '../ui/toast.js';
import { openScheduleModal } from './schedules.js';

const state = {
  fileName: '',
  workbook: null,
  sheetNames: [],
  selectedSheet: '',
  headers: [],
  rawRows: [],
  mapping: {},
  evaluatedRows: [],
  duplicatePolicy: 'skip', // skip | update | copy
  importSummary: null,
  exportScope: 'week', // day | week | month | year | range | all
  exportDate: todayDateStr(),
  exportRangeStart: todayDateStr(),
  exportRangeEnd: todayDateStr(),
  expandRecurringOnExport: true,
};

function recomputeEvaluation(existingSchedules) {
  if (!state.rawRows.length) {
    state.evaluatedRows = [];
    return;
  }
  state.evaluatedRows = evaluateImportRows({
    rows: state.rawRows,
    mapping: state.mapping,
    existingSchedules,
  });
}

export async function renderExcelManagerModule(container) {
  const [schedules, prefs] = await Promise.all([
    storage.getAll(COLLECTIONS.SCHEDULES),
    storage.getPreferences(),
  ]);

  const rerender = () => renderExcelManagerModule(container);

  const handleSelectedFile = async (file) => {
    if (!file) return;
    try {
      const { workbook, sheetNames } = await parseWorkbookFile(file);
      if (!sheetNames.length) {
        throw new Error('No readable sheets were found in the uploaded file.');
      }
      state.fileName = file.name;
      state.workbook = workbook;
      state.sheetNames = sheetNames;
      state.selectedSheet = sheetNames[0];
      state.importSummary = null;

      const { headers, rows } = readSheetMatrix(workbook, state.selectedSheet);
      state.headers = headers;
      state.rawRows = rows;
      state.mapping = autoMapHeaders(headers);
      recomputeEvaluation(schedules);
      showToast({ title: 'Spreadsheet loaded', message: `${file.name} (${rows.length} rows)`, type: 'success' });
      rerender();
    } catch (err) {
      showToast({ title: 'Unable to read spreadsheet', message: err.message, type: 'error', duration: 6000 });
    }
  };

  const fileInput = el('input', {
    type: 'file',
    accept: '.xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel',
    hidden: true,
    onChange: (e) => {
      const f = e.target.files?.[0];
      if (f) handleSelectedFile(f);
      e.target.value = '';
    },
  });

  const dropzone = el('div', {
    className: 'excel-dropzone',
    role: 'button',
    tabindex: '0',
    onClick: () => fileInput.click(),
    onKeydown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
      }
    },
    onDragover: (e) => {
      e.preventDefault();
      dropzone.classList.add('is-dragover');
    },
    onDragleave: () => dropzone.classList.remove('is-dragover'),
    onDrop: (e) => {
      e.preventDefault();
      dropzone.classList.remove('is-dragover');
      const f = e.dataTransfer?.files?.[0];
      if (f) handleSelectedFile(f);
    },
  }, [
    el('div', { className: 'empty-state-icon' }, createIcon('fileSpreadsheet', 22)),
    el('strong', { style: 'font-size:var(--text-base);', textContent: state.fileName ? `Loaded: ${state.fileName}` : 'Drop .xlsx, .xls, or .csv file here, or click to browse' }),
    el('span', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'Supports multi-sheet Excel workbooks and CSV files. Nothing is imported until you review and confirm.' }),
    fileInput,
  ]);

  // Export Card
  const scopeSelect = buildSelect('excel-export-scope', [
    { value: 'day', label: 'Daily Schedule' },
    { value: 'week', label: 'Weekly Timetable' },
    { value: 'month', label: 'Monthly Timetable' },
    { value: 'year', label: 'Yearly Timetable' },
    { value: 'range', label: 'Selected Date Range' },
    { value: 'all', label: 'All Schedules (Master Records)' },
  ], state.exportScope);
  scopeSelect.addEventListener('change', (e) => {
    state.exportScope = e.target.value;
    rerender();
  });

  const dateInput = el('input', {
    className: 'form-control',
    style: 'width:auto;',
    type: 'date',
    value: state.exportDate,
    onChange: (e) => {
      state.exportDate = e.target.value;
      rerender();
    },
  });

  const rangeStartInp = el('input', {
    className: 'form-control',
    style: 'width:auto;',
    type: 'date',
    value: state.exportRangeStart,
    onChange: (e) => {
      state.exportRangeStart = e.target.value;
      rerender();
    },
  });

  const rangeEndInp = el('input', {
    className: 'form-control',
    style: 'width:auto;',
    type: 'date',
    value: state.exportRangeEnd,
    onChange: (e) => {
      state.exportRangeEnd = e.target.value;
      rerender();
    },
  });

  const expandCheck = el('input', {
    type: 'checkbox',
    className: 'ppa-checkbox',
    checked: state.expandRecurringOnExport,
    onChange: (e) => {
      state.expandRecurringOnExport = e.target.checked;
      rerender();
    },
  });

  const previewExportRows = buildExportRows(schedules, {
    scope: state.exportScope,
    date: state.exportDate,
    weekStart: prefs.weekStart || 'monday',
    rangeStart: state.exportRangeStart,
    rangeEnd: state.exportRangeEnd,
    expandRecurring: state.expandRecurringOnExport,
  });

  const exportCard = el('div', { className: 'card', style: 'margin-bottom:20px;' }, [
    el('div', { className: 'card-header' }, [
      el('h3', { className: 'card-title' }, [createIcon('download', 16), 'Export Timetable & Templates']),
      el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' }, [
        el('button', {
          className: 'btn btn-secondary btn-xs',
          type: 'button',
          onClick: () => downloadSampleTemplate('xlsx'),
        }, [createIcon('download', 13), 'Sample .xlsx']),
        el('button', {
          className: 'btn btn-secondary btn-xs',
          type: 'button',
          onClick: () => downloadSampleTemplate('csv'),
        }, [createIcon('download', 13), 'Sample .csv']),
      ]),
    ]),
    el('div', { className: 'card-body', style: 'display:grid;gap:14px;' }, [
      el('div', { style: 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;' }, [
        scopeSelect,
        state.exportScope === 'range'
          ? el('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' }, [
              el('span', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'From' }),
              rangeStartInp,
              el('span', { style: 'font-size:var(--text-xs);color:var(--text-muted);', textContent: 'To' }),
              rangeEndInp,
            ])
          : state.exportScope !== 'all'
          ? dateInput
          : null,
        state.exportScope !== 'all'
          ? el('label', { className: 'checkbox-wrap', style: 'font-size:var(--text-xs);' }, [expandCheck, 'Expand recurring occurrences'])
          : null,
      ]),
      el('div', { style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;' }, [
        el('span', {
          style: 'font-size:var(--text-xs);color:var(--text-secondary);',
          textContent: `Ready to export ${previewExportRows.length} schedule row(s) matching selected scope.`,
        }),
        el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' }, [
          el('button', {
            className: 'btn btn-secondary btn-sm',
            type: 'button',
            onClick: async () => {
              await exportSchedulesToFile({
                format: 'csv',
                filename: `aurora-timetable-${state.exportScope}-${todayDateStr()}`,
                rows: previewExportRows,
              });
              showToast({ title: 'Exported CSV', message: `${previewExportRows.length} rows downloaded.`, type: 'success' });
            },
          }, [createIcon('download', 14), 'Export CSV']),
          el('button', {
            className: 'btn btn-primary btn-sm',
            type: 'button',
            onClick: async () => {
              await exportSchedulesToFile({
                format: 'xlsx',
                filename: `aurora-timetable-${state.exportScope}-${todayDateStr()}`,
                rows: previewExportRows,
              });
              showToast({ title: 'Exported Excel (.xlsx)', message: `${previewExportRows.length} rows downloaded.`, type: 'success' });
            },
          }, [createIcon('fileSpreadsheet', 14), 'Export .xlsx']),
        ]),
      ]),
    ]),
  ]);

  // Import Review & Mapping Section
  let importSection = null;
  if (state.workbook) {
    const sheetSelector = buildSelect('excel-sheet-sel', state.sheetNames, state.selectedSheet);
    sheetSelector.style.width = 'auto';
    sheetSelector.addEventListener('change', (e) => {
      state.selectedSheet = e.target.value;
      const { headers, rows } = readSheetMatrix(state.workbook, state.selectedSheet);
      state.headers = headers;
      state.rawRows = rows;
      state.mapping = autoMapHeaders(headers);
      recomputeEvaluation(schedules);
      rerender();
    });

    const headerOptions = [
      { value: '-1', label: '— Not Mapped —' },
      ...state.headers.map((h, i) => ({ value: String(i), label: `${h} (Col ${i + 1})` })),
    ];

    const mappingGrid = el('div', { className: 'mapping-grid' },
      EXCEL_FIELD_DEFS.map((field) => {
        const sel = buildSelect(`map-${field.key}`, headerOptions, String(state.mapping[field.key] ?? -1));
        sel.addEventListener('change', (e) => {
          state.mapping[field.key] = Number(e.target.value);
          recomputeEvaluation(schedules);
          rerender();
        });
        return el('div', { className: 'form-group' }, [
          el('label', { className: 'form-label', for: `map-${field.key}`, textContent: field.label }),
          sel,
        ]);
      })
    );

    const validRows = state.evaluatedRows.filter((r) => r.valid);
    const invalidRows = state.evaluatedRows.filter((r) => !r.valid);
    const duplicateRows = state.evaluatedRows.filter((r) => r.valid && r.isDuplicate);
    const conflictRows = state.evaluatedRows.filter((r) => r.valid && r.conflicts.length > 0);
    const selectedToImport = state.evaluatedRows.filter((r) => r.valid && r.include && !(r.isDuplicate && state.duplicatePolicy === 'skip'));

    const dupPolicySelect = buildSelect('excel-dup-policy', [
      { value: 'skip', label: 'Duplicates: Skip automatically (Safe default)' },
      { value: 'update', label: 'Duplicates: Update matching IDs (explicit overwrite)' },
      { value: 'copy', label: 'Duplicates: Import as new schedule records' },
    ], state.duplicatePolicy);
    dupPolicySelect.style.width = 'auto';
    dupPolicySelect.addEventListener('change', (e) => {
      state.duplicatePolicy = e.target.value;
      rerender();
    });

    const makeStatusBadges = (item) => {
      const badges = [];
      if (!item.valid) {
        badges.push(el('span', { className: 'badge badge-danger', textContent: item.errors.join(' ') }));
      } else {
        badges.push(el('span', { className: 'badge badge-success', textContent: 'Valid' }));
        if (item.isDuplicate) {
          badges.push(el('span', { className: 'badge badge-info', textContent: `Duplicate (${item.duplicateReason})` }));
        }
        if (item.conflicts.length > 0) {
          badges.push(
            el('span', {
              className: 'badge badge-warning',
              textContent: `Conflict: ${item.conflicts[0].schedule.title} (${item.conflicts[0].schedule.startTime})`,
            })
          );
        }
      }
      return badges;
    };

    const previewTable = state.evaluatedRows.length === 0
      ? emptyState({ icon: 'fileSpreadsheet', title: 'Selected sheet has no data rows', description: 'Choose another sheet or check that row 1 contains headers.' })
      : el('div', {}, [
          el('div', { className: 'responsive-table-wrap validation-table-wrap' }, [
            el('table', { className: 'ppa-table' }, [
              el('thead', {}, [
                el('tr', {}, [
                  el('th', { textContent: 'Use' }),
                  el('th', { textContent: 'Row' }),
                  el('th', { textContent: 'Title' }),
                  el('th', { textContent: 'Date' }),
                  el('th', { textContent: 'Time' }),
                  el('th', { textContent: 'Category' }),
                  el('th', { textContent: 'Validation & Checks' }),
                ]),
              ]),
              el('tbody', {},
                state.evaluatedRows.slice(0, 150).map((item) => {
                  const trClass = !item.valid ? 'row-invalid' : item.conflicts.length > 0 ? 'row-conflict' : '';
                  const chk = el('input', {
                    type: 'checkbox',
                    className: 'ppa-checkbox',
                    checked: item.include,
                    disabled: !item.valid,
                    onChange: (e) => {
                      item.include = e.target.checked;
                      rerender();
                    },
                  });

                  return el('tr', { className: trClass }, [
                    el('td', {}, [chk]),
                    el('td', { textContent: `#${item.rowNumber}` }),
                    el('td', { textContent: item.record.title || '—' }),
                    el('td', { textContent: item.record.date || '—' }),
                    el('td', { textContent: `${item.record.startTime || '?'}–${item.record.endTime || '?'}` }),
                    el('td', { textContent: item.record.category || 'Other' }),
                    el('td', {}, [el('div', { style: 'display:flex;gap:4px;flex-wrap:wrap;' }, makeStatusBadges(item))]),
                  ]);
                })
              ),
            ]),
          ]),
          el('div', { className: 'validation-cards' },
            state.evaluatedRows.slice(0, 150).map((item) => {
              const chk = el('input', {
                type: 'checkbox',
                className: 'ppa-checkbox',
                checked: item.include,
                disabled: !item.valid,
                'aria-label': `Include row ${item.rowNumber}`,
                onChange: (e) => {
                  item.include = e.target.checked;
                  rerender();
                },
              });
              return el('div', { className: 'validation-card' }, [
                el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;' }, [
                  el('label', { className: 'checkbox-wrap', style: 'min-height:44px;font-weight:600;' }, [chk, `#${item.rowNumber} ${item.record.title || 'Untitled'}`]),
                  el('span', { className: 'badge badge-neutral', textContent: item.record.category || 'Other' }),
                ]),
                el('div', { style: 'font-size:12px;color:var(--text-secondary);' }, `${item.record.date || '—'} • ${item.record.startTime || '?'}–${item.record.endTime || '?'}`),
                el('div', { style: 'display:flex;gap:4px;flex-wrap:wrap;' }, makeStatusBadges(item)),
              ]);
            })
          ),
        ]);

    const executeConfirmedImport = async () => {
      if (selectedToImport.length === 0) {
        showToast({ title: 'Nothing to import', message: 'No valid eligible rows selected.', type: 'warning' });
        return;
      }
      const ok = await confirmDialog({
        title: 'Confirm Timetable Import',
        message: `Import ${selectedToImport.length} schedule(s) into IndexedDB and queue Google Sheets sync?${conflictRows.length ? ` (${conflictRows.length} row(s) have time conflicts.)` : ''} A pre-import safety backup will be saved locally first.`,
        confirmLabel: `Import ${selectedToImport.length} Schedule(s)`,
      });
      if (!ok) return;

      await backupManager.createBackup({ reason: 'pre-excel-import', uploadToDrive: false });

      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      const existingIds = new Set(schedules.map((s) => s.id));

      for (const item of state.evaluatedRows) {
        if (!item.valid || !item.include) continue;
        if (item.isDuplicate && state.duplicatePolicy === 'skip') {
          skippedCount += 1;
          continue;
        }
        const rec = { ...item.record };
        if (item.isDuplicate && state.duplicatePolicy === 'update' && rec.id && existingIds.has(rec.id)) {
          await storage.update(COLLECTIONS.SCHEDULES, rec.id, rec);
          updatedCount += 1;
        } else {
          if (item.isDuplicate && state.duplicatePolicy === 'copy') {
            delete rec.id;
          } else if (rec.id && existingIds.has(rec.id)) {
            delete rec.id;
          }
          await storage.create(COLLECTIONS.SCHEDULES, rec);
          createdCount += 1;
        }
      }

      state.importSummary = {
        fileName: state.fileName,
        totalRows: state.evaluatedRows.length,
        createdCount,
        updatedCount,
        skippedCount,
        invalidCount: invalidRows.length,
        conflictCount: conflictRows.length,
      };

      state.workbook = null;
      state.rawRows = [];
      state.evaluatedRows = [];

      showToast({
        title: 'Timetable imported',
        message: `Created ${createdCount}, updated ${updatedCount}, skipped ${state.importSummary.skippedCount}.`,
        type: 'success',
      });
      rerender();
    };

    importSection = el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [
        el('h3', { className: 'card-title' }, [createIcon('upload', 16), `Import Review: ${state.fileName}`]),
        el('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' }, [
          state.sheetNames.length > 1 ? sheetSelector : el('span', { className: 'badge badge-neutral', textContent: `Sheet: ${state.selectedSheet}` }),
          el('button', {
            className: 'btn btn-ghost btn-xs',
            type: 'button',
            textContent: 'Cancel Import',
            onClick: () => {
              state.workbook = null;
              state.rawRows = [];
              state.evaluatedRows = [];
              rerender();
            },
          }),
        ]),
      ]),
      el('div', { className: 'card-body', style: 'display:grid;gap:18px;' }, [
        el('div', {}, [
          el('h4', { style: 'font-size:var(--text-sm);font-weight:700;margin-bottom:10px;', textContent: '1. Column Mapping' }),
          mappingGrid,
        ]),
        el('div', { style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;' }, [
          el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' }, [
            el('span', { className: 'badge badge-success', textContent: `${validRows.length} Valid` }),
            el('span', { className: 'badge badge-danger', textContent: `${invalidRows.length} Invalid` }),
            el('span', { className: 'badge badge-info', textContent: `${duplicateRows.length} Duplicates` }),
            el('span', { className: 'badge badge-warning', textContent: `${conflictRows.length} Conflicts` }),
          ]),
          dupPolicySelect,
        ]),
        el('div', {}, [
          el('h4', { style: 'font-size:var(--text-sm);font-weight:700;margin-bottom:10px;', textContent: '2. Preview & Validation' }),
          previewTable,
        ]),
        el('div', { style: 'display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;' }, [
          el('button', {
            className: 'btn btn-primary',
            type: 'button',
            disabled: selectedToImport.length === 0,
            onClick: executeConfirmedImport,
          }, [createIcon('check', 15), `Confirm & Import ${selectedToImport.length} Schedule(s)`]),
        ]),
      ]),
    ]);
  }

  const summaryBanner = state.importSummary
    ? el('div', { className: 'system-banner banner-info', style: 'margin-bottom:16px;' }, [
        el('span', {
          textContent: `Import Summary (${state.importSummary.fileName}): ${state.importSummary.createdCount} created, ${state.importSummary.updatedCount} updated, ${state.importSummary.skippedCount} duplicate(s) skipped, ${state.importSummary.invalidCount} invalid row(s) excluded.`,
        }),
        el('button', {
          className: 'btn btn-secondary btn-xs',
          type: 'button',
          textContent: 'Dismiss',
          onClick: () => {
            state.importSummary = null;
            rerender();
          },
        }),
      ])
    : null;

  container.replaceChildren(
    ...[
      el('div', { className: 'module-header' }, [
        el('div', { className: 'module-title-block' }, [
          el('h2', { textContent: 'Excel Timetable' }),
          el('p', { textContent: `Create, import (.xlsx / .xls / .csv), validate & export timetables (${schedules.length} schedule records)` }),
        ]),
        el('div', { className: 'module-actions' }, [
          el('button', {
            className: 'btn btn-primary btn-sm',
            type: 'button',
            onClick: () => openScheduleModal(null, { onSaved: rerender }),
          }, [createIcon('plus', 14), 'Add Timetable Block']),
        ]),
      ]),
      summaryBanner,
      exportCard,
      el('div', { className: 'card', style: 'margin-bottom:20px;' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title' }, [createIcon('upload', 16), 'Import Timetable (.xlsx, .xls, .csv)']),
        ]),
        el('div', { className: 'card-body' }, [dropzone]),
      ]),
      importSection,
    ].filter(Boolean)
  );
}
