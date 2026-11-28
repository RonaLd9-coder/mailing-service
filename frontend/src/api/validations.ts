import { apiRequest } from './client';

export interface PendingValidation {
  id: string;
  requestedAt: string;
  expiresAt: string;
  autoFilterReasons: unknown;
  message: {
    id: string;
    subject: string;
    bodyHtml: string;
    bodyText: string;
    createdAt: string;
    sender: { id: string; email: string; firstName: string; lastName: string };
    recipients: Array<{ type: 'TO' | 'CC' | 'BCC'; recipient: { id: string; firstName: string; lastName: string; email: string } }>;
    attachments: Array<{ id: string; fileName: string; mimeType: string; sizeBytes: number }>;
  };
}

export interface PendingValidationPage {
  items: PendingValidation[];
  total: number;
  page: number;
  pageSize: number;
}

export function listPendingValidations(page = 1, pageSize = 20): Promise<PendingValidationPage> {
  return apiRequest(`/validations/pending?page=${page}&pageSize=${pageSize}`);
}

export type ValidationDecision =
  | { decision: 'APPROVED' }
  | { decision: 'REJECTED'; reason: string }
  | { decision: 'CHANGES_REQUESTED'; reason: string };

export function decideValidation(id: string, input: ValidationDecision) {
  return apiRequest<{ decision: { messageId: string; status: ValidationDecision['decision']; decidedAt: string } }>(
    `/validations/${id}/decision`, { method: 'POST', json: input },
  );
}
