import { apiFetch, BASE_URL } from '@/lib/api/base';
import type { ImportSummaryResponse } from '@/lib/importSummary';

interface TemplateDownloadResponse {
  data: {
    downloadUrl: string;
    fileName: string;
  };
}

// Template downloads are always UPPERCASE; the server already names them, this keeps a stale or fallback name consistent.
const upperCaseFileName = (name: string) => {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  return `${base.toUpperCase()}${dot > 0 ? name.slice(dot).toLowerCase() : ''}`;
};

const triggerBrowserDownload = (blob: Blob, fileName: string) => {
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.URL.revokeObjectURL(url);
};

/**
 * Converts a data: URI to a Blob and triggers a download without using fetch().
 * This avoids CSP connect-src violations when the backend returns a data URI fallback.
 */
const triggerDataUriDownload = (dataUri: string, fileName: string) => {
  const [header, base64Data] = dataUri.split(',');
  const mimeMatch = header.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mime });
  triggerBrowserDownload(blob, fileName);
};

/**
 * Builds an Error from a failed raw fetch response, preferring the backend
 * `message` field and falling back to the supplied text.
 */
const errorFromResponse = async (response: Response, fallback: string): Promise<Error> => {
  try {
    const body: unknown = await response.json();
    if (body && typeof body === 'object' && 'message' in body) {
      const { message } = body as { message?: unknown };
      if (typeof message === 'string' && message.trim()) {
        return new Error(message);
      }
    }
  } catch {
    // Body was not JSON; use the fallback below.
  }
  return new Error(fallback);
};

// Download functions
const downloadClassTemplate = async (path: string, clist_id: number | undefined, fallbackName: string) => {
  try {
    const params = new URLSearchParams();
    if (clist_id) params.set('clist_id', String(clist_id));
    const query = params.size ? `?${params}` : '';
    const response = await apiFetch<TemplateDownloadResponse>(`${path}${query}`, {
      method: 'GET',
    });

    const fileName = upperCaseFileName(response.data.fileName || fallbackName);
    const { downloadUrl } = response.data;

    if (downloadUrl.startsWith('data:')) {
      triggerDataUriDownload(downloadUrl, fileName);
      return;
    }

    const downloadResponse = await fetch(downloadUrl);

    if (!downloadResponse.ok) {
      throw new Error('Failed to download template');
    }

    const blob = await downloadResponse.blob();
    triggerBrowserDownload(blob, fileName);
  } catch (error) {
    console.error('Error downloading template:', error);
    throw error;
  }
};

// When clist_id is given the server pre-fills the template with the class's students and subjects.
export const downloadGradeSheetTemplate = (clist_id?: number) =>
  downloadClassTemplate('/classes/grade-sheet-template', clist_id, 'CLASSADVISER_GRADES&ATTENDANCE_TEMPLATE.xlsx');

// Attendance-only template (Grade 3-6 advisers), pre-filled with the class's LRNs.
export const downloadAttendanceTemplate = (clist_id?: number) =>
  downloadClassTemplate('/classes/attendance-template', clist_id, 'CLASSADVISER_ATTENDANCE_TEMPLATE.xlsx');

export const exportAllQuartersGradeSheet = async (clist_id: number) => {
  try {
    const response = await fetch(`${BASE_URL}/classes/${clist_id}/export-grades-all-quarters`, {
      method: 'GET',
      credentials: 'include',
    });

    if (!response.ok) throw await errorFromResponse(response, 'Failed to export grade sheet');

    const disposition = response.headers.get('Content-Disposition') ?? '';
    const match = disposition.match(/filename[^;=\n]*=([^;\n"]+|"[^"\n]*")/);
    const fileName = match
      ? match[1].replace(/"/g, '').trim()
      : `class-${clist_id}-quarterly-grades.zip`;

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  } catch (error) {
    console.error('Error exporting grade sheet:', error);
    throw error;
  }
};

export const exportStudentQuarterlyGrades = async (studentId: number, fallbackName?: string) => {
  try {
    const response = await fetch(`${BASE_URL}/students/${studentId}/export-grades`, {
      method: 'GET',
      credentials: 'include',
    });

    if (!response.ok) throw await errorFromResponse(response, 'Failed to export student grades');

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fallbackName ?? `student-${studentId}-ReportCard.pdf`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  } catch (error) {
    console.error('Error exporting student grades:', error);
    throw error;
  }
};

// Upload functions
export const uploadGradeSheet = async (clist_id: number, file: File) => {
  const formData = new FormData();
  formData.append('file', file);

  return apiFetch<ImportSummaryResponse>(`/classes/${clist_id}/import-grades`, {
    method: 'POST',
    successMessage: 'Grade sheet uploaded successfully.',
    skipErrorFeedback: true,
    body: formData,
  });
};

export const uploadGradeAttendanceWorkbook = async (clist_id: number, file: File) => {
  const formData = new FormData();
  formData.append('file', file);

  return apiFetch<ImportSummaryResponse>(`/classes/${clist_id}/import-grade-attendance`, {
    method: 'POST',
    successMessage: 'Grade sheet and attendance uploaded successfully.',
    skipErrorFeedback: true,
    body: formData,
  });
};

export const uploadAttendanceSheet = async (clist_id: number, file: File) => {
  const formData = new FormData();
  formData.append('file', file);

  return apiFetch<ImportSummaryResponse>(`/classes/${clist_id}/import-attendance`, {
    method: 'POST',
    successMessage: 'Attendance uploaded successfully.',
    skipErrorFeedback: true,
    body: formData,
  });
};

export const uploadSubjectGradeSheet = async (srecord_id: number, file: File) => {
  const formData = new FormData();
  formData.append('file', file);

  return apiFetch<ImportSummaryResponse>(`/classes/subjects/${srecord_id}/import-grades`, {
    method: 'POST',
    successMessage: 'Grade sheet uploaded successfully.',
    skipErrorFeedback: true,
    body: formData,
  });
};

// When srecord_id is given the server pre-fills the template with the subject's students.
export const downloadSubjectGradeSheetTemplate = async (srecord_id?: number) => {
  try {
    const params = new URLSearchParams();
    if (srecord_id) params.set('srecord_id', String(srecord_id));
    const query = params.size ? `?${params}` : '';
    const response = await apiFetch<TemplateDownloadResponse>(`/classes/subject-grade-sheet-template${query}`, {
      method: 'GET',
    });

    const fileName = upperCaseFileName(response.data.fileName || 'SUBJECTTEACHER_GRADES_TEMPLATE.xlsx');
    const { downloadUrl } = response.data;

    if (downloadUrl.startsWith('data:')) {
      triggerDataUriDownload(downloadUrl, fileName);
      return;
    }

    const downloadResponse = await fetch(downloadUrl);

    if (!downloadResponse.ok) {
      throw new Error('Failed to download template');
    }

    const blob = await downloadResponse.blob();
    triggerBrowserDownload(blob, fileName);
  } catch (error) {
    console.error('Error downloading subject template:', error);
    throw error;
  }
};
