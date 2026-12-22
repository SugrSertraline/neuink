import type { ErrorObject } from 'ajv';
import { MAX_ARGUMENT_ERROR_CHARS, MAX_ARGUMENT_ERRORS } from '../agent-core/toolFailure';

const CONTROL_OR_SPACE = /[\u0000-\u001f\u007f]+|\s+/g;

function clean(value: string) {
  return value.replace(CONTROL_OR_SPACE, ' ').trim();
}

/**
 * Turn AJV schema diagnostics into bounded, argument-value-free lines for the model.
 * Only field paths, schema keywords, field names and bounds are emitted; never input values.
 */
export function safeArgumentErrors(errors: readonly ErrorObject[] | null | undefined): string[] {
  if (!errors?.length) return [];
  return errors.slice(0, MAX_ARGUMENT_ERRORS).map(error => {
    const params = error.params as Record<string, unknown>;
    const path = clean(error.instancePath ?? '') || '/';
    let detail = clean(error.message ?? 'invalid value');
    if (error.keyword === 'additionalProperties' && typeof params.additionalProperty === 'string') {
      detail = `unexpected property "${clean(params.additionalProperty)}" is not allowed`;
    } else if (error.keyword === 'required' && typeof params.missingProperty === 'string') {
      detail = `missing required property "${clean(params.missingProperty)}"`;
    } else if ((error.keyword === 'maxItems' || error.keyword === 'minItems') && typeof params.limit === 'number') {
      detail = `must contain ${error.keyword === 'maxItems' ? 'at most' : 'at least'} ${params.limit} items`;
    } else if ((error.keyword === 'maxLength' || error.keyword === 'minLength') && typeof params.limit === 'number') {
      detail = `must contain ${error.keyword === 'maxLength' ? 'at most' : 'at least'} ${params.limit} characters`;
    }
    return clean(`${path}: ${detail}`).slice(0, MAX_ARGUMENT_ERROR_CHARS);
  });
}
