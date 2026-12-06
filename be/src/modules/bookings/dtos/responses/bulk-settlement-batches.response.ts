interface SettlementHotel {
  hotelId: string;
  hotelName?: string;
}

export type SettlementPreviewReady = SettlementHotel & {
  status: 'READY';
  version: string;
  bookingCount: number;
  currency: string;
  grossAmount: number;
  commissionAmount: number;
  netAmount: number;
};

export type SettlementPreviewIssue = SettlementHotel & (
  | { status: 'EXISTS'; batchId: string }
  | { status: 'SKIPPED' | 'FAILED'; reason: string }
);

export type SettlementPreviewRow = SettlementPreviewReady | SettlementPreviewIssue;

export interface SettlementPreviewItem {
  bookingCode: string;
  checkOutDate: string;
  grossAmount: number;
  commissionRate: number;
  commissionAmount: number;
  netAmount: number;
}

export type SettlementCreationResult = SettlementPreviewIssue | (SettlementHotel & {
  status: 'CREATED';
  batchId: string;
});
