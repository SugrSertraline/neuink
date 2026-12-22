/** Safe model-facing failures. Diagnostic exceptions belong at the host boundary, never here. */
/** Bounds for the only schema-derived text allowed in a model-facing invalid-argument failure. */
export const MAX_ARGUMENT_ERRORS = 8;
export const MAX_ARGUMENT_ERROR_CHARS = 240;

export type AgentToolNotExecutedCode =
  | 'TOOL_NOT_AVAILABLE' | 'TOOL_INVALID_ARGUMENTS' | 'TOOL_PREFLIGHT_FAILED'
  | 'TOOL_NOT_EXECUTED' | 'TOOL_APPROVAL_UNAVAILABLE' | 'TOOL_REPEAT_SKIPPED'
  | 'TOOL_WRITE_BLOCKED' | 'TOOL_LIMIT_REACHED' | 'TOOL_NO_PUBLIC_PDF';
export type AgentToolFailureCode = AgentToolNotExecutedCode
  | 'TOOL_EXECUTION_FAILED' | 'TOOL_PARTIAL_FAILURE' | 'TOOL_OUTCOME_UNKNOWN' | 'TOOL_RATE_LIMITED';
export type AgentToolFailure = {
  arxivGate?: import('@/shared/lib/arxivGateStatus').ArxivGateStatus;
  ok: false;
  code: AgentToolFailureCode;
  message: string;
  /** Compatibility with existing result renderers; always the same safe message. */
  error: string;
  /** Optional host allowlisted diagnostic category, never a raw backend exception. */
  diagnostic?: string;
  /** Safe schema-only diagnostics for `TOOL_INVALID_ARGUMENTS`; never raw argument values. */
  argumentErrors?: string[];
  outcome: 'not_executed' | 'failed' | 'unknown';
  recovery: {
    action: 'correct_arguments' | 'use_available_tool' | 'retry_or_alternative' | 'inspect_then_report' | 'summarize';
    retryable: boolean;
    writesBlocked: boolean;
  };
};

