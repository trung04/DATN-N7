import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../authorization/decorators/public.decorator';
import { Roles } from '../../authorization/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { UserEntity, UserRole } from '../../users/entities/user.entity';
import type { Response } from 'express';
import {
  ApiCreateOperation,
  ApiDeleteOperation,
  ApiDetailOperation,
  ApiListOperation,
  ApiUpdateOperation,
} from '../../../common/openapi/api-crud.decorator';
import { CreateRoomRequest } from '../dtos/requests/create-room.request';
import { CopyRoomsRequest, CreateRoomsBatchRequest } from '../dtos/requests/create-rooms-batch.request';
import {
  ListRoomGuestPoliciesRequest,
  RoomGuestPolicyResponse,
  UpsertRoomGuestPolicyRequest,
} from '../dtos/requests/upsert-room-guest-policy.request';
import { ListRoomSummariesRequest } from '../dtos/requests/list-room-summaries.request';
import { ListRoomsRequest } from '../dtos/requests/list-rooms.request';
import { HotelRoomSummaryResponse } from '../dtos/responses/room-summary.response';
import { UpdateRoomRequest } from '../dtos/requests/update-room.request';
import {
  RoomListResponse,
  RoomResponse,
} from '../dtos/responses/room.response';
import { RoomMapper } from '../mappers/room.mapper';
import { RoomsService } from '../services/rooms.service';

@ApiTags('Rooms')
@Roles(UserRole.HOTEL_OWNER, UserRole.ADMIN)
@Controller({ path: 'rooms', version: '1' })
export class RoomsController {
  constructor(private readonly roomsService: RoomsService) {}

  @Post()
  @ApiCreateOperation('Create a room', RoomResponse)
  async create(
    @CurrentUser() user: UserEntity,
    @Body() input: CreateRoomRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<RoomResponse> {
    const room = await this.roomsService.create(input, user);
    response.setHeader('Location', `/api/v1/rooms/${room.room.id}`);
    return RoomMapper.toResponse(room);
  }

  @Post('batches')
  @ApiOperation({ summary: 'Create the first rooms of a new room type' })
  @ApiCreatedResponse({ type: RoomResponse, isArray: true })
  async createBatch(
    @CurrentUser() user: UserEntity,
    @Body() input: CreateRoomsBatchRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<RoomResponse[]> {
    const rooms = await this.roomsService.createBatch(input, user);
    response.setHeader('Location', `/api/v1/rooms/${rooms[0].room.id}`);
    return rooms.map(RoomMapper.toResponse);
  }

  @Post(':roomId/copies')
  @ApiOperation({ summary: 'Add rooms using the configuration and gallery of a managed room' })
  @ApiCreatedResponse({ type: RoomResponse, isArray: true })
  async copyBatch(
    @CurrentUser() user: UserEntity,
    @Param('roomId', new ParseUUIDPipe({ version: '4' })) roomId: string,
    @Body() input: CopyRoomsRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<RoomResponse[]> {
    const rooms = await this.roomsService.copyBatch(roomId, input, user);
    response.setHeader('Location', `/api/v1/rooms/${rooms[0].room.id}`);
    return rooms.map(RoomMapper.toResponse);
  }

  @Get()
  @Public()
  @ApiListOperation('List rooms', RoomListResponse)
  async findPage(@Query() query: ListRoomsRequest): Promise<RoomListResponse> {
    const page = await this.roomsService.findPage(query);
    return RoomMapper.toListResponse(page, query.page, query.limit);
  }

  @Get('mine')
  @ApiListOperation('List rooms managed by the current user', RoomListResponse)
  async findManagedPage(
    @CurrentUser() user: UserEntity,
    @Query() query: ListRoomsRequest,
  ): Promise<RoomListResponse> {
    const page = await this.roomsService.findManagedPage(query, user);
    return RoomMapper.toListResponse(page, query.page, query.limit);
  }

  @Get('summaries')
  @Public()
  @ApiOperation({ summary: 'Get minimum room prices and amenities grouped by hotel' })
  @ApiCreatedResponse({ type: HotelRoomSummaryResponse, isArray: true })
  listHotelSummaries(
    @Query() query: ListRoomSummariesRequest,
  ): Promise<HotelRoomSummaryResponse[]> {
    return this.roomsService.findHotelSummaries(query.hotelIds);
  }

  @Get('guest-policies')
  @Public()
  async listGuestPolicies(
    @Query() query: ListRoomGuestPoliciesRequest,
  ): Promise<RoomGuestPolicyResponse[]> {
    const policies = await this.roomsService.listGuestPolicies(
      query.hotelId,
      query.hotelIds,
    );
    return policies.map((policy) => ({
      id: policy.id,
      hotelId: policy.hotelId,
      roomType: policy.roomType,
      maxAdults: policy.maxAdults,
      maxChildren: policy.maxChildren,
      adultAgeFrom: policy.adultAgeFrom,
      freeChildMaxAge: policy.freeChildMaxAge,
      childSurchargePerNight: 0,
      createdAt: policy.createdAt.toISOString(),
      updatedAt: policy.updatedAt.toISOString(),
    }));
  }

  @Put('guest-policies')
  async saveGuestPolicy(
    @CurrentUser() user: UserEntity,
    @Body() input: UpsertRoomGuestPolicyRequest,
  ): Promise<RoomGuestPolicyResponse> {
    const policy = await this.roomsService.saveGuestPolicy(input, user);
    return {
      id: policy.id,
      hotelId: policy.hotelId,
      roomType: policy.roomType,
      maxAdults: policy.maxAdults,
      maxChildren: policy.maxChildren,
      adultAgeFrom: policy.adultAgeFrom,
      freeChildMaxAge: policy.freeChildMaxAge,
      childSurchargePerNight: 0,
      createdAt: policy.createdAt.toISOString(),
      updatedAt: policy.updatedAt.toISOString(),
    };
  }

  @Get(':roomId')
  @Public()
  @ApiDetailOperation('Get a room', RoomResponse, 'roomId')
  async findById(
    @Param('roomId', new ParseUUIDPipe({ version: '4' })) id: string,
  ): Promise<RoomResponse> {
    return RoomMapper.toResponse(await this.roomsService.findById(id));
  }

  @Patch(':roomId')
  @ApiUpdateOperation('Update a room', RoomResponse, 'roomId')
  async update(
    @CurrentUser() user: UserEntity,
    @Param('roomId', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() input: UpdateRoomRequest,
  ): Promise<RoomResponse> {
    return RoomMapper.toResponse(
      await this.roomsService.update(id, input, user),
    );
  }

  @Delete(':roomId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiDeleteOperation('Delete a room', 'roomId')
  async delete(
    @CurrentUser() user: UserEntity,
    @Param('roomId', new ParseUUIDPipe({ version: '4' })) id: string,
  ): Promise<void> {
    await this.roomsService.delete(id, user);
  }
}
