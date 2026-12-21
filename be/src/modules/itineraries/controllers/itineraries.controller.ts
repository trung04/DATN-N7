import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Optional,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { Roles } from '../../authorization/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { UserEntity, UserRole } from '../../users/entities/user.entity';
import { CreateItineraryRequest } from '../dtos/requests/create-itinerary.request';
import { DuplicateItineraryRequest } from '../dtos/requests/duplicate-itinerary.request';
import { ListItinerariesRequest } from '../dtos/requests/list-itineraries.request';
import { RoutePreviewRequest } from '../dtos/requests/route-preview.request';
import { SaveItineraryPlanRequest } from '../dtos/requests/save-itinerary-plan.request';
import { ShareItineraryRequest } from '../dtos/requests/share-itinerary.request';
import { UpdateItineraryRequest } from '../dtos/requests/update-itinerary.request';
import type { ItineraryPlanResponse } from '../dtos/responses/itinerary-plan.response';
import type { ShareItineraryResponse } from '../dtos/responses/share-itinerary.response';
import {
  ItineraryListResponse,
  ItineraryResponse,
} from '../dtos/responses/itinerary.response';
import { ItineraryMapper } from '../mappers/itinerary.mapper';
import { ItinerariesService } from '../services/itineraries.service';
import { ItineraryPlanService } from '../services/itinerary-plan.service';
import { ItineraryRoutingService } from '../services/itinerary-routing.service';
import { ItinerarySharingService } from '../services/itinerary-sharing.service';
import type { ItineraryRoutingSummary } from '../types/itinerary-routing-summary';

@Roles(UserRole.TOURIST)
@Controller({ path: 'itineraries', version: '1' })
export class ItinerariesController {
  constructor(
    private readonly itinerariesService: ItinerariesService,
    private readonly itineraryPlanService: ItineraryPlanService,
    private readonly itinerarySharingService: ItinerarySharingService,
    @Optional()
    private readonly itineraryRoutingService?: ItineraryRoutingService,
  ) {}

  @Post('route-preview')
  @HttpCode(HttpStatus.OK)
  async calculateRoutePreview(
    @Body() input: RoutePreviewRequest,
  ): Promise<ItineraryRoutingSummary> {
    if (!this.itineraryRoutingService) {
      throw new Error('ItineraryRoutingService is not available');
    }
    return this.itineraryRoutingService.calculatePreview(input);
  }

  @Post('plan')
  async createPlan(
    @Body() input: SaveItineraryPlanRequest,
    @CurrentUser() user: UserEntity,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ItineraryPlanResponse> {
    const plan = await this.itineraryPlanService.createPlan(user.id, input);
    response.setHeader('Location', `/api/v1/itineraries/${plan.itinerary.id}`);
    return plan;
  }

  @Put(':itineraryId/plan')
  async replacePlan(
    @Param('itineraryId', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() input: SaveItineraryPlanRequest,
    @CurrentUser() user: UserEntity,
  ): Promise<ItineraryPlanResponse> {
    return this.itineraryPlanService.replacePlan(id, user.id, input);
  }

  @Post()
  async create(
    @Body() input: CreateItineraryRequest,
    @CurrentUser() user: UserEntity,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ItineraryResponse> {
    const itinerary = await this.itinerariesService.create({
      ...input,
      touristUserId: user.id,
    });
    response.setHeader('Location', `/api/v1/itineraries/${itinerary.id}`);
    return ItineraryMapper.toResponse(itinerary);
  }

  @Get()
  async findPage(
    @Query() query: ListItinerariesRequest,
    @CurrentUser() user: UserEntity,
  ): Promise<ItineraryListResponse> {
    const page = await this.itinerariesService.findPage({
      ...query,
      touristUserId: user.id,
    });
    return ItineraryMapper.toListResponse(
      page.items,
      query.page,
      query.limit,
      page.total,
    );
  }

  @Get(':itineraryId')
  async findById(
    @Param('itineraryId', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: UserEntity,
  ): Promise<ItineraryResponse> {
    return ItineraryMapper.toResponse(
      await this.itinerariesService.findByIdForTourist(id, user.id),
    );
  }

  @Patch(':itineraryId')
  async update(
    @Param('itineraryId', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() input: UpdateItineraryRequest,
    @CurrentUser() user: UserEntity,
  ): Promise<ItineraryResponse> {
    return ItineraryMapper.toResponse(
      await this.itinerariesService.update(id, input, user.id),
    );
  }

  @Delete(':itineraryId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('itineraryId', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: UserEntity,
  ): Promise<void> {
    await this.itinerariesService.delete(id, user.id);
  }

  @Post(':itineraryId/duplicate')
  async duplicate(
    @Param('itineraryId', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() input: DuplicateItineraryRequest,
    @CurrentUser() user: UserEntity,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ItineraryPlanResponse> {
    const plan = await this.itinerarySharingService.duplicate(
      id,
      user.id,
      input,
    );
    response.setHeader('Location', `/api/v1/itineraries/${plan.itinerary.id}`);
    return plan;
  }

  @Post(':itineraryId/share')
  @HttpCode(HttpStatus.OK)
  async enableShare(
    @Param('itineraryId', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() input: ShareItineraryRequest,
    @CurrentUser() user: UserEntity,
  ): Promise<ShareItineraryResponse> {
    return this.itinerarySharingService.enableShare(
      id,
      user.id,
      input.regenerate ?? false,
    );
  }

  @Delete(':itineraryId/share')
  @HttpCode(HttpStatus.NO_CONTENT)
  async disableShare(
    @Param('itineraryId', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: UserEntity,
  ): Promise<void> {
    await this.itinerarySharingService.disableShare(id, user.id);
  }
}
