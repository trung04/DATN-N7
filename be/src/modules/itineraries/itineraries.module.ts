import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActivityEntity } from '../activities/entities/activity.entity';
import { PlaceEntity } from '../places/entities/place.entity';
import { StopoverEntity } from '../stopovers/entities/stopover.entity';
import { UsersModule } from '../users/users.module';
import { ItinerariesController } from './controllers/itineraries.controller';
import { SharedItinerariesController } from './controllers/shared-itineraries.controller';
import { ItineraryEntity } from './entities/itinerary.entity';
import { MapboxDirectionsClient } from './integrations/mapbox-directions.client';
import { ITINERARY_REPOSITORY } from './interfaces/itinerary.repository.interface';
import { TypeOrmItineraryRepository } from './repositories/typeorm-itinerary.repository';
import { ItinerariesService } from './services/itineraries.service';
import { ItineraryPlanService } from './services/itinerary-plan.service';
import { ItineraryRoutingService } from './services/itinerary-routing.service';
import { ItinerarySharingService } from './services/itinerary-sharing.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ItineraryEntity,
      StopoverEntity,
      ActivityEntity,
      PlaceEntity,
    ]),
    UsersModule,
  ],
  controllers: [ItinerariesController, SharedItinerariesController],
  providers: [
    ItinerariesService,
    ItineraryPlanService,
    ItinerarySharingService,
    MapboxDirectionsClient,
    ItineraryRoutingService,
    {
      provide: ITINERARY_REPOSITORY,
      useClass: TypeOrmItineraryRepository,
    },
  ],
  exports: [
    ItinerariesService,
    ItineraryPlanService,
    ItineraryRoutingService,
    ItinerarySharingService,
  ],
})
export class ItinerariesModule {}
