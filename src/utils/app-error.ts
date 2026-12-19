export interface ValidationErrorDetail {
  field: string;
  message: string;
}

/**
 * Operational application error with an explicit HTTP status code and optional machine-readable code.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly isOperational: boolean;
  public readonly code?: string;
  public readonly errors?: ValidationErrorDetail[];

  constructor(
    message: string,
    statusCode: number,
    errors?: ValidationErrorDetail[],
    code?: string
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.isOperational = true;
    this.code = code;
    this.errors = errors;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
