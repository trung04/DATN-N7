import { UserEntity } from '../../users/entities/user.entity';
import type { UserSummary } from '../../users/interfaces/user.repository.interface';
import { ListHotelsRequest } from '../dtos/requests/list-hotels.request';
import { HotelReviewCommand } from '../dtos/requests/review-hotel.request';
import { HotelEntity, HotelStatus } from '../entities/hotel.entity';
import { HotelsService } from '../services/hotels.service';
import { AdminHotelsController } from './admin-hotels.controller';

const hotelId = '11111111-1111-4111-8111-111111111111';
const ownerUserId = '22222222-2222-4222-8222-222222222222';
const adminUserId = '33333333-3333-4333-8333-333333333333';

const makeHotel = (overrides: Partial<HotelEntity> = {}): HotelEntity =>
  Object.assign(new HotelEntity(), {
    id: hotelId,
    ownerUserId,
    placeId: null,
    name: 'Sun Hotel',
    legalName: 'Sun Hotel Company',
    taxCode: 'TAX001',
    description: null,
    address: '1 Beach Road',
    latitude: null,
    longitude: null,
    phoneNumber: '0912345678',
    email: 'hotel@example.com',
    starRating: 4,
    checkInTime: '14:00:00',
    checkOutTime: '12:00:00',
    status: HotelStatus.PENDING_APPROVAL,
    submittedAt: new Date('2026-12-01T00:00:00.000Z'),
    reviewedAt: null,
    reviewedBy: null,
    rejectionReason: null,
    documents: [],
    images: [],
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  });

const makeOwner = (overrides: Partial<UserSummary> = {}): UserSummary => ({
  id: ownerUserId,
  username: 'owner_one',
  email: 'owner1@example.com',
  displayName: 'Nguyễn Văn An',
  firstName: 'An',
  lastName: 'Nguyễn',
  ...overrides,
});

describe('AdminHotelsController', () => {
  let hotelsService: jest.Mocked<
    Pick<
      HotelsService,
      'findReviewPage' | 'findForReview' | 'review' | 'findOwnerSummaries'
    >
  >;
  let controller: AdminHotelsController;

  beforeEach(() => {
    hotelsService = {
      findReviewPage: jest.fn(),
      findForReview: jest.fn(),
      review: jest.fn(),
      findOwnerSummaries: jest.fn(),
    };
    controller = new AdminHotelsController(
      hotelsService as unknown as HotelsService,
    );
  });

  it('hydrates owner summaries for the paginated review list', async () => {
    const query = Object.assign(new ListHotelsRequest(), { page: 1, limit: 12 });
    const h1 = makeHotel();
    const h2 = makeHotel({
      id: '44444444-4444-4444-8444-444444444444',
      ownerUserId: '55555555-5555-4555-8555-555555555555',
    });
    hotelsService.findReviewPage.mockResolvedValue({ items: [h1, h2], total: 2 });
    hotelsService.findOwnerSummaries.mockResolvedValue(
      new Map([[ownerUserId, makeOwner()]]),
    );

    const response = await controller.findPage(query);

    expect(hotelsService.findOwnerSummaries).toHaveBeenCalledWith([
      ownerUserId,
      h2.ownerUserId,
    ]);
    expect(response.meta).toEqual({ page: 1, limit: 12, total: 2 });
    expect(response.data[0]?.owner).toEqual({
      id: ownerUserId,
      name: 'Nguyễn Văn An',
      username: 'owner_one',
      email: 'owner1@example.com',
    });
    expect(response.data[1]?.owner).toBeNull();
  });

  it('falls back to first/last name and username when displayName is missing on detail and review', async () => {
    const hotel = makeHotel();
    hotelsService.findForReview.mockResolvedValue(hotel);
    hotelsService.review.mockResolvedValue(hotel);
    hotelsService.findOwnerSummaries.mockResolvedValue(
      new Map([
        [
          ownerUserId,
          makeOwner({ displayName: null, firstName: 'Minh', lastName: 'Trần' }),
        ],
      ]),
    );

    const detail = await controller.findById(hotelId);
    const reviewed = await controller.review(
      Object.assign(new UserEntity(), { id: adminUserId }),
      hotelId,
      { action: HotelReviewCommand.APPROVE },
    );

    expect(detail.owner?.name).toBe('Minh Trần');
    expect(reviewed.owner?.name).toBe('Minh Trần');
  });
});
