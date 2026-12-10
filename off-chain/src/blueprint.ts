import { bundledBlueprint } from "./blueprint.generated.js";

// The on-chain blueprint (../blueprint/plutus.json) is inlined at build time by
// scripts/bundle-blueprint.mjs, so the package always carries its validators.
// When it was built before the on-chain component, `bundledBlueprint` is null:
// importing still works, and only deriving a Citax script throws.

/** Plutus language version the on-chain validators are compiled to. */
export const LANGUAGE_VERSION = "V3" as const;

/** The fields of a CIP-57 blueprint this package reads. */
export type Blueprint = {
  validators: { title: string; compiledCode: string; hash?: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

export { bundledBlueprint };

export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

/**
 * Compiled code of a validator, matched on its "<validator>.<purpose>" title
 * suffix (Aiken prefixes titles with the module name).
 */
export function findValidator(suffix: string, blueprint = bundledBlueprint): string {
  if (blueprint === null) {
    throw new Error(
      "No blueprint was bundled into this build. Build the on-chain component " +
        "(writes ../blueprint/plutus.json), then rebuild off-chain.",
    );
  }
  const validator = blueprint.validators.find(
    (v) => v.title === suffix || v.title.endsWith(`.${suffix}`),
  );
  if (!validator) {
    const known = blueprint.validators.map((v) => v.title).join(", ");
    throw new Error(`Validator "${suffix}" not found in blueprint. Available: ${known}`);
  }
  return validator.compiledCode;
}
