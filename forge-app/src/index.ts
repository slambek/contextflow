interface LoggerInput {
  message: string;
}

export function messageLogger(payload: LoggerInput) {
  console.log(`Logging message: ${payload.message}`);

  return {
    success: true,
    message: payload.message,
  };
}
