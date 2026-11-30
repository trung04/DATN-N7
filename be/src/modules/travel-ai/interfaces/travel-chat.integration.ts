export const TRAVEL_CHAT = Symbol('TRAVEL_CHAT');

export interface TravelChatInput {
  message: string;
  conversationId?: string;
  draftId?: string;
  expectedVersion?: number;
}

export interface TravelChatReply {
  conversationId: string;
  message: string;
  status: string;
  saved: boolean;
  plan?: {
    id: string;
    version: number;
    city: string;
    startDate: string;
    partySize: number;
    summary: string;
    warnings: string[];
    days: Array<{
      date: string;
      activities: Array<{
        placeId: string;
        name: string;
        latitude: number;
        longitude: number;
        start: string;
        end: string;
        note: string;
      }>;
    }>;
  };
}

export interface TravelChatIntegration {
  chat(userId: string, input: TravelChatInput): Promise<TravelChatReply>;
}
