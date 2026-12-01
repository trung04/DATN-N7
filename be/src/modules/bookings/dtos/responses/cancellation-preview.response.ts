export class CancellationPreviewResponse {
  version: string;
  currency: string;
  policyName: string;
  policyDescription: string | null;
  feeRate: number;
  paidAmount: number;
  feeAmount: number;
  refundAmount: number;
  refundMethod: 'ORIGINAL_BANK_ACCOUNT' | 'TO_BE_CONFIRMED' | null;
}
