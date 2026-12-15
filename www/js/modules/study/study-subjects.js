/**
 * Study Companion — Subject & Topic Manager
 */
import { COLLECTIONS, STUDY_SUBJECT_COLORS, STUDY_SUBJECT_STATUSES, STUDY_TOPIC_MASTERY } from '../../utils/constants.js';
import { storage } from '../../database/storage-service.js';
import { el } from '../../utils/helpers.js';
import { createIcon } from '../../ui/icons.js';
import { buildSelect, emptyState, formField } from '../../ui/components.js';
import { closeDialog, confirmDialog, openModal } from '../../ui/dialogs.js';
import { showToast } from '../../ui/toast.js';

const subjectState = {
  selectedSubjectId: 'all',
};

export function validateSubjectFormInput(payload, existingSubjects = [], existingId = null) {
  const title = String(payload?.title || '').trim();
  if (!title) {
    return { valid: false, error: 'Subject name is required.' };
  }
  const normalized = title.toLowerCase();
  const duplicate = existingSubjects.some(
    (s) => s.id !== existingId && String(s.title || '').trim().toLowerCase() === normalized
  );
  if (duplicate) {
    return { valid: false, error: `A subject named "${title}" already exists.` };
  }
  const hours = Number(payload?.targetHoursPerWeek);
  if (!Number.isFinite(hours) || hours < 0 || hours > 168) {
    return { valid: false, error: 'Weekly target hours must be between 0 and 168.' };
  }
  return { valid: true, error: '' };
}

export function validateTopicFormInput(payload, existingTopics = [], existingId = null) {
  const title = String(payload?.title || '').trim();
  if (!title) {
    return { valid: false, error: 'Topic title is required.' };
  }
  const subjectId = String(payload?.subjectId || '').trim();
  if (!subjectId) {
    return { valid: false, error: 'Subject is required for a topic.' };
  }
  const normalized = title.toLowerCase();
  const duplicate = existingTopics.some(
    (t) => t.id !== existingId && t.subjectId === subjectId && String(t.title || '').trim().toLowerCase() === normalized
  );
  if (duplicate) {
    return { valid: false, error: `Topic "${title}" already exists under this subject.` };
  }
  const est = Number(payload?.estimatedMinutes);
  if (!Number.isFinite(est) || est < 1 || est > 100000) {
    return { valid: false, error: 'Estimated minutes must be between 1 and 100,000.' };
  }
  const comp = Number(payload?.completedMinutes);
  if (!Number.isFinite(comp) || comp < 0 || comp > 100000) {
    return { valid: false, error: 'Completed minutes must be between 0 and 100,000.' };
  }
  return { valid: true, error: '' };
}

