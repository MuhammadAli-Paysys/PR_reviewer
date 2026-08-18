import { Injectable } from '@nestjs/common';
import type { AIFinding } from '../interfaces/ai-finding.interface.js';
import type { AIReviewResponse } from '../interfaces/ai-review-response.interface.js';
import { AIResponseValidationError } from '../ai.errors.js';

const VALID_SEVERITIES = new Set<string>(['critical', 'high', 'medium', 'low']);

const VALID_CATEGORIES = new Set<string>([
  'correctness',
  'security',
  'performance',
  'reliability',
  'maintainability',
]);

const MAX_FIELD_LENGTH = 10_000;

/**
 * Validates raw LLM responses against the expected schema and business
 * rules.
 *
 * Key guarantees:
 *  - The response is a well-formed JSON object with a `findings` array.
 *  - Every finding has the correct types and enum values.
 *  - Every finding's `line` is one of the changed lines supplied in the
 *    input — this is the most important business rule.
 *  - Confidence is in [0, 1].
 *  - Findings that fail validation are rejected (not silently dropped)
 *    so the caller can decide whether to retry or proceed.
 */
@Injectable()
export class AIResponseValidator {
  /**
   * Validate a raw response object.
   *
   * @param raw          Whatever the LLM returned (may be a string, an
   *                     object, or something else).
   * @param changedLines The set of changed line numbers for the chunk
   *                     under review.  Every finding's `line` must be in
   *                     this set.
   * @param filePath     The file path for the chunk under review.  Every
   *                     finding's `filePath` must match.
   * @returns The validated array of findings.
   * @throws {AIResponseValidationError} if the response is malformed.
   */
  validate(
    raw: unknown,
    changedLines: number[],
    filePath: string,
  ): AIFinding[] {
    const violations: string[] = [];

    const parsed = this.parseJson(raw, violations);
    if (violations.length > 0) {
      throw new AIResponseValidationError(
        'Failed to parse LLM response as JSON',
        raw,
        violations,
      );
    }

    if (!this.isObject(parsed)) {
      throw new AIResponseValidationError(
        'LLM response is not a JSON object',
        raw,
        ['Response root must be an object'],
      );
    }

    const response = parsed as Record<string, unknown>;

    if (!Array.isArray(response['findings'])) {
      throw new AIResponseValidationError(
        'LLM response missing "findings" array',
        raw,
        ['"findings" must be an array'],
      );
    }

    const changedLineSet = new Set(changedLines);
    const findings: AIFinding[] = [];

    for (let i = 0; i < response['findings'].length; i++) {
      const finding = this.validateFinding(
        response['findings'][i] as unknown,
        i,
        changedLineSet,
        filePath,
        violations,
      );
      if (finding) {
        findings.push(finding);
      }
    }

    if (violations.length > 0) {
      throw new AIResponseValidationError(
        `LLM response contains ${violations.length} validation violation(s)`,
        raw,
        violations,
      );
    }

    return findings;
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  /**
   * Attempt to extract a JSON value from `raw`.
   * If `raw` is already an object/array, return it directly.
   * If `raw` is a string, strip markdown fences and parse.
   */
  private parseJson(raw: unknown, violations: string[]): unknown {
    if (raw === null || raw === undefined) {
      violations.push('Response is null or undefined');
      return null;
    }

    if (typeof raw === 'object') {
      return raw;
    }

    if (typeof raw === 'string') {
      const trimmed = this.stripCodeFences(raw).trim();
      if (trimmed === '') {
        violations.push('Response string is empty');
        return null;
      }
      try {
        return JSON.parse(trimmed);
      } catch {
        violations.push(`Response string is not valid JSON: "${trimmed.slice(0, 200)}..."`);
        return null;
      }
    }

    violations.push(`Unexpected response type: ${typeof raw}`);
    return null;
  }

  /**
   * Remove ```json ... ``` or ``` ... ``` fences that some models add
   * despite instructions not to.
   */
  private stripCodeFences(text: string): string {
    const fenceMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
    if (fenceMatch && fenceMatch[1] !== undefined) {
      return fenceMatch[1];
    }
    return text;
  }

  private isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private validateFinding(
    raw: unknown,
    index: number,
    changedLineSet: Set<number>,
    expectedFilePath: string,
    violations: string[],
  ): AIFinding | null {
    const prefix = `findings[${index}]`;

    if (!this.isObject(raw)) {
      violations.push(`${prefix}: not an object`);
      return null;
    }

    const obj = raw as Record<string, unknown>;

    // filePath
    const filePath = obj['filePath'];
    if (typeof filePath !== 'string' || filePath === '') {
      violations.push(`${prefix}.filePath: must be a non-empty string`);
      return null;
    }
    if (filePath !== expectedFilePath) {
      violations.push(
        `${prefix}.filePath: "${filePath}" does not match expected "${expectedFilePath}"`,
      );
      return null;
    }

    // line
    const line = obj['line'];
    if (typeof line !== 'number' || !Number.isInteger(line) || line < 1) {
      violations.push(`${prefix}.line: must be a positive integer, got ${String(line)}`);
      return null;
    }
    if (!changedLineSet.has(line)) {
      violations.push(
        `${prefix}.line: ${line} is not in the changed lines [${[...changedLineSet].sort((a, b) => a - b).join(', ')}]`,
      );
      return null;
    }

    // severity
    const severity = obj['severity'];
    if (typeof severity !== 'string' || !VALID_SEVERITIES.has(severity)) {
      violations.push(
        `${prefix}.severity: must be one of critical|high|medium|low, got "${String(severity)}"`,
      );
      return null;
    }

    // category
    const category = obj['category'];
    if (typeof category !== 'string' || !VALID_CATEGORIES.has(category)) {
      violations.push(
        `${prefix}.category: must be one of correctness|security|performance|reliability|maintainability, got "${String(category)}"`,
      );
      return null;
    }

    // title
    const title = obj['title'];
    if (typeof title !== 'string' || title.trim() === '') {
      violations.push(`${prefix}.title: must be a non-empty string`);
      return null;
    }
    if (title.length > MAX_FIELD_LENGTH) {
      violations.push(`${prefix}.title: exceeds max length ${MAX_FIELD_LENGTH}`);
      return null;
    }

    // description
    const description = obj['description'];
    if (typeof description !== 'string' || description.trim() === '') {
      violations.push(`${prefix}.description: must be a non-empty string`);
      return null;
    }
    if (description.length > MAX_FIELD_LENGTH) {
      violations.push(`${prefix}.description: exceeds max length ${MAX_FIELD_LENGTH}`);
      return null;
    }

    // suggestion
    const suggestion = obj['suggestion'];
    if (typeof suggestion !== 'string' || suggestion.trim() === '') {
      violations.push(`${prefix}.suggestion: must be a non-empty string`);
      return null;
    }
    if (suggestion.length > MAX_FIELD_LENGTH) {
      violations.push(`${prefix}.suggestion: exceeds max length ${MAX_FIELD_LENGTH}`);
      return null;
    }

    // confidence
    const confidence = obj['confidence'];
    if (
      typeof confidence !== 'number' ||
      Number.isNaN(confidence) ||
      confidence < 0 ||
      confidence > 1
    ) {
      violations.push(
        `${prefix}.confidence: must be a number in [0, 1], got ${String(confidence)}`,
      );
      return null;
    }

    return {
      filePath,
      line,
      severity: severity as AIFinding['severity'],
      category: category as AIFinding['category'],
      title: title.trim(),
      description: description.trim(),
      suggestion: suggestion.trim(),
      confidence,
    };
  }
}
