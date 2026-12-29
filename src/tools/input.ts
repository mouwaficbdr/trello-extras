import type { StandardSchemaWithJSON } from '@modelcontextprotocol/server';

/**
 * Wraps the input schema of a tool so that it is converted to JSON Schema once.
 * The SDK converts it for every `tools/list`, and every HTTP request has a new
 * server: without this, that is the most expensive part of the request.
 */
export function toolInput<Input, Output>(
  schema: StandardSchemaWithJSON<Input, Output>,
): StandardSchemaWithJSON<Input, Output> {
  const { version, vendor, validate, jsonSchema } = schema['~standard'];
  let converted: Record<string, unknown> | undefined;
  return {
    '~standard': {
      version,
      vendor,
      validate,
      jsonSchema: {
        // The SDK always asks for the same target.
        input: (options) => {
          converted ??= jsonSchema.input(options);
          return converted;
        },
        output: jsonSchema.output,
      },
    },
  };
}

/** What a tool receives once its input is validated. */
export type InputOf<Schema> =
  Schema extends StandardSchemaWithJSON<unknown, infer Output> ? Output : never;
