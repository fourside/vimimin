export function getById<T extends HTMLElement>(
  id: string,
  type: { new (): T; name: string },
): T {
  const el = document.getElementById(id);
  if (!(el instanceof type)) {
    throw new Error(`#${id} is not a ${type.name}`);
  }
  return el;
}
