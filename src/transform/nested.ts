import type { SyncTransformer, TransformOptions } from "@jest/transform";

const transformers = new Map<string, SyncTransformer>();

/** The transform Jest has for a file, unless its config has it ignore the file. */
export function findTransform(
  file: string,
  { transform, transformIgnorePatterns }: TransformOptions["config"],
) {
  const matches = (pattern: string) => new RegExp(pattern).test(file);
  if (!transformIgnorePatterns.some(matches))
    return transform.find(([pattern]) => matches(pattern));
}

/** The transform for a file a template generates, and its options. */
export function getNested(
  file: string,
  options: TransformOptions,
): [SyncTransformer, TransformOptions] | undefined {
  const found = findTransform(file, options.config);
  if (!found) return;
  const [, transformPath, transformerConfig] = found;
  const key = JSON.stringify([transformPath, transformerConfig]);
  let transformer = transformers.get(key);
  if (!transformer) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    let mod = require(transformPath);
    if (mod.__esModule && mod.default) mod = mod.default;
    transformer = mod.createTransformer
      ? mod.createTransformer(transformerConfig)
      : mod;
    transformers.set(key, transformer!);
  }

  // Its output goes in a function, so it cannot be a module.
  return [
    transformer!,
    { ...options, transformerConfig, supportsStaticESM: false },
  ];
}
