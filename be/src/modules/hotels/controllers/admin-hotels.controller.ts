import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../authorization/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { UserEntity, UserRole } from '../../users/entities/user.entity';
import {
  ApiDetailOperation,
  ApiListOperation,
  ApiUpdateOperation,
} from '../../../common/openapi/api-crud.decorator';
import { ListHotelsRequest } from '../dtos/requests/list-hotels.request';
import { ReviewHotelRequest } from '../dtos/requests/review-hotel.request';
import {
  AdminHotelListResponse,
  AdminHotelResponse,
  HotelReviewHistoryResponse,
} from '../dtos/responses/hotel.response';
import { HotelMapper } from '../mappers/hotel.mapper';
import { HotelsService } from '../services/hotels.service';

@ApiTags('Admin Hotels')
@Roles(UserRole.ADMIN)
@Controller({ path: 'admin/hotels', version: '1' })
export class AdminHotelsController {
  constructor(private readonly hotelsService: HotelsService) {}

  @Get()
  @ApiListOperation('List hotels for review', AdminHotelListResponse)
  async findPage(
    @Query() query: ListHotelsRequest,
  ): Promise<AdminHotelListResponse> {
    const page = await this.hotelsService.findReviewPage(query);
    const owners = await this.hotelsService.findOwnerSummaries(
      page.items.map((hotel) => hotel.ownerUserId),
    );
    return HotelMapper.toAdminListResponse(
      page.items,
      owners,
      query.page,
      query.limit,
      page.total,
    );
  }

  @Get(':hotelId/review-history')
  @ApiOperation({ summary: 'Get hotel review history' })
  @ApiOkResponse({ type: HotelReviewHistoryResponse, isArray: true })
  async findReviewHistory(
    @Param('hotelId', new ParseUUIDPipe({ version: '4' })) id: string,
  ): Promise<HotelReviewHistoryResponse[]> {
    const history = await this.hotelsService.findReviewHistory(id);
    return history.map((item) => HotelMapper.toReviewHistoryResponse(item));
  }

  @Get(':hotelId')
  @ApiDetailOperation('Get a hotel for review', AdminHotelResponse, 'hotelId')
  async findById(
    @Param('hotelId', new ParseUUIDPipe({ version: '4' })) id: string,
  ): Promise<AdminHotelResponse> {
    const hotel = await this.hotelsService.findForReview(id);
    const owners = await this.hotelsService.findOwnerSummaries([
      hotel.ownerUserId,
    ]);
    return HotelMapper.toAdminResponse(hotel, owners.get(hotel.ownerUserId));
  }

  @Patch(':hotelId/status')
  @ApiUpdateOperation('Review or change hotel status', AdminHotelResponse, 'hotelId')
  async review(
    @CurrentUser() user: UserEntity,
    @Param('hotelId', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() input: ReviewHotelRequest,
  ): Promise<AdminHotelResponse> {
    const hotel = await this.hotelsService.review(id, user.id, input);
    const owners = await this.hotelsService.findOwnerSummaries([
      hotel.ownerUserId,
    ]);
    return HotelMapper.toAdminResponse(hotel, owners.get(hotel.ownerUserId));
  }
}
