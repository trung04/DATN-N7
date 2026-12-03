import { TwoFactorCredentialEntity } from '../modules/auth/entities/two-factor-credential.entity';
import 'reflect-metadata';
import { config as loadEnvironment } from 'dotenv';
import { DataSource } from 'typeorm';
import { migrationFiles } from './migration-files';
import { validateEnvironment } from '../config/environment.validation';
import { AmenityEntity } from '../modules/amenities/entities/amenity.entity';
import { RoomAmenityEntity } from '../modules/rooms/entities/room-amenity.entity';
import { RoomEntity } from '../modules/rooms/entities/room.entity';
import { RoomImageEntity } from '../modules/rooms/entities/room-image.entity';
import { AdminEntity } from '../modules/users/entities/admin.entity';
import { HotelOwnerEntity } from '../modules/users/entities/hotel-owner.entity';
import { TopicEntity } from '../modules/users/entities/topic.entity';
import { TouristEntity } from '../modules/users/entities/tourist.entity';
import { TravelPreferenceTopicEntity } from '../modules/users/entities/travel-preference-topic.entity';
import { TravelPreferenceCategoryEntity } from '../modules/users/entities/travel-preference-category.entity';
import { TravelPreferenceEntity } from '../modules/users/entities/travel-preference.entity';
import { UserEntity } from '../modules/users/entities/user.entity';
import { UserImageEntity } from '../modules/users/entities/user-image.entity';
import { UserFavoriteEntity } from '../modules/users/entities/user-favorite.entity';
import { ImageEntity } from '../modules/media/entities/image.entity';
import { ItineraryEntity } from '../modules/itineraries/entities/itinerary.entity';
import { StopoverEntity } from '../modules/stopovers/entities/stopover.entity';
import { ActivityEntity } from '../modules/activities/entities/activity.entity';
import { PlaceCategoryMappingEntity } from '../modules/places/entities/place-category-mapping.entity';
import { PlaceCategoryEntity } from '../modules/places/entities/place-category.entity';
import { PlaceImageEntity } from '../modules/places/entities/place-image.entity';
import { PlaceTopicEntity } from '../modules/places/entities/place-topic.entity';
import { PlaceEntity } from '../modules/places/entities/place.entity';
import { ReferencePriceEntity } from '../modules/places/entities/reference-price.entity';
import { CancellationPolicyEntity } from '../modules/cancellation-policies/entities/cancellation-policy.entity';
import { BookingEntity } from '../modules/bookings/entities/booking.entity';
import { BookingRoomEntity } from '../modules/bookings/entities/booking-room.entity';
import { BookingRoomChildEntity } from '../modules/bookings/entities/booking-room-child.entity';
import { BookingIdempotencyKeyEntity } from '../modules/bookings/entities/booking-idempotency-key.entity';
import { BookingSettingsEntity } from '../modules/bookings/entities/booking-settings.entity';
import { HotelEntity } from '../modules/hotels/entities/hotel.entity';
import { HotelDocumentEntity } from '../modules/hotels/entities/hotel-document.entity';
import { HotelReviewHistoryEntity } from '../modules/hotels/entities/hotel-review-history.entity';
import { ReviewEntity } from '../modules/reviews/entities/review.entity';
import { ReviewModerationHistoryEntity } from '../modules/reviews/entities/review-moderation-history.entity';
import { HotelImageEntity } from '../modules/hotels/entities/hotel-image.entity';
import { NotificationEntity } from '../modules/notifications/entities/notification.entity';
import { NotificationEmailDeliveryEntity } from '../modules/notifications/entities/notification-email-delivery.entity';
import { SettlementBatchEntity } from '../modules/bookings/entities/settlement-batch.entity';
import { AutomaticSettlementScheduleEntity } from '../modules/bookings/entities/automatic-settlement-schedule.entity';
import { SettlementItemEntity } from '../modules/bookings/entities/settlement-item.entity';
import { SettlementBatchEventEntity } from '../modules/bookings/entities/settlement-batch-event.entity';
import { RoomGuestPolicyEntity } from '../modules/rooms/entities/room-guest-policy.entity';
import { PlatformSettingsEntity } from '../modules/platform-settings/platform-settings.repository';

loadEnvironment();
const environment = validateEnvironment(process.env);

export default new DataSource({
  type: 'postgres',
  host: environment.DATABASE_HOST as string,
  port: environment.DATABASE_PORT as number,
  username: environment.DATABASE_USER as string,
  password: environment.DATABASE_PASSWORD as string,
  database: environment.DATABASE_NAME as string,
  ssl: environment.DATABASE_SSL ? { rejectUnauthorized: true } : false,
  entities: [
    AmenityEntity,
    RoomEntity,
    RoomImageEntity,
    RoomAmenityEntity,
    RoomGuestPolicyEntity,
    UserEntity,
    AdminEntity,
    TouristEntity,
    HotelOwnerEntity,
    TopicEntity,
    TravelPreferenceEntity,
    TravelPreferenceTopicEntity,
    TravelPreferenceCategoryEntity,
    ImageEntity,
    UserImageEntity,
    UserFavoriteEntity,
    ItineraryEntity,
    StopoverEntity,
    ActivityEntity,
    PlaceEntity,
    PlaceCategoryEntity,
    PlaceCategoryMappingEntity,
    PlaceTopicEntity,
    PlaceImageEntity,
    ReferencePriceEntity,
    CancellationPolicyEntity,
    BookingEntity,
    BookingRoomEntity,
    BookingRoomChildEntity,
    BookingIdempotencyKeyEntity,
    BookingSettingsEntity,
    PlatformSettingsEntity,
    SettlementBatchEntity,
    AutomaticSettlementScheduleEntity,
    SettlementItemEntity,
    SettlementBatchEventEntity,
    HotelEntity,
    HotelImageEntity,
    HotelDocumentEntity,
    HotelReviewHistoryEntity,
    ReviewEntity,
    ReviewModerationHistoryEntity,
    NotificationEntity,
    NotificationEmailDeliveryEntity,
    TwoFactorCredentialEntity,
  ],
  migrations: [migrationFiles],
  synchronize: false,
  logging: false,
});
