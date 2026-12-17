import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { envs } from './common/configs/envs';
import { Logger, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';

// NOTE: Este proyecto paso a ser core + vertical en uno. Cuando haya un segundo vertical se creará un nuevo core + vertical.

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const logger = new Logger('mainFlexio');

  app.use(helmet());

  if (envs.trustProxy > 0) {
    app.set('trust proxy', envs.trustProxy);
  }

  // ======== Swagger ========
  const config = new DocumentBuilder()
    .setTitle('Flexio API')
    .setDescription('The Flexio API description')
    .setVersion('1.0')
    .addTag('')
    .addBearerAuth()
    .build();
  const documentFactory = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('apiDoc', app, documentFactory);
  // =========================

  // Configuración de CORS
  app.enableCors({
    origin: envs.corsOrigin,
    credentials: true,
  });

  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  await app.listen(envs.port);
  logger.log(`Server running on port ${envs.port}`);
}
void bootstrap();
