import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../authorization/decorators/public.decorator';
import { Roles } from '../../authorization/decorators/roles.decorator';
import { UserRole } from '../../users/entities/user.entity';
import type { UploadedLodgingImage } from '../../media/normalize-lodging-image';
import type { Response } from 'express';
import {
  ApiCreateOperation,
  ApiDeleteOperation,
  ApiDetailOperation,
  ApiListOperation,
  ApiUpdateOperation,
} from '../../../common/openapi/api-crud.decorator';
import { CreatePlaceRequest } from '../dtos/requests/create-place.request';
import { ListPlaceReviewsRequest } from '../dtos/requests/list-place-reviews.request';
import { ListPlacesRequest } from '../dtos/requests/list-places.request';
import { ListSimilarPlacesRequest } from '../dtos/requests/list-similar-places.request';
import { MapPlacesRequest } from '../dtos/requests/map-places.request';
import { PlaceDistanceRequest } from '../dtos/requests/place-distance.request';
import { UpdatePlaceRequest } from '../dtos/requests/update-place.request';
import { PlaceDistanceResponse } from '../dtos/responses/place-distance.response';
import {
  PlaceListResponse,
  MapPlacesResponse,
  PlaceResponse,
  PlaceReviewsPageResponse,
  SimilarPlacesResponse,
} from '../dtos/responses/place.response';
import { PlaceMapper } from '../mappers/place.mapper';
import { PlaceFormDataInterceptor, PlaceImageUploadInterceptor } from '../interceptors/place-form-data.interceptor';
import { PlaceDistanceService } from '../services/place-distance.service';
import { PlacesService } from '../services/places.service';

@ApiTags('Places')
@Roles(UserRole.ADMIN)
@Controller({ path: 'places', version: '1' })
export class PlacesController {
  constructor(
    private readonly placesService: PlacesService,
    private readonly placeDistanceService: PlaceDistanceService,
  ) {}

  @Post()
  @UseInterceptors(PlaceImageUploadInterceptor, PlaceFormDataInterceptor)
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiCreateOperation('Create a place', PlaceResponse)
  @ApiOperation({ description: 'To upload a cover photo, submit multipart fields data (the same JSON object as a string) and file (JPEG, PNG or WebP, max 5 MiB).' })
  async create(
    @Body() input: CreatePlaceRequest,
    @Res({ passthrough: true }) response: Response,
    @UploadedFile() file?: UploadedLodgingImage,
  ): Promise<PlaceResponse> {
    const place = await this.placesService.create(input, file);
    response.setHeader('Location', `/api/v1/places/${place.id}`);
    return PlaceMapper.toResponse(
      await this.placesService.findDetailsById(place.id),
    );
  }

  @Get()
  @Public()
  @ApiListOperation('List places', PlaceListResponse)
  async findPage(
    @Query() query: ListPlacesRequest,
  ): Promise<PlaceListResponse> {
    const page = await this.placesService.findPage(query);
    return PlaceMapper.toListResponse(
      page.items,
      query.page,
      query.limit,
      page.total,
    );
  }

  @Get('options')
  @Public()
  @Header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300')
  async findCatalogOptions() {
    return this.placesService.findCatalogOptions();
  }

  @Get('map')
  @Public()
  async findMapPoints(
    @Query() query: MapPlacesRequest,
  ): Promise<MapPlacesResponse> {
    const result = await this.placesService.findMapPoints(query);
    return {
      data: result.items,
      meta: {
        returned: result.items.length,
        limit: result.limit,
        truncated: result.truncated,
        zoom: query.zoom,
      },
    };
  }

  @Get(':placeId/similar')
  @Public()
  @ApiOperation({ summary: 'List similar active places for a place' })
  async findSimilar(
    @Param('placeId', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query() query: ListSimilarPlacesRequest,
  ): Promise<SimilarPlacesResponse> {
    const items = await this.placesService.findSimilarPlaces(id, query.limit);
    return {
      data: items.map((item) => PlaceMapper.toSummary(item)),
    };
  }

  @Get(':placeId/reviews')
  @Public()
  @ApiOperation({ summary: 'List visible community reviews for a place' })
  async findReviews(
    @Param('placeId', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query() query: ListPlaceReviewsRequest,
  ): Promise<PlaceReviewsPageResponse> {
    const result = await this.placesService.findPlaceReviews(id, query);
    return PlaceMapper.toReviewsPageResponse(result, query.page, query.limit);
  }

  @Get(':placeId/distance')
  @Public()
  @ApiOperation({ summary: 'Calculate distance and route from a coordinate to a place' })
  async calculateDistance(
    @Param('placeId', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query() query: PlaceDistanceRequest,
  ): Promise<PlaceDistanceResponse> {
    return this.placeDistanceService.calculateFromPoint(id, query);
  }

  @Get(':placeId')
  @Public()
  @ApiDetailOperation('Get a place', PlaceResponse, 'placeId')
  async findById(
    @Param('placeId', new ParseUUIDPipe({ version: '4' })) id: string,
  ): Promise<PlaceResponse> {
    return PlaceMapper.toResponse(await this.placesService.findDetailsById(id));
  }

  @Patch(':placeId')
  @UseInterceptors(PlaceImageUploadInterceptor, PlaceFormDataInterceptor)
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiUpdateOperation('Update a place', PlaceResponse, 'placeId')
  @ApiOperation({ description: 'To replace the cover photo, submit multipart fields data (the same JSON object as a string) and file (JPEG, PNG or WebP, max 5 MiB).' })
  async update(
    @Param('placeId', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() input: UpdatePlaceRequest,
    @UploadedFile() file?: UploadedLodgingImage,
  ): Promise<PlaceResponse> {
    const place = await this.placesService.update(id, input, file);
    return PlaceMapper.toResponse(
      await this.placesService.findDetailsById(place.id),
    );
  }

  @Get(':placeId/images/:imageId/file')
  @Public()
  @ApiOperation({ summary: 'Read an uploaded place photo' })
  async readImage(
    @Param('placeId', new ParseUUIDPipe({ version: '4' })) placeId: string,
    @Param('imageId', new ParseUUIDPipe({ version: '4' })) imageId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const data = await this.placesService.readImage(placeId, imageId);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-cache');
    return new StreamableFile(data, { type: 'image/webp', length: data.length });
  }

  @Delete(':placeId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiDeleteOperation('Delete a place', 'placeId')
  async delete(
    @Param('placeId', new ParseUUIDPipe({ version: '4' })) id: string,
  ): Promise<void> {
    await this.placesService.delete(id);
  }
}
