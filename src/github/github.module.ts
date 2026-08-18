import { Module } from '@nestjs/common';
import { GithubService } from './services/github.service';
import { GithubApiService } from './services/github-api.service';
import { GithubConfigService } from './services/github-config.service';

/**
 * GitHub integration module.
 *
 * Exposes only `GithubService` to the rest of the application.
 * `GithubApiService` and `GithubConfigService` are internal implementation
 * details and are not exported.
 *
 * Dependency boundary:
 *
 *   ReviewsModule / Worker → GithubService (domain interface)
 *                                ↓
 *                            GithubApiService (raw HTTP)
 *                                ↓
 *                            GithubConfigService (auth + config)
 *
 * No other module imports `GithubApiService` or `GithubConfigService`
 * directly, which keeps the mock surface minimal: tests only need to
 * mock `GithubService`.
 */
@Module({
  providers: [GithubService, GithubApiService, GithubConfigService],
  exports: [GithubService],
})
export class GithubModule {}
