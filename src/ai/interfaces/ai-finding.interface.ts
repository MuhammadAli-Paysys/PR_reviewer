/**
 * A single structured finding produced by the AI reviewer.
 *
 * Every field is validated by {@link AIResponseValidator} before it is
 * accepted.  The `line` field must correspond to one of the changed lines
 * supplied in the input chunk.
 */
export interface AIFinding {
  filePath: string;
  line: number;
  severity: 'critical' | 'high' | 'medium' | 'low';
  category:
    | 'correctness'
    | 'security'
    | 'performance'
    | 'reliability'
    | 'maintainability';
  title: string;
  description: string;
  suggestion: string;
  confidence: number;
}
