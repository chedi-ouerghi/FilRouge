// Domain errors: thrown by the data layer and the workflow, turned into a user message by failure().
export type DomainCode = "FORBIDDEN" | "NOT_FOUND" | "INVALID_TRANSITION" | "RULE" | "CONFLICT";

export class DomainError extends Error {
  constructor(
    readonly code: DomainCode,
    message: string,
    /** Business rule id from the plan (R1…R14), when one applies. */
    readonly rule?: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export const forbidden = (message = "You don't have permission to do that.") => new DomainError("FORBIDDEN", message);
export const notFound = (message = "That item no longer exists.") => new DomainError("NOT_FOUND", message);
export const ruleViolation = (rule: string, message: string) => new DomainError("RULE", message, rule);
