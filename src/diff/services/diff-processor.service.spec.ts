import { DiffProcessorService } from './diff-processor.service';
import { DiffFilterService } from './diff-filter.service';
import { DiffParserService } from './diff-parser.service';
import { DiffChunkerService } from './diff-chunker.service';
import { DEFAULT_DIFF_CONFIG, type DiffConfig } from '../config/diff-config.interface';
import type { PullRequestFileDiff } from '../../github/interfaces/pull-request-file-diff.interface';

describe('DiffProcessorService', () => {
  let service: DiffProcessorService;

  beforeEach(() => {
    const filter = new DiffFilterService();
    const parser = new DiffParserService();
    const chunker = new DiffChunkerService(parser);
    service = new DiffProcessorService(filter, parser, chunker);
  });

  const makeFile = (
    filename: string,
    patch: string,
    status: PullRequestFileDiff['status'] = 'modified',
  ): PullRequestFileDiff => ({
    filename,
    status,
    additions: 1,
    deletions: 0,
    changes: 1,
    patch,
  });

  describe('process — end-to-end pipeline', () => {
    it('filters, parses, and chunks a single file', () => {
      const files = [
        makeFile(
          'src/app.ts',
          [
            '@@ -1,3 +1,3 @@',
            ' import { Foo } from "./foo";',
            '-import { Old } from "./old";',
            '+import { New } from "./new";',
            ' import { Bar } from "./bar";',
          ].join('\n'),
        ),
      ];

      const chunks = service.process(files);

      expect(chunks).toHaveLength(1);
      expect(chunks[0]!.filePath).toBe('src/app.ts');
      expect(chunks[0]!.language).toBe('typescript');
      expect(chunks[0]!.changedLines).toEqual([2]);
      expect(chunks[0]!.startLine).toBe(1);
      expect(chunks[0]!.endLine).toBe(3);
    });

    it('drops ignored files before processing', () => {
      const files = [
        makeFile('src/app.ts', '@@ -1,1 +1,1 @@\n+hello'),
        makeFile('package-lock.json', '@@ -1,1 +1,1 @@\n+hello'),
        makeFile('dist/main.js', '@@ -1,1 +1,1 @@\n+hello'),
      ];

      const chunks = service.process(files);

      expect(chunks).toHaveLength(1);
      expect(chunks[0]!.filePath).toBe('src/app.ts');
    });

    it('drops files with null patches', () => {
      const files = [
        makeFile('src/app.ts', '@@ -1,1 +1,1 @@\n+hello'),
        { ...makeFile('src/big.ts', ''), patch: null },
      ];

      const chunks = service.process(files);

      expect(chunks).toHaveLength(1);
      expect(chunks[0]!.filePath).toBe('src/app.ts');
    });

    it('drops removed files', () => {
      const files = [
        makeFile('src/app.ts', '@@ -1,1 +1,1 @@\n+hello'),
        makeFile('src/deleted.ts', '@@ -1,1 +0,0 @@\n-gone', 'removed'),
      ];

      const chunks = service.process(files);

      expect(chunks).toHaveLength(1);
      expect(chunks[0]!.filePath).toBe('src/app.ts');
    });

    it('handles multiple files producing multiple chunks', () => {
      const files = [
        makeFile('src/app.ts', '@@ -1,1 +1,1 @@\n+a'),
        makeFile('src/utils.ts', '@@ -1,1 +1,1 @@\n+b'),
        makeFile('src/main.ts', '@@ -1,1 +1,1 @@\n+c'),
      ];

      const chunks = service.process(files);

      expect(chunks).toHaveLength(3);
      expect(chunks.map((c) => c.filePath)).toEqual([
        'src/app.ts',
        'src/utils.ts',
        'src/main.ts',
      ]);
    });

    it('returns empty array when all files are filtered out', () => {
      const files = [
        makeFile('package-lock.json', '@@ -1,1 +1,1 @@\n+hello'),
      ];

      const chunks = service.process(files);

      expect(chunks).toHaveLength(0);
    });

    it('returns empty array for empty input', () => {
      const chunks = service.process([]);

      expect(chunks).toHaveLength(0);
    });

    it('respects custom config', () => {
      const customConfig: DiffConfig = {
        ...DEFAULT_DIFF_CONFIG,
        ignoredPatterns: ['**/*.test.ts'],
        maxChunkSize: 200,
        contextLines: 3,
      };

      const files = [
        makeFile('src/app.ts', '@@ -1,1 +1,1 @@\n+a'),
        makeFile('src/app.test.ts', '@@ -1,1 +1,1 @@\n+b'),
      ];

      const chunks = service.process(files, customConfig);

      expect(chunks).toHaveLength(1);
      expect(chunks[0]!.filePath).toBe('src/app.ts');
    });
  });

  describe('detectLanguage', () => {
    it.each([
      ['src/app.ts', 'typescript'],
      ['src/app.tsx', 'typescript'],
      ['src/app.js', 'javascript'],
      ['src/app.jsx', 'javascript'],
      ['src/app.py', 'python'],
      ['src/app.rb', 'ruby'],
      ['src/app.go', 'go'],
      ['src/app.rs', 'rust'],
      ['src/App.java', 'java'],
      ['src/App.cs', 'csharp'],
      ['src/app.php', 'php'],
      ['src/app.c', 'c'],
      ['src/app.cpp', 'cpp'],
      ['src/app.swift', 'swift'],
      ['src/app.kt', 'kotlin'],
      ['src/app.scala', 'scala'],
      ['src/app.ex', 'elixir'],
      ['src/app.lua', 'lua'],
      ['src/app.dart', 'dart'],
      ['src/App.vue', 'vue'],
      ['src/App.svelte', 'svelte'],
      ['src/index.html', 'html'],
      ['src/style.css', 'css'],
      ['src/style.scss', 'scss'],
      ['config.json', 'json'],
      ['config.yaml', 'yaml'],
      ['config.yml', 'yaml'],
      ['config.toml', 'toml'],
      ['data.xml', 'xml'],
      ['query.sql', 'sql'],
      ['script.sh', 'shell'],
      ['script.bash', 'shell'],
      ['script.ps1', 'powershell'],
      ['Dockerfile', 'unknown'],
      ['schema.graphql', 'graphql'],
      ['schema.gql', 'graphql'],
      ['README.md', 'markdown'],
      ['app.proto', 'protobuf'],
    ])('detectLanguage("%s") === "%s"', (filePath, expected) => {
      expect(service.detectLanguage(filePath)).toBe(expected);
    });

    it('returns "unknown" for unrecognized extensions', () => {
      expect(service.detectLanguage('file.xyz')).toBe('unknown');
      expect(service.detectLanguage('file')).toBe('unknown');
    });

    it('is case-insensitive for extensions', () => {
      expect(service.detectLanguage('app.TS')).toBe('typescript');
      expect(service.detectLanguage('app.PY')).toBe('python');
    });
  });

  describe('process — real-world diff', () => {
    it('processes a multi-hunk TypeScript file diff', () => {
      const files = [
        makeFile(
          'src/reviews/reviews.service.ts',
          [
            '@@ -1,5 +1,7 @@',
            ' import { Injectable } from "@nestjs/common";',
            ' import { ReviewsService } from "./reviews.service";',
            '+import { PrismaService } from "../prisma/prisma.service";',
            '+import { Queue } from "bullmq";',
            ' ',
            ' @Injectable()',
            '@@ -10,3 +12,5 @@ export class ReviewsController {',
            '   constructor(private svc: ReviewsService) {}',
            ' ',
            '+  @Post()',
            '+  create() { return this.svc.create(); }',
            ' }',
          ].join('\n'),
        ),
      ];

      const chunks = service.process(files);

      expect(chunks).toHaveLength(1);
      expect(chunks[0]!.language).toBe('typescript');
      expect(chunks[0]!.changedLines).toEqual([3, 4, 14, 15]);
      expect(chunks[0]!.startLine).toBe(1);
      expect(chunks[0]!.endLine).toBe(16);
      expect(chunks[0]!.diff).toContain('@@ -1,5 +1,7 @@');
      expect(chunks[0]!.diff).toContain('@@ -10,3 +12,5 @@');
    });

    it('handles added file (new file)', () => {
      const files = [
        makeFile(
          'src/new-module.ts',
          [
            '@@ -0,0 +1,4 @@',
            '+export class NewModule {',
            '+  constructor() {}',
            '+',
            '+}',
          ].join('\n'),
          'added',
        ),
      ];

      const chunks = service.process(files);

      expect(chunks).toHaveLength(1);
      expect(chunks[0]!.changedLines).toEqual([1, 2, 3, 4]);
      expect(chunks[0]!.startLine).toBe(1);
      expect(chunks[0]!.endLine).toBe(4);
    });

    it('handles renamed file with modifications', () => {
      const files = [
        makeFile(
          'src/renamed.ts',
          [
            '@@ -1,2 +1,2 @@',
            ' export class Old {',
            '-  name = "old";',
            '+  name = "renamed";',
            ' }',
          ].join('\n'),
          'renamed',
        ),
      ];

      const chunks = service.process(files);

      expect(chunks).toHaveLength(1);
      expect(chunks[0]!.changedLines).toEqual([2]);
    });
  });
});