export async function openSubjectModal(existing = null, { subjects = null, onSaved = null } = {}) {
  const allSubjects = Array.isArray(subjects) ? subjects : await storage.getAll(COLLECTIONS.STUDY_SUBJECTS);
  const titleInput = el('input', {
    className: 'form-control',
    id: 'study-subj-title',
    type: 'text',
    value: existing?.title || '',
    placeholder: 'e.g., Data Structures & Algorithms',
    required: true,
  });

  let selectedColor = existing?.color || STUDY_SUBJECT_COLORS[0];
  const colorGrid = el('div', { className: 'study-color-grid', role: 'radiogroup', 'aria-label': 'Subject color' });
  const renderSwatches = () => {
    colorGrid.replaceChildren(
      ...STUDY_SUBJECT_COLORS.map((hex) => {
        const btn = el('button', {
          type: 'button',
          className: `study-color-swatch${selectedColor === hex ? ' active' : ''}`,
          style: `background:${hex}`,
          'aria-label': `Color ${hex}`,
          'aria-checked': String(selectedColor === hex),
          role: 'radio',
          onClick: () => {
            selectedColor = hex;
            renderSwatches();
          },
        });
        return btn;
      })
    );
  };
  renderSwatches();

  const hoursInput = el('input', {
    className: 'form-control',
    id: 'study-subj-hours',
    type: 'number',
    min: '0',
    max: '168',
    step: '0.5',
    value: String(existing?.targetHoursPerWeek ?? 5),
  });
  const prioSelect = buildSelect('study-subj-prio', ['low', 'medium', 'high', 'urgent'], existing?.priority || 'medium');
  const statusSelect = buildSelect('study-subj-status', STUDY_SUBJECT_STATUSES, existing?.status || 'Active');
  const descInput = el('textarea', {
    className: 'form-textarea',
    id: 'study-subj-desc',
    placeholder: 'Course code, textbook, exam date, or syllabus notes...',
  });
  descInput.value = existing?.description || '';
  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid', novalidate: true }, [
    formField({ label: 'Subject Name *', id: 'study-subj-title', inputEl: titleInput, full: true }),
    el('div', { className: 'form-group full' }, [
      el('label', { className: 'form-label', textContent: 'Color Tag' }),
      colorGrid,
    ]),
    formField({ label: 'Weekly Target (hrs)', id: 'study-subj-hours', inputEl: hoursInput }),
    formField({ label: 'Priority', id: 'study-subj-prio', inputEl: prioSelect }),
    formField({ label: 'Status', id: 'study-subj-status', inputEl: statusSelect, full: true }),
    formField({ label: 'Notes', id: 'study-subj-desc', inputEl: descInput, full: true }),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const submitBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    textContent: existing ? 'Save Subject' : 'Create Subject',
    onClick: async () => {
      try {
        errorBox.hidden = true;
        const rawHours = hoursInput.value.trim();
        const payload = {
          title: titleInput.value.trim(),
          color: selectedColor,
          targetHoursPerWeek: rawHours === '' ? 0 : Number(rawHours),
          priority: prioSelect.value,
          status: statusSelect.value,
          description: descInput.value,
        };
        const check = validateSubjectFormInput(payload, allSubjects, existing?.id || null);
        if (!check.valid) {
          errorBox.textContent = check.error;
          errorBox.hidden = false;
          return;
        }
        if (existing) {
          await storage.update(COLLECTIONS.STUDY_SUBJECTS, existing.id, payload);
          showToast({ title: 'Subject updated', message: payload.title, type: 'success' });
        } else {
          await storage.create(COLLECTIONS.STUDY_SUBJECTS, payload);
          showToast({ title: 'Subject created', message: payload.title, type: 'success' });
        }
        closeDialog();
        if (onSaved) onSaved();
      } catch (err) {
        errorBox.textContent = err.message;
        errorBox.hidden = false;
      }
    },
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitBtn.click();
  });

  openModal({
    title: existing ? 'Edit Subject' : 'New Study Subject',
    content: form,
    footerButtons: [
      el('button', { type: 'button', className: 'btn btn-ghost', textContent: 'Cancel', onClick: closeDialog }),
      submitBtn,
    ],
  });
}

