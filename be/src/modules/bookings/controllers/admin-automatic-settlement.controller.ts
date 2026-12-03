import { Body, Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../authorization/decorators/roles.decorator';
import { UserRole } from '../../users/entities/user.entity';
import type { UserEntity } from '../../users/entities/user.entity';
import { RunAutomaticSettlementRequest } from '../dtos/requests/run-automatic-settlement.request';
import { AutomaticSettlementCadenceRequest, UpdateAutomaticSettlementScheduleRequest } from '../dtos/requests/update-automatic-settlement-schedule.request';
import { AutomaticSettlementRunResponse } from '../dtos/responses/automatic-settlement-run.response';
import { AutomaticSettlementScheduleService } from '../services/automatic-settlement-schedule.service';

@ApiTags('Admin settings')
@Controller({ path: 'admin/settings/automatic-settlements', version: '1' })
@Roles(UserRole.ADMIN)
export class AdminAutomaticSettlementController {
  constructor(private readonly schedules: AutomaticSettlementScheduleService) {}

  @Get()
  get() {
    return this.schedules.get();
  }

  @Post('preview')
  @HttpCode(200)
  preview(@Body() input: AutomaticSettlementCadenceRequest) {
    return this.schedules.preview(input);
  }

  @Post('run-now')
  @HttpCode(200)
  @ApiOperation({ summary: 'Run automatic settlement now for one hotel and the previous period' })
  @ApiOkResponse({ type: AutomaticSettlementRunResponse })
  runNow(@Body() input: RunAutomaticSettlementRequest, @CurrentUser() user: UserEntity) {
    return this.schedules.runNow(input.hotelId, user.id);
  }

  @Put()
  update(@Body() input: UpdateAutomaticSettlementScheduleRequest) {
    return this.schedules.update(input);
  }
}
