import { Injectable, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.js';

/**
 * Thin NestJS wrapper around the generated PrismaClient.
 *
 * Prisma 7 requires a driver adapter to connect to the database.
 * We use @prisma/adapter-pg which wraps the `pg` driver for PostgreSQL.
 *
 * Exposed as a global provider so any module can inject `PrismaService`
 * without importing `PrismaModule` explicitly.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
    super({ adapter });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
