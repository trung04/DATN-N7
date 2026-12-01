import { CreateTouristProfiles1794500016000 } from './migrations/1794500016000-CreateTouristProfiles';
import { AddTravelPreferenceCategories1794500017000 } from './migrations/1794500017000-AddTravelPreferenceCategories';
import { TwoFactorCredentialEntity } from '../modules/auth/entities/two-factor-credential.entity';
import { CreateUserTwoFactorCredentials1794500018000 } from './migrations/1794500018000-CreateUserTwoFactorCredentials';
import 'reflect-metadata';
import { config as loadEnvironment } from 'dotenv';
import { DataSource } from 'typeorm';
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
import { CreateAmenities1793696400000 } from './migrations/1793696400000-CreateAmenities';
import { RemoveAmenityType1793696500000 } from './migrations/1793696500000-RemoveAmenityType';
import { CreateRooms1793696600000 } from './migrations/1793696600000-CreateRooms';
import { CreateUsers1793696700000 } from './migrations/1793696700000-CreateUsers';
import { CreateHotelOwners1793696800000 } from './migrations/1793696800000-CreateHotelOwners';
import { AddUserRolesSoftDeleteAndItineraries1793696900000 } from './migrations/1793696900000-AddUserRolesSoftDeleteAndItineraries';
import { CreatePlaces1793696900000 } from './migrations/1793696900000-CreatePlaces';
import { CreateCancellationPolicies1793697000000 } from './migrations/1793697000000-CreateCancellationPolicies';
import { CreateBookings1793697100000 } from './migrations/1793697100000-CreateBookings';
import { UseGenericVnpayPayment1793697200000 } from './migrations/1793697200000-UseGenericVnpayPayment';
import { CompleteBookingStayDetails1793697300000 } from './migrations/1793697300000-CompleteBookingStayDetails';
import { AddBookingReservationExpiry1793697400000 } from './migrations/1793697400000-AddBookingReservationExpiry';
import { CreateBookingIdempotencyKeys1793697500000 } from './migrations/1793697500000-CreateBookingIdempotencyKeys';
import { CreateHotels1793697600000 } from './migrations/1793697600000-CreateHotels';
import { AlignAuthenticationSchema1793898000000 } from './migrations/1793898000000-AlignAuthenticationSchema';
import { AddHotelScopedAmenities1793898100000 } from './migrations/1793898100000-AddHotelScopedAmenities';
import { AddCancellationPolicyRanges1793898200000 } from './migrations/1793898200000-AddCancellationPolicyRanges';
import { ReviewEntity } from '../modules/reviews/entities/review.entity';
import { ReviewModerationHistoryEntity } from '../modules/reviews/entities/review-moderation-history.entity';
import { CreateReviews1793898300000 } from './migrations/1793898300000-CreateReviews';
import { HotelImageEntity } from '../modules/hotels/entities/hotel-image.entity';
import { CreateHotelImages1794400000000 } from './migrations/1794400000000-CreateHotelImages';
import { AddUserTwoFactorFlag1794400001000 } from './migrations/1794400001000-AddUserTwoFactorFlag';
import { AddHotelOwnerTimestamps1794400002000 } from './migrations/1794400002000-AddHotelOwnerTimestamps';
import { ExpandPlaceCatalog1794500000000 } from './migrations/1794500000000-ExpandPlaceCatalog';
import { CreatePlaceCatalogRelations1794500000500 } from './migrations/1794500000500-CreatePlaceCatalogRelations';
import { BackfillPlaceCatalog1794500001000 } from './migrations/1794500001000-BackfillPlaceCatalog';
import { NormalizeImages1794500002000 } from './migrations/1794500002000-NormalizeImages';
import { AlignPlacesSchema1794400003000 } from './migrations/1794400003000-AlignPlacesSchema';
import { RequireCancellationPolicySnapshot1794400004000 } from './migrations/1794400004000-RequireCancellationPolicySnapshot';
import { UseHoursAfterBookingForCancellation1794400005000 } from './migrations/1794400005000-UseHoursAfterBookingForCancellation';
import { SimplifyCancellationPolicies1794400006000 } from './migrations/1794400006000-SimplifyCancellationPolicies';
import { CompleteManualBookingRefundWorkflow1794400007000 } from './migrations/1794400007000-CompleteManualBookingRefundWorkflow';
import { UseSePayV2SandboxOrders1794400008000 } from './migrations/1794400008000-UseSePayV2SandboxOrders';
import { NotificationEntity } from '../modules/notifications/entities/notification.entity';
import { NotificationEmailDeliveryEntity } from '../modules/notifications/entities/notification-email-delivery.entity';
import { CreateNotifications1794400009000 } from './migrations/1794400009000-CreateNotifications';
import { CreateTravelPreferences1794500003000 } from './migrations/1794500003000-CreateTravelPreferences';
import { AddTopicForeignKeyToPlaceTopics1794500003500 } from './migrations/1794500003500-AddTopicForeignKeyToPlaceTopics';
import { AddItineraryDestinationCity1794500004000 } from './migrations/1794500004000-AddItineraryDestinationCity';
import { CreateSettlementBatches1794500005000 } from './migrations/1794500005000-CreateSettlementBatches';
import { SettlementBatchEntity } from '../modules/bookings/entities/settlement-batch.entity';
import { SettlementItemEntity } from '../modules/bookings/entities/settlement-item.entity';
import { SettlementBatchEventEntity } from '../modules/bookings/entities/settlement-batch-event.entity';
import { CreateSettlementBatchEvents1794500006000 } from './migrations/1794500006000-CreateSettlementBatchEvents';
import { CreateUserFavorites1794500007000 } from './migrations/1794500007000-CreateUserFavorites';
import { AddCustomItineraryStopovers1794500008000 } from './migrations/1794500008000-AddCustomItineraryStopovers';
import { RoomGuestPolicyEntity } from '../modules/rooms/entities/room-guest-policy.entity';
import { AddRoomGuestPolicies1794500009000 } from './migrations/1794500009000-AddRoomGuestPolicies';
import { CreateNotificationEmailOutbox1794500010000 } from './migrations/1794500010000-CreateNotificationEmailOutbox';
import { AddSePaySandboxSettlementPayout1794500011000 } from './migrations/1794500011000-AddSePaySandboxSettlementPayout';
import { AddImageFallbackUrl1794500012000 } from './migrations/1794500012000-AddImageFallbackUrl';
import { AddHotelCoordinates1794500013000 } from './migrations/1794500013000-AddHotelCoordinates';
import { AddHotelDocumentFiles1794500014000 } from './migrations/1794500014000-AddHotelDocumentFiles';
import { AddCancellationPolicyTiers1794500015000 } from './migrations/1794500015000-AddCancellationPolicyTiers';
import { UseVnpaySandboxPayments1794500016000 } from './migrations/1794500016000-UseVnpaySandboxPayments';
import { UsePayosPayments1794500017000 } from './migrations/1794500017000-UsePayosPayments';
import { AddPayosSettlementPayout1794500018000 } from './migrations/1794500018000-AddPayosSettlementPayout';
import { AddHotelOwnerBankBin1794500019000 } from './migrations/1794500019000-AddHotelOwnerBankBin';
import { CreateBookingSettings1794500020000 } from './migrations/1794500020000-CreateBookingSettings';
import { CreatePlatformSettings1794500021000 } from './migrations/1794500021000-CreatePlatformSettings';
import { AddRoomArea1794500022000 } from './migrations/1794500022000-AddRoomArea';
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
  migrations: [
    CreateAmenities1793696400000,
    RemoveAmenityType1793696500000,
    CreateRooms1793696600000,
    CreateUsers1793696700000,
    CreateHotelOwners1793696800000,
    AddUserRolesSoftDeleteAndItineraries1793696900000,
    CreatePlaces1793696900000,
    CreateCancellationPolicies1793697000000,
    CreateBookings1793697100000,
    UseGenericVnpayPayment1793697200000,
    CompleteBookingStayDetails1793697300000,
    AddBookingReservationExpiry1793697400000,
    CreateBookingIdempotencyKeys1793697500000,
    CreateHotels1793697600000,
    AlignAuthenticationSchema1793898000000,
    AddHotelScopedAmenities1793898100000,
    AddCancellationPolicyRanges1793898200000,
    CreateReviews1793898300000,
    CreateHotelImages1794400000000,
    AddUserTwoFactorFlag1794400001000,
    AddHotelOwnerTimestamps1794400002000,
    ExpandPlaceCatalog1794500000000,
    CreatePlaceCatalogRelations1794500000500,
    BackfillPlaceCatalog1794500001000,
    NormalizeImages1794500002000,
    AlignPlacesSchema1794400003000,
    RequireCancellationPolicySnapshot1794400004000,
    UseHoursAfterBookingForCancellation1794400005000,
    SimplifyCancellationPolicies1794400006000,
    CompleteManualBookingRefundWorkflow1794400007000,
    UseSePayV2SandboxOrders1794400008000,
    CreateNotifications1794400009000,
    CreateTravelPreferences1794500003000,
    AddTopicForeignKeyToPlaceTopics1794500003500,
    AddItineraryDestinationCity1794500004000,
    CreateSettlementBatches1794500005000,
    CreateSettlementBatchEvents1794500006000,
    CreateUserFavorites1794500007000,
    AddCustomItineraryStopovers1794500008000,
    AddRoomGuestPolicies1794500009000,
    CreateNotificationEmailOutbox1794500010000,
    AddSePaySandboxSettlementPayout1794500011000,
    AddImageFallbackUrl1794500012000,
    AddHotelCoordinates1794500013000,
    AddHotelDocumentFiles1794500014000,
    AddCancellationPolicyTiers1794500015000,
    UseVnpaySandboxPayments1794500016000,
    UsePayosPayments1794500017000,
    AddPayosSettlementPayout1794500018000,
    CreateTouristProfiles1794500016000,
    AddTravelPreferenceCategories1794500017000,
    CreateUserTwoFactorCredentials1794500018000,
    AddHotelOwnerBankBin1794500019000,
    CreateBookingSettings1794500020000,
    CreatePlatformSettings1794500021000,
    AddRoomArea1794500022000,
  ],
  synchronize: false,
  logging: false,
});