type FailureTemplate = Pick<AgentToolFailure, 'message' | 'outcome' | 'recovery'>;
const templates: Record<AgentToolFailureCode, FailureTemplate> = {
  TOOL_RATE_LIMITED: {
    message: 'arXiv 处于网站限流冷却中。请说明大致可重试时间，整理已有结果，本轮不要通过其他 arXiv 工具重试。', outcome: 'failed',
    recovery: { action: 'summarize', retryable: false, writesBlocked: false }
  },
  TOOL_NO_PUBLIC_PDF: {
    message: '本次所选论文的检索记录均没有可下载的公开 PDF，未下载或添加任何条目。此结果交回主 Agent 继续处理：必须在面向用户的回复正文中明确提示“当前检索来源未提供可下载的公开 PDF，本次未下载或添加论文”，不能仅留在工具记录里。可继续检索其他公开来源，或提供已有原文链接并说明下一步；不要重复提交这些记录的下载确认，也不要声称论文不存在或一定无法获取。', outcome: 'not_executed',
    recovery: { action: 'retry_or_alternative', retryable: false, writesBlocked: false }
  },
  TOOL_NOT_AVAILABLE: {
    message: '工具不可用，本次未执行。请选择当前可用工具，或说明能力限制。', outcome: 'not_executed',
    recovery: { action: 'use_available_tool', retryable: false, writesBlocked: false }
  },
  TOOL_INVALID_ARGUMENTS: {
    message: '工具参数无效，本次未执行。请依据工具参数定义纠正后再调用。', outcome: 'not_executed',
    recovery: { action: 'correct_arguments', retryable: true, writesBlocked: false }
  },
  TOOL_PREFLIGHT_FAILED: {
    message: '工具执行前检查未通过，本次未执行。请检查所需条件或使用其他方案。', outcome: 'not_executed',
    recovery: { action: 'retry_or_alternative', retryable: true, writesBlocked: false }
  },
  TOOL_NOT_EXECUTED: {
    message: '工具被执行前保护拦截，本次未执行。请核对已有结果或选择其他方案。', outcome: 'not_executed',
    recovery: { action: 'retry_or_alternative', retryable: false, writesBlocked: false }
  },
  TOOL_APPROVAL_UNAVAILABLE: {
    message: '本次操作无法获取所需确认，未执行。请说明限制，不要尝试绕过确认。', outcome: 'not_executed',
    recovery: { action: 'summarize', retryable: false, writesBlocked: false }
  },
  TOOL_REPEAT_SKIPPED: {
    message: '重复操作已被拦截，本次未执行。请使用已有结果，不要更换调用标识重复操作。', outcome: 'not_executed',
    recovery: { action: 'summarize', retryable: false, writesBlocked: false }
  },
  TOOL_EXECUTION_FAILED: {
    message: '工具未能完成请求。可纠正参数、尝试其他方案，或根据已有信息说明限制。', outcome: 'failed',
    recovery: { action: 'retry_or_alternative', retryable: true, writesBlocked: false }
  },
  TOOL_PARTIAL_FAILURE: {
    message: '操作仅部分完成。请核对返回的逐项结果并说明未完成部分，不要自动重试整个批次。', outcome: 'failed',
    recovery: { action: 'inspect_then_report', retryable: false, writesBlocked: false }
  },
  TOOL_OUTCOME_UNKNOWN: {
    message: '操作已开始，但结果无法确认，可能已产生修改。后续写操作已禁用；请只读核对并向用户说明，不要自动重试或改用其他写工具。', outcome: 'unknown',
    recovery: { action: 'inspect_then_report', retryable: false, writesBlocked: true }
  },
  TOOL_WRITE_BLOCKED: {
    message: '此前操作结果不明，本次写操作未执行。请只读核对并向用户说明，不要更换工具、参数或调用标识绕过保护。', outcome: 'not_executed',
    recovery: { action: 'inspect_then_report', retryable: false, writesBlocked: true }
  },
  TOOL_LIMIT_REACHED: {
    message: 'TOOL_LIMIT_REACHED：工具预算已用完，本次未执行。请整理已有结果并说明限制。', outcome: 'not_executed',
    recovery: { action: 'summarize', retryable: false, writesBlocked: false }
  }
};

export function createAgentToolFailure(code: AgentToolFailureCode, writesBlocked = false): AgentToolFailure {
  const template = templates[code];
  return { ok: false, code, message: template.message, error: template.message, outcome: template.outcome,
    recovery: { ...template.recovery, writesBlocked: writesBlocked || template.recovery.writesBlocked } };
}

/** Only accept the host's fixed safe representation, not arbitrary remote error strings. */
export function isAgentToolFailure(value: unknown): value is AgentToolFailure {
  if (!value || typeof value !== 'object') return false;
  const failure = value as Partial<AgentToolFailure>;
  if (failure.ok !== false || !failure.code || !Object.prototype.hasOwnProperty.call(templates, failure.code)) return false;
  const template = templates[failure.code];
  const argumentErrorsValid = failure.argumentErrors === undefined
    || (Array.isArray(failure.argumentErrors) && failure.argumentErrors.length <= MAX_ARGUMENT_ERRORS
      && failure.argumentErrors.every(value => typeof value === 'string' && value.length > 0 && value.length <= MAX_ARGUMENT_ERROR_CHARS));
  return failure.message === template.message && failure.error === template.message && failure.outcome === template.outcome
    && (failure.diagnostic === undefined || typeof failure.diagnostic === 'string')
    && argumentErrorsValid
    && failure.recovery?.action === template.recovery.action && failure.recovery.retryable === template.recovery.retryable
    && typeof failure.recovery.writesBlocked === 'boolean'
    && (!template.recovery.writesBlocked || failure.recovery.writesBlocked);
}
