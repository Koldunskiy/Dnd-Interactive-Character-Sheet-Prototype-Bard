export class ApiError extends Error {
  constructor({ status, code, message, requestId = null, details = null }) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

export class NetworkError extends Error {
  constructor(message = "Network request failed", options) {
    super(message, options);
    this.name = "NetworkError";
  }
}

export class TimeoutError extends Error {
  constructor(timeoutMs) {
    super(`Request timed out after ${timeoutMs} ms`);
    this.name = "TimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConfigError";
  }
}

export function toApiError(status, body, headerRequestId = null) {
  const error = body && typeof body === "object" ? body.error : null;
  if (error && typeof error === "object" && typeof error.code === "string") {
    return new ApiError({
      status,
      code: error.code,
      message: typeof error.message === "string" ? error.message : `HTTP ${status}`,
      requestId: error.request_id ?? headerRequestId,
      details: error.details ?? null
    });
  }
  return new ApiError({
    status,
    code: "http_error",
    message: `HTTP ${status}`,
    requestId: headerRequestId
  });
}
