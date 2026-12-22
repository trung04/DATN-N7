import { Body, Controller, Get, Param, Post, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Public } from '../../authorization/decorators/public.decorator';
import { Roles } from '../../authorization/decorators/roles.decorator';
import { UserEntity, UserRole } from '../../users/entities/user.entity';
import { DuplicateItineraryRequest } from '../dtos/requests/duplicate-itinerary.request';
import type { ItineraryPlanResponse } from '../dtos/responses/itinerary-plan.response';
import type { SharedItineraryResponse } from '../dtos/responses/share-itinerary.response';
import { ItinerarySharingService } from '../services/itinerary-sharing.service';

@ApiTags('Shared Itineraries')
@Controller({ path: 'shared/itineraries', version: '1' })
export class SharedItinerariesController {
  constructor(
    private readonly itinerarySharingService: ItinerarySharingService,
  ) {}

  @Get(':shareToken')
  @Public()
  @ApiOperation({ summary: 'View a read-only shared itinerary by token' })
  async findByToken(
    @Param('shareToken') shareToken: string,
  ): Promise<SharedItineraryResponse> {
    return this.itinerarySharingService.getSharedByToken(shareToken);
  }

  @Post(':shareToken/clone')
  @Roles(UserRole.TOURIST)
  @ApiOperation({ summary: 'Clone a shared itinerary into your own account' })
  async clone(
    @Param('shareToken') shareToken: string,
    @Body() input: DuplicateItineraryRequest,
    @CurrentUser() user: UserEntity,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ItineraryPlanResponse> {
    const plan = await this.itinerarySharingService.cloneShared(
      shareToken,
      user.id,
      input,
    );
    response.setHeader('Location', `/api/v1/itineraries/${plan.itinerary.id}`);
    return plan;
  }
}
