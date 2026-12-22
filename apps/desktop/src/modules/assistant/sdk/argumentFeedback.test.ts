import Ajv from 'ajv';
import { expect, it } from 'vitest';
import { safeArgumentErrors } from './argumentFeedback';

it('turns nested schema errors into field diagnostics without argument values', () => {
  const validate = new Ajv({ allErrors: true }).compile({
    type: 'object',
    additionalProperties: false,
    required: ['question'],
    properties: {
      question: { type: 'string' },
      planned_tasks: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['question'],
          properties: { question: { type: 'string' } }
        }
      },
      sub_queries: { type: 'array', items: { type: 'string' }, maxItems: 3 }
    }
  });
  expect(validate({
    question: 'SECRET-QUESTION',
    planned_tasks: [{ question: 'SECRET-SUBQUESTION', top_k: 8 }],
    sub_queries: ['a', 'b', 'c', 'd']
  })).toBe(false);
  const messages = safeArgumentErrors(validate.errors);
  expect(messages).toContain('/planned_tasks/0: unexpected property "top_k" is not allowed');
  expect(messages).toContain('/sub_queries: must contain at most 3 items');
  expect(messages.join('\n')).not.toContain('SECRET');
});

it('returns no diagnostics when a validator reported none', () => {
  expect(safeArgumentErrors(null)).toEqual([]);
  expect(safeArgumentErrors(undefined)).toEqual([]);
});
