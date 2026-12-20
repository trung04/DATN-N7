import { HotelDocumentType } from '../../entities/hotel-document.entity';
import { HotelReviewAction } from '../../entities/hotel-review-history.entity';
import { HotelStatus } from '../../entities/hotel.entity';
import { HotelImageResponse } from './hotel-image.response';

export class HotelDocumentResponse {
  id: string;
  documentType: HotelDocumentType;
  documentNumber: string;
  fileUrl: string;
  files: Array<{ id: string; url: string; contentType: string; byteSize: number; width: number; height: number }>;
  issuedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export class HotelResponse {
  id: string;
  ownerUserId: string;
  placeId: string | null;
  name: string;
  legalName: string;
  taxCode: string;
  description: string | null;
  address: string;
  latitude: number | null;
  longitude: number | null;
  phoneNumber: string;
  email: string;
  starRating: number | null;
  checkInTime: string;
  checkOutTime: string;
  status: HotelStatus;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  rejectionReason: string | null;
  documents: HotelDocumentResponse[];
  images: HotelImageResponse[];
  createdAt: string;
  updatedAt: string;
}

export class HotelOwnerSummaryResponse {
  id: string;
  name: string;
  username: string;
  email: string;
}

export class AdminHotelResponse extends HotelResponse {
  owner: HotelOwnerSummaryResponse | null;
}

export class AdminHotelListResponse {
  data: AdminHotelResponse[];
  meta: {
    page: number;
    limit: number;
    total: number;
  };
}

export class HotelListResponse {
  data: HotelResponse[];
  meta: {
    page: number;
    limit: number;
    total: number;
  };
}

export class HotelReviewHistoryResponse {
  id: string;
  hotelId: string;
  actorUserId: string;
  action: HotelReviewAction;
  reason: string | null;
  createdAt: string;
}
