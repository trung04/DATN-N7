import { IsOptional, Matches } from 'class-validator';

export class CancelBookingRequest {
  /** Version returned by the cancellation preview. */
  @IsOptional()
  @Matches(/^[a-f0-9]{64}$/)
  previewVersion?: string;
}
