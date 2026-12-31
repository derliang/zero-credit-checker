// 多元選修、分組課程的「實際課名」欄（#331）：人工填，存在班級資料上，跟著備份走。
import { html } from '../ui.js';
import { actualCourseOf, ELECTIVE_PENDING } from '../../src/constants.js';

export function actualCourseField(cls, studentId, subject) {
  return html`<label class="actual-course small">實際課名 <input type="text" maxlength="40" data-action="actual-course" data-class="${cls.id}" data-student="${studentId}" data-subject="${subject}" value="${actualCourseOf(cls.actualCourses, studentId, subject)}" placeholder="${ELECTIVE_PENDING}"></label>`;
}
