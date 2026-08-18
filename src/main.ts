import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Global validation: reject unknown properties, transform payloads,
  // and return detailed error messages for bad input.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  // Only the API role listens for HTTP connections.
  // The worker role (APP_ROLE=worker) runs the BullMQ processor without
  // binding a port — it is a pure background consumer.
  const role = process.env['APP_ROLE'] ?? 'api';
  if (role === 'api') {
    await app.listen(process.env.PORT ?? 3000);
  } else {
    // Worker: keep the process alive without listening on a port.
    await app.init();
  }
}
bootstrap();
