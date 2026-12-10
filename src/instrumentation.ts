// Next.js OpenTelemetry instrumentation bootstrap for Langfuse Agent-to-Agent tracing

export async function register() {
  if (
    process.env.NEXT_RUNTIME === 'nodejs' &&
    process.env.LANGFUSE_PUBLIC_KEY &&
    process.env.LANGFUSE_SECRET_KEY
  ) {
    const [{ NodeTracerProvider }, { LangfuseSpanProcessor }] = await Promise.all([
      import('@opentelemetry/sdk-trace-node'),
      import('@langfuse/otel'),
    ]);

    const provider = new NodeTracerProvider({
      spanProcessors: [
        new LangfuseSpanProcessor({
          publicKey: process.env.LANGFUSE_PUBLIC_KEY,
          secretKey: process.env.LANGFUSE_SECRET_KEY,
          baseUrl: process.env.LANGFUSE_BASE_URL || 'https://cloud.langfuse.com',
        }),
      ],
    });

    provider.register();
  }
}
