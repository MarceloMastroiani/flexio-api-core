import { aiChatFeature } from './ai-chat/ai-chat.feature';
import type { FeatureDescriptor } from './common/features/feature.types';

/**
 * Composition root de features opcionales. Para agregar una feature:
 * 1) crear su módulo autocontenido y su descriptor;
 * 2) importarlo acá en APP_FEATURES.
 * El core no importa features opcionales en ningún otro lugar.
 */
export const APP_FEATURES: FeatureDescriptor[] = [aiChatFeature];
