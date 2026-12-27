import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { FeatureService } from './feature.service';

@ApiTags('Features')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('features')
export class FeaturesController {
  constructor(private readonly features: FeatureService) {}

  @Get()
  @ApiOkResponse({
    schema: {
      example: {
        features: [{ key: 'ai_chat', name: 'Chat con IA' }],
      },
    },
  })
  async list() {
    return { features: await this.features.listAvailable() };
  }
}
