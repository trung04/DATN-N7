import type { UserSummary } from '../../users/interfaces/user.repository.interface';
import { HotelDocumentEntity } from '../entities/hotel-document.entity';
import { HotelReviewHistoryEntity } from '../entities/hotel-review-history.entity';
import { HotelEntity } from '../entities/hotel.entity';
import { toHotelImageResponse } from './hotel-image.mapper';
import {
  AdminHotelListResponse,
  AdminHotelResponse,
  HotelDocumentResponse,
  HotelListResponse,
  HotelOwnerSummaryResponse,
  HotelResponse,
  HotelReviewHistoryResponse,
} from '../dtos/responses/hotel.response';

export class HotelMapper {
  static toResponse(hotel: HotelEntity): HotelResponse {
    return {
      id: hotel.id,
      ownerUserId: hotel.ownerUserId,
      placeId: hotel.placeId,
      name: hotel.name,
      legalName: hotel.legalName,
      taxCode: hotel.taxCode,
      description: hotel.description,
      address: hotel.address,
      latitude: hotel.latitude ?? null,
      longitude: hotel.longitude ?? null,
      phoneNumber: hotel.phoneNumber,
      email: hotel.email,
      starRating: hotel.starRating,
      checkInTime: hotel.checkInTime,
      checkOutTime: hotel.checkOutTime,
      status: hotel.status,
      submittedAt: hotel.submittedAt?.toISOString() ?? null,
      reviewedAt: hotel.reviewedAt?.toISOString() ?? null,
      reviewedBy: hotel.reviewedBy,
      rejectionReason: hotel.rejectionReason,
      documents: (hotel.documents ?? []).map((document) =>
        this.toDocumentResponse(document),
      ),
      images: (hotel.images ?? []).map(toHotelImageResponse),
      createdAt: hotel.createdAt.toISOString(),
      updatedAt: hotel.updatedAt.toISOString(),
    };
  }

  static toListResponse(
    hotels: HotelEntity[],
    page: number,
    limit: number,
    total: number,
  ): HotelListResponse {
    return {
      data: hotels.map((hotel) => this.toResponse(hotel)),
      meta: { page, limit, total },
    };
  }

  static toOwnerSummary(
    owner: UserSummary | undefined,
  ): HotelOwnerSummaryResponse | null {
    if (!owner) return null;
    const name =
      owner.displayName?.trim() ||
      [owner.firstName, owner.lastName].filter(Boolean).join(' ').trim() ||
      owner.username;
    return {
      id: owner.id,
      name,
      username: owner.username,
      email: owner.email,
    };
  }

  static toAdminResponse(
    hotel: HotelEntity,
    owner?: UserSummary,
  ): AdminHotelResponse {
    return Object.assign(new AdminHotelResponse(), this.toResponse(hotel), {
      owner: this.toOwnerSummary(owner),
    });
  }

  static toAdminListResponse(
    hotels: HotelEntity[],
    owners: Map<string, UserSummary>,
    page: number,
    limit: number,
    total: number,
  ): AdminHotelListResponse {
    return {
      data: hotels.map((hotel) =>
        this.toAdminResponse(hotel, owners.get(hotel.ownerUserId)),
      ),
      meta: { page, limit, total },
    };
  }

  static toDocumentResponse(
    document: HotelDocumentEntity,
  ): HotelDocumentResponse {
    return {
      id: document.id,
      documentType: document.documentType,
      documentNumber: document.documentNumber,
      fileUrl: document.fileUrl,
      files: (document.files ?? []).map(file => ({
        id: file.id,
        url: `/api/v1/hotels/${document.hotelId}/documents/${document.id}/files/${file.id}`,
        contentType: file.contentType, byteSize: file.byteSize, width: file.width, height: file.height,
      })),
      issuedAt: document.issuedAt,
      expiresAt: document.expiresAt,
      createdAt: document.createdAt.toISOString(),
      updatedAt: document.updatedAt.toISOString(),
    };
  }

  static toReviewHistoryResponse(
    history: HotelReviewHistoryEntity,
  ): HotelReviewHistoryResponse {
    return {
      id: history.id,
      hotelId: history.hotelId,
      actorUserId: history.actorUserId,
      action: history.action,
      reason: history.reason,
      createdAt: history.createdAt.toISOString(),
    };
  }
}