export async function openTopicModal(existing = null, { subjects = [], topics = null, defaultSubjectId = '', onSaved = null } = {}) {
  if (!subjects.length) {
    showToast({ title: 'Create a subject first', message: 'Topics belong to a study subject.', type: 'warning' });
    return;
  }
  const allTopics = Array.isArray(topics) ? topics : await storage.getAll(COLLECTIONS.STUDY_TOPICS);

  const titleInput = el('input', {
    className: 'form-control',
    id: 'study-topic-title',
    type: 'text',
    value: existing?.title || '',
    placeholder: 'e.g., Dynamic Programming & Memoization',
    required: true,
  });

  const subjSelect = buildSelect(
    'study-topic-subj',
    subjects.map((s) => ({ value: s.id, label: s.title })),
    existing?.subjectId || defaultSubjectId || subjects[0].id
  );
  const masterySelect = buildSelect('study-topic-mastery', STUDY_TOPIC_MASTERY, existing?.masteryLevel || 'Not Started');
  const estInput = el('input', {
    className: 'form-control',
    id: 'study-topic-est',
    type: 'number',
    min: '1',
    max: '100000',
    value: String(existing?.estimatedMinutes ?? 60),
  });
  const compInput = el('input', {
    className: 'form-control',
    id: 'study-topic-comp',
    type: 'number',
    min: '0',
    max: '100000',
    value: String(existing?.completedMinutes ?? 0),
  });
  const descInput = el('textarea', {
    className: 'form-textarea',
    id: 'study-topic-desc',
    placeholder: 'Key concepts, chapter references, or practice problems...',
  });
  descInput.value = existing?.description || '';
  const errorBox = el('div', { className: 'form-error', hidden: true });

  const form = el('form', { className: 'form-grid', novalidate: true }, [
    formField({ label: 'Topic Title *', id: 'study-topic-title', inputEl: titleInput, full: true }),
    formField({ label: 'Subject *', id: 'study-topic-subj', inputEl: subjSelect }),
    formField({ label: 'Mastery Level', id: 'study-topic-mastery', inputEl: masterySelect }),
    formField({ label: 'Estimated Minutes', id: 'study-topic-est', inputEl: estInput }),
    formField({ label: 'Completed Minutes', id: 'study-topic-comp', inputEl: compInput }),
    formField({ label: 'Notes', id: 'study-topic-desc', inputEl: descInput, full: true }),
    el('div', { className: 'form-group full' }, [errorBox]),
  ]);

  const submitBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    textContent: existing ? 'Save Topic' : 'Add Topic',
    onClick: async () => {
      try {
        errorBox.hidden = true;
        const rawEst = estInput.value.trim();
        const rawComp = compInput.value.trim();
        const payload = {
          title: titleInput.value.trim(),
          subjectId: subjSelect.value,
          masteryLevel: masterySelect.value,
          estimatedMinutes: rawEst === '' ? NaN : Number(rawEst),
          completedMinutes: rawComp === '' ? 0 : Number(rawComp),
          status: masterySelect.value === 'Mastered' ? 'completed' : 'active',
          description: descInput.value,
        };
        const check = validateTopicFormInput(payload, allTopics, existing?.id || null);
        if (!check.valid) {
          errorBox.textContent = check.error;
          errorBox.hidden = false;
          return;
        }
        if (existing) {
          await storage.update(COLLECTIONS.STUDY_TOPICS, existing.id, payload);
          showToast({ title: 'Topic updated', message: payload.title, type: 'success' });
        } else {
          await storage.create(COLLECTIONS.STUDY_TOPICS, payload);
          showToast({ title: 'Topic added', message: payload.title, type: 'success' });
        }
        closeDialog();
        if (onSaved) onSaved();
      } catch (err) {
        errorBox.textContent = err.message;
        errorBox.hidden = false;
      }
    },
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitBtn.click();
  });

  openModal({
    title: existing ? 'Edit Topic' : 'New Study Topic',
    content: form,
    footerButtons: [
      el('button', { type: 'button', className: 'btn btn-ghost', textContent: 'Cancel', onClick: closeDialog }),
      submitBtn,
    ],
  });
}

