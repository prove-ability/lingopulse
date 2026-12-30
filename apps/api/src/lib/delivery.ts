// Each component must stay inside its project's bundle directory. Keep support
// for existing nested namespaces such as checkout/buttons.
export function validBundlePart(value: unknown): value is string {
  return typeof value === 'string' && value !== '__proto__' &&
    /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/i.test(value);
}

export function validBundleNamespace(value: unknown): value is string {
  return typeof value === 'string' && value.split('/').every(validBundlePart);
}
