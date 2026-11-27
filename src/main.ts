import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

async function bootstrap() {
  const logger = new Logger('AgentOS-Bootstrap');
  const app = await NestFactory.create(AppModule);

  const port = process.env.PORT || 4000;
  const apiPrefix = process.env.API_PREFIX || 'api/v1';

  // Security Headers & Express Hardening
  const httpAdapter = app.getHttpAdapter().getInstance();
  if (httpAdapter?.disable) {
    httpAdapter.disable('x-powered-by');
  }
  app.use((req: any, res: any, next: () => void) => {
    const reqPath =
      typeof req.originalUrl === 'string'
        ? req.originalUrl.split('?')[0]
        : typeof req.path === 'string'
          ? req.path
          : '';
    const isEmbedRoute = reqPath.includes('/webchat/embed/');
    const isPublicWebchat =
      reqPath.startsWith(`/${apiPrefix}/webchat/message`) ||
      reqPath.startsWith(`/${apiPrefix}/webchat/config`) ||
      reqPath.startsWith(`/${apiPrefix}/webchat/widget/`) ||
      isEmbedRoute;

    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (isEmbedRoute) {
      res.setHeader('Content-Security-Policy', 'frame-ancestors *');
    } else {
      res.setHeader('X-Frame-Options', 'DENY');
    }
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');

    const isConfigPutPreflight =
      reqPath.startsWith(`/${apiPrefix}/webchat/config`) &&
      (req.method === 'PUT' ||
        (req.method === 'OPTIONS' &&
          String(req.headers['access-control-request-method'] || '').toUpperCase() === 'PUT'));

    if (
      isPublicWebchat &&
      !isConfigPutPreflight &&
      (req.method === 'GET' || req.method === 'POST' || req.method === 'OPTIONS')
    ) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  // Enable CORS
  const corsOrigins = process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',').map((s) => s.trim())
    : ['http://localhost:5173', 'http://localhost:4174'];

  app.enableCors({
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      if (!origin || corsOrigins.includes('*') || corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      // Allow same-host different-port origins (e.g. VPS IP :5173 -> :4000)
      try {
        const u = new URL(origin);
        if (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '72.60.125.175') {
          return callback(null, true);
        }
      } catch {}
      return callback(new Error(`CORS blocked for origin: ${origin}`), false);
    },
    credentials: true,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
  });

  // Global API Route Prefix
  app.setGlobalPrefix(apiPrefix);

  // Global Filters
  app.useGlobalFilters(new HttpExceptionFilter());

  // Global Validation
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  // Swagger OpenAPI Documentation
  const swaggerConfig = new DocumentBuilder()
    .setTitle('AgentOS Enterprise Engine API')
    .setDescription('Production Conversational AI Operating System & Multi-Agent Execution Engine')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  // Graceful shutdown
  app.enableShutdownHooks();

  await app.listen(port);

  logger.log(`=======================================================`);
  logger.log(`🚀 AgentOS Backend running at: http://localhost:${port}/${apiPrefix}`);
  logger.log(`📚 Swagger OpenAPI Documentation: http://localhost:${port}/api/docs`);
  logger.log(`🔌 WebSocket Emulator Gateway ready on namespace: /emulator`);
  logger.log(`=======================================================`);
}

bootstrap();
