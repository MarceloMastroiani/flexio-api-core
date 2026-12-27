import { FEATURE_KEYS } from '../common/features/feature-keys';
import type { FeatureDescriptor } from '../common/features/feature.types';
import { AiChatModule } from './ai-chat.module';

export const aiChatFeature: FeatureDescriptor = {
  key: FEATURE_KEYS.AI_CHAT,
  name: 'Chat con IA',
  module: AiChatModule,
  billingSku: 'addon.ai_chat',
  isOperationallyEnabled: (envs) => envs.aiChatEnabled,
};
