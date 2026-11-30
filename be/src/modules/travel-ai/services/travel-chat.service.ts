import { Inject, Injectable } from '@nestjs/common';
import { TRAVEL_CHAT } from '../interfaces/travel-chat.integration';
import type { TravelChatInput, TravelChatIntegration } from '../interfaces/travel-chat.integration';

@Injectable()
export class TravelChatService {
  constructor(@Inject(TRAVEL_CHAT) private readonly integration: TravelChatIntegration) {}

  chat(userId: string, input: TravelChatInput) {
    return this.integration.chat(userId, input);
  }
}