export function renderSubjectsView(container, data, rerender) {
  const { subjects, topics } = data;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  if (subjectState.selectedSubjectId !== 'all' && !subjectMap.has(subjectState.selectedSubjectId)) {
    subjectState.selectedSubjectId = 'all';
  }

  const toolbar = el('div', { className: 'study-section-toolbar' }, [
    el('div', { className: 'study-section-heading' }, [
      el('h3', { textContent: 'Subjects & Syllabus Topics' }),
      el('p', { textContent: 'Organize your courses, weekly hour targets, and topic mastery.' }),
    ]),
    el('div', { className: 'module-actions' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        onClick: () => openTopicModal(null, {
          subjects,
          topics,
          defaultSubjectId: subjectState.selectedSubjectId !== 'all' ? subjectState.selectedSubjectId : '',
          onSaved: rerender,
        }),
      }, [createIcon('plus', 14), document.createTextNode(' Add Topic')]),
      el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        onClick: () => openSubjectModal(null, { subjects, onSaved: rerender }),
      }, [createIcon('plus', 14), document.createTextNode(' New Subject')]),
    ]),
  ]);

  const subjectGrid = el('div', { className: 'study-subjects-grid' });
  if (subjects.length === 0) {
    subjectGrid.appendChild(
      emptyState({
        icon: 'bookOpen',
        title: 'No study subjects yet',
        description: 'Create your first subject to organize topics, targets, and study sessions.',
        actionLabel: 'Create Subject',
        onAction: () => openSubjectModal(null, { subjects, onSaved: rerender }),
      })
    );
  } else {
    for (const s of subjects) {
      const subTopics = topics.filter((t) => t.subjectId === s.id);
      const mastered = subTopics.filter((t) => t.masteryLevel === 'Mastered').length;
      const pct = subTopics.length ? Math.round((mastered / subTopics.length) * 100) : 0;
      const isSelected = subjectState.selectedSubjectId === s.id;

      const card = el('article', {
        className: `study-subject-card${isSelected ? ' selected' : ''}`,
        style: `--subject-color: ${s.color || 'var(--accent-primary)'}`,
      }, [
        el('div', { className: 'study-subject-card-top' }, [
          el('button', {
            type: 'button',
            className: 'study-subject-select-btn',
            'aria-pressed': String(isSelected),
            onClick: () => {
              subjectState.selectedSubjectId = isSelected ? 'all' : s.id;
              rerender();
            },
          }, [
            el('span', { className: 'study-color-dot', style: `background:${s.color || 'var(--accent-primary)'}` }),
            el('span', { className: 'study-subject-title', textContent: s.title }),
          ]),
          el('div', { className: 'record-actions' }, [
            el('button', {
              type: 'button',
              className: 'icon-btn',
              'aria-label': `Edit ${s.title}`,
              onClick: () => openSubjectModal(s, { subjects, onSaved: rerender }),
            }, [createIcon('edit', 14)]),
            el('button', {
              type: 'button',
              className: 'icon-btn',
              'aria-label': `Delete ${s.title}`,
              onClick: async () => {
                const ok = await confirmDialog({
                  title: 'Delete Subject?',
                  message: `Delete "${s.title}"? Linked topics and sessions will remain in history.`,
                  confirmLabel: 'Delete',
                  danger: true,
                });
                if (!ok) return;
                try {
                  await storage.remove(COLLECTIONS.STUDY_SUBJECTS, s.id);
                  if (subjectState.selectedSubjectId === s.id) subjectState.selectedSubjectId = 'all';
                  showToast({ title: 'Subject deleted', message: s.title, type: 'info' });
                  rerender();
                } catch (err) {
                  showToast({ title: 'Delete failed', message: err.message, type: 'error' });
                }
              },
            }, [createIcon('trash', 14)]),
          ]),
        ]),
        el('div', { className: 'study-subject-meta' }, [
          el('span', { className: 'badge badge-neutral', textContent: s.status || 'Active' }),
          el('span', { textContent: `${s.targetHoursPerWeek || 0}h/week` }),
          el('span', { textContent: `${mastered}/${subTopics.length} topics mastered` }),
        ]),
        el('div', { className: 'study-progress-track', 'aria-label': `${pct}% topics mastered` }, [
          el('div', { className: 'study-progress-fill', style: `width:${pct}%;background:${s.color || 'var(--accent-primary)'}` }),
        ]),
      ]);
      subjectGrid.appendChild(card);
    }
  }

  // Topic Manager Section
  const filterSelect = buildSelect(
    'study-topic-filter-subj',
    [{ value: 'all', label: 'All Subjects' }, ...subjects.map((s) => ({ value: s.id, label: s.title }))],
    subjectState.selectedSubjectId
  );
  filterSelect.addEventListener('change', () => {
    subjectState.selectedSubjectId = filterSelect.value;
    rerender();
  });

  const filteredTopics = subjectState.selectedSubjectId === 'all'
    ? topics
    : topics.filter((t) => t.subjectId === subjectState.selectedSubjectId);

  const topicList = el('div', { className: 'record-list' });
  if (filteredTopics.length === 0) {
    topicList.appendChild(
      emptyState({
        icon: 'graduationCap',
        title: 'No topics in this view',
        description: subjects.length ? 'Add syllabus topics to track estimated vs completed study time.' : 'Create a subject first to add topics.',
        actionLabel: subjects.length ? 'Add Topic' : undefined,
        onAction: subjects.length
          ? () => openTopicModal(null, {
              subjects,
              topics,
              defaultSubjectId: subjectState.selectedSubjectId !== 'all' ? subjectState.selectedSubjectId : '',
              onSaved: rerender,
            })
          : undefined,
      })
    );
  } else {
    for (const t of filteredTopics) {
      const subj = subjectMap.get(t.subjectId);
      const masterySelect = buildSelect(`mastery-${t.id}`, STUDY_TOPIC_MASTERY, t.masteryLevel || 'Not Started');
      masterySelect.className = 'form-select study-inline-select';
      masterySelect.setAttribute('aria-label', `Mastery level for ${t.title}`);
      masterySelect.addEventListener('change', async () => {
        try {
          await storage.update(COLLECTIONS.STUDY_TOPICS, t.id, {
            masteryLevel: masterySelect.value,
            status: masterySelect.value === 'Mastered' ? 'completed' : 'active',
          });
          showToast({ title: 'Mastery updated', message: `${t.title}: ${masterySelect.value}`, type: 'success' });
          rerender();
        } catch (err) {
          masterySelect.value = t.masteryLevel || 'Not Started';
          showToast({ title: 'Update failed', message: err.message, type: 'error' });
        }
      });

      const row = el('div', { className: 'record-row study-topic-row' }, [
        el('div', { className: 'record-main' }, [
          el('div', { className: 'study-topic-title-line' }, [
            subj ? el('span', { className: 'study-color-dot', style: `background:${subj.color || 'var(--accent-primary)'}` }) : null,
            el('span', { className: 'record-title', textContent: t.title }),
            subj ? el('span', { className: 'badge badge-neutral', textContent: subj.title }) : null,
          ].filter(Boolean)),
          el('div', { className: 'record-meta' }, [
            el('span', { textContent: `${t.completedMinutes || 0} / ${t.estimatedMinutes || 60} min` }),
            t.description ? el('span', { textContent: t.description }) : null,
          ].filter(Boolean)),
        ]),
        el('div', { className: 'record-actions' }, [
          masterySelect,
          el('button', {
            type: 'button',
            className: 'icon-btn',
            'aria-label': `Edit ${t.title}`,
            onClick: () => openTopicModal(t, { subjects, topics, onSaved: rerender }),
          }, [createIcon('edit', 14)]),
          el('button', {
            type: 'button',
            className: 'icon-btn',
            'aria-label': `Delete ${t.title}`,
            onClick: async () => {
              const ok = await confirmDialog({
                title: 'Delete Topic?',
                message: `Delete "${t.title}"?`,
                confirmLabel: 'Delete',
                danger: true,
              });
              if (!ok) return;
              try {
                await storage.remove(COLLECTIONS.STUDY_TOPICS, t.id);
                showToast({ title: 'Topic deleted', message: t.title, type: 'info' });
                rerender();
              } catch (err) {
                showToast({ title: 'Delete failed', message: err.message, type: 'error' });
              }
            },
          }, [createIcon('trash', 14)]),
        ]),
      ]);
      topicList.appendChild(row);
    }
  }

  const topicsCard = el('section', { className: 'card study-panel' }, [
    el('div', { className: 'study-panel-header' }, [
      el('h4', { textContent: `Topics (${filteredTopics.length})` }),
      el('div', { className: 'study-panel-controls' }, [filterSelect]),
    ]),
    topicList,
  ]);

  container.replaceChildren(toolbar, subjectGrid, topicsCard);
}
