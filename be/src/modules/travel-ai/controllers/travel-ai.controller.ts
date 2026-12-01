import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { isUUID } from 'class-validator';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Public } from '../../authorization/decorators/public.decorator';
import { Roles } from '../../authorization/decorators/roles.decorator';
import { UserEntity, UserRole } from '../../users/entities/user.entity';
import { SearchPlacesRequest } from '../dtos/requests/search-places.request';
import {
  ChatTravelRequest,
  ExploreChatRequest,
  PlanTravelRequest,
  RecommendTravelRequest,
} from '../dtos/requests/travel-ai.request';
import { PlaceSearchService } from '../services/place-search.service';
import { TravelAiService } from '../services/travel-ai.service';

const EXPLORE_GUEST_COOKIE = 'explore_guest';
const EXPLORE_GUEST_TTL_MS = 7 * 24 * 60 * 60 * 1000;

@ApiTags('Travel AI')
@Roles(UserRole.TOURIST)
@Controller({ path: 'ai', version: '1' })
export class TravelAiController {
  constructor(
    private readonly travelAi: TravelAiService,
    private readonly placeSearch: PlaceSearchService,
  ) {}

  @Public()
  @Post('places/search')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Search the public place catalog by meaning and keyword',
  })
  searchPlaces(@Body() input: SearchPlacesRequest) {
    return this.placeSearch.search(input);
  }

  @Public()
  @Get('places/:placeId/reviews')
  @ApiOperation({
    summary: 'Fetch curated place reviews from the AI catalog mirror',
  })
  placeReviews(@Param('placeId') placeId: string) {
    return this.travelAi.placeReviews(placeId);
  }

  @Public()
  @Post('explore/chat')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Ask the public explore assistant for place recommendations without requiring login',
  })
  exploreChat(
    @Body() input: ExploreChatRequest,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const existing = request.cookies?.[EXPLORE_GUEST_COOKIE] as unknown;
    const guestId =
      typeof existing === 'string' && isUUID(existing, '4')
        ? existing
        : randomUUID();
    if (guestId !== existing) {
      response.cookie(EXPLORE_GUEST_COOKIE, guestId, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/api/v1/ai/explore',
        maxAge: EXPLORE_GUEST_TTL_MS,
      });
    }
    return this.travelAi.exploreChat(guestId, input);
  }

  @ApiCookieAuth()
  @Post('recommendations')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Suggest places and hotels for the authenticated tourist',
  })
  recommend(
    @CurrentUser() user: UserEntity,
    @Body() input: RecommendTravelRequest,
  ) {
    return this.travelAi.recommend(user.id, input);
  }

  @ApiCookieAuth()
  @Post('trip-planner')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Generate a trip preview without saving an itinerary',
  })
  plan(@CurrentUser() user: UserEntity, @Body() input: PlanTravelRequest) {
    return this.travelAi.plan(user.id, input);
  }

  @ApiCookieAuth()
  @Post('chat')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Ask the LLM to orchestrate recommendation or trip planning',
  })
  chat(@CurrentUser() user: UserEntity, @Body() input: ChatTravelRequest) {
    return this.travelAi.chat(user.id, input);
  }
}
