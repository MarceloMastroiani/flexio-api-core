import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { FeatureGuard } from '../common/features/feature.guard';
import { FEATURE_KEYS } from '../common/features/feature-keys';
import { RequireFeature } from '../common/features/require-feature.decorator';
import { Roles } from '../common/decorators/roles.decorador';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { AiChatConfig } from './config/ai-chat.config';
import { AiChatService, type PreparedChat } from './ai-chat.service';
import { ListConversationsQueryDto } from './dto/list-conversations-query.dto';
import { SendChatMessageDto } from './dto/send-chat-message.dto';
import { getAiChatRetryAfterSeconds } from './errors/ai-chat-errors';
import { SseWriter } from './sse/sse-writer';

type RequestWithUser = Request & { user: AuthenticatedUser };

const SSE_PING_INTERVAL_MS = 15_000;

@ApiTags('AI Chat')
@ApiBearerAuth()
@Throttle({ default: { limit: 20, ttl: 60000 } })
@UseGuards(JwtAuthGuard, RolesGuard, FeatureGuard)
@Roles('ADMIN')
@RequireFeature(FEATURE_KEYS.AI_CHAT)
@Controller('ai-chat')
export class AiChatController {
  constructor(
    private readonly aiChatService: AiChatService,
    private readonly config: AiChatConfig,
  ) {}

  @Post('messages')
  @ApiOperation({
    summary: 'Envía un mensaje al chat y devuelve un stream SSE',
  })
  @ApiProduces('text/event-stream')
  async sendMessage(
    @Body() dto: SendChatMessageDto,
    @Req() req: RequestWithUser,
    @Res() res: Response,
  ): Promise<void> {
    let prepared: PreparedChat;
    try {
      prepared = await this.aiChatService.prepareChat(req.user, dto);
    } catch (error) {
      const retryAfterSeconds = getAiChatRetryAfterSeconds(error);
      if (retryAfterSeconds !== undefined) {
        res.setHeader('Retry-After', String(retryAfterSeconds));
      }
      throw error;
    }

    const writer = new SseWriter(res);
    writer.start();

    const abortController = new AbortController();
    const timeout = setTimeout(() => {
      abortController.abort(new Error('REQUEST_TIMEOUT'));
    }, this.config.requestTimeoutMs);
    if (typeof timeout.unref === 'function') timeout.unref();

    const ping = setInterval(() => writer.writePing(), SSE_PING_INTERVAL_MS);
    if (typeof ping.unref === 'function') ping.unref();

    const onClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClose);

    try {
      await this.aiChatService.runPreparedChat({
        user: req.user,
        prepared,
        signal: abortController.signal,
        emit: (event) => writer.write(event),
      });
    } catch {
      if (!writer.isEnded) {
        writer.write({
          type: 'error',
          data: {
            code: 'INTERNAL_ERROR',
            message: 'No se pudo completar la consulta.',
            retryable: true,
          },
        });
      }
    } finally {
      clearTimeout(timeout);
      clearInterval(ping);
      res.off('close', onClose);
      prepared.releaseSlot();
      writer.end();
    }
  }

  @Get('conversations')
  @ApiOkResponse({
    schema: {
      example: {
        items: [
          {
            id: '8d0b5f4e-7a2b-4d3c-9f10-1a2b3c4d5e6f',
            title: '¿Cuánto facturamos este mes?',
            updatedAt: '2026-12-27T14:03:16.000Z',
            expiresAt: '2027-01-26T14:03:16.000Z',
          },
        ],
        nextCursor: null,
      },
    },
  })
  listConversations(
    @Req() req: RequestWithUser,
    @Query() query: ListConversationsQueryDto,
  ) {
    return this.aiChatService.listConversations(
      req.user.userId,
      query.limit ?? 20,
      query.cursor,
    );
  }

  @Get('conversations/:id/messages')
  getConversationMessages(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.aiChatService.getConversationMessages(id, req.user.userId);
  }

  @Delete('conversations/:id')
  @HttpCode(204)
  @ApiNoContentResponse()
  async deleteConversation(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.aiChatService.deleteConversation(id, req.user.userId);
  }
}
